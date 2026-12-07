import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prorateCentavos} from '../src/logistics.mjs';

test('prorateCentavos computes exact integer half-up billing amounts',()=>{
 assert.equal(prorateCentavos(40000,200,200),40000);
 assert.equal(prorateCentavos(40000,180,200),36000);
 assert.equal(prorateCentavos(40000,0,200),0);
 assert.equal(prorateCentavos(100,1,3),33);
 assert.equal(prorateCentavos(100,2,3),67);
});

let server,dir,url;
const port=32001;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-log-'));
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

test('L1: role isolation across logistics, branch, GM, and commissary boundaries',async()=>{
 const manager=await sign('manager'),gm=await sign('gm'),logistics=await sign('logistics'),commissary=await sign('commissary'),admin=await sign('admin');
 for(const actor of [manager,gm,commissary]){
  assert.equal((await call('logistics/vehicles',actor,{id:'trk-rogue',code:'TRK-99',type:'Van',capacityKg:500,defaultDriver:'X',reason:'Try create vehicle'})).status,403);
  assert.equal((await call('logistics/route-rates/ozamiz-main',actor,{estCostCentavos:100,serviceRateCentavos:200,reason:'Try edit rate'})).status,403);
  assert.equal((await call('dispatches',actor,{supplyOrderId:'missing',vehicleId:'trk-01',driverName:'Driver',etaWindow:'Today',reason:'Try dispatch'})).status,403);
 }
 assert.equal((await call('supply-orders',logistics,{branchId:'ozamiz-main',etaLabel:'Today',billingMode:'invoice',lines:[{itemId:'espresso-beans',qty:1000}],reason:'Logistics try SO'})).status,403);
 assert.equal((await call('items',logistics,{id:'bad-item',name:'Bad',unit:'g',type:'ingredient'})).status,403);
 assert.equal((await call('modules/customer',logistics)).status,403);
 const audit=(await (await call('audit',admin)).json()).filter(a=>a.action==='access.denied');
 assert.ok(audit.length>=12);
});

test('L2: full dispatch lifecycle, scoped GPS, duplicate POD guard, receipt confirmation & no double posting',async()=>{
 const commissary=await sign('commissary'),logistics=await sign('logistics'),manager=await sign('manager'),gm=await sign('gm'),finance=await sign('finance');
 const before=await stock(manager,'ozamiz-main');

 const so=await (await call('supply-orders',commissary,{
  branchId:'ozamiz-main',etaLabel:'Today',billingMode:'invoice',
  lines:[{itemId:'espresso-beans',qty:5000},{itemId:'paper-cup-12oz',qty:200}],
  reason:'Full dispatch test'
 })).json();

 // Maintenance truck refused (409)
 assert.equal((await call('dispatches',logistics,{supplyOrderId:so.id,vehicleId:'trk-05',driverName:'Driver 05',etaWindow:'Today 14:00',reason:'Try maintenance truck'})).status,409);

 // Assign trk-01
 const dspRes=await call('dispatches',logistics,{supplyOrderId:so.id,vehicleId:'trk-01',driverName:'Driver 01',helperName:'Helper 01',etaWindow:'Today 14:00',reason:'Dispatch to Ozamiz Main'});
 assert.equal(dspRes.status,201);
 const dsp=await dspRes.json();
 assert.equal(dsp.status,'assigned');

 // Duplicate dispatch or busy truck refused (409)
 assert.equal((await call('dispatches',logistics,{supplyOrderId:so.id,vehicleId:'trk-02',driverName:'Driver 02',etaWindow:'Today',reason:'Duplicate dispatch'})).status,409);

 // Forward status transitions enforced
 assert.equal((await call(`dispatches/${dsp.id}/status`,logistics,{status:'in-transit'})).status,409);
 assert.equal((await call(`dispatches/${dsp.id}/status`,logistics,{status:'loaded'})).status,200);
 assert.equal((await call(`dispatches/${dsp.id}/status`,logistics,{status:'in-transit'})).status,200);

 // Scoped GPS checkpoint
 assert.equal((await call(`dispatches/${dsp.id}/gps`,logistics,{lat:8.1489,lng:123.8408,speedKmh:45,checkpointLabel:'Ozamiz Boundary'})).status,201);
 assert.equal((await (await call(`dispatches/${dsp.id}/gps`,manager)).json()).length,1);
 assert.equal((await call(`dispatches/${dsp.id}/gps`,gm)).status,200);

 // POD before arrival refused (409), then arrive + POD (stock still unchanged)
 assert.equal((await call(`dispatches/${dsp.id}/pod`,logistics,{receiverName:'Branch Mgr',evidenceNote:'Signed manifest',lines:[{itemId:'espresso-beans',deliveredQty:5000},{itemId:'paper-cup-12oz',deliveredQty:200}]})).status,409);
 assert.equal((await call(`dispatches/${dsp.id}/status`,logistics,{status:'arrived'})).status,200);
 assert.equal((await call(`dispatches/${dsp.id}/confirm-receipt`,manager,{lines:[{itemId:'espresso-beans',receivedQty:5000},{itemId:'paper-cup-12oz',receivedQty:200}]})).status,409);

 const podRes=await call(`dispatches/${dsp.id}/pod`,logistics,{receiverName:'Branch Mgr',evidenceNote:'Signed manifest and photo',lines:[{itemId:'espresso-beans',deliveredQty:5000},{itemId:'paper-cup-12oz',deliveredQty:200}]});
 assert.equal(podRes.status,200);
 assert.deepEqual(await stock(manager,'ozamiz-main'),before);

 // Duplicate POD refused (409)
 assert.equal((await call(`dispatches/${dsp.id}/pod`,logistics,{receiverName:'Branch Mgr',evidenceNote:'Duplicate POD',lines:[{itemId:'espresso-beans',deliveredQty:5000},{itemId:'paper-cup-12oz',deliveredQty:200}]})).status,409);

 // Logistics and GM cannot confirm branch receipt (403)
 assert.equal((await call(`dispatches/${dsp.id}/confirm-receipt`,logistics,{lines:[{itemId:'espresso-beans',receivedQty:5000},{itemId:'paper-cup-12oz',receivedQty:200}]})).status,403);
 assert.equal((await call(`dispatches/${dsp.id}/confirm-receipt`,gm,{lines:[{itemId:'espresso-beans',receivedQty:5000},{itemId:'paper-cup-12oz',receivedQty:200}]})).status,403);

 // Manager confirms full receipt -> stock posted, truck released, matched invoice created
 const conf=await call(`dispatches/${dsp.id}/confirm-receipt`,manager,{lines:[{itemId:'espresso-beans',receivedQty:5000},{itemId:'paper-cup-12oz',receivedQty:200}]});
 assert.equal(conf.status,200);
 const confBody=await conf.json();
 assert.equal(confBody.status,'confirmed');
 assert.equal(confBody.billingDocument.docType,'invoice');
 assert.equal(confBody.billingDocument.goodsTotalCentavos,360000+100000);
 assert.equal(confBody.billingDocument.deliveryFeeCentavos,60000);
 assert.equal(confBody.billingDocument.grandTotalCentavos,520000);

 // Duplicate confirm blocked (409); stock incremented exactly once
 assert.equal((await call(`dispatches/${dsp.id}/confirm-receipt`,manager,{lines:[{itemId:'espresso-beans',receivedQty:5000},{itemId:'paper-cup-12oz',receivedQty:200}]})).status,409);
 const after=await stock(manager,'ozamiz-main');
 assert.equal(after['espresso-beans'],before['espresso-beans']+5000);
 assert.equal(after['paper-cup-12oz'],before['paper-cup-12oz']+200);

 const rec=await (await call('stock/reconciliation?branchId=ozamiz-main&itemId=espresso-beans',commissary)).json();
 assert.equal(rec.receipts,5000);
 assert.equal(rec.balanceMatchesLedger,true);

 const veh=(await (await call('logistics/vehicles',logistics)).json()).find(v=>v.id==='trk-01');
 assert.equal(veh.status,'available');
 assert.equal((await (await call('logistics/billing?branchId=ozamiz-main',finance)).json()).length,1);
});

test('L3: partial delivery pro-rates billing, opens dispute, and central resolves with stock restoration',async()=>{
 const commissary=await sign('commissary'),logistics=await sign('logistics'),manager=await sign('manager');
 const before=await stock(manager,'ozamiz-main');
 const beforeCentral=(await (await call('commissary/policies',commissary)).json()).centralStock.find(c=>c.itemId==='lid').balance;

 const so=await (await call('supply-orders',commissary,{
  branchId:'ozamiz-main',etaLabel:'Tomorrow',billingMode:'internal-transfer',
  lines:[{itemId:'lid',qty:200}],reason:'Lid partial delivery test'
 })).json();

 const dsp=await (await call('dispatches',logistics,{supplyOrderId:so.id,vehicleId:'trk-02',driverName:'Driver 02',etaWindow:'Tomorrow 10:00',reason:'Lid delivery'})).json();
 await call(`dispatches/${dsp.id}/status`,logistics,{status:'loaded'});
 await call(`dispatches/${dsp.id}/status`,logistics,{status:'in-transit'});
 await call(`dispatches/${dsp.id}/status`,logistics,{status:'arrived'});
 await call(`dispatches/${dsp.id}/pod`,logistics,{receiverName:'Branch Mgr',evidenceNote:'180 of 200 lids intact',lines:[{itemId:'lid',deliveredQty:180}]});

 const conf=await call(`dispatches/${dsp.id}/confirm-receipt`,manager,{lines:[{itemId:'lid',receivedQty:180,discrepancyReason:'20 lids crushed in transit'}]});
 assert.equal(conf.status,200);
 const body=await conf.json();
 assert.equal(body.status,'confirmed-with-exception');
 assert.equal(body.billingDocument.docType,'internal-transfer');
 assert.equal(body.billingDocument.goodsTotalCentavos,36000);
 assert.equal(body.billingDocument.grandTotalCentavos,36000+60000);
 assert.equal(body.dispute.items[0].varianceQty,-20);

 assert.equal((await stock(manager,'ozamiz-main')).lid,before.lid+180);

 // Logistics and manager cannot resolve dispute (403)
 assert.equal((await call(`delivery-disputes/${body.dispute.id}/resolve`,logistics,{resolutionType:'return-to-central',resolution:'Try resolve'})).status,403);
 assert.equal((await call(`delivery-disputes/${body.dispute.id}/resolve`,manager,{resolutionType:'return-to-central',resolution:'Try resolve'})).status,403);

 // Commissary resolves with return-to-central -> restores 20 lids to centralStock
 const res=await call(`delivery-disputes/${body.dispute.id}/resolve`,commissary,{resolutionType:'return-to-central',resolution:'20 unopened lids returned to central warehouse'});
 assert.equal(res.status,200);
 assert.equal((await call(`delivery-disputes/${body.dispute.id}/resolve`,commissary,{resolutionType:'credit-issued',resolution:'Duplicate resolve'})).status,409);

 const afterCentral=(await (await call('commissary/policies',commissary)).json()).centralStock.find(c=>c.itemId==='lid').balance;
 assert.equal(afterCentral,beforeCentral-200+20);
});

const reachable=u=>fetch(u).then(()=>true,()=>false);
const emulatorsUp=(await Promise.all(['http://127.0.0.1:8080','http://127.0.0.1:9099'].map(reachable))).every(Boolean);

test('L4 (emulator): dispatch, POD, partial branch receipt & dispute resolution on Firestore',{skip:emulatorsUp?false:'Firebase emulators not running (start with npm run emulators)',timeout:120000},async()=>{
 const emuPort=32002,emuUrl='http://127.0.0.1:'+emuPort;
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
  const commissary=await eSign('commissary'),logistics=await eSign('logistics'),admin=await eSign('admin');
  const getDanaoLid=async()=>(await (await eCall('stock/balances?branchId=danao',admin)).json()).rows.find(r=>r.itemId==='lid').balance;
  const before=await getDanaoLid();

  const vehId=`trk-emu-${Date.now()}`.slice(0,30);
  assert.equal((await eCall('logistics/vehicles',logistics,{id:vehId,code:'EMU-TRK',type:'Box truck',capacityKg:1000,defaultDriver:'Emu Driver',reason:'Emulator test truck'})).status,201);
  const so=await (await eCall('supply-orders',commissary,{branchId:'danao',etaLabel:'2–3 days',billingMode:'invoice',lines:[{itemId:'lid',qty:100}],reason:'Danao emulator test'})).json();
  const dsp=await (await eCall('dispatches',logistics,{supplyOrderId:so.id,vehicleId:vehId,driverName:'Emu Driver',etaWindow:'2–3 days',reason:'Danao dispatch'})).json();
  assert.equal((await eCall(`dispatches/${dsp.id}/status`,logistics,{status:'loaded'})).status,200);
  assert.equal((await eCall(`dispatches/${dsp.id}/status`,logistics,{status:'in-transit'})).status,200);
  assert.equal((await eCall(`dispatches/${dsp.id}/gps`,logistics,{lat:10.521,lng:124.027,speedKmh:55,checkpointLabel:'Danao Port'})).status,201);
  assert.equal((await eCall(`dispatches/${dsp.id}/status`,logistics,{status:'arrived'})).status,200);
  assert.equal((await eCall(`dispatches/${dsp.id}/pod`,logistics,{receiverName:'Danao Staff',evidenceNote:'90 of 100 lids delivered',lines:[{itemId:'lid',deliveredQty:90}]})).status,200);

  const conf=await eCall(`dispatches/${dsp.id}/confirm-receipt`,admin,{lines:[{itemId:'lid',receivedQty:90,discrepancyReason:'10 lids damaged on ferry'}]});
  assert.equal(conf.status,200);
  const body=await conf.json();
  assert.equal(body.status,'confirmed-with-exception');
  assert.equal(await getDanaoLid(),before+90);
  assert.equal((await eCall(`dispatches/${dsp.id}/confirm-receipt`,admin,{lines:[{itemId:'lid',receivedQty:90,discrepancyReason:'Duplicate'}]})).status,409);
  assert.equal((await eCall(`delivery-disputes/${body.dispute.id}/resolve`,commissary,{resolutionType:'in-transit-damage-writeoff',resolution:'Approved transit damage write-off'})).status,200);
 }finally{
  p.kill();
  await new Promise(r=>p.once('exit',r));
 }
});
