import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {catalogSeed,resolveSale,versionAt,balanceOf,reconciliation,assertItem,assertWhole} from '../src/catalog.mjs';
import {manilaDate} from '../src/domain.mjs';

const seed=catalogSeed();
const hotBoms=seed.boms.filter(b=>b.itemId==='hot-americano');

test('A1: item master accepts known units and types only; quantities are whole numbers',()=>{
 assert.throws(()=>assertItem({id:'milk-test',name:'Milk',unit:'kg',type:'ingredient'}));
 assert.throws(()=>assertItem({id:'milk-test',name:'Milk',unit:'g',type:'liquid'}));
 assert.doesNotThrow(()=>assertItem({id:'milk-test',name:'Milk',unit:'g',type:'ingredient'}));
 assert.throws(()=>assertWhole(20.5,100000));
 assert.throws(()=>assertWhole(1.5,100));
 assert.doesNotThrow(()=>assertWhole(20,100000));
});
test('A3 (domain): ten Hot Americanos consume 200 g beans, 10 cups and 10 lids',()=>{
 const r=resolveSale([{itemId:'hot-americano',qty:10}],seed.items,seed.boms,seed.prices,'2026-12-06');
 const map=Object.fromEntries(r.consumption.map(c=>[c.itemId,c.qty]));
 assert.deepEqual(map,{'espresso-beans':200,'paper-cup-12oz':10,lid:10});
 assert.equal(r.totalCentavos,120000);
});
test('A2/A6 (domain): published versions are picked by effective date; earlier sales keep their version',()=>{
 const v2={id:'bom:hot-americano:2',itemId:'hot-americano',version:2,effectiveDate:'2026-12-10',status:'published',components:[{itemId:'espresso-beans',qty:18},{itemId:'paper-cup-12oz',qty:1},{itemId:'lid',qty:1}]};
 const boms=[...hotBoms,v2];
 assert.equal(versionAt(boms,'hot-americano','2026-12-09').id,'bom:hot-americano:1');
 assert.equal(versionAt(boms,'hot-americano','2026-12-10').id,'bom:hot-americano:2');
 const draftOnly={...v2,status:'draft'};
 assert.equal(versionAt([...hotBoms,draftOnly],'hot-americano','2026-12-31').id,'bom:hot-americano:1');
});
test('A14 (domain): reconciliation example: 5000 opening minus 4000 used = 1000 theoretical; zero count shows a 1000 g gap',()=>{
 const movements=[{branchId:'ozamiz-main',itemId:'espresso-beans',qtyDelta:5000,reason:'opening'},{branchId:'ozamiz-main',itemId:'espresso-beans',qtyDelta:-4000,reason:'sale'}];
 assert.equal(reconciliation(movements,[],{balance:1000},'ozamiz-main','espresso-beans').balance,1000);
 const posted={id:'c1',branchId:'ozamiz-main',itemId:'espresso-beans',countedQty:0,theoreticalQty:1000,varianceQty:-1000,postedAt:'2026-12-06T10:00:00.000Z',status:'posted'};
 const r=reconciliation(movements,[posted],{balance:0},'ozamiz-main','espresso-beans');
 assert.equal(r.gapFlag,true);
 assert.equal(r.latestCount.varianceQty,-1000);
 const clean={...posted,countedQty:1000,theoreticalQty:1000,varianceQty:0};
 assert.equal(reconciliation(movements,[clean],{balance:1000},'ozamiz-main','espresso-beans').gapFlag,false);
});
test('sample seed: every branch has opening stock for all four stock items',()=>{
 assert.equal(seed.stockMovements.length,40);
 assert.equal(balanceOf(seed.stockMovements,'danao','espresso-beans'),5000);
});

let server,dir,url;
const call=(path,cookie='',data)=>fetch(url+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
const sign=async account=>{const r=await call('login','',{account,password:'RDV-demo-only'});assert.equal(r.status,200,`login ${account}`);return r.headers.get('set-cookie').split(';')[0]};
const stock=async(cookie,branchId)=>Object.fromEntries((await (await call(`stock/balances?branchId=${branchId}`,cookie)).json()).rows.map(r=>[r.itemId,r.balance]));
const port=31993;
before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-cat-'));url='http://127.0.0.1:'+port;
 server=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('server timeout')),5000);server.stdout.on('data',()=>{clearTimeout(t);resolve()});server.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))})});
});
after(async()=>{server.kill();await new Promise(r=>server.once('exit',r));await rm(dir,{recursive:true,force:true});});

test('A11/A12: branch roles cannot change catalog, balances or approvals; reads are branch-scoped',async()=>{
 const manager=await sign('manager'),admin=await sign('admin'),commissary=await sign('commissary');
 assert.equal((await call('items',manager,{id:'milk-test',name:'Milk',unit:'g',type:'ingredient',reason:'x'})).status,403);
 assert.equal((await call('items/hot-americano/prices',manager,{effectiveDate:manilaDate(),priceCentavos:9900,reason:'branch price try'})).status,403);
 assert.equal((await call('items/hot-americano/boms',manager,{effectiveDate:manilaDate(),components:[{itemId:'espresso-beans',qty:1}],reason:'branch recipe try'})).status,403);
 assert.equal((await call('catalog/boms/bom:hot-americano:1/publish-requests',manager,{reason:'branch publish try'})).status,403);
 assert.equal((await call('stock/balances?branchId=city-court',manager)).status,403);
 assert.equal((await call('stock/balances?branchId=ozamiz-main',manager)).status,200);
 const audit=(await (await call('audit',admin)).json()).filter(a=>a.action==='access.denied');
 assert.ok(audit.length>=5);
 assert.equal((await call('items',commissary,{id:'bad id',name:'Bad',unit:'g',type:'ingredient',reason:'x'})).status,400);
 assert.equal((await call('items',commissary,{id:'milk-test',name:'Milk',unit:'kg',type:'ingredient',reason:'x'})).status,400);
});
test('A2: published recipes cannot be edited in place; no mutation route exists',async()=>{
 const admin=await sign('admin');
 assert.equal((await call('boms/bom:hot-americano:1',admin,{components:[{itemId:'espresso-beans',qty:1}]})).status,403);
 const cat=await (await call('catalog',admin)).json();
 assert.equal(cat.boms.find(b=>b.id==='bom:hot-americano:1').components.find(c=>c.itemId==='espresso-beans').qty,20);
 assert.equal((await call('catalog/boms/bom:hot-americano:1/publish-requests',await sign('commissary'),{reason:'already published'})).status,409);
});
test('A3/A4: ten Hot Americanos post once; a retried saleId returns the stored result with no double deduction',async()=>{
 const manager=await sign('manager');
 const first=await call('sales',manager,{saleId:'sale-test-01',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:10}]});
 assert.equal(first.status,201);
 const body=await first.json();
 assert.equal(body.totalCentavos,120000);
 assert.deepEqual(Object.fromEntries(body.consumption.map(c=>[c.itemId,c.qty])),{'espresso-beans':200,'paper-cup-12oz':10,lid:10});
 let bal=await stock(manager,'ozamiz-main');
 assert.deepEqual([bal['espresso-beans'],bal['paper-cup-12oz'],bal.lid],[4800,490,490]);
 const retry=await call('sales',manager,{saleId:'sale-test-01',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:10}]});
 assert.equal(retry.status,200);
 assert.equal((await retry.json()).replayed,true);
 bal=await stock(manager,'ozamiz-main');
 assert.deepEqual([bal['espresso-beans'],bal['paper-cup-12oz'],bal.lid],[4800,490,490]);
});
test('A5: concurrent sales with different ids are both recorded',async()=>{
 const manager=await sign('manager');
 const [a,b]=await Promise.all([call('sales',manager,{saleId:'sale-test-02',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}]}),call('sales',manager,{saleId:'sale-test-03',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}]})]);
 assert.equal(a.status,201);assert.equal(b.status,201);
 const bal=await stock(manager,'ozamiz-main');
 assert.equal(bal['espresso-beans'],4740);
});
test('A6/A15: a new price applies only from its effective date; self-approval refused',async()=>{
 const commissary=await sign('commissary'),admin=await sign('admin'),admin2=await sign('admin2'),manager=await sign('manager');
 const draft=await call('items/hot-americano/prices',commissary,{effectiveDate:manilaDate(),priceCentavos:13500,reason:'Sample price increase'});
 assert.equal(draft.status,201);
 const draftId=(await draft.json()).id;
 const request=await call(`catalog/prices/${encodeURIComponent(draftId)}/publish-requests`,commissary,{reason:'Publish sample price'});
 assert.equal(request.status,201);
 const requestId=(await request.json()).id;
 assert.equal((await call(`approvals/${requestId}/approve`,commissary,{})).status,403);
 assert.equal((await call(`approvals/${requestId}/approve`,admin,{})).status,200);
 const sale=await call('sales',manager,{saleId:'sale-test-04',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}]});
 assert.equal((await sale.json()).totalCentavos,13500);
 const earlier=await call('sales',manager,{saleId:'sale-test-05',branchId:'ozamiz-main',lines:[{itemId:'iced-americano',qty:1}]});
 assert.equal((await earlier.json()).totalCentavos,13000);
 const icedDraft=await (await call('items/iced-americano/prices',commissary,{effectiveDate:manilaDate(),priceCentavos:14000,reason:'Iced sample price'})).json();
 const icedRequest=await (await call(`catalog/prices/${encodeURIComponent(icedDraft.id)}/publish-requests`,admin,{reason:'Admin requests publish'})).json();
 assert.equal((await call(`approvals/${icedRequest.id}/approve`,admin,{})).status,403);
 assert.equal((await call(`approvals/${icedRequest.id}/approve`,admin2,{})).status,200);
});
test('A7/A8: iced variant uses its own recipe; short stock is accepted and flagged',async()=>{
 const manager=await sign('manager');
 const iced=await call('sales',manager,{saleId:'sale-test-05b',branchId:'ozamiz-main',lines:[{itemId:'iced-americano',qty:1}]});
 const icedBody=await iced.json();
 assert.ok(icedBody.consumption.some(c=>c.itemId==='ice-cup'&&c.qty===1));
 let shorted=null;
 for(const n of [6,7,8]){
  const r=await call('sales',manager,{saleId:`sale-test-0${n}`,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:100}]});
  assert.equal(r.status,201);
  const body=await r.json();
  if(body.shortStock.length)shorted=body.shortStock;
 }
 assert.ok(shorted,'a short-stock flag is expected');
 assert.deepEqual(shorted.find(x=>x.itemId==='espresso-beans').balanceAfter,-1320);
});
test('A9/A10: refunds restore stock only when recoverable and by central roles; repeats refused',async()=>{
 const manager=await sign('manager'),commissary=await sign('commissary');
 const before=await stock(manager,'ozamiz-main');
 const notRecoverable=await call('sales/sale-test-01/refund',manager,{reason:'Customer refund, cup not recoverable',recoverable:false});
 assert.equal(notRecoverable.status,200);
 assert.equal((await notRecoverable.json()).restored,false);
 assert.deepEqual(await stock(manager,'ozamiz-main'),before);
 assert.equal((await call('sales/sale-test-01/refund',manager,{reason:'Second refund attempt',recoverable:false})).status,409);
 const sale=await call('sales',manager,{saleId:'sale-test-09',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}]});
 assert.equal(sale.status,201);
 assert.equal((await call('sales/sale-test-09/refund',manager,{reason:'Branch tries to restore',recoverable:true})).status,403);
 const restored=await call('sales/sale-test-09/refund',commissary,{reason:'Cup physically recovered',recoverable:true});
 assert.equal((await restored.json()).restored,true);
 const after=await stock(manager,'ozamiz-main');
 assert.equal(after['espresso-beans'],before['espresso-beans']-20+20);
});
test('A13: count submitted by branch changes nothing until central posts; posting records variance',async()=>{
 const manager=await sign('manager'),commissary=await sign('commissary'),gm=await sign('gm');
 const beans=(await stock(manager,'ozamiz-main'))['espresso-beans'];
 const submitted=await call('counts',manager,{branchId:'ozamiz-main',itemId:'espresso-beans',countedQty:2000});
 assert.equal(submitted.status,201);
 const id=(await submitted.json()).id;
 assert.equal((await stock(manager,'ozamiz-main'))['espresso-beans'],beans);
 assert.equal((await call(`counts/${id}/post`,manager,{})).status,403);
 const posted=await call(`counts/${id}/post`,commissary,{});
 const body=await posted.json();
 assert.equal(posted.status,200);
 assert.equal(body.theoreticalQty,beans);
 assert.equal(body.varianceQty,2000-beans);
 assert.equal((await stock(manager,'ozamiz-main'))['espresso-beans'],2000);
 const rec=await (await call('stock/reconciliation?branchId=ozamiz-main&itemId=espresso-beans',gm)).json();
 assert.equal(rec.balance,2000);
 assert.equal(rec.gapFlag,true);
 assert.equal(rec.latestCount.varianceQty,2000-beans);
 assert.equal((await call(`counts/${id}/post`,commissary,{})).status,409);
});
test('A12/GM: GM reads assigned stores only and cannot sell',async()=>{
 const gm=await sign('gm');
 assert.equal((await call('stock/balances?branchId=city-court',gm)).status,200);
 assert.equal((await call('sales',gm,{saleId:'sale-test-10',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}]})).status,403);
});
test('A2/A15: a published v2 recipe applies to later sales only',async()=>{
 const commissary=await sign('commissary'),admin=await sign('admin'),manager=await sign('manager');
 const draft=await (await call('items/hot-americano/boms',commissary,{effectiveDate:manilaDate(),components:[{itemId:'espresso-beans',qty:18},{itemId:'paper-cup-12oz',qty:1},{itemId:'lid',qty:1}],reason:'Sample recipe v2'})).json();
 const request=await (await call(`catalog/boms/${encodeURIComponent(draft.id)}/publish-requests`,commissary,{reason:'Publish sample recipe'})).json();
 assert.equal((await call(`approvals/${request.id}/approve`,admin,{})).status,200);
 const before=(await stock(manager,'ozamiz-main'))['espresso-beans'];
 const sale=await call('sales',manager,{saleId:'sale-test-11',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}]});
 assert.equal(sale.status,201);
 assert.equal((await stock(manager,'ozamiz-main'))['espresso-beans'],before-18);
});
