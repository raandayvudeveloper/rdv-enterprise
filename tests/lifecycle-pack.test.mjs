import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';

let server,dir,url;
const port=32025;
const call=(path,cookie='',data,baseUrl=url)=>fetch(baseUrl+'/api/'+path,{
 method:data===undefined?'GET':'POST',
 headers:{cookie,...(data===undefined?{}:{origin:baseUrl,'content-type':'application/json'})},
 body:data===undefined?undefined:JSON.stringify(data)
});
const sign=async(account,baseUrl=url)=>{
 const r=await call('login','',{account,password:'RDV-demo-only'},baseUrl);
 assert.equal(r.status,200,`login ${account}`);
 return r.headers.get('set-cookie').split(';')[0];
};

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-life-'));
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

test('LF1: RDV Rewards mobile pickup ordering, Cafe POS settlement & Marketing support resolution',async()=>{
 const cust=await sign('customer'),csh=await sign('cashier'),mgr=await sign('manager'),mkt=await sign('marketing');

 // Menu returns published prices cleanly with zero stock/BOM leakage
 const menu=await (await call('rewards/menu',cust)).json();
 assert.equal(menu.branches.length,10);
 const hot=menu.items.find(i=>i.id==='hot-americano');
 assert.equal(hot.unitPriceCentavos,12000);

 // Customer places pickup order -> open order flows to Ozamiz Main Cafe Open Tickets
 const ordRes=await call('rewards/orders',cust,{branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:2}],pickupNote:'No sleeve'});
 assert.equal(ordRes.status,201);
 const ord=await ordRes.json();
 assert.equal(ord.previewTotalCentavos,24000);
 assert.equal(ord.status,'open');

 const openList=await (await call('orders?branchId=ozamiz-main&status=open',csh)).json();
 assert.ok(openList.some(o=>o.id===ord.id));

 // Cashier settles at counter -> KDS ticket open & customer tracker updated
 const payRes=await call(`orders/${ord.id}/pay`,csh,{payment:{method:'cash',tenderedCentavos:25000}});
 assert.equal(payRes.status,201);
 const ordAfter=await (await call('rewards/orders',cust)).json();
 const mine=ordAfter.orders.find(o=>o.id===ord.id);
 assert.equal(mine.status,'paid');
 assert.equal(mine.ticketStatus,'open');
 assert.ok(ordAfter.notifications.some(n=>n.kind==='order-placed'));

 // Support ticket submitted by customer, denied to manager, resolved by marketing
 const supRes=await call('rewards/support',cust,{category:'order',subject:'Pickup timing check',message:'Checking if my mobile order can be held 5 minutes.'});
 assert.equal(supRes.status,201);
 const sup=await supRes.json();
 assert.equal((await call(`customer-intelligence/support/${sup.id}/resolve`,mgr,{resolution:'Unauthorized attempt'})).status,403);
 assert.equal((await call(`customer-intelligence/support/${sup.id}/resolve`,mkt,{resolution:'Confirmed with Ozamiz Main bar crew — pickup ready.'})).status,200);

 const dash=await (await call('customer-intelligence/dashboard',mkt)).json();
 assert.equal(dash.supportTickets.find(t=>t.id===sup.id).status,'resolved');
 const supMine=await (await call('rewards/support',cust)).json();
 assert.equal(supMine.find(t=>t.id===sup.id).status,'resolved');
});

test('LF2: Main HR job requisition, applicant funnel, atomic hire (no pinHash leak) & workforce analytics',async()=>{
 const hr=await sign('hr'),mgr=await sign('manager');
 assert.equal((await call('hr/jobs',mgr)).status,403);

 const jobRes=await call('hr/jobs',hr,{title:'Barista',employerEntityId:'principal',workplaceType:'branch',workplaceId:'ozamiz-main',openings:1,hourlyRateCentavos:11500,reason:'Ozamiz Main staffing expansion'});
 assert.equal(jobRes.status,201);
 const job=await jobRes.json();

 const appRes=await call('hr/applicants',hr,{jobId:job.id,fullName:'Marco Reyes',contactNote:'Referred by barista lead'});
 assert.equal(appRes.status,201);
 const app=await appRes.json();

 // Hire before offer stage blocked 409
 assert.equal((await call(`hr/applicants/${app.id}/hire`,hr,{employeeId:'emp-marco',employeeCode:'EMP-901',pin:'4567',reason:'Early attempt'})).status,409);

 assert.equal((await call(`hr/applicants/${app.id}/stage`,hr,{stage:'interview',note:'Strong espresso pull demo'})).status,200);
 assert.equal((await call(`hr/applicants/${app.id}/stage`,hr,{stage:'offer',note:'Issued offer letter'})).status,200);

 const hireRes=await call(`hr/applicants/${app.id}/hire`,hr,{employeeId:'emp-marco',employeeCode:'EMP-901',pin:'4567',reason:'Completed onboarding and signed contract'});
 assert.equal(hireRes.status,201);
 const hired=await hireRes.json();
 assert.equal(hired.employee.id,'emp-marco');
 assert.equal(hired.employee.pinHash,undefined);
 assert.equal(hired.applicant.stage,'hired');

 // Re-hiring same applicant blocked 409 & job auto-closed when openings reached 0
 assert.equal((await call(`hr/applicants/${app.id}/hire`,hr,{employeeId:'emp-marco2',employeeCode:'EMP-902',pin:'4567',reason:'Duplicate attempt'})).status,409);
 const jobsAfter=await (await call('hr/jobs',hr)).json();
 assert.equal(jobsAfter.find(j=>j.id===job.id).remainingOpenings,0);
 assert.equal(jobsAfter.find(j=>j.id===job.id).status,'closed');

 const analytics=await (await call('hr/analytics',hr)).json();
 assert.ok(analytics.totalEmployees>=7);
 assert.equal(analytics.applicantsByStage.hired,1);
 assert.ok(Array.isArray(analytics.byEmployer));
});

test('LF3: Main Financials fixed asset straight-line depreciation & recurring expense idempotency',async()=>{
 const fin=await sign('finance');
 const period=manilaDate().slice(0,7);

 const faRes=await call('finance/assets',fin,{entityId:'logistics',assetCode:'EQ-VAN-09',name:'Logistics Cooling Unit',acquiredDate:manilaDate(),costCentavos:1200000,salvageCentavos:120000,usefulLifeMonths:36,reason:'Capitalized refrigeration asset'});
 assert.equal(faRes.status,201);
 const fa=await faRes.json();
 assert.equal(fa.nextMonthlyDepCentavos,30000);

 const depRes=await call(`finance/assets/${fa.id}/depreciate`,fin,{period});
 assert.equal(depRes.status,200);
 const dep=await depRes.json();
 assert.equal(dep.depreciationCentavos,30000);
 assert.equal(dep.netBookValueCentavos,1170000);

 // Duplicate period depreciation blocked 409
 assert.equal((await call(`finance/assets/${fa.id}/depreciate`,fin,{period})).status,409);

 const tb=await (await call(`finance/trial-balance?entityId=logistics&period=${period}`,fin)).json();
 assert.equal(tb.balanced,true);
 assert.equal(tb.rows.find(r=>r.code==='6100').netCentavos,30000);

 // Recurring expense template generates submitted expense once per period
 const recRes=await call('finance/recurring',fin,{entityId:'logistics',title:'Fiber Warehouse Link',categoryAccountCode:'6100',paymentSource:'ap',amountCentavos:350000,dayOfMonth:5,reason:'Monthly telecom SLA'});
 assert.equal(recRes.status,201);
 const rec=await recRes.json();
 const runRes=await call(`finance/recurring/${rec.id}/run`,fin,{period});
 assert.equal(runRes.status,201);
 const genExp=await runRes.json();
 assert.equal(genExp.status,'submitted');
 assert.equal(genExp.amountCentavos,350000);
 assert.equal((await call(`finance/recurring/${rec.id}/run`,fin,{period})).status,409);
});

test('LF4: Cafe Menu Engineering integer costing, profitability quadrants & 7-day forecast with branch isolation',async()=>{
 const csh=await sign('cashier'),mgr=await sign('manager'),gm=await sign('gm');
 assert.equal((await call(`sales`,csh,{saleId:`lf4_${randomUUID().slice(0,8)}`,branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:4}],payment:{method:'cash',tenderedCentavos:50000}})).status,201);

 // Branch manager allowed own store, denied other stores 403
 const res=await call('cafe/menu-engineering?branchId=ozamiz-main&days=30',mgr);
 assert.equal(res.status,200);
 const me=await res.json();
 const hot=me.menuItems.find(m=>m.itemId==='hot-americano');
 // 20g espresso beans @ 72000c/1000g (1440c) + cup 500c + lid 200c = 2140c recipe cost
 assert.equal(hot.recipeCostCentavos,2140);
 assert.equal(hot.marginCentavos,12000-2140);
 assert.ok(['Star','Plowhorse','Puzzle','Dog'].includes(hot.quadrant));
 assert.ok(me.ingredientDemand7d.some(d=>d.itemId==='espresso-beans'&&d.projected7dQty>0));
 assert.equal(me.indicativeOnly,true);

 assert.equal((await call('cafe/menu-engineering?branchId=city-court&days=30',mgr)).status,403);
 assert.equal((await call('cafe/menu-engineering?branchId=city-court&days=30',gm)).status,200);
});

test('LF5: Firebase Auth/Firestore emulator parity for Rewards order, HR hire, Finance asset/recurring & Cafe engineering',async()=>{
 const emuPort=32026,emuUrl='http://127.0.0.1:'+emuPort;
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
  const cust=await sign('customer',emuUrl),csh=await sign('cashier',emuUrl),hr=await sign('hr',emuUrl),fin=await sign('finance',emuUrl),mgr=await sign('manager',emuUrl);

  // Rewards mobile order -> Cashier settles cleanly on Firestore
  const ordRes=await call('rewards/orders',cust,{branchId:'ozamiz-main',lines:[{itemId:'hot-americano',qty:1}],pickupNote:'Emulator pickup'},emuUrl);
  assert.equal(ordRes.status,201);
  const ord=await ordRes.json();
  assert.equal((await call(`orders/${ord.id}/pay`,csh,{payment:{method:'cash',tenderedCentavos:15000}},emuUrl)).status,201);

  // HR job -> applicant -> offer -> atomic hire on Firestore
  const suffix=randomUUID().slice(0,6);
  const job=await (await call('hr/jobs',hr,{title:'Barista',employerEntityId:'commissary',workplaceType:'entity',workplaceId:'commissary',openings:1,hourlyRateCentavos:11000,reason:'Emulator hiring parity'},emuUrl)).json();
  const app=await (await call('hr/applicants',hr,{jobId:job.id,fullName:`Emu Candidate ${suffix}`},emuUrl)).json();
  assert.equal((await call(`hr/applicants/${app.id}/stage`,hr,{stage:'offer',note:'Emulator offer'},emuUrl)).status,200);
  const hireRes=await call(`hr/applicants/${app.id}/hire`,hr,{employeeId:`emu-${suffix}`,employeeCode:`EMU-${suffix.toUpperCase()}`,pin:'7890',reason:'Emulator onboarding'},emuUrl);
  assert.equal(hireRes.status,201);

  // Finance fixed asset depreciation + recurring expense on Firestore
  const period=manilaDate().slice(0,7);
  const fa=await (await call('finance/assets',fin,{entityId:'logistics',assetCode:`EMU-FA-${suffix}`,name:'Emulator Fleet Van',acquiredDate:manilaDate(),costCentavos:600000,salvageCentavos:0,usefulLifeMonths:12,reason:'Emulator depreciation parity'},emuUrl)).json();
  assert.equal((await call(`finance/assets/${fa.id}/depreciate`,fin,{period},emuUrl)).status,200);
  const rec=await (await call('finance/recurring',fin,{entityId:'logistics',title:`Emulator SLA ${suffix}`,categoryAccountCode:'6100',paymentSource:'ap',amountCentavos:200000,dayOfMonth:10,reason:'Emulator recurring parity'},emuUrl)).json();
  assert.equal((await call(`finance/recurring/${rec.id}/run`,fin,{period},emuUrl)).status,201);

  // Cafe Menu Engineering on Firestore
  assert.equal((await call('cafe/menu-engineering?branchId=ozamiz-main&days=30',mgr,undefined,emuUrl)).status,200);
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
