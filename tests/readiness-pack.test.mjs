import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';

let server,dir,url;
const port=32029;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-uat-'));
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

test('UAT1: POS discounts (promo-pct, senior-pwd-preview, fixed) post balanced 3-line GL/journal entries, reverse cleanly on refund & report byCashier/byDiscount',async()=>{
 const csh=await sign('cashier'),mgr=await sign('manager');
 const today=manilaDate();

 // Excessive (>50%) discount denied 400
 assert.equal((await call('sales',csh,{saleId:`bad_${randomUUID().slice(0,8)}`,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:12000},discount:{type:'promo-pct',bps:6000,reason:'Too high discount test'}})).status,400);

 // 1) Direct sale with 10% promo discount on 2x Hot Americano (subtotal 24000, disc 2400, net 21600)
 const sale1=`uat1_${randomUUID().slice(0,8)}`;
 const r1=await call('sales',csh,{saleId:sale1,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'ewallet',amountCentavos:21600,referenceNo:'GCASH-UAT1'},discount:{type:'promo-pct',bps:1000,referenceCode:'PROMO10',reason:'Promo 10% weekend special'}});
 assert.equal(r1.status,201);
 const d1=await r1.json();
 assert.equal(d1.subtotalCentavos,24000);
 assert.equal(d1.discountCentavos,2400);
 assert.equal(d1.totalCentavos,21600);
 assert.equal(d1.discount.taxTreatment,'standard-discount-preview');

 // 2) Held ticket paid with Senior/PWD 20% Preview (1x Iced Americano 13000 -> disc 2600, net 10400)
 const ordRes=await call('orders',csh,{branchId:'ozamiz-main',orderType:'dine-in',note:'Table 4',lines:[{itemId:'iced-americano',qty:1}]});
 assert.equal(ordRes.status,201);
 const ord=await ordRes.json();
 const payRes=await call(`orders/${ord.id}/pay`,csh,{payment:{method:'cash',tenderedCentavos:11000},discount:{type:'senior-pwd-preview',bps:2000,referenceCode:'SC-8821',reason:'Senior preview discount check'}});
 assert.equal(payRes.status,201);
 const d2=await payRes.json();
 assert.equal(d2.subtotalCentavos,13000);
 assert.equal(d2.discountCentavos,2600);
 assert.equal(d2.totalCentavos,10400);
 assert.equal(d2.discount.taxTreatment,'not-configured-preview-only');

 // Check balanced 3-line journal for sale1
 const journal=await (await call(`journal?branchId=ozamiz-main&date=${today}`,mgr)).json();
 const j1=journal.find(e=>e.sourceId===sale1&&e.kind==='sale');
 assert.ok(j1);
 assert.equal(j1.lines.length,3);
 assert.equal(j1.lines.reduce((t,l)=>t+l.debitCentavos,0),24000);
 assert.equal(j1.lines.reduce((t,l)=>t+l.creditCentavos,0),24000);
 assert.ok(j1.lines.some(l=>l.account==='4150 Discounts and allowances'&&l.debitCentavos===2400));

 // Check byCashier & byDiscount breakdown
 const bd=await (await call(`reports/breakdown?branchId=ozamiz-main&date=${today}`,mgr)).json();
 const cshRow=bd.byCashier.find(c=>c.cashierId==='cashier');
 assert.ok(cshRow&&cshRow.orders>=2&&cshRow.discountsCentavos===5000);
 assert.ok(bd.byDiscount.some(d=>d.type==='promo-pct'&&d.discountCentavos===2400));
 assert.ok(bd.byDiscount.some(d=>d.type==='senior-pwd-preview'&&d.discountCentavos===2600));

 // Refund sale1 -> balanced 3-line reversal journal restoring discount credit & clearing ewallet debit
 assert.equal((await call(`sales/${sale1}/refund`,mgr,{recoverable:false,reason:'Customer changed mind refund'})).status,200);
 const journalAfter=await (await call(`journal?branchId=ozamiz-main&date=${today}`,mgr)).json();
 const j1Ref=journalAfter.find(e=>e.sourceId===sale1&&e.kind==='refund');
 assert.ok(j1Ref);
 assert.equal(j1Ref.lines.reduce((t,l)=>t+l.debitCentavos,0),24000);
 assert.equal(j1Ref.lines.reduce((t,l)=>t+l.creditCentavos,0),24000);
 assert.ok(j1Ref.lines.some(l=>l.account==='4150 Discounts and allowances'&&l.creditCentavos===2400));
});

test('UAT2: Operations Readiness snapshot checks integrity parity & enforces 2-person maker-checker across all 6 pre-go-live gates',async()=>{
 const adm=await sign('admin'),adm2=await sign('admin2'),mgr=await sign('manager'),fin=await sign('finance');

 assert.equal((await call('ops/readiness',mgr)).status,403);
 assert.equal((await call('ops/signoffs/bir-tax/submit',fin,{documentRef:'BIR-001',signerName:'CFO',reason:'Attempt unauthorized submit'})).status,403);
 assert.equal((await call('ops/signoffs/no-such-gate/submit',adm,{documentRef:'REF-001',signerName:'Admin',reason:'Invalid gate test'})).status,404);

 const r0=await (await call('ops/readiness',adm)).json();
 assert.equal(r0.allAutomatedPassed,true);
 assert.equal(r0.automatedChecks.glBalanced.passed,true);
 assert.equal(r0.automatedChecks.stockLedgerBalanced.passed,true);
 assert.equal(r0.automatedChecks.zeroDeadLetters.passed,true);
 assert.equal(r0.automatedChecks.complianceAudited.passed,true);
 assert.equal(r0.signedCount,0);
 assert.equal(r0.totalGates,6);
 assert.equal(r0.goLiveEligible,false);

 // Submit gate 1 as admin -> self-verify by admin blocked 403 -> verify by admin2 succeeds -> duplicate resubmit 409
 assert.equal((await call('ops/signoffs/corporate-entities/submit',adm,{documentRef:'SEC-BOARD-2026',signerName:'Corp Sec',reason:'Filed corporate entity matrix'})).status,200);
 assert.equal((await call('ops/signoffs/corporate-entities/verify',adm,{reason:'Self verification attempt'})).status,403);
 const ver1=await call('ops/signoffs/corporate-entities/verify',adm2,{reason:'Confirmed corporate documents and equity schedules'});
 assert.equal(ver1.status,200);
 assert.equal((await ver1.json()).status,'signed');
 assert.equal((await call('ops/signoffs/corporate-entities/submit',adm,{documentRef:'DUP-001',signerName:'Admin',reason:'Should block re-submit after sign'})).status,409);

 // Complete remaining 5 gates -> goLiveEligible transitions to true
 for(const g of ['bir-tax','statutory-payroll','firebase-prod-security','migration-integrations','dpa-privacy']){
  assert.equal((await call(`ops/signoffs/${g}/submit`,adm,{documentRef:`DOC-${g.toUpperCase()}`,signerName:'Department Lead',reason:`Submitted ${g} compliance dossier`})).status,200);
  assert.equal((await call(`ops/signoffs/${g}/verify`,adm2,{reason:`Verified ${g} dossier independently`})).status,200);
 }
 const rFinal=await (await call('ops/readiness',adm)).json();
 assert.equal(rFinal.signedCount,6);
 assert.equal(rFinal.goLiveEligible,true);
});

test('UAT3: scripts/verify-readiness.mjs static, CSP, HTML regex /v, OpenAPI sync & migration dry-run CLI passes',async()=>{
 const out=await new Promise((resolve,reject)=>{
  const proc=spawn(process.execPath,['scripts/verify-readiness.mjs'],{stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';
  proc.stdout.on('data',d=>{stdout+=d;});
  proc.stderr.on('data',d=>{stderr+=d;});
  proc.on('exit',code=>code===0?resolve(stdout):reject(Error(`verify-readiness exited ${code}: ${stderr||stdout}`)));
 });
 const summary=JSON.parse(out);
 assert.equal(summary.ok,true);
 assert.equal(summary.checks.length,7);
 assert.ok(summary.checks.every(c=>c.status==='PASS'));
});

test('UAT4: Firebase Auth/Firestore emulator parity for POS discounts & readiness signoffs',async()=>{
 const emuPort=32030,emuUrl='http://127.0.0.1:'+emuPort;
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
  const adm=await sign('admin',emuUrl),adm2=await sign('admin2',emuUrl),csh=await sign('cashier',emuUrl),mgr=await sign('manager',emuUrl);
  const today=manilaDate();

  // Capture live stock ledger vs stored balance before discounted sale (lockstep check)
  const recBefore=await (await call('stock/reconciliation?branchId=ozamiz-main&itemId=espresso-beans',mgr,undefined,emuUrl)).json();

  // Fixed PHP 20 discount on 1x Hot Americano (12000 - 2000 = 10000 net)
  const saleId=`uat4_${randomUUID().slice(0,8)}`;
  const sRes=await call('sales',csh,{saleId,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:10000},discount:{type:'fixed',amountCentavos:2000,referenceCode:'EMU-FIXED20',reason:'Emulator fixed PHP 20 discount test'}},emuUrl);
  assert.equal(sRes.status,201);
  const sData=await sRes.json();
  assert.equal(sData.discountCentavos,2000);
  assert.equal(sData.totalCentavos,10000);

  const recAfter=await (await call('stock/reconciliation?branchId=ozamiz-main&itemId=espresso-beans',mgr,undefined,emuUrl)).json();
  assert.equal(recAfter.ledgerBalance-recBefore.ledgerBalance,-20);
  assert.equal(recAfter.balance-recBefore.balance,-20);

  const bd=await (await call(`reports/breakdown?branchId=ozamiz-main&date=${today}`,mgr,undefined,emuUrl)).json();
  assert.ok(bd.byCashier.some(c=>c.cashierId==='cashier'&&c.discountsCentavos>=2000));
  assert.ok(bd.byDiscount.some(d=>d.type==='fixed'&&d.discountCentavos>=2000));

  // Readiness snapshot + signoff workflow parity on Firestore
  const r0=await (await call('ops/readiness',adm,undefined,emuUrl)).json();
  assert.equal(r0.automatedChecks.glBalanced.passed,true);
  assert.equal(r0.automatedChecks.zeroDeadLetters.passed,true);
  assert.equal(r0.automatedChecks.complianceAudited.passed,true);
  assert.equal(typeof r0.automatedChecks.stockLedgerBalanced.passed,'boolean');
  const openGate=r0.signoffs.find(g=>g.status!=='signed');
  if(openGate){
   assert.equal((await call(`ops/signoffs/${openGate.id}/submit`,adm,{documentRef:'EMU-DPA-2026',signerName:'DPO Lead',reason:'Emulator readiness gate submit'},emuUrl)).status,200);
   assert.equal((await call(`ops/signoffs/${openGate.id}/verify`,adm,{reason:'Self-verify must deny'},emuUrl)).status,403);
   assert.equal((await call(`ops/signoffs/${openGate.id}/verify`,adm2,{reason:'Second superadmin emulator verify'},emuUrl)).status,200);
  }else{
   assert.equal(r0.signedCount,6);
   assert.equal((await call('ops/signoffs/dpa-privacy/submit',adm,{documentRef:'DUP-EMU',signerName:'Admin',reason:'Already signed check'},emuUrl)).status,409);
  }
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
