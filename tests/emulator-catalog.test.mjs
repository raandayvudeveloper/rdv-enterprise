import {test} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
const reachable=url=>fetch(url).then(()=>true,()=>false);
const emulatorsUp=(await Promise.all(['http://127.0.0.1:8080','http://127.0.0.1:9099'].map(reachable))).every(Boolean);
test('A16 (emulator): sale consumes stock once through Firestore; retry is a replay; branch scope enforced',{skip:emulatorsUp?false:'Firebase emulators not running (start with npm run emulators)',timeout:120000},async()=>{
 const port=31994,url='http://127.0.0.1:'+port;
 const p=spawn(process.execPath,['scripts/firebase-dev.mjs'],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
 try{
  await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('server timeout')),60000);p.stdout.on('data',()=>{clearTimeout(t);resolve()});p.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))})});
  const call=(path,cookie='',data)=>fetch(url+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
  const sign=async account=>{const r=await call('login','',{account,password:'RDV-demo-only'});assert.equal(r.status,200,`login ${account}`);return r.headers.get('set-cookie').split(';')[0]};
  const manager=await sign('manager'),gm=await sign('gm');
  const beansOf=async()=>(await (await call('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='espresso-beans').balance;
  const before=await beansOf();
  const saleId=`sale-emu-${Date.now()}`;
  const first=await call('sales',manager,{saleId,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}]});
  assert.equal(first.status,201);
  assert.equal((await first.json()).totalCentavos,24000);
  assert.equal(await beansOf(),before-40);
  const retry=await call('sales',manager,{saleId,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}]});
  assert.equal(retry.status,200);
  assert.equal((await retry.json()).replayed,true);
  assert.equal(await beansOf(),before-40);
  assert.equal((await call('sales',gm,{saleId:saleId+'-gm',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}]})).status,403);
 }finally{p.kill();await new Promise(r=>p.once('exit',r));}
});
