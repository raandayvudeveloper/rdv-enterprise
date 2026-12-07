import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {computeClaimRetention} from '../src/realestate.mjs';

test('pure Real Estate retention helper computes exact whole centavos',()=>{
 const r=computeClaimRetention(45000000,1000); // P450,000 at 10%
 assert.equal(r.retentionCentavos,4500000);
 assert.equal(r.netPayableCentavos,40500000);
});

let server,dir,url;
const port=32007;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-re-hld-'));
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

test('RH1: strict role isolation across Real Estate, Holdings, branch, and Customer Intelligence',async()=>{
 const re=await sign('realestate'),admin=await sign('admin'),manager=await sign('manager'),gm=await sign('gm'),logistics=await sign('logistics'),marketing=await sign('marketing'),finance=await sign('finance');

 // Non-RE/Finance roles denied Real Estate
 for(const actor of [manager,gm,logistics,marketing]){
  assert.equal((await call('realestate/overview',actor)).status,403);
  assert.equal((await call('holdings/overview',actor)).status,403);
 }
 // Real Estate & Finance cannot access Holdings governance or Customer Intelligence
 assert.equal((await call('holdings/overview',re)).status,403);
 assert.equal((await call('holdings/overview',finance)).status,403);
 assert.equal((await call('modules/customer',re)).status,403);
 assert.equal((await call('holdings/overview',admin)).status,200);
});

test('RH2: construction CAPEX (1500) is separated from maintenance OPEX (6100) and retention applies',async()=>{
 const re=await sign('realestate'),finance=await sign('finance');

 // Submit contractor progress claim P450,000 with 10% retention
 const clmRes=await call('realestate/claims',re,{
  projectId:'prj-001',contractorName:'Mindanao Builders Corp',period:'2026-11',date:'2026-11-15',
  grossCertifiedCentavos:45000000,retentionBps:1000,evidenceRef:'CERT-002',description:'Structural milestone 70% billing'
 });
 assert.equal(clmRes.status,201);
 const clm=await clmRes.json();
 assert.equal(clm.retentionCentavos,4500000);
 assert.equal(clm.netPayableCentavos,40500000);

 assert.equal((await call(`realestate/claims/${clm.id}/approve`,finance,{})).status,200);
 assert.equal((await call(`realestate/claims/${clm.id}/post-capex`,finance,{})).status,200);
 // Duplicate CAPEX posting refused 409
 assert.equal((await call(`realestate/claims/${clm.id}/post-capex`,finance,{})).status,409);

 // Verify 1500 Property & Fleet debited, ZERO 6100 OPEX on Real Estate
 let st=await (await call('finance/statements?entityId=realestate&period=2026-11',finance)).json();
 assert.equal(st.operatingExpensesCentavos,0);
 const tb=await (await call('finance/trial-balance?entityId=realestate&period=2026-11',finance)).json();
 assert.equal(tb.rows.find(r=>r.code==='1500').netCentavos,45000000);

 // Maintenance work order routes OPEX P10,000 -> shared financeExpenses (6100)
 const wo=await (await call('realestate/maintenance',re,{propertyId:'re-001',task:'Roof waterproofing',assignee:'EMP-004',costCentavos:1000000})).json();
 const doneRes=await call(`realestate/maintenance/${wo.id}/complete`,re,{period:'2026-11',date:'2026-11-20',costCentavos:1000000,hasReceipt:true,receiptRef:'OR-ROOF-9'});
 assert.equal(doneRes.status,200);
 const {expenseId}=await doneRes.json();
 assert.equal((await call(`finance/expenses/${expenseId}/approve`,finance,{})).status,200);
 assert.equal((await call(`finance/expenses/${expenseId}/post`,finance,{})).status,200);
 st=await (await call('finance/statements?entityId=realestate&period=2026-11',finance)).json();
 assert.equal(st.operatingExpensesCentavos,1000000);
});

test('RH3: intercompany vs external rent billing, collection without double revenue, deposit exclusion, and consolidation elimination',async()=>{
 const re=await sign('realestate'),finance=await sign('finance');

 // Bill ls-001 (intercompany to logistics P85,000, security deposit P170,000 excluded) & ls-002 (external P60,000) in clean 2026-12
 const inv1=await (await call('realestate/rent-invoices',re,{leaseId:'ls-001',period:'2026-12',date:'2026-12-01'})).json();
 assert.equal(inv1.baseRentCentavos,8500000);
 assert.equal(inv1.securityDepositExcluded,true);
 // Duplicate lease+period rent billing blocked 409
 assert.equal((await call('realestate/rent-invoices',re,{leaseId:'ls-001',period:'2026-12'})).status,409);

 const inv2=await (await call('realestate/rent-invoices',re,{leaseId:'ls-002',period:'2026-12',date:'2026-12-01'})).json();
 // Mirror intercompany expense 6200 on logistics for reciprocal elimination
 assert.equal((await call(`realestate/rent-invoices/${inv1.id}/post-counterparty`,finance,{})).status,200);

 // Collect external rent INV-002 -> Cash debit / AR credit, NO duplicate rental revenue
 assert.equal((await call(`realestate/rent-invoices/${inv2.id}/collect`,finance,{period:'2026-12',date:'2026-12-05',reason:'External tenant bank deposit'})).status,200);
 assert.equal((await call(`realestate/rent-invoices/${inv2.id}/collect`,finance,{period:'2026-12',reason:'Duplicate collection'})).status,409);

 const st=await (await call('finance/statements?entityId=realestate&period=2026-12',finance)).json();
 // Revenue is P85,000 + P60,000 = P145,000 (not P205k with collection and not P435k with deposits)
 assert.equal(st.revenueCentavos,14500000);

 const consol=await (await call('finance/consolidation?period=2026-12',finance)).json();
 assert.equal(consol.eliminations.eliminatedCentavos,8500000);
 // Consolidated external revenue is P60,000 (P145k - P85k IC rent eliminated)
 assert.equal(consol.consolidated.revenueCentavos,6000000);
 assert.equal(consol.consolidated.operatingExpensesCentavos,0);
 assert.equal(consol.consolidated.netIncomeCentavos,6000000);
});

test('RH4: Holdings branch mapping approval, shareholder cap, capital allocation, dividend elimination, and non-GL valuation',async()=>{
 const admin=await sign('admin'),admin2=await sign('admin2'),finance=await sign('finance');

 // Branch operator mapping requires 2-person approval and does NOT mutate royalties
 const bReq=await (await call('holdings/branch-operators/ozamiz-main/request',admin,{
  operatorLabel:'RDV Cafe Corp.',operatorEntityId:'principal',holdingsStakeBps:0,controlStatus:'independent-franchise',reason:'Confirmed legal operator mapping'
 })).json();
 assert.equal((await call(`holdings/branch-operators/requests/${bReq.id}/decide`,admin,{decision:'approve'})).status,403);
 assert.equal((await call(`holdings/branch-operators/requests/${bReq.id}/decide`,admin2,{decision:'approve'})).status,200);

 // Shareholder ownership total cannot exceed 10000 bps
 assert.equal((await call('holdings/shareholders',admin,{name:'Founder A',shareClass:'Common A',shares:6000,ownershipBps:6000,reason:'Verified stock book'})).status,201);
 assert.equal((await call('holdings/shareholders',admin,{name:'Partner B',shareClass:'Common A',shares:5000,ownershipBps:5000,reason:'Over-allocation attempt'})).status,409);

 // Capital allocation (equity P300,000 to realestate): 2-person approval -> Finance disburse -> NOT OPEX
 const cReq=await (await call('holdings/capital-requests',admin,{
  recipientEntityId:'realestate',instrument:'equity',amountCentavos:30000000,purpose:'Additional development tranche',period:'2027-02',reason:'Board approved capital call'
 })).json();
 assert.equal((await call(`holdings/capital-requests/${cReq.id}/approve`,admin,{})).status,403);
 assert.equal((await call(`holdings/capital-requests/${cReq.id}/approve`,admin2,{})).status,200);
 assert.equal((await call(`holdings/capital-requests/${cReq.id}/disburse`,finance,{period:'2027-02'})).status,200);
 assert.equal((await call(`holdings/capital-requests/${cReq.id}/disburse`,finance,{period:'2027-02'})).status,409);

 const hStCap=await (await call('finance/statements?entityId=holdings&period=2027-02',finance)).json();
 assert.equal(hStCap.operatingExpensesCentavos,0);

 // Unconfirmed entity dividend refused 409; confirmed 100% Logistics dividend declared & collected without double income + eliminated on consolidation
 assert.equal((await call('holdings/dividends',admin,{declaringEntityId:'principal',grossDividendCentavos:5000000,boardResolutionRef:'BR-BAD',period:'2027-03',reason:'Unconfirmed entity'})).status,409);
 const div=await (await call('holdings/dividends',admin,{declaringEntityId:'logistics',grossDividendCentavos:10000000,boardResolutionRef:'BR-LOG-2027-03',period:'2027-03',date:'2027-03-10',reason:'Confirmed 100% subsidiary dividend'})).json();
 assert.equal(div.entitledCentavos,10000000);
 assert.equal((await call(`holdings/dividends/${div.id}/receive`,finance,{period:'2027-03',date:'2027-03-15',reason:'Bank credit confirmed'})).status,200);
 assert.equal((await call(`holdings/dividends/${div.id}/receive`,finance,{period:'2027-03',reason:'Duplicate receipt'})).status,409);

 const hStDiv=await (await call('finance/statements?entityId=holdings&period=2027-03',finance)).json();
 assert.equal(hStDiv.revenueCentavos,10000000); // Single income recognition, not P200k
 const consol=await (await call('finance/consolidation?period=2027-03',finance)).json();
 assert.equal(consol.eliminations.internalDividendEliminatedCentavos,10000000);
 assert.equal(consol.consolidated.revenueCentavos,0);

 // Valuation updates carry zero GL impact
 const valRes=await call('holdings/valuations',admin,{entityId:'logistics',investedCostCentavos:60000000,indicativeValueCentavos:95000000,method:'Updated appraisal',reason:'Quarterly estimate only'});
 assert.equal(valRes.status,200);
 assert.equal((await valRes.json()).glImpact,'none');
});

test('RH5: Firebase emulator parity for Real Estate CAPEX/rent & Holdings dividends/eliminations',async()=>{
 const emuPort=32008,emuUrl='http://127.0.0.1:'+emuPort;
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
  const eSign=async a=>(await eCall('login','',{account:a,password:'RDV-demo-only'})).headers.get('set-cookie').split(';')[0];
  const re=await eSign('realestate'),fin=await eSign('finance'),admin=await eSign('admin');

  const uniqueYear=2100+((Date.now()+Math.floor(Math.random()*500))%790);
  const emuPeriod=`${uniqueYear}-05`;

  // CAPEX claim on emulator
  const clm=await (await eCall('realestate/claims',re,{
   projectId:'prj-001',contractorName:'Emu Builder',period:emuPeriod,date:`${emuPeriod}-10`,
   grossCertifiedCentavos:10000000,retentionBps:1000,evidenceRef:'EMU-CERT-1',description:'Emulator CAPEX certification'
  })).json();
  assert.equal((await eCall(`realestate/claims/${clm.id}/approve`,fin,{})).status,200);
  assert.equal((await eCall(`realestate/claims/${clm.id}/post-capex`,fin,{})).status,200);

  // IC Rent + Dividend elimination check on emulator
  const inv=await (await eCall('realestate/rent-invoices',re,{leaseId:'ls-001',period:emuPeriod,date:`${emuPeriod}-01`})).json();
  assert.equal((await eCall(`realestate/rent-invoices/${inv.id}/post-counterparty`,fin,{})).status,200);
  const div=await (await eCall('holdings/dividends',admin,{declaringEntityId:'logistics',grossDividendCentavos:5000000,boardResolutionRef:'BR-EMU',period:emuPeriod,date:`${emuPeriod}-15`,reason:'Emulator dividend check'})).json();
  assert.equal((await eCall(`holdings/dividends/${div.id}/receive`,fin,{period:emuPeriod,date:`${emuPeriod}-20`,reason:'Emulator settlement'})).status,200);

  const consol=await (await eCall(`finance/consolidation?period=${emuPeriod}`,fin)).json();
  assert.equal(consol.eliminations.eliminatedCentavos,8500000);
  assert.equal(consol.eliminations.internalDividendEliminatedCentavos,5000000);
  assert.equal(consol.consolidated.revenueCentavos,0);
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
