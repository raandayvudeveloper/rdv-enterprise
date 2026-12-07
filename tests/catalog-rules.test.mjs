import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';

let server,dir,url;
const port=31995;
const call=(path,cookie='',data)=>fetch(url+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
const sign=async account=>{const r=await call('login','',{account,password:'RDV-demo-only'});assert.equal(r.status,200,`login ${account}`);return r.headers.get('set-cookie').split(';')[0]};
const sale=(cookie,saleId,qty,itemId='hot-americano',branchId='ozamiz-main')=>call('sales',cookie,{saleId,branchId,lines:[{itemId,qty}]});

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-rules-'));url='http://127.0.0.1:'+port;
 server=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('server timeout')),5000);server.stdout.on('data',()=>{clearTimeout(t);resolve()});server.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))})});
});
after(async()=>{server.kill();await new Promise(r=>server.once('exit',r));await rm(dir,{recursive:true,force:true});});

test('balances always equal the ledger, even with sales, refunds and counts interleaved',async()=>{
 const manager=await sign('manager'),commissary=await sign('commissary'),gm=await sign('gm');
 for(const id of ['inv-sale-01','inv-sale-02','inv-sale-03'])assert.equal((await sale(manager,id,3)).status,201);
 const submitted=await (await call('counts',manager,{branchId:'ozamiz-main',itemId:'espresso-beans',countedQty:4000})).json();
 const results=await Promise.all([
  sale(manager,'inv-sale-04',2),
  sale(manager,'inv-sale-05',5,'iced-americano'),
  call('sales/inv-sale-01/refund',commissary,{reason:'Cup recovered',recoverable:true}),
  call(`counts/${submitted.id}/post`,commissary,{}),
  sale(manager,'inv-sale-06',1)
 ]);
 assert.deepEqual(results.map(r=>r.status),[201,201,200,200,201]);
 for(const item of ['espresso-beans','paper-cup-12oz','lid','ice-cup']){
  const rec=await (await call(`stock/reconciliation?branchId=ozamiz-main&itemId=${item}`,gm)).json();
  assert.equal(rec.balanceMatchesLedger,true,`${item} balance must match ledger`);
 }
});

test('item rename needs a second superadmin; one pending change per item',async()=>{
 const commissary=await sign('commissary'),admin=await sign('admin'),admin2=await sign('admin2'),manager=await sign('manager');
 assert.equal((await call('items/lid/change-requests',manager,{name:'Lid branch try',reason:'branch rename try'})).status,403);
 const first=await (await call('items/lid/change-requests',commissary,{name:'Lid (sample)',reason:'Clearer sample name'})).json();
 assert.equal((await call(`approvals/${first.id}/approve`,commissary,{})).status,403);
 assert.equal((await call(`approvals/${first.id}/approve`,admin,{})).status,200);
 const cat=await (await call('catalog',admin)).json();
 assert.equal(cat.items.find(i=>i.id==='lid').name,'Lid (sample)');
 const pending=await call('items/lid/change-requests',commissary,{name:'Lid (pending)',reason:'First pending request'});
 assert.equal(pending.status,201);
 const pendingId=(await pending.json()).id;
 assert.equal((await call('items/lid/change-requests',admin,{name:'Lid (second)',reason:'Second while pending'})).status,409);
 assert.equal((await call(`approvals/${pendingId}/approve`,admin2,{})).status,200);
 assert.equal((await (await call('catalog',admin)).json()).items.find(i=>i.id==='lid').name,'Lid (pending)');
 const selfReq=await (await call('items/lid/change-requests',admin,{name:'Lid (final)',reason:'Admin requests rename'})).json();
 assert.equal((await call(`approvals/${selfReq.id}/approve`,admin,{})).status,403);
 assert.equal((await call(`approvals/${selfReq.id}/approve`,admin2,{})).status,200);
 assert.equal((await (await call('catalog',admin)).json()).items.find(i=>i.id==='lid').name,'Lid (final)');
});
