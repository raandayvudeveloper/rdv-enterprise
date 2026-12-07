import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

let server,dir,url;
const port=32009;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-cap-'));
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

test('K1: role isolation across Capital Management, Investor Portal, and Customer Intelligence',async()=>{
 const capital=await sign('capital'),investor=await sign('investor'),manager=await sign('manager'),marketing=await sign('marketing'),finance=await sign('finance');

 for(const actor of [investor,manager,marketing,finance]){
  assert.equal((await call('capital/overview',actor)).status,403);
 }
 assert.equal((await call('investor/portfolio',capital)).status,403);
 assert.equal((await call('modules/customer',capital)).status,403);
 assert.equal((await call('modules/customer',investor)).status,403);
});

test('K2: 30+ investor bulk import, multi-entity assignments, and dual Holdings/Finance verification',async()=>{
 const capital=await sign('capital'),admin=await sign('admin'),finance=await sign('finance'),investor=await sign('investor');

 // Import 32 unique investors at once
 const rows=Array.from({length:32},(_,i)=>({fullName:`Bulk Investor ${i+1}`,email:`bulk${i+1}@example.invalid`,city:'Ozamiz City',ageBand:'35-44'}));
 const impRes=await call('capital/investors/import',capital,{rows});
 assert.equal(impRes.status,201);
 assert.equal((await impRes.json()).importedCount,32);

 // Assign a new investment for inv-001 (logistics entity) -> pending until Holdings + Finance verify
 const assign=await (await call('capital/investments',capital,{
  investorId:'inv-001',entityId:'logistics',equityBps:300,principalCentavos:25000000,indicativeValuationCentavos:28000000,reason:'Fleet round tranche'
 })).json();
 assert.equal(assign.status,'pending-verification');

 // Investor does not see pending investment yet
 let portf=await (await call('investor/portfolio',investor)).json();
 assert.equal(portf.investments.some(x=>x.id===assign.id),false);

 // Non-Holdings / non-Finance denied verification
 assert.equal((await call(`capital/investments/${assign.id}/verify-equity`,capital,{})).status,403);
 assert.equal((await call(`capital/investments/${assign.id}/verify-payment`,capital,{})).status,403);

 // Holdings verifies equity -> still pending payment
 assert.equal((await call(`capital/investments/${assign.id}/verify-equity`,admin,{})).status,200);
 // Finance verifies payment -> becomes approved & visible to inv-001 ONLY
 const payRes=await (await call(`capital/investments/${assign.id}/verify-payment`,finance,{})).json();
 assert.equal(payRes.status,'approved');

 portf=await (await call('investor/portfolio',investor)).json();
 assert.equal(portf.investments.some(x=>x.id===assign.id),true);
 // Strictly owns investments across multiple entities (holdings, realestate, logistics), never inv-002's ivm-003
 assert.equal(portf.investments.some(x=>x.id==='ivm-003'),false);
 assert.ok(new Set(portf.investments.map(x=>x.entityId)).size>=3);
});

test('K3: published snapshot grants, unpublished draft denial, compliance-gated bulletins (non-commitment), and private 1-to-1 replies',async()=>{
 const capital=await sign('capital'),admin=await sign('admin'),investor=await sign('investor');

 // Unpublished draft report & ungranted report cannot be read directly by investor
 assert.equal((await call('investor/reports/rep-2026-12-draft',investor)).status,403);
 const portf=await (await call('investor/portfolio',investor)).json();
 assert.equal(portf.reports.some(r=>r.status!=='published'),false);

 // Capital creates draft report -> maker-checker publish by superadmin -> investor sees it
 const rep=await (await call('capital/reports',capital,{
  entityId:'logistics',period:'2026-12',frequency:'monthly',title:'Logistics Dec 2026 Report',
  revenueCentavos:42000000,expensesCentavos:32000000,grantedInvestorIds:['inv-001'],commentary:'Verified period results'
 })).json();
 assert.equal((await call(`capital/reports/${rep.id}/publish`,capital,{})).status,403);
 assert.equal((await call(`capital/reports/${rep.id}/publish`,admin,{})).status,200);
 assert.equal((await call(`investor/reports/${rep.id}`,investor)).status,200);

 // Unpublished bulletin cannot receive interest; published bulletin records non-commitment interest once
 assert.equal((await call('investor/bulletins/bul-002/interest',investor,{note:'Try draft'})).status,403);
 assert.equal((await call('capital/bulletins/bul-002/approve-publish',admin,{})).status,200);
 const intRes=await call('investor/bulletins/bul-001/interest',investor,{note:'Please share offering memo'});
 assert.equal(intRes.status,201);
 assert.equal((await intRes.json()).isCommitment,false);
 assert.equal((await call('investor/bulletins/bul-001/interest',investor,{note:'Duplicate'})).status,409);

 // Private 1-to-1 message from investor & confidential reply from capital
 const m1=await call('investor/messages',investor,{subject:'Memo question',message:'Requesting audited summary.'});
 assert.equal(m1.status,201);
 const m2=await call('capital/messages/inv-001/reply',capital,{subject:'Re: Memo question',message:'Shared privately in your portal.'});
 assert.equal(m2.status,201);
 // Capital reply to inv-002 stays invisible to inv-001
 await call('capital/messages/inv-002/reply',capital,{subject:'Private inv-002',message:'Only for Marco.'});
 const p2=await (await call('investor/portfolio',investor)).json();
 assert.equal(p2.messages.some(m=>m.investorId==='inv-002'),false);
 assert.ok(p2.messages.some(m=>m.message==='Shared privately in your portal.'));
});

test('K4: Firebase emulator parity for dual verification, publication snapshot, and private isolation',async()=>{
 const emuPort=32010,emuUrl='http://127.0.0.1:'+emuPort;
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
  const cap=await eSign('capital'),adm=await eSign('admin'),fin=await eSign('finance'),inv=await eSign('investor');

  const ivm=await (await eCall('capital/investments',cap,{
   investorId:'inv-001',entityId:'commissary',equityBps:150,principalCentavos:10000000,indicativeValuationCentavos:11000000,reason:'Emulator verification test'
  })).json();
  assert.equal((await eCall(`capital/investments/${ivm.id}/verify-equity`,adm,{})).status,200);
  assert.equal((await eCall(`capital/investments/${ivm.id}/verify-payment`,fin,{})).status,200);
  assert.equal((await eCall('investor/reports/rep-2026-12-draft',inv)).status,403);
  const p=await (await eCall('investor/portfolio',inv)).json();
  assert.ok(p.investments.some(x=>x.id===ivm.id&&x.status==='approved'));
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
