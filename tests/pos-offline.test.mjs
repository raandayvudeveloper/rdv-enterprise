import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {manilaDate} from '../src/domain.mjs';
import {signCatalogSnapshot,verifyCatalogSnapshot,sortOfflineEvents} from '../src/offline.mjs';

let server,dir,url;
const port=32015;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-off-'));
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

test('O0: snapshot HMAC verification detects tampering & offline events sort chronologically',()=>{
 const base={
  snapshotId:'snap-test',branchId:'ozamiz-main',businessDate:'2026-12-07',
  expiresAt:'2099-01-01T00:00:00.000Z',
  items:[{id:'hot-americano',name:'Hot Americano',unit:'pc',type:'finished'}],
  prices:[{id:'price:hot-americano:1',itemId:'hot-americano',priceCentavos:12000}],
  boms:[{id:'bom:hot-americano:1',itemId:'hot-americano',components:[]}],
  terminals:[{id:'ozamiz-counter-1',branchId:'ozamiz-main',status:'active'}]
 };
 const signed=signCatalogSnapshot(base);
 assert.equal(verifyCatalogSnapshot(signed),true);

 // Tamper price by 100 centavos -> verification must fail
 const tampered=structuredClone(signed);
 tampered.prices[0].priceCentavos=100;
 assert.equal(verifyCatalogSnapshot(tampered),false);

 // Expired snapshot -> fails
 assert.equal(verifyCatalogSnapshot({...signed,expiresAt:'2020-01-01T00:00:00.000Z'},'2026-12-07T00:00:00.000Z'),false);

 const sorted=sortOfflineEvents([
  {saleId:'off-b00001',clientCapturedAt:'2026-12-07T01:05:00.000Z'},
  {saleId:'off-a00002',clientCapturedAt:'2026-12-07T01:02:00.000Z'},
  {saleId:'off-a00001',clientCapturedAt:'2026-12-07T01:02:00.000Z'}
 ]);
 assert.deepEqual(sorted.map(x=>x.saleId),['off-a00001','off-a00002','off-b00001']);
});

test('O1: offline signed snapshot is branch-scoped and verifies cleanly',async()=>{
 const cashier=await sign('cashier'),gm=await sign('gm'),mkt=await sign('marketing');

 assert.equal((await call('pos/offline-snapshot?branchId=ozamiz-main',gm)).status,403);
 assert.equal((await call('pos/offline-snapshot?branchId=ozamiz-main',mkt)).status,403);
 assert.equal((await call('pos/offline-snapshot?branchId=sm-cdo',cashier)).status,403);

 const res=await call('pos/offline-snapshot?branchId=ozamiz-main',cashier);
 assert.equal(res.status,200);
 const snap=await res.json();
 assert.equal(snap.branchId,'ozamiz-main');
 assert.ok(snap.items.some(i=>i.id==='hot-americano'));
 assert.equal(verifyCatalogSnapshot(snap),true);
});

test('O2: offline replay of 10 Hot Americanos consumes stock once and ignores duplicate batch',async()=>{
 const cashier=await sign('cashier'),manager=await sign('manager');
 const today=manilaDate();
 const snap=await (await call('pos/offline-snapshot?branchId=ozamiz-main',cashier)).json();

 const beansBefore=(await (await call('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='espresso-beans').balance;
 const cupsBefore=(await (await call('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='paper-cup-12oz').balance;

 const events=Array.from({length:10},(_,i)=>({
  saleId:`off-10am-${String(i+1).padStart(2,'0')}`,
  localReceiptNo:`OFF-T-${String(i+1).padStart(3,'0')}`,
  clientCapturedAt:`${today}T01:0${i}:00.000Z`,
  businessDate:today,
  terminalId:'ozamiz-counter-1',
  orderType:'takeaway',
  lines:[{itemId:'hot-americano',qty:1}],
  clientTotalCentavos:12000,
  payment:{method:'cash',tenderedCentavos:12000}
 }));

 const sync1=await call('pos/offline-sync',cashier,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',snapshot:snap,events});
 assert.equal(sync1.status,200);
 const j1=await sync1.json();
 assert.equal(j1.syncedCount,10);
 assert.equal(j1.replayedCount,0);

 const beansAfter=(await (await call('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='espresso-beans').balance;
 const cupsAfter=(await (await call('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='paper-cup-12oz').balance;
 assert.equal(beansAfter,beansBefore-200);
 assert.equal(cupsAfter,cupsBefore-10);

 // Duplicate replay of exact same 10-event batch -> zero new deductions or journals
 const sync2=await call('pos/offline-sync',cashier,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',snapshot:snap,events});
 assert.equal(sync2.status,200);
 const j2=await sync2.json();
 assert.equal(j2.syncedCount,0);
 assert.equal(j2.replayedCount,10);

 const beansAfterReplay=(await (await call('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='espresso-beans').balance;
 assert.equal(beansAfterReplay,beansBefore-200);

 const daily=await (await call(`reports/daily?branchId=ozamiz-main&date=${today}`,manager)).json();
 assert.equal(daily.orders,10);
 assert.equal(daily.grossCentavos,120000);
});

test('O3: tampered snapshot blocked, out-of-order sorted, short-stock & price-variance flagged',async()=>{
 const cashier=await sign('cashier'),manager=await sign('manager');
 const today=manilaDate();
 const snap=await (await call('pos/offline-snapshot?branchId=ozamiz-main',cashier)).json();

 const tampered=structuredClone(snap);
 tampered.prices[0].priceCentavos=100;
 assert.equal((await call('pos/offline-sync',cashier,{
  branchId:'ozamiz-main',snapshot:tampered,
  events:[{saleId:'off-tamp-01',clientCapturedAt:`${today}T02:00:00.000Z`,businessDate:today,lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:12000}}]
 })).status,400);

 // Out-of-order: evB (later timestamp, price variance) submitted before evA (earlier timestamp, triggers short-stock)
 const evB={
  saleId:'off-ooo-later',localReceiptNo:'OFF-OOO-2',
  clientCapturedAt:`${today}T02:10:00.000Z`,businessDate:today,
  lines:[{itemId:'hot-americano',qty:1}],
  clientTotalCentavos:10000,
  payment:{method:'cash',tenderedCentavos:10000}
 };
 const evA={
  saleId:'off-ooo-first',localReceiptNo:'OFF-OOO-1',
  clientCapturedAt:`${today}T02:05:00.000Z`,businessDate:today,
  lines:[{itemId:'iced-americano',qty:100},{itemId:'iced-americano',qty:100},{itemId:'iced-americano',qty:100}],
  clientTotalCentavos:3900000,
  payment:{method:'cash',tenderedCentavos:3900000}
 };
 const sync=await call('pos/offline-sync',cashier,{branchId:'ozamiz-main',snapshot:snap,events:[evB,evA]});
 assert.equal(sync.status,200);
 const res=await sync.json();
 assert.equal(res.syncedCount,2);
 // Server sorted chronologically before executing
 assert.deepEqual(res.results.map(x=>x.saleId),['off-ooo-first','off-ooo-later']);

 const excs=await (await call('exceptions?branchId=ozamiz-main',manager)).json();
 assert.ok(excs.some(e=>e.saleId==='off-ooo-first'&&e.type==='short-stock'));
 assert.ok(excs.some(e=>e.saleId==='off-ooo-later'&&e.type==='offline-price-variance'&&e.serverTotalCentavos===12000));
});

test('O4: offline loyalty redemption prohibited; closed-day late offline sync writes controlled exception',async()=>{
 const cashier=await sign('cashier'),manager=await sign('manager');
 const today=manilaDate();
 const yesterdayDate=new Date(Date.parse(today+'T00:00:00.000Z')-86400000).toISOString().slice(0,10);

 // 1. Offline loyalty QR redemption rejected
 assert.equal((await call('pos/offline-sync',cashier,{
  branchId:'ozamiz-main',
  events:[{saleId:'off-loy-ban',clientCapturedAt:`${today}T03:00:00.000Z`,businessDate:today,qrToken:'QR-OFFLINE1',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:12000}}]
 })).status,400);

 // 2. Close yesterday -> late offline sale from yesterday posts onto open today with offline-closed-day exception
 assert.equal((await call('closings',manager,{branchId:'ozamiz-main',date:yesterdayDate,reason:'Close yesterday before late offline sync'})).status,201);
 const lateRes=await call('pos/offline-sync',cashier,{
  branchId:'ozamiz-main',
  events:[{saleId:'off-late-yday',localReceiptNo:'OFF-LATE-1',clientCapturedAt:`${yesterdayDate}T21:50:00.000Z`,businessDate:yesterdayDate,lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:12000}}]
 });
 assert.equal(lateRes.status,200);
 const lateJson=await lateRes.json();
 assert.equal(lateJson.syncedCount,1);
 assert.equal(lateJson.results[0].response.offlineLatePost,true);
 assert.equal(lateJson.results[0].response.businessDate,today);

 // 3. Close today -> new offline sale for today cannot post to locked day, so held-closed-day exception preserves receipt & replays cleanly
 assert.equal((await call('closings',manager,{branchId:'ozamiz-main',date:today,reason:'End-of-day cash close lock'})).status,201);
 const heldEvent={saleId:'off-held-close',localReceiptNo:'OFF-HELD-1',clientCapturedAt:`${today}T22:15:00.000Z`,businessDate:today,lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:12000}};
 const h1=await (await call('pos/offline-sync',cashier,{branchId:'ozamiz-main',events:[heldEvent]})).json();
 assert.equal(h1.heldCount,1);
 assert.equal(h1.results[0].status,'held-closed-day');

 // Replay same held event -> idempotent replay without error
 const h2=await (await call('pos/offline-sync',cashier,{branchId:'ozamiz-main',events:[heldEvent]})).json();
 assert.equal(h2.replayedCount,1);

 const excs=await (await call('exceptions?branchId=ozamiz-main',manager)).json();
 assert.ok(excs.some(e=>e.saleId==='off-late-yday'&&e.type==='offline-closed-day'));
 assert.ok(excs.some(e=>e.saleId==='off-held-close'&&e.type==='offline-closed-day-hold'));
});

test('O5: Firebase Auth/Firestore emulator parity for signed snapshot and idempotent offline sync',async()=>{
 const emuPort=32016,emuUrl='http://127.0.0.1:'+emuPort;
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
  const csh=await sign('cashier',emuUrl),adm=await sign('admin',emuUrl),adm2=await sign('admin2',emuUrl);
  const catNow=await (await call('catalog',adm,undefined,emuUrl)).json();
  const skuId='o5-emu-cookie',ingId='o5-emu-butter';
  if(!catNow.items.some(i=>i.id===ingId))await call('items',adm,{id:ingId,name:'O5 Butter',unit:'g',type:'ingredient'},emuUrl);
  if(!catNow.items.some(i=>i.id===skuId))await call('items',adm,{id:skuId,name:'O5 Cookie',unit:'pc',type:'finished'},emuUrl);
  if(!catNow.boms.some(b=>b.itemId===skuId&&b.status==='published')||!catNow.prices.some(p=>p.itemId===skuId&&p.status==='published')){
   const bRes=await call(`items/${skuId}/boms`,adm,{effectiveDate:manilaDate(),components:[{itemId:ingId,qty:20}],reason:'Isolated O5 emulator BOM'},emuUrl);assert.equal(bRes.status,201);const b=await bRes.json();
   const pRes=await call(`items/${skuId}/prices`,adm,{effectiveDate:manilaDate(),priceCentavos:12000,reason:'Isolated O5 emulator price'},emuUrl);assert.equal(pRes.status,201);const p=await pRes.json();
   const rbRes=await call(`catalog/boms/${encodeURIComponent(b.id)}/publish-requests`,adm,{reason:'Publish O5 BOM'},emuUrl);assert.equal(rbRes.status,201);const rb=await rbRes.json();
   const rpRes=await call(`catalog/prices/${encodeURIComponent(p.id)}/publish-requests`,adm,{reason:'Publish O5 price'},emuUrl);assert.equal(rpRes.status,201);const rp=await rpRes.json();
   assert.equal((await call(`approvals/${rb.id}/approve`,adm2,{},emuUrl)).status,200);
   assert.equal((await call(`approvals/${rp.id}/approve`,adm2,{},emuUrl)).status,200);
  }
  const snapRes=await call('pos/offline-snapshot?branchId=sm-cdo',adm,undefined,emuUrl);
  assert.equal(snapRes.status,200);
  const snap=await snapRes.json();
  assert.equal(verifyCatalogSnapshot(snap),true);

  const beansBefore=(await (await call('stock/balances?branchId=ozamiz-main',csh,undefined,emuUrl)).json()).rows.find(r=>r.itemId===ingId).balance;
  const cshSnap=await (await call('pos/offline-snapshot?branchId=ozamiz-main',csh,undefined,emuUrl)).json();
  const saleId=`off-emu-${Date.now()}`;
  const today=manilaDate();
  const ev={saleId,localReceiptNo:`OFF-EMU-${saleId.slice(-4)}`,clientCapturedAt:new Date().toISOString(),businessDate:today,lines:[{itemId:skuId,qty:1}],clientTotalCentavos:12000,payment:{method:'cash',tenderedCentavos:15000}};

  const r1=await call('pos/offline-sync',csh,{branchId:'ozamiz-main',snapshot:cshSnap,events:[ev]},emuUrl);
  assert.equal(r1.status,200);
  assert.equal((await r1.json()).syncedCount,1);

  const beansAfter=(await (await call('stock/balances?branchId=ozamiz-main',csh,undefined,emuUrl)).json()).rows.find(r=>r.itemId===ingId).balance;
  assert.equal(beansAfter,beansBefore-20);

  // Duplicate batch replay -> zero additional stock deduction
  const r2=await call('pos/offline-sync',csh,{branchId:'ozamiz-main',snapshot:cshSnap,events:[ev]},emuUrl);
  assert.equal(r2.status,200);
  assert.equal((await r2.json()).replayedCount,1);
  const beansFinal=(await (await call('stock/balances?branchId=ozamiz-main',csh,undefined,emuUrl)).json()).rows.find(r=>r.itemId===ingId).balance;
  assert.equal(beansFinal,beansBefore-20);
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
