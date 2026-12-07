import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {manilaDate} from '../src/domain.mjs';
import {computeTaxPreview,computeStatutoryPreview} from '../src/compliance.mjs';

const execFileAsync=promisify(execFile);
let server,dir,url;
const port=32019;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-cut-'));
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

test('CP0: pure integer tax & statutory preview math + valid firestore.indexes.json',async()=>{
 const vatNone=computeTaxPreview(11200,null);
 assert.equal(vatNone.taxStatus,'not-configured');
 assert.equal(vatNone.taxCentavos,0);

 // ₱112.00 VAT-inclusive @ 12% (1200 bps) -> ₱100.00 net + ₱12.00 VAT (exact centavos)
 const vat12=computeTaxPreview(11200,{status:'active',mode:'vat-inclusive',rateBps:1200,id:'tax-p',birSignoffRef:'BIR-01'});
 assert.equal(vat12.netSalesCentavos,10000);
 assert.equal(vat12.taxCentavos,1200);
 assert.equal(vat12.taxStatus,'configured-local-preview');

 // Non-VAT 3% (300 bps) on ₱100.00 -> ₱3.00 tax + ₱97.00 net
 const pct3=computeTaxPreview(10000,{status:'active',mode:'non-vat-percentage',rateBps:300,id:'tax-nv',birSignoffRef:'BIR-02'});
 assert.equal(pct3.taxCentavos,300);
 assert.equal(pct3.netSalesCentavos,9700);

 // Statutory preview active vs baseline
 const stat0=computeStatutoryPreview(1000000,{status:'not-configured'});
 assert.equal(stat0.statutoryStatus,'not-configured');
 assert.equal(stat0.netPayCentavos,1000000);

 const statActive=computeStatutoryPreview(1000000,{status:'active',id:'s-1',legalSignoffRef:'HR-1',sssEmployeeBps:450,sssEmployerBps:950,philhealthEmployeeBps:250,philhealthEmployerBps:250,pagibigFixedCentavos:20000,withholdingBps:500});
 assert.equal(statActive.sssEmployeeCentavos,45000);
 assert.equal(statActive.philhealthEmployeeCentavos,25000);
 assert.equal(statActive.pagibigCentavos,20000);
 assert.equal(statActive.withholdingCentavos,50000);
 assert.equal(statActive.totalEmployeeDeductionCentavos,140000);
 assert.equal(statActive.netPayCentavos,860000);

 // Validate firestore.indexes.json structure
 const idxJson=JSON.parse(await readFile('firestore.indexes.json','utf8'));
 assert.ok(Array.isArray(idxJson.indexes)&&idxJson.indexes.length>=8);
 assert.ok(idxJson.indexes.some(i=>i.collectionGroup==='sales'));
 assert.ok(idxJson.indexes.some(i=>i.collectionGroup==='glJournals'));
});

test('CP1: RBAC denial + maker-checker workflow for tax profiles & statutory tables',async()=>{
 const finance=await sign('finance'),hr=await sign('hr'),admin=await sign('admin');
 const today=manilaDate();

 for(const role of ['manager','gm','cashier','marketing']){
  const ck=await sign(role);
  assert.equal((await call('compliance/cutover-config',ck)).status,403,`${role} denied cutover-config`);
  assert.equal((await call('compliance/tax-profiles',ck,{entityId:'principal',mode:'vat-inclusive',rateBps:1200,effectiveDate:today,birSignoffRef:'BIR-X',reason:'Unauthorized'})).status,403);
 }

 // Default preview returns not-configured (0 tax)
 const prevBefore=await (await call('compliance/tax-preview',finance,{entityId:'principal',grossCentavos:11200})).json();
 assert.equal(prevBefore.taxStatus,'not-configured');
 assert.equal(prevBefore.taxCentavos,0);

 // Finance drafts tax profile -> Finance cannot self-approve (403) -> Admin approves (200)
 const draftTaxRes=await call('compliance/tax-profiles',finance,{entityId:'principal',mode:'vat-inclusive',rateBps:1200,effectiveDate:today,birSignoffRef:'BIR-COR-2026-001',reason:'Configure VAT preview for principal'});
 assert.equal(draftTaxRes.status,201);
 const draftTax=await draftTaxRes.json();
 assert.equal((await call(`compliance/tax-profiles/${draftTax.id}/approve`,finance,{reason:'Self approve block check'})).status,403);
 assert.equal((await call(`compliance/tax-profiles/${draftTax.id}/approve`,admin,{reason:'Second reviewer verified BIR COR'})).status,200);
 assert.equal((await call(`compliance/tax-profiles/${draftTax.id}/approve`,admin,{reason:'Duplicate approve check'})).status,409);

 const prevAfter=await (await call('compliance/tax-preview',finance,{entityId:'principal',grossCentavos:11200})).json();
 assert.equal(prevAfter.taxStatus,'configured-local-preview');
 assert.equal(prevAfter.taxCentavos,1200);

 // HR drafts statutory table -> HR cannot self-approve -> Admin approves
 const draftStatRes=await call('compliance/statutory-tables',hr,{label:'PH 2026 Verified Schedule',sssEmployeeBps:450,sssEmployerBps:950,philhealthEmployeeBps:250,philhealthEmployerBps:250,pagibigFixedCentavos:20000,withholdingBps:0,effectiveDate:today,legalSignoffRef:'DOLE-MEM-2026',reason:'Initial verified HR schedule'});
 assert.equal(draftStatRes.status,201);
 const draftStat=await draftStatRes.json();
 assert.equal((await call(`compliance/statutory-tables/${draftStat.id}/approve`,hr,{reason:'Self approve block'})).status,403);
 assert.equal((await call(`compliance/statutory-tables/${draftStat.id}/approve`,admin,{reason:'Approved by second reviewer'})).status,200);
});

test('CP2: firestore.rules denies ALL direct client reads and writes on live Firestore emulator',async()=>{
 // Unauthenticated direct REST GET & POST to Firestore emulator
 const fsBase='http://127.0.0.1:8080/v1/projects/demo-rdv-enterprise/databases/(default)/documents';
 const unauthRead=await fetch(`${fsBase}/accounts/admin`);
 assert.equal(unauthRead.status,403);

 const unauthWrite=await fetch(`${fsBase}/sales?documentId=direct-unauth-probe`,{
  method:'POST',
  headers:{'content-type':'application/json'},
  body:JSON.stringify({fields:{status:{stringValue:'tampered'}}})
 });
 assert.equal(unauthWrite.status,403);

 // Authenticated Auth-emulator end-user JWT ALSO denied by firestore.rules
 const authRes=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',{
  method:'POST',
  headers:{'content-type':'application/json'},
  body:JSON.stringify({email:'customer@rdv.example',password:'RDV-demo-only',returnSecureToken:true})
 });
 assert.equal(authRes.status,200);
 const {idToken}=await authRes.json();

 const userRead=await fetch(`${fsBase}/customers/cust-001`,{headers:{Authorization:`Bearer ${idToken}`}});
 assert.equal(userRead.status,403);
 const userWrite=await fetch(`${fsBase}/accounts/customer`,{
  method:'PATCH',
  headers:{Authorization:`Bearer ${idToken}`,'content-type':'application/json'},
  body:JSON.stringify({fields:{active:{booleanValue:true}}})
 });
 assert.equal(userWrite.status,403);
});

test('CP3: checksummed local backup and restore CLI tools verify SHA-256 and reject tampered backups',async()=>{
 const outDir=join(dir,'backups');
 const bRes=await execFileAsync(process.execPath,['scripts/backup-local.mjs','--data-dir',dir,'--out-dir',outDir]);
 const bInfo=JSON.parse(bRes.stdout);
 assert.equal(bInfo.ok,true);
 assert.match(bInfo.sha256,/^[a-f0-9]{64}$/);

 // Tamper with backup JSON -> restore must fail non-zero and leave live state untouched
 const origRaw=await readFile(bInfo.backupFile,'utf8');
 const badFile=join(outDir,'tampered.json');
 await writeFile(badFile,origRaw.replace('RAAN DAY VU HOLDINGS CORP.','TAMPERED CORP'),'utf8');
 await writeFile(badFile+'.sha256',`${bInfo.sha256}  tampered.json\n`,'utf8');

 await assert.rejects(
  ()=>execFileAsync(process.execPath,['scripts/restore-local.mjs','--backup',badFile,'--data-dir',dir]),
  /Checksum verification failed|Command failed/
 );

 // Restore genuine verified backup into fresh target dir
 const restoreDir=await mkdtemp(join(tmpdir(),'rdv-rest-'));
 try{
  const rRes=await execFileAsync(process.execPath,['scripts/restore-local.mjs','--backup',bInfo.backupFile,'--data-dir',restoreDir]);
  const rInfo=JSON.parse(rRes.stdout);
  assert.equal(rInfo.ok,true);
  assert.equal(rInfo.sha256,bInfo.sha256);
  assert.equal(await readFile(join(restoreDir,'state.json'),'utf8'),origRaw);
 }finally{
  await rm(restoreDir,{recursive:true,force:true});
 }
});

test('CP4: Firebase Auth/Firestore emulator parity for maker-checker tax profile approval',async()=>{
 const emuPort=32020,emuUrl='http://127.0.0.1:'+emuPort;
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
  const fin=await sign('finance',emuUrl),adm=await sign('admin',emuUrl);
  const today=manilaDate();
  const dRes=await call('compliance/tax-profiles',fin,{entityId:'logistics',mode:'non-vat-percentage',rateBps:300,effectiveDate:today,birSignoffRef:'BIR-EMU-LOG-1',reason:'Emulator tax draft test'},emuUrl);
  assert.equal(dRes.status,201);
  const draft=await dRes.json();
  assert.equal((await call(`compliance/tax-profiles/${draft.id}/approve`,fin,{reason:'Self approve deny'},emuUrl)).status,403);
  assert.equal((await call(`compliance/tax-profiles/${draft.id}/approve`,adm,{reason:'Emulator dual approval'},emuUrl)).status,200);
  const prev=await (await call('compliance/tax-preview',fin,{entityId:'logistics',grossCentavos:20000},emuUrl)).json();
  assert.equal(prev.taxStatus,'configured-local-preview');
  assert.equal(prev.taxCentavos,600);
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
