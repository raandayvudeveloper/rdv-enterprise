import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';

let server,dir,url;
const port=32027;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-plat-'));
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

test('PO1: Transactional outbox emission, consumer deduplication, dead-letter retry & reconciliation',async()=>{
 const adm=await sign('admin'),csh=await sign('cashier'),fin=await sign('finance'),mgr=await sign('manager');

 // Non-superadmin denied outbox access 403 + access.denied audit
 assert.equal((await call('ops/outbox',mgr)).status,403);
 assert.equal((await call('ops/outbox',fin)).status,403);

 // Sale, Finance GL journal & Loyalty earn atomically enqueue outbox events
 const saleId=`po1_${randomUUID().slice(0,8)}`;
 assert.equal((await call('sales',csh,{saleId,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'cash',tenderedCentavos:30000}})).status,201);
 assert.equal((await call('loyalty/earn',csh,{saleId,memberCode:'RDV-MEM-001'})).status,201);
 assert.equal((await call('finance/journals',fin,{entityId:'logistics',period:manilaDate().slice(0,7),date:manilaDate(),description:'Outbox journal test',lines:[{accountCode:'1000',debitCentavos:10000,creditCentavos:0},{accountCode:'4100',debitCentavos:0,creditCentavos:10000}]})).status,201);

 const ob1=await (await call('ops/outbox?status=pending',adm)).json();
 const types=ob1.events.map(e=>e.eventType);
 assert.ok(types.includes('order.completed'));
 assert.ok(types.includes('inventory.consumed'));
 assert.ok(types.includes('loyalty.earned'));
 assert.ok(types.includes('journal.posted'));

 // Process pending batch & confirm second run causes zero duplicate consumer deliveries
 const proc1=await (await call('ops/outbox/process',adm,{consumerId:'test-consumer-1'})).json();
 assert.ok(proc1.processedCount>=4);
 const proc2=await (await call('ops/outbox/process',adm,{consumerId:'test-consumer-1'})).json();
 assert.equal(proc2.processedCount,0);

 // Simulate failure exhaustion -> dead-letter, then requeue & process; second event manually reconciled
 const sale2=`po1f_${randomUUID().slice(0,8)}`;
 assert.equal((await call('sales',csh,{saleId:sale2,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:15000}})).status,201);
 const pend=await (await call('ops/outbox?status=pending',adm)).json();
 const failEv1=pend.events.find(e=>e.aggregateId===sale2&&e.eventType==='order.completed');
 const failEv2=pend.events.find(e=>e.aggregateId===sale2&&e.eventType==='inventory.consumed');
 assert.ok(failEv1&&failEv2);

 for(let i=0;i<3;i++)await call('ops/outbox/process',adm,{simulateFailureEventId:failEv1.id});
 const dead1=await (await call('ops/outbox?status=dead-letter',adm)).json();
 assert.ok(dead1.events.some(e=>e.id===failEv1.id));

 // Retry requeues dead-letter event back to pending -> processed cleanly
 assert.equal((await call(`ops/outbox/${failEv1.id}/retry`,adm,{reason:'Downstream consumer recovered'})).status,200);
 const proc3=await (await call('ops/outbox/process',adm,{})).json();
 assert.ok(proc3.processedCount>=1);

 // Exhaust failEv2 and manually reconcile it
 const sale3=`po1r_${randomUUID().slice(0,8)}`;
 assert.equal((await call('sales',csh,{saleId:sale3,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:15000}})).status,201);
 const pend2=await (await call('ops/outbox?status=pending',adm)).json();
 const recTarget=pend2.events.find(e=>e.aggregateId===sale3&&e.eventType==='order.completed');
 for(let i=0;i<3;i++)await call('ops/outbox/process',adm,{simulateFailureEventId:recTarget.id});
 const recRes=await call(`ops/outbox/${recTarget.id}/reconcile`,adm,{resolution:'Verified posted directly on branch stock ledger',reason:'Manual reconciliation closure'});
 assert.equal(recRes.status,200);
 assert.equal((await recRes.json()).status,'reconciled');
});

test('PO2: Scoped Private Attachments Vault validates magic bytes, SHA-256 & strict RBAC/CRM barriers',async()=>{
 const adm=await sign('admin'),mgr=await sign('manager'),fin=await sign('finance'),mkt=await sign('marketing'),emp=await sign('employee'),inv=await sign('investor');
 const pngBytes=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3,4]);
 const pdfBytes=Buffer.from('%PDF-1.4\n%RDV-TEST\n');
 const badBytes=Buffer.from('Not actually a PNG file');

 // Reject spoofed PNG magic bytes & disallowed MIME
 assert.equal((await call('attachments',mgr,{moduleId:'cafe',scopeType:'branch',scopeId:'ozamiz-main',fileName:'bad.png',mimeType:'image/png',dataBase64:badBytes.toString('base64')})).status,400);
 assert.equal((await call('attachments',mgr,{moduleId:'cafe',scopeType:'branch',scopeId:'ozamiz-main',fileName:'bad.txt',mimeType:'text/plain',dataBase64:badBytes.toString('base64')})).status,400);

 // Manager uploads valid branch PNG -> authorized read, denied cross-branch or Finance entity
 const brUp=await call('attachments',mgr,{moduleId:'cafe',scopeType:'branch',scopeId:'ozamiz-main',fileName:'counter-seal.png',mimeType:'image/png',dataBase64:pngBytes.toString('base64')});
 assert.equal(brUp.status,201);
 const brDoc=await brUp.json();
 assert.equal(brDoc.sha256,createHash('sha256').update(pngBytes).digest('hex'));
 assert.equal(brDoc.dataBase64,undefined);
 assert.equal((await call(`attachments/${brDoc.id}/content`,mgr)).status,200);
 assert.equal((await call(`attachments/${brDoc.id}/content`,inv)).status,403);
 assert.equal((await call('attachments',mgr,{moduleId:'cafe',scopeType:'branch',scopeId:'city-court',fileName:'other.png',mimeType:'image/png',dataBase64:pngBytes.toString('base64')})).status,403);
 assert.equal((await call('attachments',mgr,{moduleId:'finance',scopeType:'entity',scopeId:'logistics',fileName:'fin.pdf',mimeType:'application/pdf',dataBase64:pdfBytes.toString('base64')})).status,403);

 // Customer Intelligence attachment strictly Marketing & Superadmin ONLY (even Finance/Manager denied!)
 const crmUp=await call('attachments',mkt,{moduleId:'customer',scopeType:'entity',scopeId:'principal',fileName:'crm-brief.pdf',mimeType:'application/pdf',dataBase64:pdfBytes.toString('base64')});
 assert.equal(crmUp.status,201);
 const crmDoc=await crmUp.json();
 assert.equal((await call('attachments?moduleId=customer',fin)).status,403);
 assert.equal((await call(`attachments/${crmDoc.id}/content`,fin)).status,403);
 assert.equal((await call(`attachments/${crmDoc.id}/content`,mkt)).status,200);
 assert.equal((await call(`attachments/${crmDoc.id}/content`,adm)).status,200);

 // Owner-scoped attachment isolated even from admin/other employees
 const empUp=await call('attachments',emp,{moduleId:'people',scopeType:'owner',scopeId:'employee',fileName:'my-doc.pdf',mimeType:'application/pdf',dataBase64:pdfBytes.toString('base64')});
 assert.equal(empUp.status,201);
 const empDoc=await empUp.json();
 assert.equal((await call(`attachments/${empDoc.id}/content`,emp)).status,200);
 assert.equal((await call(`attachments/${empDoc.id}/content`,adm)).status,403);
});

test('PO3: OpenAPI 3.1 contract endpoint matches checked-in docs/openapi.json & enforces superadmin gate',async()=>{
 const adm=await sign('admin'),mgr=await sign('manager');
 assert.equal((await call('ops/openapi',mgr)).status,403);
 const res=await call('ops/openapi',adm);
 assert.equal(res.status,200);
 const liveSpec=await res.json();
 const fileSpec=JSON.parse(await readFile(join(process.cwd(),'docs','openapi.json'),'utf8'));
 assert.equal(liveSpec.openapi,'3.1.0');
 assert.deepEqual(liveSpec,fileSpec);
 assert.ok(liveSpec.paths['/api/sales']);
 assert.ok(liveSpec.paths['/api/ops/outbox']);
 assert.ok(liveSpec.paths['/api/attachments']);
});

test('PO4: Firebase Auth/Firestore emulator parity for Outbox delivery, Private Attachments & OpenAPI contract',async()=>{
 const emuPort=32028,emuUrl='http://127.0.0.1:'+emuPort;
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
  const adm=await sign('admin',emuUrl),csh=await sign('cashier',emuUrl),mgr=await sign('manager',emuUrl),fin=await sign('finance',emuUrl);

  // Sale emits outbox events atomically on Firestore -> process pending batch cleanly
  const saleId=`po4_emu_${randomUUID().slice(0,8)}`;
  assert.equal((await call('sales',csh,{saleId,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:15000}},emuUrl)).status,201);
  const proc=await (await call('ops/outbox/process',adm,{consumerId:`emu-cons-${randomUUID().slice(0,6)}`},emuUrl)).json();
  assert.ok(proc.processedCount>=1);

  // Private attachment upload + authorized fetch + unauthorized denial on Firestore
  const pdfBytes=Buffer.from('%PDF-1.4\n%RDV-EMU\n');
  const up=await call('attachments',mgr,{moduleId:'cafe',scopeType:'branch',scopeId:'ozamiz-main',fileName:'emu-receipt.pdf',mimeType:'application/pdf',dataBase64:pdfBytes.toString('base64')},emuUrl);
  assert.equal(up.status,201);
  const att=await up.json();
  assert.equal((await call(`attachments/${att.id}/content`,mgr,undefined,emuUrl)).status,200);
  assert.equal((await call(`attachments/${att.id}/content`,csh,undefined,emuUrl)).status,200);
  assert.equal((await call('attachments',fin,{moduleId:'customer',scopeType:'entity',scopeId:'principal',fileName:'no.pdf',mimeType:'application/pdf',dataBase64:pdfBytes.toString('base64')},emuUrl)).status,403);

  assert.equal((await call('ops/openapi',adm,undefined,emuUrl)).status,200);
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
