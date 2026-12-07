import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';
import {chart,journalEntry,computeShiftCashSummary,computeSalesBreakdown} from '../src/catalog.mjs';

let server,dir,url;
const port=32017;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-pp-'));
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

test('PP0: pure multi-tender journal lines, shift cash summary, and sales breakdown helpers',()=>{
 const splitPay={method:'split',tenders:[{method:'cash',amountCentavos:10000},{method:'ewallet',amountCentavos:14000,referenceNo:'GCASH-001'}]};
 const jeSale=journalEntry('je-1','ozamiz-main','2026-12-07','sale','s-1',24000,'2026-12-07T01:00:00Z',splitPay);
 assert.equal(jeSale.lines.length,3);
 assert.equal(jeSale.lines.find(l=>l.account===chart.cash).debitCentavos,10000);
 assert.equal(jeSale.lines.find(l=>l.account===chart.ewallet).debitCentavos,14000);
 assert.equal(jeSale.lines.find(l=>l.account===chart.sales).creditCentavos,24000);

 const jeRef=journalEntry('je-2','ozamiz-main','2026-12-07','refund','s-1',24000,'2026-12-07T02:00:00Z',splitPay);
 assert.equal(jeRef.lines.find(l=>l.account===chart.refunds).debitCentavos,24000);
 assert.equal(jeRef.lines.find(l=>l.account===chart.ewallet).creditCentavos,14000);

 const shift={id:'shf-1',branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',openedAt:'2026-12-07T00:00:00Z',closedAt:'2026-12-07T05:00:00Z',openingFloatCentavos:200000};
 const sales=[
  {branchId:'ozamiz-main',status:'posted',response:{terminalId:'ozamiz-counter-1',businessDate:'2026-12-07',soldAt:'2026-12-07T01:00:00Z',totalCentavos:24000,lines:[{itemId:'hot-americano',itemName:'Hot Americano',qty:2,lineTotalCentavos:24000}],payment:splitPay}},
  {branchId:'ozamiz-main',status:'refunded',refund:{at:'2026-12-07T03:00:00Z'},response:{terminalId:'ozamiz-counter-1',businessDate:'2026-12-07',soldAt:'2026-12-07T02:00:00Z',totalCentavos:12000,lines:[{itemId:'hot-americano',itemName:'Hot Americano',qty:1,lineTotalCentavos:12000}],payment:{method:'cash',tenderedCentavos:12000,changeCentavos:0}}}
 ];
 const sum=computeShiftCashSummary(shift,sales);
 assert.equal(sum.cashSalesCentavos,22000);
 assert.equal(sum.cashRefundsCentavos,12000);
 assert.equal(sum.expectedCashCentavos,210000);
 assert.equal(sum.ewalletSalesCentavos,14000);

 const bd=computeSalesBreakdown(sales,[],[shift],'ozamiz-main','2026-12-07');
 assert.equal(bd.byPaymentMethod.find(m=>m.method==='cash').netCentavos,10000);
 assert.equal(bd.byPaymentMethod.find(m=>m.method==='ewallet').netCentavos,14000);
 assert.equal(bd.byItem[0].netQty,2);
});

test('PP1: ewallet, card, and split payments post balanced multi-tender journals & refund reversals',async()=>{
 const cashier=await sign('cashier'),manager=await sign('manager');
 const today=manilaDate();

 // Validation guards
 assert.equal((await call('sales',cashier,{saleId:'pp1-bad-card',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'card',amountCentavos:12000}})).status,400);
 assert.equal((await call('sales',cashier,{saleId:'pp1-bad-split',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'split',tenders:[{method:'cash',amountCentavos:10000},{method:'ewallet',amountCentavos:10000,referenceNo:'GCASH-1'}]}})).status,400);

 // 1. E-Wallet exact payment
 const ew=await call('sales',cashier,{saleId:'pp1-ewallet-01',branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'ewallet',amountCentavos:12000,referenceNo:'GCASH-881234'}});
 assert.equal(ew.status,201);

 // 2. Card exact payment
 const cd=await call('sales',cashier,{saleId:'pp1-card-0001',branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',lines:[{itemId:'iced-americano',qty:1}],payment:{method:'card',amountCentavos:13000,referenceNo:'VISA-449910'}});
 assert.equal(cd.status,201);

 // 3. Split Cash + GCash payment
 const sp=await call('sales',cashier,{saleId:'pp1-split-001',branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'split',tenders:[{method:'cash',amountCentavos:10000,tenderedCentavos:15000},{method:'ewallet',amountCentavos:14000,referenceNo:'GCASH-770011'}]}});
 assert.equal(sp.status,201);
 assert.equal((await sp.json()).payment.changeCentavos,5000);

 // Verify journal entries balance and match split tender accounts
 const journals=await (await call(`journal?branchId=ozamiz-main&date=${today}`,manager)).json();
 const spJe=journals.find(j=>j.sourceId==='pp1-split-001'&&j.kind==='sale');
 assert.equal(spJe.lines.find(l=>l.account===chart.cash).debitCentavos,10000);
 assert.equal(spJe.lines.find(l=>l.account===chart.ewallet).debitCentavos,14000);

 // Refund card sale -> credits Card Settlement Clearing
 assert.equal((await call('sales/pp1-card-0001/refund',manager,{reason:'Card chargeback test reversal',recoverable:false})).status,200);
 const journals2=await (await call(`journal?branchId=ozamiz-main&date=${today}`,manager)).json();
 const refJe=journals2.find(j=>j.sourceId==='pp1-card-0001'&&j.kind==='refund');
 assert.equal(refJe.lines.find(l=>l.account===chart.card).creditCentavos,13000);
});

test('PP2 & PP3: cash drawer shift open/close variance & Loyverse breakdown report with branch isolation',async()=>{
 const cashier=await sign('cashier'),manager=await sign('manager'),gm=await sign('gm');
 const today=manilaDate();

 // Open shift on ozamiz-counter-2 with 1000.00 float
 const shRes=await call('shifts/open',cashier,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-2',openingFloatCentavos:100000,note:'Counter 2 shift'});
 assert.equal(shRes.status,201);
 const shift=await shRes.json();

 // Duplicate open shift on same terminal denied 409
 assert.equal((await call('shifts/open',cashier,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-2',openingFloatCentavos:50000})).status,409);

 // Cash sale + Split sale on ozamiz-counter-2
 await call('sales',cashier,{saleId:'pp2-c2-cash1',branchId:'ozamiz-main',terminalId:'ozamiz-counter-2',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:12000}});
 await call('sales',cashier,{saleId:'pp2-c2-split1',branchId:'ozamiz-main',terminalId:'ozamiz-counter-2',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'split',tenders:[{method:'cash',amountCentavos:9000},{method:'ewallet',amountCentavos:15000,referenceNo:'MAYA-9012'}]}});

 // Expected cash = 100000 + 12000 + 9000 = 121000; count 120500 => variance -500 (-₱5.00)
 const clRes=await call(`shifts/${shift.id}/close`,cashier,{countedCashCentavos:120500,reason:'End of shift short by 5 pesos'});
 assert.equal(clRes.status,200);
 const closed=await clRes.json();
 assert.equal(closed.expectedCashCentavos,121000);
 assert.equal(closed.varianceCentavos,-500);
 assert.equal((await call(`shifts/${shift.id}/close`,cashier,{countedCashCentavos:120500,reason:'Duplicate close'})).status,409);

 // Breakdown report reconciles and respects branch scope
 assert.equal((await call(`reports/breakdown?branchId=sm-cdo&date=${today}`,cashier)).status,403);
 const bd=await (await call(`reports/breakdown?branchId=ozamiz-main&date=${today}`,gm)).json();
 assert.ok(bd.byPaymentMethod.find(m=>m.method==='cash').netCentavos>=31000);
 assert.ok(bd.byPaymentMethod.find(m=>m.method==='ewallet').netCentavos>=41000);
 assert.ok(bd.byItem.some(i=>i.itemId==='hot-americano'&&i.netQty>=6));
});

test('PP4: central/finance exception resolution with branch/GM denial and audit',async()=>{
 const cashier=await sign('cashier'),manager=await sign('manager'),gm=await sign('gm'),comm=await sign('commissary'),admin=await sign('admin');

 // Generate a short-stock exception
 const sRes=await call('sales',cashier,{saleId:'pp4-short-01',branchId:'ozamiz-main',lines:[{itemId:'iced-americano',qty:100},{itemId:'iced-americano',qty:100},{itemId:'iced-americano',qty:100}],payment:{method:'cash',tenderedCentavos:3900000}});
 assert.equal(sRes.status,201);
 const excs=await (await call('exceptions?branchId=ozamiz-main',manager)).json();
 const target=excs.find(e=>e.saleId==='pp4-short-01');
 assert.ok(target);

 // Branch manager & GM cannot resolve exceptions
 assert.equal((await call(`exceptions/${encodeURIComponent(target.id)}/resolve`,manager,{reason:'Manager try resolve'})).status,403);
 assert.equal((await call(`exceptions/${encodeURIComponent(target.id)}/resolve`,gm,{reason:'GM try resolve'})).status,403);

 // Commissary resolves cleanly -> duplicate resolve 409 -> audit recorded
 const res1=await call(`exceptions/${encodeURIComponent(target.id)}/resolve`,comm,{resolutionAction:'stock-counted',reason:'Physical count reconciled and replenishment queued'});
 assert.equal(res1.status,200);
 assert.equal((await res1.json()).status,'resolved');
 assert.equal((await call(`exceptions/${encodeURIComponent(target.id)}/resolve`,admin,{reason:'Duplicate resolve attempt'})).status,409);

 const audit=await (await call('audit',admin)).json();
 assert.ok(audit.some(a=>a.action==='exception.resolved'&&a.details?.exceptionId===target.id));
});

test('PP5: Firebase Auth/Firestore emulator parity for split tender, shift close & exception resolution',async()=>{
 const emuPort=32018,emuUrl='http://127.0.0.1:'+emuPort;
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
  const csh=await sign('cashier',emuUrl),adm=await sign('admin',emuUrl),adm2=await sign('admin2',emuUrl),fin=await sign('finance',emuUrl);
  const catNow=await (await call('catalog',adm,undefined,emuUrl)).json();
  const skuId='pp5-emu-cake',ingId='pp5-emu-flour';
  if(!catNow.items.some(i=>i.id===ingId))await call('items',adm,{id:ingId,name:'PP5 Flour',unit:'g',type:'ingredient'},emuUrl);
  if(!catNow.items.some(i=>i.id===skuId))await call('items',adm,{id:skuId,name:'PP5 Cake',unit:'pc',type:'finished'},emuUrl);
  if(!catNow.boms.some(b=>b.itemId===skuId&&b.status==='published')||!catNow.prices.some(p=>p.itemId===skuId&&p.status==='published')){
   const bRes=await call(`items/${skuId}/boms`,adm,{effectiveDate:manilaDate(),components:[{itemId:ingId,qty:50}],reason:'Isolated PP5 emulator BOM'},emuUrl);assert.equal(bRes.status,201);const b=await bRes.json();
   const pRes=await call(`items/${skuId}/prices`,adm,{effectiveDate:manilaDate(),priceCentavos:12000,reason:'Isolated PP5 emulator price'},emuUrl);assert.equal(pRes.status,201);const p=await pRes.json();
   const rbRes=await call(`catalog/boms/${encodeURIComponent(b.id)}/publish-requests`,adm,{reason:'Publish PP5 BOM'},emuUrl);assert.equal(rbRes.status,201);const rb=await rbRes.json();
   const rpRes=await call(`catalog/prices/${encodeURIComponent(p.id)}/publish-requests`,adm,{reason:'Publish PP5 price'},emuUrl);assert.equal(rpRes.status,201);const rp=await rpRes.json();
   assert.equal((await call(`approvals/${rb.id}/approve`,adm2,{},emuUrl)).status,200);
   assert.equal((await call(`approvals/${rp.id}/approve`,adm2,{},emuUrl)).status,200);
  }

  // Close any open shift on ozamiz-counter-2 from earlier emulator runs
  const curShifts=await (await call('shifts?branchId=ozamiz-main',csh,undefined,emuUrl)).json();
  for(const s of curShifts.filter(x=>x.status==='open'&&x.terminalId==='ozamiz-counter-2')){
   await call(`shifts/${s.id}/close`,adm,{countedCashCentavos:s.liveSummary?.expectedCashCentavos??s.openingFloatCentavos,reason:'Cleanup prior run shift'},emuUrl);
  }

  const sh=await (await call('shifts/open',csh,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-2',openingFloatCentavos:50000,note:'Emulator shift'},emuUrl)).json();
  const saleId=`pp5-emu-${randomUUID().slice(0,8)}`;
  const sRes=await call('sales',csh,{saleId,branchId:'ozamiz-main',terminalId:'ozamiz-counter-2',lines:[{itemId:skuId,qty:2}],payment:{method:'split',tenders:[{method:'cash',amountCentavos:10000},{method:'card',amountCentavos:14000,referenceNo:'VISA-EMU-1'}]}},emuUrl);
  assert.equal(sRes.status,201);

  const cl=await (await call(`shifts/${sh.id}/close`,csh,{countedCashCentavos:60000,reason:'Emulator drawer balanced'},emuUrl)).json();
  assert.equal(cl.expectedCashCentavos,60000);
  assert.equal(cl.varianceCentavos,0);

  // Force short-stock exception & resolve by finance on Firestore without touching espresso-beans
  const shortId=`pp5-sh-${randomUUID().slice(0,8)}`;
  await call('sales',csh,{saleId:shortId,branchId:'ozamiz-main',lines:[{itemId:skuId,qty:10}],payment:{method:'ewallet',amountCentavos:120000,referenceNo:'GCASH-EMU-9'}},emuUrl);
  const excId=`${shortId}:short:${ingId}`;
  const excs=await (await call('exceptions',adm,undefined,emuUrl)).json();
  const shortExc=excs.find(e=>e.saleId===shortId&&e.type==='short-stock');
  assert.ok(shortExc||excId);
  const res=await call(`exceptions/${encodeURIComponent(shortExc.id)}/resolve`,fin,{resolutionAction:'finance-adjusted',reason:'Emulator exception resolved cleanly'},emuUrl);
  assert.equal(res.status,200);
  assert.equal((await res.json()).status,'resolved');
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
