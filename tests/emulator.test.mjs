import {test} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
const reachable=url=>fetch(url).then(()=>true,()=>false);
const emulatorsUp=(await Promise.all(['http://127.0.0.1:8080','http://127.0.0.1:9099'].map(reachable))).every(Boolean);
test('firebase emulator: sign-in, two-person approval, access change, denial audit',{skip:emulatorsUp?false:'Firebase emulators not running (start with npm run emulators)',timeout:120000},async()=>{
 const port=31990,url='http://127.0.0.1:'+port,reason='Emulator test change';
 const p=spawn(process.execPath,['scripts/firebase-dev.mjs'],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
 try{
  await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('server timeout')),60000);p.stdout.on('data',()=>{clearTimeout(t);resolve()});p.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))})});
  const call=(path,cookie='',data)=>fetch(url+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
  const sign=async account=>{let r=await call('login','',{account,password:'RDV-demo-only'});assert.equal(r.status,200,`login ${account}`);return r.headers.get('set-cookie').split(';')[0]};
  const admin=await sign('admin'),admin2=await sign('admin2'),gm=await sign('gm');
  const entity=(await (await call('entities',admin)).json()).find(e=>e.id==='commissary');
  const created=await call('entities/commissary/change-requests',admin,{name:entity.name,ownershipBps:entity.ownershipBps??0,reason});
  assert.equal(created.status,201);
  const {id}=await created.json();
  assert.equal((await call(`approvals/${id}/approve`,gm,{})).status,403);
  assert.equal((await call(`approvals/${id}/approve`,admin,{})).status,403);
  assert.equal((await call(`approvals/${id}/approve`,admin2,{})).status,200);
  assert.equal((await call(`approvals/${id}/approve`,admin2,{})).status,409);
  const accounts=await (await call('accounts',admin)).json();
  const current=accounts.find(a=>a.id==='manager');
  assert.equal((await call('accounts/manager/grants',admin,{grants:current.grants,reason})).status,200);
  assert.equal((await call('accounts/admin/grants',admin,{grants:[{role:'superadmin',branchIds:[]}],reason})).status,403);
  assert.equal((await call('accounts',gm)).status,403);
  const actions=(await (await call('audit',admin)).json()).map(a=>a.action);
  for(const action of ['entity.change.approved','account.grants.changed','access.denied'])assert.ok(actions.includes(action),action);
 }finally{p.kill();await new Promise(r=>p.once('exit',r));}
});
