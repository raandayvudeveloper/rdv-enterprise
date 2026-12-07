import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {manilaDate} from '../src/domain.mjs';

let server,dir,url;
const port=31997;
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
const stock=async(cookie,branchId)=>Object.fromEntries((await (await call(`stock/balances?branchId=${branchId}`,cookie)).json()).rows.map(r=>[r.itemId,r.balance]));

before(async()=>{
  dir=await mkdtemp(join(tmpdir(),'rdv-pos-pilot-'));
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

test('P1: terminal sign-in and order/sale creation are branch-scoped and audited',async()=>{
  const admin=await sign('admin'),cashier=await sign('cashier');
  const created=await call('terminals',admin,{id:'city-counter-1',branchId:'city-court',name:'City Counter 1'});
  assert.equal(created.status,201);
  assert.equal((await call('terminals?branchId=city-court',cashier)).status,403);
  assert.equal((await call('orders',cashier,{branchId:'ozamiz-main',terminalId:'city-counter-1',lines:[{itemId:'hot-americano',qty:1}]})).status,403);
  assert.equal((await call('sales',cashier,{saleId:'p1-cross-term-01',branchId:'ozamiz-main',terminalId:'city-counter-1',lines:[{itemId:'hot-americano',qty:1}]})).status,403);
  assert.equal((await call('terminals/ozamiz-counter-2/status',admin,{active:false,reason:'Terminal maintenance'})).status,200);
  assert.equal((await call('orders',cashier,{branchId:'ozamiz-main',terminalId:'ozamiz-counter-2',lines:[{itemId:'hot-americano',qty:1}]})).status,400);
  const audit=(await (await call('audit',admin)).json()).filter(a=>a.action==='access.denied');
  assert.ok(audit.length>=3);
});

test('P2/P3/P6: open/held orders and void-before-payment leave zero stock or journal impact',async()=>{
  const cashier=await sign('cashier'),manager=await sign('manager');
  const before=await stock(manager,'ozamiz-main');
  const date=manilaDate();
  const opened=await call('orders',cashier,{
    orderId:'order-void-01',
    branchId:'ozamiz-main',
    terminalId:'ozamiz-counter-1',
    orderType:'dine-in',
    note:'Table 03',
    lines:[{itemId:'iced-americano',qty:2,modifiers:'Less ice'}]
  });
  assert.equal(opened.status,201);
  assert.deepEqual(await stock(manager,'ozamiz-main'),before);
  assert.equal((await (await call(`journal?branchId=ozamiz-main&date=${date}`,manager)).json()).length,0);
  assert.equal((await (await call('tickets?branchId=ozamiz-main',cashier)).json()).length,0);

  const voided=await call('orders/order-void-01/void',cashier,{reason:'Customer changed mind before payment'});
  assert.equal(voided.status,200);
  assert.equal((await voided.json()).status,'voided');
  assert.equal((await call('orders/order-void-01/void',cashier,{reason:'Duplicate void attempt'})).status,409);
  assert.equal((await call('orders/order-void-01/pay',cashier,{payment:{method:'cash',tenderedCentavos:30000}})).status,409);
  assert.deepEqual(await stock(manager,'ozamiz-main'),before);
  assert.equal((await (await call(`journal?branchId=ozamiz-main&date=${date}`,manager)).json()).length,0);
  const rep=await (await call(`reports/daily?branchId=ozamiz-main&date=${date}`,manager)).json();
  assert.equal(rep.voidedOrders,1);
  assert.equal(rep.orders,0);
});

test('P4/P5: 10 Hot Americanos end-to-end (order -> pay -> retry -> KDS -> stock -> balanced journal)',async()=>{
  const cashier=await sign('cashier'),manager=await sign('manager'),kitchen=await sign('kitchen');
  const date=manilaDate();
  const before=await stock(manager,'ozamiz-main');

  const ord=await call('orders',cashier,{
    orderId:'order-hot10-01',
    branchId:'ozamiz-main',
    terminalId:'ozamiz-counter-1',
    orderType:'takeaway',
    lines:[{itemId:'hot-americano',qty:10,modifiers:'Extra hot'}]
  });
  assert.equal(ord.status,201);

  const paid=await call('orders/order-hot10-01/pay',cashier,{payment:{method:'cash',tenderedCentavos:150000}});
  assert.equal(paid.status,201);
  const body=await paid.json();
  assert.equal(body.totalCentavos,120000);
  assert.deepEqual(body.payment,{method:'cash',tenderedCentavos:150000,changeCentavos:30000});

  const retry=await call('orders/order-hot10-01/pay',cashier,{payment:{method:'cash',tenderedCentavos:150000}});
  assert.equal(retry.status,200);
  assert.equal((await retry.json()).replayed,true);

  // Void after payment refused (409)
  assert.equal((await call('orders/order-hot10-01/void',cashier,{reason:'Cannot void paid order'})).status,409);

  // Stock deducted exactly once
  const after=await stock(manager,'ozamiz-main');
  assert.equal(after['espresso-beans'],before['espresso-beans']-200);
  assert.equal(after['paper-cup-12oz'],before['paper-cup-12oz']-10);
  assert.equal(after.lid,before.lid-10);

  // Balanced journal entry created once
  const journal=await (await call(`journal?branchId=ozamiz-main&date=${date}`,manager)).json();
  assert.equal(journal.length,1);
  assert.equal(journal[0].taxStatus,'not configured');
  const debits=journal[0].lines.reduce((t,l)=>t+l.debitCentavos,0);
  const credits=journal[0].lines.reduce((t,l)=>t+l.creditCentavos,0);
  assert.equal(debits,120000);
  assert.equal(credits,120000);

  // P10: KDS kitchen role sees open ticket, marks prepared without changing stock
  const tickets=await (await call('tickets?branchId=ozamiz-main',kitchen)).json();
  assert.equal(tickets.length,1);
  assert.equal(tickets[0].lines[0].modifiers,'Extra hot');
  assert.equal((await call(`tickets/${encodeURIComponent(tickets[0].id)}/prepared`,kitchen,{})).status,200);
  assert.equal((await call(`tickets/${encodeURIComponent(tickets[0].id)}/prepared`,kitchen,{})).status,409);
  assert.deepEqual(await stock(manager,'ozamiz-main'),after);
});

test('P7/P8/P11: refund reverses journal, period lock blocks sales/refunds, role isolation enforced',async()=>{
  const cashier=await sign('cashier'),manager=await sign('manager'),kitchen=await sign('kitchen'),finance=await sign('finance'),commissary=await sign('commissary'),gm=await sign('gm');
  const date=manilaDate();

  // Role isolation checks
  assert.equal((await call(`journal?branchId=ozamiz-main&date=${date}`,cashier)).status,403);
  assert.equal((await call(`closings?branchId=ozamiz-main`,cashier)).status,403);
  assert.equal((await call(`journal?branchId=ozamiz-main&date=${date}`,commissary)).status,403);
  assert.equal((await call(`reports/daily?branchId=ozamiz-main&date=${date}`,commissary)).status,403);
  assert.equal((await call(`journal?branchId=ozamiz-main&date=${date}`,finance)).status,200);
  assert.equal((await call(`reports/daily?branchId=ozamiz-main&date=${date}`,finance)).status,200);
  assert.equal((await call('modules/customer',finance)).status,403);
  assert.equal((await call('modules/customer',kitchen)).status,403);
  assert.equal((await call('tickets?branchId=city-court',kitchen)).status,403);
  assert.equal((await call('sales',kitchen,{saleId:'kitchen-sale-01',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}]})).status,403);
  assert.equal((await call(`journal?branchId=ozamiz-main&date=${date}`,kitchen)).status,403);
  assert.equal((await call(`sales?branchId=city-court&date=${date}`,manager)).status,403);
  assert.equal((await call(`sales?branchId=city-court&date=${date}`,gm)).status,200);

  // P7: refund creates balanced reversing journal entry; original unchanged
  const refund=await call('sales/order-hot10-01/refund',manager,{reason:'Customer spilled drink at counter',recoverable:false});
  assert.equal(refund.status,200);
  const journal=await (await call(`journal?branchId=ozamiz-main&date=${date}`,finance)).json();
  assert.equal(journal.length,2);
  for(const je of journal){
    const d=je.lines.reduce((t,l)=>t+l.debitCentavos,0);
    const c=je.lines.reduce((t,l)=>t+l.creditCentavos,0);
    assert.equal(d,c);
  }

  // P8: only manager/superadmin can close day; closing locks sales/payments/refunds
  assert.equal((await call('closings',cashier,{branchId:'ozamiz-main',date,reason:'Cashier close attempt'})).status,403);
  assert.equal((await call('closings',commissary,{branchId:'ozamiz-main',date,reason:'Commissary close attempt'})).status,403);
  assert.equal((await call('closings',manager,{branchId:'ozamiz-main',date,reason:'End of day cash drawer verified'})).status,201);
  assert.equal((await call('closings',manager,{branchId:'ozamiz-main',date,reason:'Duplicate close'})).status,409);

  assert.equal((await call('sales',cashier,{saleId:'after-close-01',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],payment:{method:'cash',tenderedCentavos:15000}})).status,409);
  const openAfterClose=await call('orders',cashier,{orderId:'after-close-ord-01',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}]});
  assert.equal(openAfterClose.status,201);
  assert.equal((await call('orders/after-close-ord-01/pay',cashier,{payment:{method:'cash',tenderedCentavos:15000}})).status,409);
  const report=await (await call(`reports/daily?branchId=ozamiz-main&date=${date}`,finance)).json();
  assert.equal(report.closed,true);
  assert.equal(report.netCentavos,0);
});

const reachable=u=>fetch(u).then(()=>true,()=>false);
const emulatorsUp=(await Promise.all(['http://127.0.0.1:8080','http://127.0.0.1:9099'].map(reachable))).every(Boolean);

test('P12 (emulator): 10 Hot Americanos order -> pay -> retry -> KDS & balanced journal on Firestore',{skip:emulatorsUp?false:'Firebase emulators not running (start with npm run emulators)',timeout:120000},async()=>{
  const emuPort=31998,emuUrl='http://127.0.0.1:'+emuPort;
  const p=spawn(process.execPath,['scripts/firebase-dev.mjs'],{env:{...process.env,PORT:String(emuPort)},stdio:['ignore','pipe','pipe']});
  try{
    await new Promise((resolve,reject)=>{
      const t=setTimeout(()=>reject(Error('server timeout')),60000);
      p.stdout.on('data',()=>{clearTimeout(t);resolve();});
      p.on('exit',()=>{clearTimeout(t);reject(Error('server exited'));});
    });
    const eCall=(path,cookie='',data)=>fetch(emuUrl+'/api/'+path,{
      method:data===undefined?'GET':'POST',
      headers:{cookie,...(data===undefined?{}:{origin:emuUrl,'content-type':'application/json'})},
      body:data===undefined?undefined:JSON.stringify(data)
    });
    const eSign=async account=>{
      const r=await eCall('login','',{account,password:'RDV-demo-only'});
      assert.equal(r.status,200,`login ${account}`);
      return r.headers.get('set-cookie').split(';')[0];
    };
    const cashier=await eSign('cashier'),manager=await eSign('manager'),kitchen=await eSign('kitchen'),finance=await eSign('finance');
    const beansOf=async()=>(await (await eCall('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId==='espresso-beans').balance;
    const before=await beansOf();
    const orderId=`ord-emu-${Date.now()}`;
    const ord=await eCall('orders',cashier,{orderId,branchId:'ozamiz-main',terminalId:'ozamiz-counter-1',lines:[{itemId:'hot-americano',qty:10}]});
    assert.equal(ord.status,201);
    const paid=await eCall(`orders/${orderId}/pay`,cashier,{payment:{method:'cash',tenderedCentavos:120000}});
    assert.equal(paid.status,201);
    assert.equal(await beansOf(),before-200);
    const retry=await eCall(`orders/${orderId}/pay`,cashier,{payment:{method:'cash',tenderedCentavos:120000}});
    assert.equal(retry.status,200);
    assert.equal((await retry.json()).replayed,true);
    assert.equal(await beansOf(),before-200);
    const journal=await (await eCall(`journal?branchId=ozamiz-main&date=${manilaDate()}`,finance)).json();
    assert.ok(journal.some(j=>j.sourceId===orderId&&j.lines.reduce((t,l)=>t+l.debitCentavos,0)===120000));
    const tickets=await (await eCall('tickets?branchId=ozamiz-main',kitchen)).json();
    const ticket=tickets.find(t=>t.saleId===orderId);
    assert.ok(ticket,'KDS ticket created on Firestore');
    assert.equal((await eCall(`tickets/${encodeURIComponent(ticket.id)}/prepared`,kitchen,{})).status,200);
  }finally{
    p.kill();
    await new Promise(r=>p.once('exit',r));
  }
});
