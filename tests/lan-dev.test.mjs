import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';

function detectPrivateLanIp(){
 for(const list of Object.values(os.networkInterfaces())){
  for(const i of list||[]){
   if(i.family==='IPv4'&&!i.internal&&(/^10\./.test(i.address)||/^192\.168\./.test(i.address)||/^172\.(1[6-9]|2\d|3[01])\./.test(i.address))){
    return i.address;
   }
  }
 }
 return '127.0.0.1';
}

test('LD1: RDV_LAN_DEV=1 serves private LAN IP with Capacitor CORS, bearer token auth, offline sync & strict Host/Origin blocking',async()=>{
 const port=32036,lanIp=detectPrivateLanIp(),base=`http://${lanIp}:${port}`,capOrigin='http://localhost';
 const dir=await mkdtemp(join(tmpdir(),'rdv-lan1-'));
 const srv=spawn(process.execPath,['src/server.mjs'],{
  env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir,RDV_LAN_DEV:'1'},
  stdio:['ignore','pipe','pipe']
 });
 try{
  await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('lan server timeout')),5000);
   srv.stdout.on('data',()=>{clearTimeout(t);resolve();});
   srv.on('exit',()=>reject(Error('lan server exited')));
  });

  // Preflight CORS for Capacitor HTTP scheme (http://localhost)
  const pre=await fetch(base+'/api/login',{method:'OPTIONS',headers:{origin:capOrigin}});
  assert.equal(pre.status,204);
  assert.equal(pre.headers.get('access-control-allow-origin'),capOrigin);
  assert.ok((pre.headers.get('access-control-allow-headers')||'').includes('authorization'));

  // Config reports lanDev: true
  const cfg=await (await fetch(base+'/api/config',{headers:{origin:capOrigin}})).json();
  assert.equal(cfg.mode,'demo');
  assert.equal(cfg.lanDev,true);

  // Spoofed Origin & Host still blocked 403
  assert.equal((await fetch(base+'/api/login',{method:'POST',headers:{origin:'https://evil.example','content-type':'application/json'},body:'{}'})).status,403);
  const badHost=await new Promise((resolve,reject)=>{
   const req=http.request({host:lanIp,port,path:'/api/config',method:'GET',headers:{Host:`evil.example:${port}`}},r=>{r.resume();resolve(r.statusCode);});
   req.on('error',reject);req.end();
  });
  assert.equal(badHost,403);

  // Login from Capacitor origin returns lanToken -> use Bearer token with NO cookie
  const lRes=await fetch(base+'/api/login',{
   method:'POST',
   headers:{origin:capOrigin,'content-type':'application/json'},
   body:JSON.stringify({account:'cashier',password:'RDV-demo-only'})
  });
  assert.equal(lRes.status,200);
  const {lanToken}=await lRes.json();
  assert.ok(typeof lanToken==='string'&&lanToken.length>=32);

  const authGet=p=>fetch(`${base}/api/${p}`,{headers:{origin:capOrigin,authorization:`Bearer ${lanToken}`}});
  const authPost=(p,d)=>fetch(`${base}/api/${p}`,{method:'POST',headers:{origin:capOrigin,authorization:`Bearer ${lanToken}`,'content-type':'application/json'},body:JSON.stringify(d)});

  const meRes=await authGet('me');
  assert.equal(meRes.status,200);
  assert.equal((await meRes.json()).user.id,'cashier');

  // Tablet offline snapshot + discounted offline sync + offline logs over LAN Bearer session
  const snapRes=await authGet('pos/offline-snapshot?branchId=ozamiz-main');
  assert.equal(snapRes.status,200);
  const snap=await snapRes.json();

  const today=manilaDate(),saleId=`lan_${randomUUID().slice(0,8)}`;
  const syncRes=await authPost('pos/offline-sync',{
   branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',snapshot:snap,
   events:[{
    saleId,localReceiptNo:'OFF-LAN-001',clientCapturedAt:new Date().toISOString(),businessDate:today,
    lines:[{itemId:'hot-americano',qty:1}],
    discount:{type:'promo-pct',bps:1000,referenceCode:'PROMO10',reason:'LAN tablet 10% promo'},
    clientTotalCentavos:10800,payment:{method:'cash',tenderedCentavos:12000}
   }]
  });
  assert.equal(syncRes.status,200);
  assert.equal((await syncRes.json()).syncedCount,1);

  const logRes=await authPost('pos/offline-logs',{
   branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',
   logs:[{clientEventId:`lanlog_${randomUUID().slice(0,8)}`,eventType:'receipt.print',clientCapturedAt:new Date().toISOString(),businessDate:today,summary:'Tablet LAN 58mm test'}]
  });
  assert.equal(logRes.status,200);
  assert.equal((await logRes.json()).syncedCount,1);

  // Logout revokes Bearer token immediately
  assert.equal((await authPost('logout',{})).status,200);
  assert.equal((await authGet('me')).status,401);
 }finally{
  srv.kill();
  await new Promise(r=>srv.once('exit',r));
  await rm(dir,{recursive:true,force:true});
 }
});

test('LD2: Default server (without RDV_LAN_DEV=1) omits lanToken & rejects Bearer-only requests',async()=>{
 const port=32037,base=`http://127.0.0.1:${port}`;
 const dir=await mkdtemp(join(tmpdir(),'rdv-lan2-'));
 const srv=spawn(process.execPath,['src/server.mjs'],{
  env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},
  stdio:['ignore','pipe','pipe']
 });
 try{
  await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('default server timeout')),5000);
   srv.stdout.on('data',()=>{clearTimeout(t);resolve();});
   srv.on('exit',()=>reject(Error('default server exited')));
  });
  const cfg=await (await fetch(base+'/api/config')).json();
  assert.equal(cfg.lanDev,false);
  const lRes=await fetch(base+'/api/login',{
   method:'POST',
   headers:{origin:base,'content-type':'application/json'},
   body:JSON.stringify({account:'cashier',password:'RDV-demo-only'})
  });
  assert.equal(lRes.status,200);
  const ck=lRes.headers.get('set-cookie').split(';')[0].slice(12);
  const body=await lRes.json();
  assert.equal(body.lanToken,undefined);
  assert.equal((await fetch(base+'/api/me',{headers:{authorization:`Bearer ${ck}`}})).status,401);
  assert.equal((await fetch(base+'/rdv-cafe-pos.apk')).status,401);
  assert.equal(cfg.apkAvailable,undefined);
 }finally{
  srv.kill();
  await new Promise(r=>srv.once('exit',r));
  await rm(dir,{recursive:true,force:true});
 }
});

test('LD3: RDV_LAN_DEV=1 serves /rdv-cafe-pos.apk from <RDV_DATA_DIR>/apk/app-debug.apk',async()=>{
 const port=32038,lanIp=detectPrivateLanIp(),base=`http://${lanIp}:${port}`;
 const dir=await mkdtemp(join(tmpdir(),'rdv-lan-apk-'));
 await mkdir(join(dir,'apk'),{recursive:true});
 const fakeApk=Buffer.from('PK\x03\x04RDV-TEST-APK');
 await writeFile(join(dir,'apk','app-debug.apk'),fakeApk);
 const srv=spawn(process.execPath,['src/server.mjs'],{
  env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir,RDV_LAN_DEV:'1'},
  stdio:['ignore','pipe','pipe']
 });
 try{
  await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('lan apk timeout')),5000);
   srv.stdout.on('data',()=>{clearTimeout(t);resolve();});
   srv.on('exit',()=>reject(Error('lan apk exited')));
  });
  const cfg=await (await fetch(base+'/api/config')).json();
  assert.equal(cfg.lanDev,true);
  assert.equal(cfg.apkAvailable,true);
  assert.equal(typeof cfg.apkUpdatedAt,'number');

  const headRes=await fetch(base+'/rdv-cafe-pos.apk',{method:'HEAD'});
  assert.equal(headRes.status,200);
  assert.equal(Number(headRes.headers.get('content-length')),fakeApk.length);

  const apkRes=await fetch(base+'/rdv-cafe-pos.apk');
  assert.equal(apkRes.status,200);
  assert.equal(apkRes.headers.get('content-type'),'application/vnd.android.package-archive');
  assert.ok((apkRes.headers.get('content-disposition')||'').includes('rdv-cafe-pos.apk'));
  const got=Buffer.from(await apkRes.arrayBuffer());
  assert.equal(got.equals(fakeApk),true);

  const appJs=await readFile(join(process.cwd(),'public','app.js'),'utf8');
  assert.ok(appJs.includes('navigator.serviceWorker.getRegistrations()'));
  assert.ok(appJs.includes("const typedBase=(document.querySelector('#api-base-input')?.value||'').trim();"));
 }finally{
  srv.kill();
  await new Promise(r=>srv.once('exit',r));
  await rm(dir,{recursive:true,force:true});
 }
});
