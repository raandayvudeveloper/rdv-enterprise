import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';

const port=32013,url='http://127.0.0.1:'+port;
let dir,server;

async function startServer(p,mode,dataDir){
 const env=mode==='demo'
  ?{...process.env,PORT:String(p),RDV_MODE:'demo',RDV_DATA_DIR:dataDir}
  :{...process.env,PORT:String(p),RDV_MODE:'firebase-emulator',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'};
 const proc=spawn(process.execPath,['src/server.mjs'],{env,stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('server startup timeout')),12000);
  proc.stdout.on('data',()=>{clearTimeout(t);resolve();});
  proc.on('exit',()=>reject(Error('server exited prematurely')));
 });
 return proc;
}

async function stopServer(proc){
 if(!proc||proc.killed||proc.exitCode!==null)return;
 proc.kill();
 await new Promise(r=>proc.once('exit',r));
}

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

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-rc1-'));
 server=await startServer(port,'demo',dir);
});

after(async()=>{
 await stopServer(server);
 await rm(dir,{recursive:true,force:true});
});

test('R1: full 16-account RBAC & access.denied audit matrix across sensitive modules',async()=>{
 const admin=await sign('admin');
 const accs=await (await call('accounts',admin)).json();
 assert.equal(accs.length,16);

 const allCookies={};
 for(const a of accs)allCookies[a.id]=await sign(a.id);

 // 1. Customer Intelligence: strictly marketing + admin/admin2 ONLY
 for(const a of accs){
  const expected=['admin','admin2','marketing'].includes(a.id)?200:403;
  assert.equal((await call('customer-intelligence/dashboard',allCookies[a.id])).status,expected,`CRM access for ${a.id}`);
 }

 // 2. Governance / Entities / Royalties: strictly superadmin
 for(const a of accs){
  const expected=['admin','admin2'].includes(a.id)?200:403;
  assert.equal((await call('entities',allCookies[a.id])).status,expected,`entities access for ${a.id}`);
 }

 // 3. Strict cross-portal boundaries
 assert.equal((await call('holdings/overview',allCookies.gm)).status,403);
 assert.equal((await call('holdings/overview',allCookies.capital)).status,403);
 assert.equal((await call('investor/portfolio',allCookies.capital)).status,403);
 assert.equal((await call('investor/portfolio',allCookies.employee)).status,403);
 assert.equal((await call('people/me',allCookies.investor)).status,403);
 assert.equal((await call('rewards/me',allCookies.marketing)).status,403);
 assert.equal((await call('finance/config',allCookies.manager)).status,403);
 assert.equal((await call('hr/config',allCookies.cashier)).status,403);
 assert.equal((await call('hr/employees',allCookies.customer)).status,403);
 assert.equal((await call('realestate/overview',allCookies.manager)).status,403);

 const audit=await (await call('audit',admin)).json();
 assert.ok(audit.some(e=>e.action==='access.denied'&&e.actor==='gm'&&e.details?.path==='/api/customer-intelligence/dashboard'));
});

test('R2: strict security headers, Host/Origin validation, and zero credential/hash leakage',async()=>{
 const htmlRes=await fetch(url+'/');
 assert.equal(htmlRes.status,200);
 const csp=htmlRes.headers.get('content-security-policy')||'';
 assert.ok(csp.includes("default-src 'self'"));
 assert.ok(csp.includes("script-src 'self'"));
 assert.ok(csp.includes("style-src 'self'"));
 assert.ok(csp.includes("frame-ancestors 'none'"));
 assert.equal(htmlRes.headers.get('x-content-type-options'),'nosniff');
 assert.equal(htmlRes.headers.get('x-frame-options'),'DENY');
 assert.equal(htmlRes.headers.get('referrer-policy'),'no-referrer');
 assert.equal(htmlRes.headers.get('cache-control'),'no-store');

 // Spoofed Origin on POST denied 403
 const admin=await sign('admin');
 const badOrigin=await fetch(url+'/api/logout',{
  method:'POST',
  headers:{cookie:admin,origin:'https://evil.example','content-type':'application/json'},
  body:'{}'
 });
 assert.equal(badOrigin.status,403);

 // Spoofed Host header denied 403
 const badHostStatus=await new Promise((resolve,reject)=>{
  const req=http.request({host:'127.0.0.1',port,path:'/api/config',method:'GET',headers:{Host:'evil.example:'+port}},res=>{
   res.resume();
   resolve(res.statusCode);
  });
  req.on('error',reject);
  req.end();
 });
 assert.equal(badHostStatus,403);

 // Zero pinHash / password / raw secret exposure across sensitive endpoints
 const hr=await sign('hr'),emp=await sign('employee'),mkt=await sign('marketing'),csh=await sign('cashier');
 const payloads=await Promise.all([
  (await call('accounts',admin)).text(),
  (await call('hr/employees',hr)).text(),
  (await call('people/me',emp)).text(),
  (await call('customer-intelligence/dashboard',mkt)).text(),
  (await call('loyalty/checkout/lookup',csh,{memberCode:'RDV-MEM-001'})).text()
 ]);
 for(const txt of payloads){
  assert.equal(txt.includes('pinHash'),false);
  assert.equal(txt.includes('RDV-demo-only'),false);
 }
});

test('R3: parallel concurrency & idempotency checks + maker-checker enforcement',async()=>{
 const cashier=await sign('cashier'),customer=await sign('customer'),admin=await sign('admin'),finance=await sign('finance');

 // Parallel duplicate POS saleId posts once and replays once
 const dupId=randomUUID();
 const posPair=await Promise.all([
  call('sales',cashier,{saleId:dupId,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:20000}}),
  call('sales',cashier,{saleId:dupId,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:20000}})
 ]);
 assert.deepEqual(posPair.map(r=>r.status).sort(),[200,201]);

 // Parallel duplicate QR redemption grants once, rejects replay 409
 const qr=await (await call('rewards/qr',customer,{rewardId:'rew-discount50'})).json();
 const qrPair=await Promise.all([
  call('loyalty/checkout/redeem',cashier,{qrToken:qr.id,branchId:'ozamiz-main'}),
  call('loyalty/checkout/redeem',cashier,{qrToken:qr.id,branchId:'ozamiz-main'})
 ]);
 assert.deepEqual(qrPair.map(r=>r.status).sort(),[201,409]);

 // Single-approver self-approval block on governance & Finance expenses
 const entReq=await (await call('entities/commissary/change-requests',admin,{name:'Commissary Corp (Verified)',ownershipBps:10000,reason:'Test dual-control enforcement'})).json();
 assert.equal((await call(`approvals/${entReq.id}/approve`,admin,{})).status,403);

 const expRes=await call('finance/expenses',finance,{entityId:'logistics',period:'2026-12',date:'2026-12-07',description:'Self-approve check expense',amountCentavos:10000,categoryAccountCode:'6100',paymentSource:'cash',hasReceipt:true,receiptRef:'OR-1001'});
 assert.equal(expRes.status,201);
 const exp=await expRes.json();
 assert.equal((await call(`finance/expenses/${exp.id}/approve`,finance,{})).status,403);
});

test('R4: local state backup, restore, and ledger reconciliation integrity across restart',async()=>{
 const cashier=await sign('cashier'),finance=await sign('finance'),manager=await sign('manager');
 const today=manilaDate(),period=today.slice(0,7);

 // Post baseline POS sale + Finance journal
 const s1=await call('sales',cashier,{saleId:randomUUID(),branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'cash',tenderedCentavos:30000}});
 assert.equal(s1.status,201);
 const j1=await call('finance/journals',finance,{entityId:'logistics',period,date:today,description:'Backup baseline manual journal',lines:[{accountCode:'1000',debitCentavos:15000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:15000}]});
 assert.equal(j1.status,201);

 const snapOrders=(await (await call(`reports/daily?branchId=ozamiz-main&date=${today}`,manager)).json()).orders;
 const snapTb=await (await call(`finance/trial-balance?entityId=logistics&period=${period}`,finance)).json();
 assert.equal(snapTb.balanced,true);
 const snapJournals=snapTb.journalCount;

 // Backup local JSON store
 const statePath=join(dir,'state.json'),backupPath=join(dir,'state.backup.json');
 await copyFile(statePath,backupPath);

 // Mutate live state after backup
 assert.equal((await call('sales',cashier,{saleId:randomUUID(),branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:20000}})).status,201);
 assert.equal((await call('finance/journals',finance,{entityId:'logistics',period,date:today,description:'Post-backup mutation journal',lines:[{accountCode:'1000',debitCentavos:5000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:5000}]})).status,201);
 const mutatedOrders=(await (await call(`reports/daily?branchId=ozamiz-main&date=${today}`,manager)).json()).orders;
 assert.equal(mutatedOrders,snapOrders+1);

 // Stop server -> restore backup -> restart server -> verify exact pre-mutation ledger state
 await stopServer(server);
 await copyFile(backupPath,statePath);
 server=await startServer(port,'demo',dir);

 const cashier2=await sign('cashier'),finance2=await sign('finance'),manager2=await sign('manager');
 const restoredOrders=(await (await call(`reports/daily?branchId=ozamiz-main&date=${today}`,manager2)).json()).orders;
 assert.equal(restoredOrders,snapOrders);
 const restoredTb=await (await call(`finance/trial-balance?entityId=logistics&period=${period}`,finance2)).json();
 assert.equal(restoredTb.balanced,true);
 assert.equal(restoredTb.journalCount,snapJournals);

 for(const itemId of ['espresso-beans','paper-cup-12oz','lid']){
  const rec=await (await call(`stock/reconciliation?branchId=ozamiz-main&itemId=${itemId}`,manager2)).json();
  assert.equal(rec.balanceMatchesLedger,true);
 }
 // Verify session continuity check works cleanly after restart login
 assert.equal((await call('me',cashier2)).status,200);
});

test('R5: cross-module Firebase Auth/Firestore emulator smoke verification',async()=>{
 const emuPort=32014,emuUrl='http://127.0.0.1:'+emuPort;
 const emuProc=await startServer(emuPort,'firebase-emulator',dir);
 try{
  const eAdmin=await sign('admin',emuUrl),eFin=await sign('finance',emuUrl),eHr=await sign('hr',emuUrl),eMkt=await sign('marketing',emuUrl);
  assert.equal((await call('entities',eAdmin,undefined,emuUrl)).status,200);
  const tb=await (await call('finance/trial-balance?entityId=logistics&period=2026-12',eFin,undefined,emuUrl)).json();
  assert.equal(tb.balanced,true);
  assert.equal((await call('hr/config',eHr,undefined,emuUrl)).status,200);
  assert.equal((await call('customer-intelligence/dashboard',eMkt,undefined,emuUrl)).status,200);
  const rec=await (await call('stock/reconciliation?branchId=sm-cdo&itemId=espresso-beans',eAdmin,undefined,emuUrl)).json();
  assert.equal(rec.balanceMatchesLedger,true);
 }finally{
  await stopServer(emuProc);
 }
});
