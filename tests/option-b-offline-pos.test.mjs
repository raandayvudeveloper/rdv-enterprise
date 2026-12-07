import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';
import {ESC_POS,encode58mmReceipt,encode58mmZRead} from '../public/escpos.js';

let server,dir,url;
const port=32032;
const call=(path,cookie='',data,baseUrl=url)=>fetch(baseUrl+'/api/'+path,{
 method:data===undefined?'GET':'POST',
 headers:{cookie,...(data===undefined?{}:{origin:baseUrl,'content-type':'application/json'})},
 body:data===undefined?undefined:JSON.stringify(data)
});
const sign=async(account,baseUrl=url)=>{
 const r=await call('login','',{account,password:'RDV-demo-only'},baseUrl);
 assert.equal(r.status,200,`login ${account}`);
 return r.headers.get('set-cookie').split(';')[0];
};
const shiftDays=(ymd,deltaDays)=>new Date(Date.parse(ymd+'T00:00:00.000Z')+deltaDays*86400000).toISOString().slice(0,10);

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-opt-b-'));
 url='http://127.0.0.1:'+port;
 server=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('server timeout')),5000);
  server.stdout.on('data',()=>{clearTimeout(t);resolve();});
  server.on('exit',()=>{clearTimeout(t);reject(Error('server exited'));});
 });
});

after(async()=>{
 server.kill();
 await new Promise(r=>server.once('exit',r));
 await rm(dir,{recursive:true,force:true});
});

test('OB1: Pure 58mm ESC/POS encoder produces 32-col receipt & Z-Read bytes with init, cut & drawer kick',()=>{
 const r=encode58mmReceipt({
  saleId:'off-receipt-01',localReceiptNo:'OFF-20261207-001',branchId:'ozamiz-main',
  soldAt:'2026-12-07T09:15:00Z',offlineUnsynced:true,
  lines:[{itemId:'hot-americano',itemName:'Hot Americano',qty:2,lineTotalCentavos:24000,modifiers:'Less ice'}],
  subtotalCentavos:24000,discountCentavos:2400,totalCentavos:21600,
  payment:{method:'cash',tenderedCentavos:25000,changeCentavos:3400}
 },{branchName:'Ozamiz Main',openDrawer:true});

 assert.equal(r.columns,32);
 assert.ok(r.text.includes('RAAN DAY VU (RDV)'));
 assert.ok(r.text.includes('NOT AN OFFICIAL RECEIPT'));
 assert.ok(r.text.includes('OFFLINE UNSYNCED RECEIPT'));
 assert.ok(r.text.includes('NET TOTAL'));
 assert.ok(r.text.includes('PHP 216.00'));
 assert.ok(r.lines===undefined);
 assert.equal(r.bytes[0],ESC_POS.INIT[0]);
 assert.equal(r.bytes[1],ESC_POS.INIT[1]);
 const bArr=Array.from(r.bytes);
 assert.ok(bArr.includes(ESC_POS.DRAWER_KICK[1]));
 assert.ok(bArr.slice(-ESC_POS.FEED_CUT.length).every((v,i)=>v===ESC_POS.FEED_CUT[i]));
 assert.equal(Buffer.from(r.base64,'base64').length,r.bytes.length);

 const z=encode58mmZRead({branchId:'ozamiz-main',date:'2026-12-07',orders:42,refundedOrders:1,voidedOrders:2,grossCentavos:504000,refundsCentavos:12000,netCentavos:492000,closed:true},{branchName:'Ozamiz Main'});
 assert.equal(z.columns,32);
 assert.ok(z.text.includes('CLOSED Z-READ'));
 assert.ok(z.text.includes('PHP 4920.00'));
});

test('OB2: Multi-day chunked offline sync (60 discounted sales across 4 days) & stale authentic snapshot exception',async()=>{
 const csh=await sign('cashier'),mgr=await sign('manager');
 const today=manilaDate();
 const snap=await (await call('pos/offline-snapshot?branchId=ozamiz-main',csh)).json();
 // Snapshot valid for 30 days
 const ttlDays=(Date.parse(snap.expiresAt)-Date.parse(snap.generatedAt))/86400000;
 assert.ok(ttlDays>=29&&ttlDays<=31);

 // 60 offline cash sales across 4 dates with 10% promo discount on every 3rd sale, synced in 3 chunks (25+25+10)
 const allEvents=[];
 for(let i=0;i<60;i++){
  const d=shiftDays(today,-(i%4));
  const useDisc=i%3===0;
  const net=useDisc?10800:12000;
  allEvents.push({
   saleId:`off-md-${String(i).padStart(3,'0')}-${randomUUID().slice(0,6)}`,
   localReceiptNo:`OFF-MD-${String(i+1).padStart(3,'0')}`,
   clientCapturedAt:`${d}T03:${String(i%60).padStart(2,'0')}:00.000Z`,
   businessDate:d,
   lines:[{itemId:'hot-americano',qty:1}],
   ...(useDisc?{discount:{type:'promo-pct',bps:1000,referenceCode:'PROMO10',reason:'Offline 10% promo'}}:{}),
   clientTotalCentavos:net,
   payment:{method:'cash',tenderedCentavos:net}
  });
 }
 let totalSynced=0;
 for(let off=0;off<allEvents.length;off+=25){
  const batch=allEvents.slice(off,off+25);
  const res=await call('pos/offline-sync',csh,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',snapshot:snap,events:batch});
  assert.equal(res.status,200);
  const body=await res.json();
  assert.equal(body.syncedCount,batch.length);
  assert.equal(body.staleSnapshot,false);
  totalSynced+=body.syncedCount;
 }
 assert.equal(totalSynced,60);

 // Multi-day (>30d) authentic expired snapshot STILL accepts offline sales & flags offline-stale-snapshot exception
 const staleSnap={...snap,expiresAt:'2020-01-01T00:00:00.000Z'};
 const staleSaleId=`off-stale-${randomUUID().slice(0,8)}`;
 const staleRes=await call('pos/offline-sync',csh,{
  branchId:'ozamiz-main',snapshot:staleSnap,
  events:[{saleId:staleSaleId,localReceiptNo:'OFF-STALE-1',clientCapturedAt:`${today}T04:00:00.000Z`,businessDate:today,lines:[{itemId:'hot-americano',qty:1}],clientTotalCentavos:12000,payment:{method:'cash',tenderedCentavos:12000}}]
 });
 assert.equal(staleRes.status,200);
 const staleBody=await staleRes.json();
 assert.equal(staleBody.staleSnapshot,true);
 assert.equal(staleBody.syncedCount,1);

 const excs=await (await call('exceptions?branchId=ozamiz-main',mgr)).json();
 assert.ok(excs.some(e=>e.saleId===staleSaleId&&e.type==='offline-stale-snapshot'));

 // Tampered snapshot still returns 400
 const badSnap=structuredClone(snap);badSnap.prices[0].priceCentavos=1;
 assert.equal((await call('pos/offline-sync',csh,{branchId:'ozamiz-main',snapshot:badSnap,events:[{saleId:`off-bad-${randomUUID().slice(0,6)}`,clientCapturedAt:`${today}T04:10:00.000Z`,businessDate:today,lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:12000}}]})).status,400);
});

test('OB3: Offline tablet logs idempotent sync, cross-branch denial & Capacitor web sync',async()=>{
 const csh=await sign('cashier'),mgr=await sign('manager'),gm=await sign('gm');
 const today=manilaDate(),yday=shiftDays(today,-1);

 assert.equal((await call('pos/offline-logs',csh,{branchId:'sm-cdo',logs:[{clientEventId:'log_bad_br_01',eventType:'note',clientCapturedAt:`${today}T05:00:00.000Z`,businessDate:today,summary:'Wrong branch test'}]})).status,403);
 assert.equal((await call('pos/offline-logs?branchId=ozamiz-main',gm)).status,200);

 const logs=[
  {clientEventId:'log_off_01',eventType:'network.offline',clientCapturedAt:`${yday}T09:00:00.000Z`,businessDate:yday,summary:'Tablet offline for maintenance window'},
  {clientEventId:'log_prt_02',eventType:'receipt.print',clientCapturedAt:`${today}T10:15:00.000Z`,businessDate:today,summary:'58mm BT printed receipt OFF-001',payload:{bytes:280,mode:'simulator'}}
 ];
 const r1=await call('pos/offline-logs',csh,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',logs});
 assert.equal(r1.status,200);
 const d1=await r1.json();
 assert.equal(d1.syncedCount,2);
 assert.equal(d1.replayedCount,0);

 // Duplicate upload -> idempotent replay
 const r2=await call('pos/offline-logs',csh,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',logs});
 assert.equal(r2.status,200);
 const d2=await r2.json();
 assert.equal(d2.syncedCount,0);
 assert.equal(d2.replayedCount,2);

 const listed=await (await call('pos/offline-logs?branchId=ozamiz-main',mgr)).json();
 assert.ok(listed.some(x=>x.clientEventId==='log_off_01'));
 assert.ok(listed.some(x=>x.clientEventId==='log_prt_02'&&x.payload?.bytes===280));

 // Capacitor sync-web copies public/ into mobile-pos-android/www cleanly
 const syncOut=await new Promise((resolve,reject)=>{
  const proc=spawn(process.execPath,['mobile-pos-android/scripts/sync-web.mjs'],{stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';
  proc.stdout.on('data',d=>{stdout+=d;});
  proc.stderr.on('data',d=>{stderr+=d;});
  proc.on('exit',code=>code===0?resolve(stdout):reject(Error(stderr||stdout)));
 });
 const parsedSync=JSON.parse(syncOut);
 assert.equal(parsedSync.ok,true);
 for(const f of ['app.js','escpos.js','bt-printer.js','offline-db.js','sw.js','manifest.webmanifest']){
  assert.ok(parsedSync.filesCopied.includes(f),`Missing synced asset ${f}`);
 }
 const wwwEscpos=await readFile(join(process.cwd(),'mobile-pos-android','www','escpos.js'),'utf8');
 assert.ok(wwwEscpos.includes('encode58mmReceipt'));
});

test('OB4: Firebase Auth/Firestore emulator parity for multi-day discounted offline sync & offline tablet logs',async()=>{
 const emuPort=32033,emuUrl='http://127.0.0.1:'+emuPort;
 const emuProc=spawn(process.execPath,['src/server.mjs'],{
  env:{...process.env,PORT:String(emuPort),RDV_MODE:'firebase-emulator',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'},
  stdio:['ignore','pipe','pipe']
 });
 try{
  await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('emulator timeout')),12000);
   emuProc.stdout.on('data',()=>{clearTimeout(t);resolve();});
   emuProc.on('exit',()=>reject(Error('emulator exited')));
  });
  const csh=await sign('cashier',emuUrl),mgr=await sign('manager',emuUrl);
  const today=manilaDate(),yday=shiftDays(today,-2);
  const snap=await (await call('pos/offline-snapshot?branchId=ozamiz-main',csh,undefined,emuUrl)).json();
  const staleSnap={...snap,expiresAt:'2020-01-01T00:00:00.000Z'};

  const saleId=`ob4_emu_${randomUUID().slice(0,8)}`;
  const syncRes=await call('pos/offline-sync',csh,{
   branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',snapshot:staleSnap,
   events:[{
    saleId,localReceiptNo:`OFF-EMU-${saleId.slice(-4)}`,
    clientCapturedAt:`${yday}T08:00:00.000Z`,businessDate:yday,
    lines:[{itemId:'hot-americano',qty:1}],
    discount:{type:'promo-pct',bps:1000,referenceCode:'EMU10',reason:'Emulator offline 10% promo'},
    clientTotalCentavos:10800,
    payment:{method:'cash',tenderedCentavos:12000}
   }]
  },emuUrl);
  assert.equal(syncRes.status,200);
  const syncData=await syncRes.json();
  assert.equal(syncData.staleSnapshot,true);
  assert.equal(syncData.syncedCount,1);

  const excs=await (await call('exceptions?branchId=ozamiz-main',mgr,undefined,emuUrl)).json();
  assert.ok(excs.some(e=>e.saleId===saleId&&e.type==='offline-stale-snapshot'));

  const logId=`emu_log_${randomUUID().slice(0,8)}`;
  const l1=await call('pos/offline-logs',csh,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',logs:[{clientEventId:logId,eventType:'receipt.print',clientCapturedAt:`${today}T08:30:00.000Z`,businessDate:today,summary:'Emulator 58mm BT receipt test'}]},emuUrl);
  assert.equal(l1.status,200);
  assert.equal((await l1.json()).syncedCount,1);
  const listed=await (await call('pos/offline-logs?branchId=ozamiz-main',mgr,undefined,emuUrl)).json();
  assert.ok(listed.some(x=>x.clientEventId===logId));
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
