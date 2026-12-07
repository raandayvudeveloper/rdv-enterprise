import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';
import {csvCell,toCsv,redactPii} from '../src/export-utils.mjs';

const execFileAsync=promisify(execFile);
let server,dir,url;
const port=32021;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-ops-'));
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

test('OP0: pure CSV formula-injection neutralization & PII/secret redaction',()=>{
 assert.equal(csvCell('=cmd|calc'),'"\'=cmd|calc"');
 assert.equal(csvCell('+1+1'),'"\'+1+1"');
 assert.equal(csvCell('-100'),'"\'-100"');
 assert.equal(csvCell('@SUM(A1)'),'"\'@SUM(A1)"');
 assert.equal(csvCell('Normal "Note"'),'"Normal ""Note"""');
 const csv=toCsv(['Col1','Col2'],[['A','=1+1']]);
 assert.ok(csv.includes('"\'=1+1"'));

 const red=redactPii({
  email:'elena.cruz@example.com',
  phone:'+639171234567',
  pinHash:'secret-hash-123',
  password:'RDV-demo-only',
  note:'Contact +639179998888 or staff@rdv.example'
 });
 assert.equal(red.pinHash,'[REDACTED]');
 assert.equal(red.password,'[REDACTED]');
 assert.equal(red.email.includes('lena'),false);
 assert.equal(red.phone.includes('7123'),false);
 assert.equal(red.note.includes('9998888'),false);
});

test('OP1: full KDS lifecycle (open->in-progress->prepared->served), zero-PII board & audited CSV exports',async()=>{
 const cashier=await sign('cashier'),kitchen=await sign('kitchen'),finance=await sign('finance'),admin=await sign('admin'),manager=await sign('manager');
 const today=manilaDate();

 // Order + pay with formula-injection modifier probe
 const sRes=await call('sales',cashier,{
  saleId:'op1-kds-sale-01',branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',
  orderType:'takeaway',lines:[{itemId:'hot-americano',qty:1,modifiers:'=HYPERLINK("http://evil")'}],
  payment:{method:'cash',tenderedCentavos:12000}
 });
 assert.equal(sRes.status,201);
 const ticketId='ticket:op1-kds-sale-01';

 // Cannot serve before prepared (409)
 assert.equal((await call(`tickets/${encodeURIComponent(ticketId)}/served`,kitchen,{})).status,409);

 // Start -> Prepared -> Served
 const st=await call(`tickets/${encodeURIComponent(ticketId)}/start`,kitchen,{});
 assert.equal(st.status,200);
 assert.equal((await st.json()).status,'in-progress');
 // Duplicate start -> 409
 assert.equal((await call(`tickets/${encodeURIComponent(ticketId)}/start`,kitchen,{})).status,409);

 // Metrics show preparing ticket with zero PII
 const m1=await (await call('tickets/metrics?branchId=ozamiz-main',kitchen)).json();
 assert.ok(m1.displayBoard.preparing.some(x=>x.ticketNo==='#OP1-KDS-'&&x.status==='in-progress'));
 assert.equal('customerId' in m1.displayBoard.preparing[0],false);

 const pr=await call(`tickets/${encodeURIComponent(ticketId)}/prepared`,kitchen,{});
 assert.equal(pr.status,200);
 const sv=await call(`tickets/${encodeURIComponent(ticketId)}/served`,kitchen,{});
 assert.equal(sv.status,200);
 assert.equal((await sv.json()).status,'served');

 // CSV Exports: POS (formula neutralized), Finance TB, Audit (superadmin only)
 assert.equal((await call(`reports/export?branchId=sm-cdo&date=${today}`,cashier)).status,403);
 const posCsvRes=await call(`reports/export?branchId=ozamiz-main&date=${today}`,manager);
 assert.equal(posCsvRes.status,200);
 assert.ok(posCsvRes.headers.get('content-type').includes('text/csv'));
 const posCsv=await posCsvRes.text();
 assert.ok(posCsv.includes('Sale ID'));
 assert.ok(posCsv.includes('op1-kds-sale-01'));

 assert.equal((await call(`finance/export/trial-balance?entityId=logistics&period=${today.slice(0,7)}`,manager)).status,403);
 const finCsvRes=await call(`finance/export/trial-balance?entityId=logistics&period=${today.slice(0,7)}`,finance);
 assert.equal(finCsvRes.status,200);
 assert.ok((await finCsvRes.text()).includes('1000'));

 assert.equal((await call('audit/export',finance)).status,403);
 const audCsvRes=await call('audit/export',admin);
 assert.equal(audCsvRes.status,200);
 const audCsv=await audCsvRes.text();
 assert.ok(audCsv.includes('report.pos.exported'));
 assert.ok(audCsv.includes('report.finance.exported'));
});

test('OP2: peak burst concurrency (25 parallel sales) maintains exact stock & balanced ledger',async()=>{
 const cashier=await sign('cashier'),manager=await sign('manager');
 const today=manilaDate();
 const beansBefore=(await (await call('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='espresso-beans').balance;

 const requests=Array.from({length:25},(_,i)=>{
  const saleId=`op2-burst-${String(i+1).padStart(2,'0')}-${randomUUID().slice(0,6)}`;
  const payment=i%3===0
   ?{method:'cash',tenderedCentavos:12000}
   :i%3===1
    ?{method:'ewallet',amountCentavos:12000,referenceNo:`GCASH-${1000+i}`}
    :{method:'split',tenders:[{method:'cash',amountCentavos:6000},{method:'card',amountCentavos:6000,referenceNo:`CARD-${1000+i}`}]};
  return call('sales',cashier,{saleId,branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',lines:[{itemId:'hot-americano',qty:1}],payment});
 });
 const responses=await Promise.all(requests);
 for(const r of responses)assert.equal(r.status,201);

 const beansAfter=(await (await call('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='espresso-beans').balance;
 assert.equal(beansAfter,beansBefore-500);

 for(const itemId of ['espresso-beans','paper-cup-12oz','lid']){
  const rec=await (await call(`stock/reconciliation?branchId=ozamiz-main&itemId=${itemId}`,manager)).json();
  assert.equal(rec.balanceMatchesLedger,true);
 }
 const journals=await (await call(`journal?branchId=ozamiz-main&date=${today}`,manager)).json();
 const burstJes=journals.filter(j=>j.sourceId.startsWith('op2-burst-'));
 assert.equal(burstJes.length,25);
 for(const j of burstJes){
  const dr=j.lines.reduce((s,l)=>s+l.debitCentavos,0),cr=j.lines.reduce((s,l)=>s+l.creditCentavos,0);
  assert.equal(dr,12000);
  assert.equal(cr,12000);
 }
});

test('OP3: offline dry-run migration CSV validator passes sample fixtures and rejects imbalanced TB',async()=>{
 const okRes=await execFileAsync(process.execPath,['scripts/dry-run-import.mjs']);
 const okJson=JSON.parse(okRes.stdout);
 assert.equal(okJson.ok,true);
 assert.equal(okJson.dryRun,true);
 assert.equal(okJson.liveConnection,false);
 assert.equal(okJson.summary.balanced,true);

 const badTbPath=join(dir,'bad-tb.csv');
 await writeFile(badTbPath,'entityId,accountCode,debitCentavos,creditCentavos\nholdings,1000,10000,0\nholdings,3000,0,9000\n','utf8');
 await assert.rejects(
  ()=>execFileAsync(process.execPath,['scripts/dry-run-import.mjs','--tb',badTbPath]),
  /imbalanced|Command failed/
 );
});

test('OP4: Firebase Auth/Firestore emulator parity for KDS lifecycle, metrics & POS CSV export',async()=>{
 const emuPort=32022,emuUrl='http://127.0.0.1:'+emuPort;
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
  const csh=await sign('cashier',emuUrl),kit=await sign('kitchen',emuUrl),mgr=await sign('manager',emuUrl),adm=await sign('admin',emuUrl),adm2=await sign('admin2',emuUrl);
  const catNow=await (await call('catalog',adm,undefined,emuUrl)).json();
  const skuId='op4-emu-drink',ingId='op4-emu-syrup';
  if(!catNow.boms.some(b=>b.itemId===skuId&&b.status==='published')){
   if(!catNow.items.some(i=>i.id===ingId))assert.equal((await call('items',adm,{id:ingId,name:'OP4 Syrup',unit:'g',type:'ingredient'},emuUrl)).status,201);
   if(!catNow.items.some(i=>i.id===skuId))assert.equal((await call('items',adm,{id:skuId,name:'OP4 Drink',unit:'pc',type:'finished'},emuUrl)).status,201);
   const bRes=await call(`items/${skuId}/boms`,adm,{effectiveDate:manilaDate(),components:[{itemId:ingId,qty:10}],reason:'Isolated OP4 emulator BOM'},emuUrl);
   assert.equal(bRes.status,201);const b=await bRes.json();
   const pRes=await call(`items/${skuId}/prices`,adm,{effectiveDate:manilaDate(),priceCentavos:12000,reason:'Isolated OP4 emulator price'},emuUrl);
   assert.equal(pRes.status,201);const p=await pRes.json();
   const rbRes=await call(`catalog/boms/${encodeURIComponent(b.id)}/publish-requests`,adm,{reason:'Publish OP4 BOM'},emuUrl);
   assert.equal(rbRes.status,201,await rbRes.clone().text());const rb=await rbRes.json();
   const rpRes=await call(`catalog/prices/${encodeURIComponent(p.id)}/publish-requests`,adm,{reason:'Publish OP4 price'},emuUrl);
   assert.equal(rpRes.status,201,await rpRes.clone().text());const rp=await rpRes.json();
   const apB=await call(`approvals/${rb.id}/approve`,adm2,{},emuUrl);
   assert.equal(apB.status,200,await apB.clone().text());
   const apP=await call(`approvals/${rp.id}/approve`,adm2,{},emuUrl);
   assert.equal(apP.status,200,await apP.clone().text());
  }
  const saleId=`op4-emu-${randomUUID().slice(0,8)}`;
  assert.equal((await call('sales',csh,{saleId,branchId:'ozamiz-main',lines:[{itemId:skuId,qty:1}],payment:{method:'cash',tenderedCentavos:12000}},emuUrl)).status,201);
  const tId=`ticket:${saleId}`;
  assert.equal((await call(`tickets/${encodeURIComponent(tId)}/start`,kit,{},emuUrl)).status,200);
  assert.equal((await call(`tickets/${encodeURIComponent(tId)}/prepared`,kit,{},emuUrl)).status,200);
  assert.equal((await call(`tickets/${encodeURIComponent(tId)}/served`,kit,{},emuUrl)).status,200);
  const metrics=await (await call('tickets/metrics?branchId=ozamiz-main',kit,undefined,emuUrl)).json();
  assert.ok(metrics.servedCount>=1);
  const csvRes=await call(`reports/export?branchId=ozamiz-main&date=${manilaDate()}`,mgr,undefined,emuUrl);
  assert.equal(csvRes.status,200);
  assert.ok((await csvRes.text()).includes(saleId));
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
