import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {manilaDate} from '../src/domain.mjs';

let server,dir,url;
const port=31996;
const call=(path,cookie='',data)=>fetch(url+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
const sign=async account=>{const r=await call('login','',{account,password:'RDV-demo-only'});assert.equal(r.status,200,`login ${account}`);return r.headers.get('set-cookie').split(';')[0]};

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-pos-'));url='http://127.0.0.1:'+port;
 server=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('server timeout')),5000);server.stdout.on('data',()=>{clearTimeout(t);resolve()});server.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))})});
});
after(async()=>{server.kill();await new Promise(r=>server.once('exit',r));await rm(dir,{recursive:true,force:true});});

test('cash sale: change is calculated; short or invalid tender is refused',async()=>{
 const manager=await sign('manager');
 const paid=await call('sales',manager,{saleId:'pos-cash-01',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'cash',tenderedCentavos:30000}});
 assert.equal(paid.status,201);
 const body=await paid.json();
 assert.equal(body.totalCentavos,24000);
 assert.deepEqual(body.payment,{method:'cash',tenderedCentavos:30000,changeCentavos:6000});
 assert.equal((await call('sales',manager,{saleId:'pos-cash-02',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'cash',tenderedCentavos:20000}})).status,400);
 assert.equal((await call('sales',manager,{saleId:'pos-cash-03',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'card',tenderedCentavos:20000}})).status,400);
 assert.equal((await call('sales',manager,{saleId:'pos-cash-04',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:12000.5}})).status,400);
});
test('retrying a paid sale does not charge or deduct twice',async()=>{
 const manager=await sign('manager');
 const retry=await call('sales',manager,{saleId:'pos-cash-01',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}],payment:{method:'cash',tenderedCentavos:30000}});
 assert.equal(retry.status,200);
 assert.equal((await retry.json()).replayed,true);
});
test('daily report counts orders, refunds and net for the business date',async()=>{
 const manager=await sign('manager'),admin=await sign('admin');
 const date=manilaDate();
 const before=await (await call(`reports/daily?branchId=ozamiz-main&date=${date}`,manager)).json();
 assert.equal(before.orders,1);
 assert.equal(before.grossCentavos,24000);
 assert.equal(before.netCentavos,24000);
 assert.equal((await call('sales/pos-cash-01/refund',manager,{reason:'Customer returned order',recoverable:false})).status,200);
 const after=await (await call(`reports/daily?branchId=ozamiz-main&date=${date}`,manager)).json();
 assert.equal(after.refundedOrders,1);
 assert.equal(after.refundsCentavos,24000);
 assert.equal(after.netCentavos,0);
 assert.equal((await call(`reports/daily?branchId=ozamiz-main&date=${date}`,admin)).status,200);
});
test('report scope: branch staff see their own branch only; bad dates refused',async()=>{
 const manager=await sign('manager'),cashier=await sign('cashier'),gm=await sign('gm'),marketing=await sign('marketing');
 const date=manilaDate();
 assert.equal((await call(`reports/daily?branchId=city-court&date=${date}`,manager)).status,403);
 assert.equal((await call(`reports/daily?branchId=city-court&date=${date}`,cashier)).status,403);
 assert.equal((await call(`reports/daily?branchId=city-court&date=${date}`,gm)).status,200);
 assert.equal((await call(`reports/daily?branchId=ozamiz-main&date=${date}`,marketing)).status,403);
 assert.equal((await call('reports/daily?branchId=ozamiz-main&date=2026-13-01',manager)).status,400);
});
test('a sale without payment still posts (existing stock flow)',async()=>{
 const cashier=await sign('cashier');
 const r=await call('sales',cashier,{saleId:'pos-unpaid-01',branchId:'ozamiz-main',lines:[{itemId:'iced-americano',qty:1}]});
 assert.equal(r.status,201);
 assert.equal((await r.json()).payment,null);
});
