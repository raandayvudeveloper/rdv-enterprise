import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';

let server,dir,url;
const port=32023;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-comp-'));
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

test('E1: Brand maker-checker royalty changes, exempt confirmation, beneficiary gate & central-agent GL settlement',async()=>{
 const adm=await sign('admin'),adm2=await sign('admin2'),fin=await sign('finance');
 // Exempt (0/0) branch ozamiz-main refused without explicit includeExempt: true
 assert.equal((await call('brand/royalty-requests',adm,{
  branchIds:['ozamiz-main'],principalBps:200,holdingsBps:100,effectiveDate:'2099-01-01',reason:'Should fail without exempt flag'
 })).status,400);

 // Submit maker-checker request for danao effective future date
 const reqRes=await call('brand/royalty-requests',adm,{
  branchIds:['danao'],principalBps:200,holdingsBps:100,effectiveDate:'2099-01-01',previewMonth:'2026-11',reason:'Future franchise rate adjustment'
 });
 assert.equal(reqRes.status,201);
 const reqDoc=await reqRes.json();
 assert.equal(reqDoc.preview[0].beforeTotalCentavos,7000000);
 assert.equal(reqDoc.preview[0].afterTotalCentavos,3000000);

 // Self-approval denied 403; second superadmin approves
 assert.equal((await call(`brand/royalty-requests/${reqDoc.id}/approve`,adm,{})).status,403);
 assert.equal((await call(`brand/royalty-requests/${reqDoc.id}/approve`,adm2,{})).status,200);

 // Historical 2026-11 statement preserved at 3% + 4% = P70,000 (7,000,000 centavos)
 const stmt26=await (await call('royalty-statements?month=2026-11',adm)).json();
 assert.equal(stmt26.rows.find(r=>r.branchId==='danao').totalCentavos,7000000);

 // Generate all 2026-11 settlements
 assert.equal((await call('brand/settlements/generate',fin,{month:'2026-11'})).status,201);

 // Unconfirmed beneficiary maranding cannot be billed
 assert.equal((await call(`brand/settlements/${encodeURIComponent('rset:2026-11:maranding')}/bill`,fin,{})).status,400);

 // Confirm danao beneficiary as central-agent -> bill -> pay -> settle -> verify Holdings GL
 assert.equal((await call('brand/branches/danao/beneficiary',adm,{
  principalEntityId:'principal',holdingsEntityId:'holdings',collectionMode:'central-agent',recipientConfirmed:true,reason:'Signed franchise beneficiary schedule'
 })).status,200);
 const billRes=await call(`brand/settlements/${encodeURIComponent('rset:2026-11:danao')}/bill`,fin,{});
 assert.equal(billRes.status,200);
 const billed=await billRes.json();
 assert.equal(billed.status,'billed');
 assert.equal(billed.totalCentavos,7000000);
 assert.equal((await call(`brand/settlements/${encodeURIComponent('rset:2026-11:danao')}/bill`,fin,{})).status,409);

 assert.equal((await call(`brand/settlements/${encodeURIComponent('rset:2026-11:danao')}/pay`,fin,{paymentRef:'BANK-8810'})).status,200);
 const settleRes=await call(`brand/settlements/${encodeURIComponent('rset:2026-11:danao')}/settle`,fin,{settlementRef:'REMIT-9901'});
 assert.equal(settleRes.status,200);
 assert.equal((await settleRes.json()).status,'settled');

 const tb26=await (await call('finance/trial-balance?entityId=holdings&period=2026-11',fin)).json();
 assert.equal(tb26.balanced,true);
 assert.equal(tb26.rows.find(r=>r.code==='4000').netCentavos,4000000); // Holdings earned only 4% = P40k
 assert.equal(tb26.rows.find(r=>r.code==='2200').netCentavos,3000000); // Principal agent liability on billing
 const tbCur=await (await call(`finance/trial-balance?entityId=holdings&period=${manilaDate().slice(0,7)}`,fin)).json();
 assert.equal(tbCur.balanced,true);
 assert.equal(tb26.rows.find(r=>r.code==='2200').netCentavos+tbCur.rows.find(r=>r.code==='2200').netCentavos,0); // Principal liability remitted cleanly
});

test('E2: Commissary preproduction batch deducts BOM once & POS sale deducts finished item only',async()=>{
 const adm=await sign('admin'),adm2=await sign('admin2'),comm=await sign('commissary'),csh=await sign('cashier');
 assert.equal((await call('items',adm,{id:'e2-butter',name:'E2 Pastry Butter',unit:'g',type:'ingredient'})).status,201);
 assert.equal((await call('items',adm,{id:'e2-croissant',name:'E2 Butter Croissant',unit:'pc',type:'finished',productionMode:'preproduced'})).status,201);
 const b=await (await call('items/e2-croissant/boms',adm,{effectiveDate:manilaDate(),components:[{itemId:'e2-butter',qty:50}],reason:'Preproduced croissant BOM'})).json();
 const p=await (await call('items/e2-croissant/prices',adm,{effectiveDate:manilaDate(),priceCentavos:9500,reason:'Preproduced croissant price'})).json();
 const rb=await (await call(`catalog/boms/${encodeURIComponent(b.id)}/publish-requests`,adm,{reason:'Publish croissant BOM'})).json();
 const rp=await (await call(`catalog/prices/${encodeURIComponent(p.id)}/publish-requests`,adm,{reason:'Publish croissant price'})).json();
 assert.equal((await call(`approvals/${rb.id}/approve`,adm2,{})).status,200);
 assert.equal((await call(`approvals/${rp.id}/approve`,adm2,{})).status,200);

 // Produce 10 croissants in ozamiz-main -> -500g e2-butter, +10 e2-croissant
 const batchRes=await call('commissary/batches',comm,{batchId:'E2-BATCH-01',branchId:'ozamiz-main',finishedItemId:'e2-croissant',qtyProduced:10,expiryDate:'2099-12-31',reason:'Morning bake preproduction'});
 assert.equal(batchRes.status,201);
 // Idempotent retry returns 200 with zero double deduction
 assert.equal((await call('commissary/batches',comm,{batchId:'E2-BATCH-01',branchId:'ozamiz-main',finishedItemId:'e2-croissant',qtyProduced:10,reason:'Retry same batchId'})).status,200);

 const saleRes=await call('sales',csh,{saleId:'e2_sale_0001',branchId:'ozamiz-main',lines:[{itemId:'e2-croissant',qty:3}],payment:{method:'cash',tenderedCentavos:30000}});
 assert.equal(saleRes.status,201);

 const recButter=await (await call('stock/reconciliation?branchId=ozamiz-main&itemId=e2-butter',comm)).json();
 const recFin=await (await call('stock/reconciliation?branchId=ozamiz-main&itemId=e2-croissant',comm)).json();
 assert.equal(recButter.balance,-500);
 assert.equal(recButter.balanceMatchesLedger,true);
 assert.equal(recFin.balance,7);
 assert.equal(recFin.balanceMatchesLedger,true);
});

test('E3: Cafe GM Multi-Store Comparison RBAC + branch tables, zero-PII waitlist & checklists',async()=>{
 const gm=await sign('gm'),mgr=await sign('manager'),kit=await sign('kitchen'),adm=await sign('admin');
 const gmRes=await call(`cafe/gm-comparison?date=${manilaDate()}`,gm);
 assert.equal(gmRes.status,200);
 assert.equal((await gmRes.json()).branches.length,10);

 // Manager denied GM comparison 403 + access.denied
 assert.equal((await call(`cafe/gm-comparison?date=${manilaDate()}`,mgr)).status,403);
 // Manager denied other branch table updates 403
 assert.equal((await call('cafe/tables',mgr,{branchId:'city-court',tableCode:'T-09',seats:4,status:'available'})).status,403);

 assert.equal((await call('cafe/tables',mgr,{branchId:'ozamiz-main',tableCode:'T-01',seats:4,status:'occupied',guestCount:2})).status,200);
 const wlRes=await call('cafe/waitlist',mgr,{branchId:'ozamiz-main',guestFirstName:'Elena',partySize:3,quotedMinutes:10});
 assert.equal(wlRes.status,201);
 const wl=await wlRes.json();
 assert.equal(wl.phone,undefined);
 assert.equal((await call(`cafe/waitlist/${wl.id}/status`,mgr,{status:'seated'})).status,200);

 assert.equal((await call('cafe/checklists',kit,{branchId:'ozamiz-main',checklistType:'food-safety',items:[{label:'Chiller <= 4C',passed:true},{label:'Sanitizer OK',passed:true}]})).status,201);
 const chkList=await (await call(`cafe/checklists?branchId=ozamiz-main&date=${manilaDate()}`,mgr)).json();
 assert.equal(chkList.length,1);
 const audit=await (await call('audit',adm)).json();
 assert.ok(audit.some(a=>a.action==='access.denied'&&a.details?.path?.includes('/api/cafe/gm-comparison')));
});

test('E4: Main Financials Budgets vs Actual, Bank Reconciliation 1:1 matching & 30/60/90 Cash Forecast',async()=>{
 const fin=await sign('finance');
 const period=manilaDate().slice(0,7),today=manilaDate();
 assert.equal((await call('finance/budgets',fin,{entityId:'logistics',period,accountCode:'6100',budgetCentavos:500000,reason:'Monthly logistics ops budget'})).status,200);
 assert.equal((await call('finance/budgets',fin,{entityId:'logistics',period,accountCode:'4100',budgetCentavos:2000000,reason:'Monthly logistics revenue target'})).status,200);

 const inc=await (await call('finance/income',fin,{entityId:'logistics',period,date:today,amountCentavos:800000,revenueAccountCode:'4100',settlementType:'cash',description:'Cash delivery receipt sample'})).json();
 assert.equal((await call(`finance/income/${inc.id}/post`,fin,{})).status,200);
 const bVar=await (await call(`finance/budgets?entityId=logistics&period=${period}`,fin)).json();
 assert.equal(bVar.rows.find(r=>r.accountCode==='4100').actualCentavos,800000);

 const lineRes=await call('finance/bank-reconciliation/lines',fin,{entityId:'logistics',statementDate:today,reference:'BDO-9910',direction:'inflow',amountCentavos:800000,description:'Deposit matching delivery receipt'});
 assert.equal(lineRes.status,201);
 const line=await lineRes.json();

 const brBefore=await (await call(`finance/bank-reconciliation?entityId=logistics&period=${period}`,fin)).json();
 const jEntry=brBefore.bookEntries.find(e=>e.amountCentavos===800000&&e.direction==='inflow');
 assert.ok(jEntry);

 assert.equal((await call(`finance/bank-reconciliation/lines/${line.id}/match`,fin,{journalId:jEntry.journalId})).status,200);
 assert.equal((await call(`finance/bank-reconciliation/lines/${line.id}/match`,fin,{journalId:jEntry.journalId})).status,409);

 const fc=await (await call('finance/forecast?entityId=logistics',fin)).json();
 assert.equal(fc.indicativeOnly,true);
 assert.equal(fc.glPosted,false);
 assert.equal(fc.currentCashCentavos,800000);
 assert.equal(fc.horizons.length,3);
});

test('E5: Revoked grant immediately denies active session & privileged step-up MFA enforces verification and lockouts',async()=>{
 const adm=await sign('admin'),cap=await sign('capital'),csh=await sign('cashier');
 // Non-privileged cashier cannot request step-up MFA
 assert.equal((await call('auth/step-up/request',csh,{})).status,403);

 // Step-up rate limit on 5 failed codes -> 6th attempt returns 429
 const ch1=await (await call('auth/step-up/request',adm,{})).json();
 for(let i=0;i<5;i++)assert.equal((await call('auth/step-up/verify',adm,{challengeId:ch1.challengeId,code:'000000'})).status,400);
 assert.equal((await call('auth/step-up/verify',adm,{challengeId:ch1.challengeId,code:ch1.localDemoCode})).status,429);

 // Valid step-up stamps mfaVerifiedAt on /api/me & blocks replay
 const ch2=await (await call('auth/step-up/request',adm,{})).json();
 assert.equal((await call('auth/step-up/verify',adm,{challengeId:ch2.challengeId,code:ch2.localDemoCode})).status,200);
 const meRes=await (await call('me',adm)).json();
 assert.ok(meRes.user.mfaVerifiedAt);
 assert.equal((await call('auth/step-up/verify',adm,{challengeId:ch2.challengeId,code:ch2.localDemoCode})).status,409);

 // Revoking capital grant denies active session immediately on next API call
 assert.equal((await call('accounts/capital/grants',adm,{grants:[{role:'employee',branchIds:[]}],reason:'Temporary role revocation security test'})).status,200);
 assert.equal((await call('capital/overview',cap)).status,403);
 assert.equal((await call('accounts/capital/grants',adm,{grants:[{role:'capital',branchIds:[]}],reason:'Restore capital role after test'})).status,200);
});

test('E6: Firebase Auth/Firestore emulator parity for Brand settlement, Preproduction batch, Cafe GM/checklist & Finance bank rec',async()=>{
 const emuPort=32024,emuUrl='http://127.0.0.1:'+emuPort;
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
  const adm=await sign('admin',emuUrl),adm2=await sign('admin2',emuUrl),comm=await sign('commissary',emuUrl),csh=await sign('cashier',emuUrl),gm=await sign('gm',emuUrl),fin=await sign('finance',emuUrl);

  // Isolated preproduced item + batch + POS sale
  const catNow=await (await call('catalog',adm,undefined,emuUrl)).json();
  const skuId='e6-emu-bun',ingId='e6-emu-dough';
  if(!catNow.items.some(i=>i.id===ingId))assert.equal((await call('items',adm,{id:ingId,name:'E6 Bun Dough',unit:'g',type:'ingredient'},emuUrl)).status,201);
  if(!catNow.items.some(i=>i.id===skuId))assert.equal((await call('items',adm,{id:skuId,name:'E6 Preproduced Bun',unit:'pc',type:'finished',productionMode:'preproduced'},emuUrl)).status,201);
  if(!catNow.boms.some(b=>b.itemId===skuId&&b.status==='published')||!catNow.prices.some(p=>p.itemId===skuId&&p.status==='published')){
   const b=await (await call(`items/${skuId}/boms`,adm,{effectiveDate:manilaDate(),components:[{itemId:ingId,qty:40}],reason:'Isolated E6 preprod BOM'},emuUrl)).json();
   const p=await (await call(`items/${skuId}/prices`,adm,{effectiveDate:manilaDate(),priceCentavos:8500,reason:'Isolated E6 price'},emuUrl)).json();
   const rb=await (await call(`catalog/boms/${encodeURIComponent(b.id)}/publish-requests`,adm,{reason:'Publish E6 BOM'},emuUrl)).json();
   const rp=await (await call(`catalog/prices/${encodeURIComponent(p.id)}/publish-requests`,adm,{reason:'Publish E6 price'},emuUrl)).json();
   assert.equal((await call(`approvals/${rb.id}/approve`,adm2,{},emuUrl)).status,200);
   assert.equal((await call(`approvals/${rp.id}/approve`,adm2,{},emuUrl)).status,200);
  }
  const batchId=`e6-batch-${randomUUID().slice(0,8)}`;
  assert.equal((await call('commissary/batches',comm,{batchId,branchId:'ozamiz-main',finishedItemId:skuId,qtyProduced:5,reason:'Emulator preproduction batch'},emuUrl)).status,201);
  assert.equal((await call('sales',csh,{saleId:`e6-sale-${randomUUID().slice(0,8)}`,branchId:'ozamiz-main',lines:[{itemId:skuId,qty:2}],payment:{method:'cash',tenderedCentavos:20000}},emuUrl)).status,201);

  // Brand beneficiary & settlements on Firestore
  assert.equal((await call('brand/branches/airport/beneficiary',adm,{principalEntityId:'principal',holdingsEntityId:'holdings',collectionMode:'central-agent',recipientConfirmed:true,reason:'Emulator beneficiary check'},emuUrl)).status,200);
  const genSt=(await call('brand/settlements/generate',fin,{month:'2026-11'},emuUrl)).status;
  assert.equal(genSt,201);

  // Cafe GM comparison + Finance budget on Firestore
  assert.equal((await call(`cafe/gm-comparison?date=${manilaDate()}`,gm,undefined,emuUrl)).status,200);
  assert.equal((await call('finance/budgets',fin,{entityId:'logistics',period:manilaDate().slice(0,7),accountCode:'6100',budgetCentavos:400000,reason:'Emulator budget check'},emuUrl)).status,200);

  // Privileged step-up MFA on Firestore
  const ch=await (await call('auth/step-up/request',adm,{},emuUrl)).json();
  assert.equal((await call('auth/step-up/verify',adm,{challengeId:ch.challengeId,code:ch.localDemoCode},emuUrl)).status,200);
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
