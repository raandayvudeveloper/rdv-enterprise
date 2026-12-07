import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {computeReplenishment,estimateLineCharge,commissarySeed} from '../src/commissary.mjs';

test('C4 (domain): replenishment math uses integer units, rounds by pack size, and flags negative stock',()=>{
 const rule=commissarySeed().replenishmentRules.find(r=>r.itemId==='espresso-beans');
 const calc=computeReplenishment({branchId:'ozamiz-main',itemId:'espresso-beans',balance:1500,inboundQty:1000,rule,salesConsumption7d:7000});
 // daily=1000, target=1000*(5+1)+500=6500, raw=6500-1500-1000=4000, pack=1000 -> 4000
 assert.equal(calc.dailyDemandQty,1000);
 assert.equal(calc.targetQty,6500);
 assert.equal(calc.suggestedQty,4000);
 assert.equal(calc.safeguardPause,false);
 assert.equal(calc.etaLabel,'Tomorrow');

 const neg=computeReplenishment({branchId:'ozamiz-main',itemId:'espresso-beans',balance:-200,inboundQty:0,rule,salesConsumption7d:0});
 assert.equal(neg.safeguardPause,true);
 assert.equal(neg.status,'Negative / Review');
 assert.equal(neg.etaLabel,'Today');

 const pol=commissarySeed().sourcingPolicies.find(p=>p.itemId==='espresso-beans');
 assert.equal(estimateLineCharge(2000,pol),144000);
});

let server,dir,url;
const port=31999;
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
 dir=await mkdtemp(join(tmpdir(),'rdv-comm-'));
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

test('C1: branch manager and GM cannot edit sourcing policies, rules, supply orders, or approve evidence',async()=>{
 const manager=await sign('manager'),gm=await sign('gm'),admin=await sign('admin');
 for(const actor of [manager,gm]){
  assert.equal((await call('commissary/suppliers',actor,{id:'rogue-sup',name:'Rogue',type:'approved-local',branchIds:['ozamiz-main'],reason:'Try supplier'})).status,403);
  assert.equal((await call('commissary/sourcing-policies/espresso-beans',actor,{policy:'approved-local',approvedSupplierIds:['rdv-commissary'],packQty:1000,supplyPriceCentavos:72000,maxLocalSpendCentavos:50000,reason:'Try override'})).status,403);
  assert.equal((await call('commissary/replenishment-rules/espresso-beans',actor,{minDays:1,targetDays:3,leadTimeDays:1,safetyStockQty:100,packSizeQty:1000,defaultDailyDemandQty:500,reason:'Try rule'})).status,403);
  assert.equal((await call('commissary/replenishment-preview',actor)).status,403);
  assert.equal((await call('supply-orders',actor,{branchId:'ozamiz-main',etaLabel:'Today',billingMode:'internal-transfer',lines:[{itemId:'espresso-beans',qty:1000}],reason:'Try order'})).status,403);
  assert.equal((await call('compliance/dashboard',actor)).status,403);
  assert.equal((await call('compliance/cases',actor,{branchId:'ozamiz-main',itemId:'espresso-beans',signalType:'count-variance',expectedQty:5000,observedQty:4000,summary:'Try open case'})).status,403);
 }
 const audit=(await (await call('audit',admin)).json()).filter(a=>a.action==='access.denied');
 assert.ok(audit.length>=14);
});

test('C2: branch submits waste evidence; only central approval posts ledger deduction',async()=>{
 const manager=await sign('manager'),commissary=await sign('commissary');
 const before=await stock(manager,'ozamiz-main');

 const w1=await call('waste',manager,{branchId:'ozamiz-main',itemId:'espresso-beans',qty:100,category:'spoilage',reason:'Moisture damaged beans bag'});
 assert.equal(w1.status,201);
 const id1=(await w1.json()).id;
 assert.equal((await stock(manager,'ozamiz-main'))['espresso-beans'],before['espresso-beans']);
 assert.equal((await call(`waste/${id1}/approve`,manager,{})).status,403);

 const approved=await call(`waste/${id1}/approve`,commissary,{});
 assert.equal(approved.status,200);
 assert.equal((await approved.json()).balanceAfter,before['espresso-beans']-100);
 assert.equal((await stock(manager,'ozamiz-main'))['espresso-beans'],before['espresso-beans']-100);
 assert.equal((await call(`waste/${id1}/approve`,commissary,{})).status,409);

 const rec=await (await call('stock/reconciliation?branchId=ozamiz-main&itemId=espresso-beans',commissary)).json();
 assert.equal(rec.waste,100);
 assert.equal(rec.balanceMatchesLedger,true);

 const w2=await (await call('waste',manager,{branchId:'ozamiz-main',itemId:'lid',qty:5,category:'damaged',reason:'Crushed lids'})).json();
 assert.equal((await call(`waste/${w2.id}/reject`,commissary,{reason:'Lids still usable after inspection'})).status,200);
 assert.equal((await stock(manager,'ozamiz-main')).lid,before.lid);
});

test('C3: local purchase policy blocks unapproved/exclusive SKUs; approved lettuce flow posts receipt centrally',async()=>{
 const manager=await sign('manager'),commissary=await sign('commissary'),admin=await sign('admin');
 const before=await stock(manager,'ozamiz-main');

 // Exclusive SKU without justification -> 403 + audited
 const exclBlocked=await call('purchase-requests',manager,{branchId:'ozamiz-main',itemId:'espresso-beans',supplierId:'local-produce-oz',qty:1000,estimatedCostCentavos:80000,reason:'Urgent bean buy'});
 assert.equal(exclBlocked.status,403);

 // Exclusive SKU WITH justification -> 201 pending central exception review
 const exclAllowed=await call('purchase-requests',manager,{branchId:'ozamiz-main',itemId:'espresso-beans',supplierId:'local-produce-oz',qty:1000,estimatedCostCentavos:80000,reason:'Emergency stockout coverage',exceptionJustification:'Commissary delivery delayed by road closure'});
 assert.equal(exclAllowed.status,201);
 assert.equal((await exclAllowed.json()).kind,'exclusive-exception');

 // Unapproved supplier for fresh-lettuce -> 403
 assert.equal((await call('purchase-requests',manager,{branchId:'ozamiz-main',itemId:'fresh-lettuce',supplierId:'rdv-commissary',qty:2000,estimatedCostCentavos:20000,reason:'Wrong supplier'})).status,403);

 // Over cap without justification -> 400
 assert.equal((await call('purchase-requests',manager,{branchId:'ozamiz-main',itemId:'fresh-lettuce',supplierId:'local-produce-oz',qty:20000,estimatedCostCentavos:200000,reason:'Large lettuce order'})).status,400);

 // Valid approved-local lettuce request -> approve -> branch receives -> central verifies & posts
 const prRes=await call('purchase-requests',manager,{branchId:'ozamiz-main',itemId:'fresh-lettuce',supplierId:'local-produce-oz',qty:3000,estimatedCostCentavos:30000,reason:'Weekly fresh lettuce replenishment'});
 assert.equal(prRes.status,201);
 const pr=await prRes.json();
 assert.equal(pr.kind,'approved-local');

 assert.equal((await call(`purchase-requests/${pr.id}/approve`,manager,{})).status,403);
 assert.equal((await call(`purchase-requests/${pr.id}/approve`,commissary,{})).status,200);

 // Over approved cap rejected on receive
 assert.equal((await call(`purchase-requests/${pr.id}/receive`,manager,{receivedQty:3000,actualCostCentavos:50000,receiptRef:'OR-1001'})).status,400);
 // Valid receipt submission leaves stock unchanged until central verifies
 assert.equal((await call(`purchase-requests/${pr.id}/receive`,manager,{receivedQty:2500,actualCostCentavos:25000,receiptRef:'OR-1002'})).status,200);
 assert.equal((await stock(manager,'ozamiz-main'))['fresh-lettuce'],before['fresh-lettuce']);

 // Branch cannot verify own receipt; central verifies once and creates expense link
 assert.equal((await call(`purchase-requests/${pr.id}/verify-receipt`,manager,{})).status,403);
 const verified=await call(`purchase-requests/${pr.id}/verify-receipt`,commissary,{});
 assert.equal(verified.status,200);
 const vBody=await verified.json();
 assert.equal(vBody.balanceAfter,before['fresh-lettuce']+2500);
 assert.ok(vBody.expenseLinkRef.startsWith('EXP-LP-'));
 assert.equal((await call(`purchase-requests/${pr.id}/verify-receipt`,commissary,{})).status,409);

 const rec=await (await call('stock/reconciliation?branchId=ozamiz-main&itemId=fresh-lettuce',commissary)).json();
 assert.equal(rec.localPurchases,2500);
 assert.equal(rec.balanceMatchesLedger,true);

 const audit=(await (await call('audit',admin)).json()).map(a=>a.action);
 assert.ok(audit.includes('purchase.policy.blocked'));
 assert.ok(audit.includes('purchase.receipt.posted'));
});

test('C4: commissary previews replenishment, releases supply order, decrements central stock, notifies branch',async()=>{
 const commissary=await sign('commissary'),manager=await sign('manager'),gm=await sign('gm');
 const preview=await (await call('commissary/replenishment-preview?branchId=ozamiz-main',commissary)).json();
 assert.ok(preview.some(r=>r.itemId==='espresso-beans'));

 const beforePol=await (await call('commissary/policies',commissary)).json();
 const beforeCentral=beforePol.centralStock.find(c=>c.itemId==='espresso-beans').balance;

 // Excess over central stock refused (409)
 assert.equal((await call('supply-orders',commissary,{branchId:'ozamiz-main',etaLabel:'Tomorrow',billingMode:'internal-transfer',lines:[{itemId:'ice-cup',qty:20000}],reason:'Too large'})).status,409);

 const soRes=await call('supply-orders',commissary,{branchId:'ozamiz-main',etaLabel:'Tomorrow',billingMode:'internal-transfer',lines:[{itemId:'espresso-beans',qty:5000}],reason:'Standard bean replenishment'});
 assert.equal(soRes.status,201);
 const so=await soRes.json();
 assert.equal(so.totalCentavos,360000);
 assert.equal(so.etaLabel,'Tomorrow');

 const afterPol=await (await call('commissary/policies',commissary)).json();
 assert.equal(afterPol.centralStock.find(c=>c.itemId==='espresso-beans').balance,beforeCentral-5000);

 // Manager sees own branch supply orders; denied other branch; GM sees assigned
 assert.equal((await (await call('supply-orders?branchId=ozamiz-main',manager)).json()).length,1);
 assert.equal((await call('supply-orders?branchId=city-court',manager)).status,403);
 assert.equal((await call('supply-orders?branchId=city-court',gm)).status,200);
});

test('C5: compliance cases flag 15kg vs 20kg gap as investigative signal with branch explanation and central resolution',async()=>{
 const commissary=await sign('commissary'),manager=await sign('manager');
 const opened=await call('compliance/cases',commissary,{branchId:'ozamiz-main',itemId:'espresso-beans',signalType:'count-variance',expectedQty:20000,observedQty:15000,summary:'15 kg available vs 20 kg theoretical'});
 assert.equal(opened.status,201);
 const c=await opened.json();
 assert.equal(c.gapQty,-5000);
 assert.equal(c.label,'Investigative signal — not proof of unauthorized purchase');

 // Manager can add branch-explanation, denied central-finding and resolve
 assert.equal((await call(`compliance/cases/${c.id}/note`,manager,{kind:'branch-explanation',text:'Delivery arrived after cutoff count'})).status,200);
 assert.equal((await call(`compliance/cases/${c.id}/note`,manager,{kind:'central-finding',text:'Try central note'})).status,403);
 assert.equal((await call(`compliance/cases/${c.id}/resolve`,manager,{outcome:'late-posting',resolution:'Try resolve'})).status,403);

 // Commissary adds finding and resolves; repeat resolve & post-resolve note return 409
 assert.equal((await call(`compliance/cases/${c.id}/note`,commissary,{kind:'recount-requested',text:'Verify receiving log for today'})).status,200);
 assert.equal((await call(`compliance/cases/${c.id}/resolve`,commissary,{outcome:'late-posting',resolution:'Matched delayed transfer manifest'})).status,200);
 assert.equal((await call(`compliance/cases/${c.id}/resolve`,commissary,{outcome:'count-error',resolution:'Duplicate resolve'})).status,409);
 assert.equal((await call(`compliance/cases/${c.id}/note`,manager,{kind:'branch-explanation',text:'Late note'})).status,409);
});

const reachable=u=>fetch(u).then(()=>true,()=>false);
const emulatorsUp=(await Promise.all(['http://127.0.0.1:8080','http://127.0.0.1:9099'].map(reachable))).every(Boolean);

test('C6 (emulator): waste posting, local purchase receipt verification & supply order release on Firestore',{skip:emulatorsUp?false:'Firebase emulators not running (start with npm run emulators)',timeout:120000},async()=>{
 const emuPort=32000,emuUrl='http://127.0.0.1:'+emuPort;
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
  const manager=await eSign('manager'),commissary=await eSign('commissary');
  const getBal=async itemId=>(await (await eCall('stock/balances?branchId=ozamiz-main',manager)).json()).rows.find(r=>r.itemId===itemId).balance;

  const beforeIce=await getBal('ice-cup');
  const w=await (await eCall('waste',manager,{branchId:'ozamiz-main',itemId:'ice-cup',qty:25,category:'damaged',reason:'Crushed ice cups'})).json();
  assert.equal((await eCall(`waste/${w.id}/approve`,commissary,{})).status,200);
  assert.equal(await getBal('ice-cup'),beforeIce-25);

  const beforeLettuce=await getBal('fresh-lettuce');
  const pr=await (await eCall('purchase-requests',manager,{branchId:'ozamiz-main',itemId:'fresh-lettuce',supplierId:'local-produce-oz',qty:2000,estimatedCostCentavos:20000,reason:'Fresh greens'})).json();
  assert.equal((await eCall(`purchase-requests/${pr.id}/approve`,commissary,{})).status,200);
  assert.equal((await eCall(`purchase-requests/${pr.id}/receive`,manager,{receivedQty:2000,actualCostCentavos:20000,receiptRef:'OR-EMU-1'})).status,200);
  assert.equal(await getBal('fresh-lettuce'),beforeLettuce);
  assert.equal((await eCall(`purchase-requests/${pr.id}/verify-receipt`,commissary,{})).status,200);
  assert.equal(await getBal('fresh-lettuce'),beforeLettuce+2000);

  const so=await eCall('supply-orders',commissary,{branchId:'ozamiz-main',etaLabel:'Tomorrow',billingMode:'internal-transfer',lines:[{itemId:'ice-cup',qty:100}],reason:'Ice cup top-up'});
  assert.equal(so.status,201);
  assert.equal((await eCall('supply-orders',manager,{branchId:'ozamiz-main',etaLabel:'Tomorrow',billingMode:'internal-transfer',lines:[{itemId:'ice-cup',qty:100}],reason:'Branch try'})).status,403);
 }finally{
  p.kill();
  await new Promise(r=>p.once('exit',r));
 }
});
