import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {entities} from '../src/domain.mjs';
import {financeSeed,assertBalancedLines,computeTrialBalance,computeConsolidation} from '../src/finance.mjs';

test('pure finance helpers enforce integer centavo balance and controlled-only consolidation',()=>{
 const {accountsChart}=financeSeed();
 assert.throws(()=>assertBalancedLines([
  {accountCode:'6100',debitCentavos:10000,creditCentavos:0},
  {accountCode:'1000',debitCentavos:0,creditCentavos:9000}
 ],accountsChart),/unbalanced/);

 assert.throws(()=>assertBalancedLines([
  {accountCode:'6100',debitCentavos:100.5,creditCentavos:0},
  {accountCode:'1000',debitCentavos:0,creditCentavos:100.5}
 ],accountsChart),/non-negative integer/);

 const tb=computeTrialBalance([
  {lines:[{accountCode:'1000',debitCentavos:50000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:50000}]}
 ],accountsChart);
 assert.equal(tb.balanced,true);
 assert.equal(tb.totalDebitCentavos,50000);
 assert.equal(tb.totalCreditCentavos,50000);

 const consol=computeConsolidation(entities,[
  {entityId:'realestate',period:'2026-12',intercompany:true,counterpartyEntityId:'logistics',lines:[{accountCode:'1200',debitCentavos:2000000,creditCentavos:0},{accountCode:'4200',debitCentavos:0,creditCentavos:2000000}]},
  {entityId:'logistics',period:'2026-12',intercompany:true,counterpartyEntityId:'realestate',lines:[{accountCode:'6200',debitCentavos:2000000,creditCentavos:0},{accountCode:'2200',debitCentavos:0,creditCentavos:2000000}]},
  {entityId:'logistics',period:'2026-12',intercompany:false,lines:[{accountCode:'1000',debitCentavos:10000000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:10000000}]},
  {entityId:'principal',period:'2026-12',intercompany:false,lines:[{accountCode:'1000',debitCentavos:50000000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:50000000}]}
 ],accountsChart,'2026-12');

 assert.deepEqual(consol.controlledEntities.map(e=>e.id).sort(),['holdings','logistics','realestate']);
 assert.deepEqual(consol.excludedEntities.map(e=>e.id).sort(),['commissary','principal']);
 assert.equal(consol.standaloneSum.revenueCentavos,12000000);
 assert.equal(consol.eliminations.eliminatedCentavos,2000000);
 assert.equal(consol.consolidated.revenueCentavos,10000000);
 assert.equal(consol.consolidated.operatingExpensesCentavos,0);
 assert.equal(consol.consolidated.netIncomeCentavos,10000000);
});

let server,dir,url;
const port=32003;
const call=(path,cookie='',data)=>fetch(url+'/api/'+path,{
 method:data===undefined?'GET':'POST',
 headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},
 body:data===undefined?undefined:JSON.stringify(data)
});
const sign=async account=>{
 const r=await call('login','',{account,password:'RDV-demo-only'});
 assert.equal(r.status,200,`login ${account}`);
 return r.headers.get('set-cookie').split(';')[0];
};

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-fin-'));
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

test('F1: balanced GL, immutable audited reversal, duplicate reversal guard, and period lock',async()=>{
 const finance=await sign('finance');

 const bad=await call('finance/journals',finance,{
  entityId:'holdings',period:'2026-09',date:'2026-09-15',description:'Unbalanced entry test',
  lines:[{accountCode:'1000',debitCentavos:10000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:9500}]
 });
 assert.equal(bad.status,400);

 const jRes=await call('finance/journals',finance,{
  entityId:'holdings',period:'2026-09',date:'2026-09-15',description:'Holdings consulting fee collected',
  lines:[{accountCode:'1000',debitCentavos:250000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:250000}]
 });
 assert.equal(jRes.status,201);
 const j=await jRes.json();

 const tb1=await (await call('finance/trial-balance?entityId=holdings&period=2026-09',finance)).json();
 assert.equal(tb1.balanced,true);
 assert.equal(tb1.totalDebitCentavos,250000);

 const revRes=await call(`finance/journals/${j.id}/reverse`,finance,{period:'2026-09',reason:'Recorded under wrong period cutoff'});
 assert.equal(revRes.status,201);
 const rev=await revRes.json();
 assert.equal(rev.reversesId,j.id);

 // Duplicate reversal blocked
 assert.equal((await call(`finance/journals/${j.id}/reverse`,finance,{period:'2026-09',reason:'Second reversal attempt'})).status,409);

 const tb2=await (await call('finance/trial-balance?entityId=holdings&period=2026-09',finance)).json();
 assert.equal(tb2.balanced,true);
 assert.equal(tb2.rows.find(r=>r.code==='4100').netCentavos,0);

 // Lock period
 const cls=await call('finance/periods/holdings/2026-09/close',finance,{reason:'September books closed'});
 assert.equal(cls.status,200);
 assert.equal((await call('finance/periods/holdings/2026-09/close',finance,{reason:'Close again'})).status,409);

 // Closed period rejects new postings & expenses
 assert.equal((await call('finance/journals',finance,{
  entityId:'holdings',period:'2026-09',date:'2026-09-20',description:'Late entry in closed period',
  lines:[{accountCode:'1000',debitCentavos:1000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:1000}]
 })).status,409);
 assert.equal((await call('finance/expenses',finance,{
  entityId:'holdings',period:'2026-09',date:'2026-09-20',amountCentavos:5000,paymentSource:'cash',hasReceipt:true,receiptRef:'OR-1',description:'Late expense'
 })).status,409);
});

test('F2: manual expenses with/without receipt, maker-checker approval, and no duplicate posting',async()=>{
 const logistics=await sign('logistics'),finance=await sign('finance');

 // Missing reason when hasReceipt=false fails 400
 assert.equal((await call('finance/expenses',logistics,{
  entityId:'logistics',period:'2026-11',date:'2026-11-10',amountCentavos:35000,paymentSource:'petty-cash',
  hasReceipt:false,missingReceiptReason:'short',description:'Highway toll on Mindanao dispatch'
 })).status,400);

 // Valid no-receipt expense submitted by logistics
 const expRes=await call('finance/expenses',logistics,{
  entityId:'logistics',period:'2026-11',date:'2026-11-10',amountCentavos:35000,paymentSource:'petty-cash',
  hasReceipt:false,missingReceiptReason:'Emergency checkpoint toll without printed receipt',description:'Highway toll on Mindanao dispatch'
 });
 assert.equal(expRes.status,201);
 const exp=await expRes.json();
 assert.equal(exp.missingReceiptReview,true);
 assert.equal(exp.taxTreatment,'non-deductible-pending-review');

 // Cannot post before approval
 assert.equal((await call(`finance/expenses/${exp.id}/post`,finance,{})).status,409);

 // Maker-checker: finance cannot approve own expense
 const selfExp=await (await call('finance/expenses',finance,{
  entityId:'logistics',period:'2026-11',date:'2026-11-11',amountCentavos:12000,paymentSource:'cash',
  hasReceipt:true,receiptRef:'OR-8891',description:'Office courier postage'
 })).json();
 assert.equal((await call(`finance/expenses/${selfExp.id}/approve`,finance,{})).status,403);

 // Finance approves logistics expense, then posts once
 assert.equal((await call(`finance/expenses/${exp.id}/approve`,finance,{})).status,200);
 const postRes=await call(`finance/expenses/${exp.id}/post`,finance,{});
 assert.equal(postRes.status,200);
 assert.equal((await call(`finance/expenses/${exp.id}/post`,finance,{})).status,409);

 const st=await (await call('finance/statements?entityId=logistics&period=2026-11',finance)).json();
 assert.equal(st.operatingExpensesCentavos,35000);
 const cfg=await (await call('finance/config',finance)).json();
 assert.equal(cfg.pettyCashFunds.find(f=>f.entityId==='logistics').balanceCentavos,2500000-35000);
});

test('F3: cash advance release and liquidation recognize expense once without double counting',async()=>{
 const finance=await sign('finance');

 const a1=await (await call('finance/advances',finance,{
  entityId:'realestate',period:'2026-11',date:'2026-11-05',employeeName:'Site Inspector',
  purpose:'CDO site ocular travel advance',amountCentavos:500000
 })).json();
 assert.equal((await call(`finance/advances/${a1.id}/release`,finance,{})).status,200);

 // Release moves Petty Cash -> 1150 only; zero expense recognized yet
 let st=await (await call('finance/statements?entityId=realestate&period=2026-11',finance)).json();
 assert.equal(st.operatingExpensesCentavos,0);

 // Liquidate P3,800 actual expense with P1,200 unused cash return
 const liq1=await call(`finance/advances/${a1.id}/liquidate`,finance,{
  period:'2026-11',date:'2026-11-06',
  items:[{description:'Ferry & van fuel',amountCentavos:380000,hasReceipt:true,receiptRef:'OR-CDO-44'}]
 });
 assert.equal(liq1.status,200);
 const liq1Body=await liq1.json();
 assert.equal(liq1Body.cashReturnCentavos,120000);
 assert.equal(liq1Body.reimbursementDueCentavos,0);
 assert.equal((await call(`finance/advances/${a1.id}/liquidate`,finance,{period:'2026-11',items:[{description:'Dup',amountCentavos:100,hasReceipt:true,receiptRef:'OR-1'}]})).status,409);

 st=await (await call('finance/statements?entityId=realestate&period=2026-11',finance)).json();
 assert.equal(st.operatingExpensesCentavos,380000);
 const tb=await (await call('finance/trial-balance?entityId=realestate&period=2026-11',finance)).json();
 assert.equal(tb.balanced,true);
 assert.equal(tb.rows.find(r=>r.code==='1150').netCentavos,0);

 // Second advance: P2,000 released, P2,500 spent -> P500 AP reimbursement created & settled
 const a2=await (await call('finance/advances',finance,{
  entityId:'realestate',period:'2026-11',date:'2026-11-08',employeeName:'Permit Liaison',
  purpose:'Municipal permit filing fees',amountCentavos:200000
 })).json();
 await call(`finance/advances/${a2.id}/release`,finance,{});
 const liq2=await (await call(`finance/advances/${a2.id}/liquidate`,finance,{
  period:'2026-11',date:'2026-11-09',
  items:[{description:'Permit fee receipt',amountCentavos:250000,hasReceipt:true,receiptRef:'OR-MUN-9'}]
 })).json();
 assert.equal(liq2.reimbursementDueCentavos,50000);

 const apar=await (await call('finance/ap-ar?entityId=realestate&status=open',finance)).json();
 const reimb=apar.find(r=>r.sourceId===a2.id);
 assert.ok(reimb);
 assert.equal(reimb.amountCentavos,50000);
 assert.equal((await call(`finance/ap-ar/${reimb.id}/settle`,finance,{period:'2026-11',reason:'Paid employee balance via bank'})).status,200);
});

test('F4: controlled-entity consolidation eliminates reciprocal intercompany charges and excludes unconfirmed/franchise entities',async()=>{
 const finance=await sign('finance'),admin=await sign('admin');

 // Intercompany rent: Real Estate charges Logistics P20,000
 const icInc=await (await call('finance/income',finance,{
  entityId:'realestate',period:'2026-12',date:'2026-12-01',amountCentavos:2000000,
  settlementType:'ar',intercompany:true,counterpartyEntityId:'logistics',description:'Warehouse lease to Logistics'
 })).json();
 assert.equal((await call(`finance/income/${icInc.id}/post`,finance,{})).status,200);

 const icExp=await (await call('finance/expenses',finance,{
  entityId:'logistics',period:'2026-12',date:'2026-12-01',amountCentavos:2000000,
  paymentSource:'ap',intercompany:true,counterpartyEntityId:'realestate',hasReceipt:true,receiptRef:'IC-RENT-12',description:'Warehouse rent from Real Estate'
 })).json();
 assert.equal((await call(`finance/expenses/${icExp.id}/approve`,admin,{})).status,200);
 assert.equal((await call(`finance/expenses/${icExp.id}/post`,finance,{})).status,200);

 // External revenue on Logistics (P100,000) + excluded Principal (P500,000) & Commissary (P300,000)
 const extLog=await (await call('finance/income',finance,{
  entityId:'logistics',period:'2026-12',date:'2026-12-02',amountCentavos:10000000,
  settlementType:'cash',revenueAccountCode:'4100',description:'External freight billing'
 })).json();
 await call(`finance/income/${extLog.id}/post`,finance,{});

 const excPrin=await (await call('finance/income',finance,{
  entityId:'principal',period:'2026-12',date:'2026-12-02',amountCentavos:50000000,
  settlementType:'cash',revenueAccountCode:'4000',description:'Principal standalone royalty'
 })).json();
 await call(`finance/income/${excPrin.id}/post`,finance,{});

 const excComm=await (await call('finance/income',finance,{
  entityId:'commissary',period:'2026-12',date:'2026-12-02',amountCentavos:30000000,
  settlementType:'cash',revenueAccountCode:'4100',description:'Commissary wholesale receipts'
 })).json();
 await call(`finance/income/${excComm.id}/post`,finance,{});

 const consol=await (await call('finance/consolidation?period=2026-12',finance)).json();
 assert.deepEqual(consol.controlledEntities.map(e=>e.id).sort(),['holdings','logistics','realestate']);
 assert.deepEqual(consol.excludedEntities.map(e=>e.id).sort(),['commissary','principal']);
 assert.equal(consol.standaloneSum.revenueCentavos,12000000);
 assert.equal(consol.eliminations.eliminatedCentavos,2000000);
 assert.equal(consol.consolidated.revenueCentavos,10000000);
 assert.equal(consol.consolidated.operatingExpensesCentavos,0);
 assert.equal(consol.consolidated.netIncomeCentavos,10000000);
});

test('F5: strict RBAC boundaries, finance mode config, and idempotent matched billing posting',async()=>{
 const finance=await sign('finance'),admin=await sign('admin'),manager=await sign('manager'),gm=await sign('gm'),marketing=await sign('marketing'),logistics=await sign('logistics'),commissary=await sign('commissary');

 // Finance strictly denied Customer Intelligence and policy changes
 assert.equal((await call('modules/customer',finance)).status,403);
 assert.equal((await call('finance/policies/logistics',finance,{mode:'external',reason:'Try mode change'})).status,403);
 assert.equal((await call('finance/policies/principal',admin,{mode:'external',reason:'Confirmed external accountant'})).status,200);

 // Manager, GM, Marketing denied Finance endpoints
 for(const actor of [manager,gm,marketing]){
  assert.equal((await call('finance/config',actor)).status,403);
  assert.equal((await call('finance/consolidation?period=2026-12',actor)).status,403);
  assert.equal((await call('finance/journals',actor,{entityId:'holdings',period:'2026-12',lines:[{accountCode:'1000',debitCentavos:100,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:100}],description:'Forbidden journal'})).status,403);
 }

 // Logistics scoped to logistics expenses only and cannot approve/post/close
 assert.equal((await call('finance/expenses',logistics,{entityId:'commissary',period:'2027-01',amountCentavos:1000,paymentSource:'cash',hasReceipt:true,receiptRef:'OR-1',description:'Cross-entity attempt'})).status,403);
 assert.equal((await call('finance/periods/logistics/2027-01/close',logistics,{reason:'Logistics cannot lock GL'})).status,403);

 // End-to-end Release 0.5 matched billing document -> AP/AR & GL posting
 const so=await (await call('supply-orders',commissary,{
  branchId:'ozamiz-main',etaLabel:'Today',billingMode:'invoice',
  lines:[{itemId:'espresso-beans',qty:1000}],reason:'Billing integration test'
 })).json();
 const dsp=await (await call('dispatches',logistics,{
  supplyOrderId:so.id,vehicleId:'trk-02',driverName:'Driver 02',etaWindow:'Today 3pm',reason:'Billing dispatch'
 })).json();
 await call(`dispatches/${dsp.id}/status`,logistics,{status:'loaded'});
 await call(`dispatches/${dsp.id}/status`,logistics,{status:'in-transit'});
 await call(`dispatches/${dsp.id}/status`,logistics,{status:'arrived'});
 await call(`dispatches/${dsp.id}/pod`,logistics,{receiverName:'Branch Mgr',evidenceNote:'Signed POD',lines:[{itemId:'espresso-beans',deliveredQty:1000}]});
 const conf=await (await call(`dispatches/${dsp.id}/confirm-receipt`,manager,{lines:[{itemId:'espresso-beans',receivedQty:1000}]})).json();
 const billId=conf.billingDocument.id;

 const bPost=await call(`finance/ap-ar/from-billing/${billId}`,finance,{period:'2027-01'});
 assert.equal(bPost.status,200);
 // Duplicate billing post blocked 409
 assert.equal((await call(`finance/ap-ar/from-billing/${billId}`,finance,{period:'2027-01'})).status,409);

 const logAr=(await (await call('finance/ap-ar?entityId=logistics&status=open',finance)).json()).find(r=>r.sourceId===billId);
 assert.ok(logAr);
 assert.equal((await call(`finance/ap-ar/${logAr.id}/settle`,finance,{period:'2027-01',reason:'Collected delivery fee'})).status,200);
});

test('F6: Firebase emulator parity for GL, liquidation without double expense, consolidation & period lock',async()=>{
 const emuPort=32004,emuUrl='http://127.0.0.1:'+emuPort;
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
  const eCall=(path,cookie='',data)=>fetch(emuUrl+'/api/'+path,{
   method:data===undefined?'GET':'POST',
   headers:{cookie,...(data===undefined?{}:{origin:emuUrl,'content-type':'application/json'})},
   body:data===undefined?undefined:JSON.stringify(data)
  });
  const finLogin=await eCall('login','',{account:'finance',password:'RDV-demo-only'});
  assert.equal(finLogin.status,200);
  const finCookie=finLogin.headers.get('set-cookie').split(';')[0];

  const uniqueYear=2100+Math.floor(Math.random()*7800);
  const uniqueMonth=String(1+Math.floor(Math.random()*12)).padStart(2,'0');
  const emuPeriod=`${uniqueYear}-${uniqueMonth}`;

  const jRes=await eCall('finance/journals',finCookie,{
   entityId:'holdings',period:emuPeriod,date:`${emuPeriod}-05`,description:'Emulator royalty recognition',
   lines:[{accountCode:'1000',debitCentavos:40000,creditCentavos:0},{accountCode:'4000',debitCentavos:0,creditCentavos:40000}]
  });
  assert.equal(jRes.status,201);
  const j=await jRes.json();
  assert.equal((await eCall(`finance/journals/${j.id}/reverse`,finCookie,{period:emuPeriod,reason:'Emulator reversal check'})).status,201);

  const cfgBefore=await (await eCall('finance/config',finCookie)).json();
  const reBefore=cfgBefore.pettyCashFunds.find(f=>f.entityId==='realestate').balanceCentavos;
  const adv=await (await eCall('finance/advances',finCookie,{
   entityId:'realestate',period:emuPeriod,date:`${emuPeriod}-06`,employeeName:'Emu Staff',purpose:'Emulator advance test',amountCentavos:10000
  })).json();
  assert.equal((await eCall(`finance/advances/${adv.id}/release`,finCookie,{})).status,200);
  assert.equal((await eCall(`finance/advances/${adv.id}/liquidate`,finCookie,{period:emuPeriod,date:`${emuPeriod}-07`,items:[{description:'Taxi',amountCentavos:7000,hasReceipt:true,receiptRef:'OR-EMU-1'}]})).status,200);

  const cfgAfter=await (await eCall('finance/config',finCookie)).json();
  assert.equal(cfgAfter.pettyCashFunds.find(f=>f.entityId==='realestate').balanceCentavos,reBefore-7000);

  const emuSt=await (await eCall(`finance/statements?entityId=realestate&period=${emuPeriod}`,finCookie)).json();
  assert.equal(emuSt.operatingExpensesCentavos,7000);
  assert.equal(emuSt.trialBalanceBalanced,true);

  const emuConsol=await (await eCall(`finance/consolidation?period=${emuPeriod}`,finCookie)).json();
  assert.deepEqual(emuConsol.controlledEntities.map(e=>e.id).sort(),['holdings','logistics','realestate']);

  assert.equal((await eCall(`finance/periods/holdings/${emuPeriod}/close`,finCookie,{reason:'Emulator period close'})).status,200);
  assert.equal((await eCall('finance/journals',finCookie,{
   entityId:'holdings',period:emuPeriod,date:`${emuPeriod}-09`,description:'Blocked closed period entry',
   lines:[{accountCode:'1000',debitCentavos:100,creditCentavos:0},{accountCode:'4000',debitCentavos:0,creditCentavos:100}]
  })).status,409);
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
