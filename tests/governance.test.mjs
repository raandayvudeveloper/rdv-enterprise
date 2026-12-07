import {test} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
async function startServer(port){
 let dir=await mkdtemp(join(tmpdir(),'rdv-gov-')),url='http://127.0.0.1:'+port;
 let p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('server timeout')),5000);p.stdout.on('data',()=>{clearTimeout(t);resolve()});p.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))})});
 let call=(path,cookie='',data)=>fetch(url+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
 let sign=async account=>{let r=await call('login','',{account,password:'RDV-demo-only'});assert.equal(r.status,200,`login ${account}`);return r.headers.get('set-cookie').split(';')[0]};
 let stop=async()=>{p.kill();await new Promise(r=>p.once('exit',r));await rm(dir,{recursive:true,force:true});};
 return {call,sign,stop};
}
const reason='Governance test change';

test('entity changes need a second superadmin and reject stale or decided requests',async()=>{
 let s=await startServer(31988);
 try{
  let {call,sign}=s,admin=await sign('admin'),admin2=await sign('admin2'),gm=await sign('gm');
  assert.equal((await call('entities/logistics/change-requests',gm,{name:'Logistics Test Corp',ownershipBps:9000,reason})).status,403);
  let r=await call('entities/logistics/change-requests',admin,{name:'Logistics Test Corp',ownershipBps:9000,reason});
  assert.equal(r.status,201);
  let {id}=await r.json();
  assert.equal((await call(`approvals/${id}/approve`,admin,{})).status,403);
  assert.equal((await call(`approvals/${id}/approve`,admin2,{})).status,200);
  let entity=(await (await call('entities',admin)).json()).find(e=>e.id==='logistics');
  assert.deepEqual([entity.name,entity.ownershipBps],['Logistics Test Corp',9000]);
  assert.equal((await call(`approvals/${id}/approve`,admin2,{})).status,409);
  let audit=(await (await call('audit',admin)).json()).map(a=>a.action);
  assert.ok(audit.includes('entity.change.requested')&&audit.includes('entity.change.approved'));

  let a=await (await call('entities/realestate/change-requests',admin,{name:'Real Estate Alpha',ownershipBps:5000,reason})).json();
  let b=await (await call('entities/realestate/change-requests',admin,{name:'Real Estate Beta',ownershipBps:6000,reason})).json();
  assert.equal((await call(`approvals/${a.id}/approve`,admin2,{})).status,200);
  assert.equal((await call(`approvals/${b.id}/approve`,admin2,{})).status,409);

  let c=await (await call('entities/commissary/change-requests',admin,{name:'Commissary Gamma',ownershipBps:1000,reason})).json();
  assert.equal((await call(`approvals/${c.id}/reject`,admin2,{})).status,400);
  assert.equal((await call(`approvals/${c.id}/reject`,admin2,{reason:'Not supported by documents'})).status,200);
  assert.equal((await call(`approvals/${c.id}/approve`,admin2,{})).status,409);
  let statuses=Object.fromEntries((await (await call('approvals',admin)).json()).map(x=>[x.id,x.status]));
  assert.equal(statuses[id],'approved');assert.equal(statuses[a.id],'approved');assert.equal(statuses[b.id],'pending');assert.equal(statuses[c.id],'rejected');

  assert.equal((await call('entities/logistics/change-requests',admin,{name:'ab',ownershipBps:9000,reason})).status,400);
  assert.equal((await call('entities/logistics/change-requests',admin,{name:'Valid Name',ownershipBps:10001,reason})).status,400);
  assert.equal((await call('entities/logistics/change-requests',admin,{name:'Valid Name',ownershipBps:9000,reason:'x'})).status,400);
  assert.equal((await call('entities/missing/change-requests',admin,{name:'Valid Name',ownershipBps:9000,reason})).status,404);
  assert.equal((await call('approvals',gm)).status,403);
 }finally{await s.stop();}
});

test('multiple grants apply immediately to existing sessions and are validated and audited',async()=>{
 let s=await startServer(31989);
 try{
  let {call,sign}=s,admin=await sign('admin'),manager=await sign('manager'),gm=await sign('gm');
  let set=(account,grants,cookie=admin)=>call(`accounts/${account}/grants`,cookie,{grants,reason});
  assert.equal((await call('modules/customer',manager)).status,403);
  assert.equal((await set('manager',[{role:'manager',branchIds:['ozamiz-main']},{role:'marketing',branchIds:[]}])).status,200);
  assert.equal((await call('modules/customer',manager)).status,200);
  assert.equal((await (await call('branches',manager)).json()).length,1);
  let me=await (await call('me',manager)).json();
  assert.deepEqual(me.user.roles,['manager','marketing']);
  assert.equal((await set('manager',[{role:'marketing',branchIds:['ozamiz-main']}])).status,400);
  assert.equal((await set('manager',[{role:'manager',branchIds:[]}])).status,400);
  assert.equal((await set('manager',[{role:'pirate',branchIds:[]}])).status,400);
  assert.equal((await set('manager',[{role:'marketing',branchIds:[]},{role:'marketing',branchIds:[]}])).status,400);
  assert.equal((await set('manager',[{role:'manager',branchIds:['nowhere']}])).status,400);
  assert.equal((await set('manager',[{role:'manager',branchIds:['ozamiz-main']}],gm)).status,403);
  assert.equal((await set('admin',[{role:'gm',branchIds:['ozamiz-main']}])).status,403);
  assert.equal((await set('manager',[{role:'manager',branchIds:['ozamiz-main']}])).status,200);
  assert.equal((await call('modules/customer',manager)).status,403);
  assert.equal((await call('accounts/manager/status',admin,{active:false,reason})).status,200);
  assert.equal((await call('me',manager)).status,401);
  assert.equal((await call('accounts/manager/status',admin,{active:true,reason})).status,200);
  let listed=await (await call('accounts',admin)).json();
  assert.equal(listed.length,16);assert.ok(listed.every(a=>!('password' in a)));
  assert.equal((await call('accounts',gm)).status,403);
  let actions=(await (await call('audit',admin)).json()).map(a=>a.action);
  assert.ok(actions.includes('account.grants.changed')&&actions.includes('account.status.changed'));
  assert.ok(actions.includes('access.denied'));
  assert.equal((await set('manager',[{role:'manager',branchIds:['ozamiz-main'],expiresAt:'2020-01-01'}])).status,400);
  assert.equal((await set('manager',[{role:'manager',branchIds:['ozamiz-main'],expiresAt:'2099-12-31'}])).status,200);
  let kept=(await (await call('accounts',admin)).json()).find(a=>a.id==='manager');
  assert.equal(kept.grants[0].expiresAt,'2099-12-31');
  let reSigned=await sign('manager');
  assert.equal((await call('modules/customer',reSigned)).status,403);
  assert.equal((await set('manager',[{role:'manager',branchIds:['ozamiz-main']}])).status,200);
 }finally{await s.stop();}
});
