import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {manilaDate} from '../src/domain.mjs';
import {computePointsEarned,tierForSpend,maskPhone} from '../src/loyalty.mjs';

let server,dir,url;
const port=32011;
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

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-loy-'));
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

test('CR0: pure integer points math, tier thresholds, and contact masking',()=>{
 const policy={earnUnitCentavos:2500,earnPointsPerUnit:1,tiers:[{name:'Bronze',minSpendCentavos:0,multiplierBps:10000},{name:'Silver',minSpendCentavos:500000,multiplierBps:12500},{name:'Gold',minSpendCentavos:1500000,multiplierBps:15000}]};
 assert.equal(tierForSpend(640000,policy).name,'Silver');
 assert.equal(tierForSpend(1920000,policy).name,'Gold');
 // 200.00 pesos = 8 units; Silver 125% = 10 pts (all integer math)
 assert.equal(computePointsEarned(20000,policy,12500),10);
 assert.equal(maskPhone('+639171234567'),'+639***4567');
});

test('CR1: Customer Intelligence strictly isolated to Marketing and Superadmin',async()=>{
 const marketing=await sign('marketing'),admin=await sign('admin');
 const deniedRoles=['gm','manager','cashier','kitchen','finance','hr','commissary','logistics','realestate','capital','employee','investor','customer'];
 for(const acc of deniedRoles){
  const ck=await sign(acc);
  assert.equal((await call('customer-intelligence/dashboard',ck)).status,403,`${acc} denied dashboard`);
  assert.equal((await call('customer-intelligence/export?reason=Unauthorized%20probe',ck)).status,403,`${acc} denied export`);
  assert.equal((await call('customer-intelligence/campaigns',ck,{title:'X',message:'Test block'})).status,403,`${acc} denied campaign`);
 }

 const dash=await call('customer-intelligence/dashboard',marketing);
 assert.equal(dash.status,200);
 const dJson=await dash.json();
 assert.ok(dJson.customers.some(c=>c.memberCode==='RDV-MEM-001'&&c.maskedPhone.includes('***')));

 const exp=await call('customer-intelligence/export?reason=Marketing%20cohort%20review',admin);
 assert.equal(exp.status,200);
 const audit=await (await call('audit',admin)).json();
 assert.ok(audit.some(a=>a.action==='crm.export.generated'&&a.actor==='admin'));
 assert.ok(audit.some(a=>a.action==='access.denied'));
});

test('CR2: OTP rate limit 429, OTP replay 409, govIdRequired=false, and unverified block',async()=>{
 const customer=await sign('customer'),cashier=await sign('cashier');

 const me0=await (await call('rewards/me',customer)).json();
 assert.equal(me0.customer.govIdRequired,false);

 // 3 OTP requests succeed; 4th within 10 minutes hits 429 rate limit
 const otps=[];
 for(let i=0;i<3;i++){
  const r=await call('rewards/otp/request',customer,{phone:'+639171234567'});
  assert.equal(r.status,201);
  otps.push(await r.json());
 }
 assert.equal(otps[0].govIdRequired,false);
 const r4=await call('rewards/otp/request',customer,{phone:'+639171234567'});
 assert.equal(r4.status,429);

 // Verify once -> 200, replay -> 409
 const v1=await call('rewards/otp/verify',customer,{challengeId:otps[0].challengeId,code:otps[0].demoOtp});
 assert.equal(v1.status,200);
 const v2=await call('rewards/otp/verify',customer,{challengeId:otps[0].challengeId,code:otps[0].demoOtp});
 assert.equal(v2.status,409);

 // Unverified customer (cust-002 / RDV-MEM-002) cannot earn POS points
 const saleRes=await call('sales',cashier,{saleId:randomUUID(),branchId:'ozamiz-main',lines:[{itemId:'iced-americano',qty:1}],payment:{method:'cash',tenderedCentavos:20000}});
 assert.equal(saleRes.status,201);
 const sale=await saleRes.json();
 const unvEarn=await call('loyalty/earn',cashier,{saleId:sale.saleId,memberCode:'RDV-MEM-002'});
 assert.equal(unvEarn.status,403);
});

test('CR3: verified POS earn, single refund reversal, and Finance zero-PII settlements',async()=>{
 const cashier=await sign('cashier'),manager=await sign('manager'),finance=await sign('finance');

 const saleId=randomUUID();
 const sale=await (await call('sales',cashier,{saleId,branchId:'ozamiz-main',lines:[{itemId:'iced-americano',qty:2}],payment:{method:'cash',tenderedCentavos:50000}})).json();

 const earn1=await call('loyalty/earn',cashier,{saleId,memberCode:'RDV-MEM-001'});
 assert.equal(earn1.status,201);
 const earnJson=await earn1.json();
 assert.ok(earnJson.event.pointsDelta>0);

 // Duplicate earn for same sale rejected (409)
 const earnDup=await call('loyalty/earn',cashier,{saleId,memberCode:'RDV-MEM-001'});
 assert.equal(earnDup.status,409);

 // Refund sale, then reverse points ONCE
 const refRes=await call(`sales/${sale.saleId}/refund`,manager,{reason:'Customer cancelled order before pickup',recoverable:false});
 assert.equal(refRes.status,200);
 const rev1=await call(`loyalty/reverse/${sale.saleId}`,manager,{reason:'POS sale refunded cleanly'});
 assert.equal(rev1.status,201);
 const rev2=await call(`loyalty/reverse/${sale.saleId}`,manager,{reason:'Duplicate reversal attempt'});
 assert.equal(rev2.status,409);
});

test('CR4: concurrent redemption race prevents overspend & QR replay 409',async()=>{
 const customer=await sign('customer'),cashier=await sign('cashier'),finance=await sign('finance');

 // Current balance of cust-001 is 180 pts; generate TWO 120-pt QR vouchers (only 1 can ever succeed!)
 const qrResA=await call('rewards/qr',customer,{rewardId:'rew-americano'});
 assert.equal(qrResA.status,201);
 const qrA=await qrResA.json();
 const qrResB=await call('rewards/qr',customer,{rewardId:'rew-americano'});
 assert.equal(qrResB.status,201);
 const qrB=await qrResB.json();

 // Race 1: same QR token replayed concurrently
 const sameRace=await Promise.all([
  call('loyalty/checkout/redeem',cashier,{qrToken:qrA.id,branchId:'ozamiz-main'}),
  call('loyalty/checkout/redeem',cashier,{qrToken:qrA.id,branchId:'ozamiz-main'})
 ]);
 const statusesSame=sameRace.map(r=>r.status).sort();
 assert.deepEqual(statusesSame,[201,409]);

 // Race 2: qrB requires 120 pts when only 60 pts remain -> 409 Insufficient points balance
 const resB=await call('loyalty/checkout/redeem',cashier,{qrToken:qrB.id,branchId:'ozamiz-main'});
 assert.equal(resB.status,409);

 // Verify Finance can read loyalty settlement with ZERO PII and settle it
 const fSetRes=await call('loyalty/settlements',finance);
 assert.equal(fSetRes.status,200);
 const fSet=(await fSetRes.json()).settlements;
 assert.ok(fSet.length>=1);
 assert.equal('phone' in fSet[0],false);
 assert.equal('email' in fSet[0],false);
 assert.equal('ageBand' in fSet[0],false);
 assert.equal('city' in fSet[0],false);
 const settleRes=await call(`loyalty/settlements/${fSet[0].id}/settle`,finance,{reason:'Cleared monthly branch loyalty voucher'});
 assert.equal(settleRes.status,200);
});

test('CR5: cashier narrow lookup zero demographics + customer privacy, opt-out campaigns, and deletion request',async()=>{
 const cashier=await sign('cashier'),customer=await sign('customer'),marketing=await sign('marketing');

 const lookRes=await call('loyalty/checkout/lookup',cashier,{memberCode:'RDV-MEM-001'});
 assert.equal(lookRes.status,200);
 const look=await lookRes.json();
 assert.equal('phone' in look,false);
 assert.equal('email' in look,false);
 assert.equal('ageBand' in look,false);
 assert.equal('city' in look,false);
 assert.equal('lifetimeSpendCentavos' in look,false);

 // Customer opts out of marketing -> excluded from active campaign eligibility, yet can still earn points!
 const priv1=await call('rewards/privacy',customer,{marketingOptOut:true,preferredBranchId:'sm-cdo',city:'Cagayan de Oro'});
 assert.equal(priv1.status,200);

 const cmp=await (await call('customer-intelligence/campaigns',marketing,{title:'CDO Flash',channel:'in-app',targetSegment:'all',message:'Free upsize'})).json();
 const act=await (await call(`customer-intelligence/campaigns/${cmp.id}/activate`,marketing,{reason:'Launch marketing promo'})).json();
 assert.equal(act.eligibleCustomerIds.includes('cust-001'),false);
 assert.ok(act.skippedOptOutCount>=2);

 // Opted-out customer still earns points on posted sale (marketing opt-out independent of rewards)
 const saleId=randomUUID();
 await call('sales',cashier,{saleId,branchId:'ozamiz-main',lines:[{itemId:'iced-americano',qty:1}],payment:{method:'cash',tenderedCentavos:20000}});
 assert.equal((await call('loyalty/earn',cashier,{saleId,memberCode:'RDV-MEM-001'})).status,201);

 // Deletion request stops future earn
 assert.equal((await call('rewards/privacy',customer,{requestDeletion:true})).status,200);
 const sale2=randomUUID();
 await call('sales',cashier,{saleId:sale2,branchId:'ozamiz-main',lines:[{itemId:'iced-americano',qty:1}],payment:{method:'cash',tenderedCentavos:20000}});
 assert.equal((await call('loyalty/earn',cashier,{saleId:sale2,memberCode:'RDV-MEM-001'})).status,409);
});

test('CR6: Firebase emulator parity for loyalty earn, QR redeem replay block, and CRM role isolation',async()=>{
 const emuPort=32012,emuUrl='http://127.0.0.1:'+emuPort;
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
  const eCall=(path,cookie='',data)=>fetch(emuUrl+'/api/'+path,{
   method:data===undefined?'GET':'POST',
   headers:{cookie,...(data===undefined?{}:{origin:emuUrl,'content-type':'application/json'})},
   body:data===undefined?undefined:JSON.stringify(data)
  });
  const eSign=async a=>(await eCall('login','',{account:a,password:'RDV-demo-only'})).headers.get('set-cookie').split(';')[0];
  const mkt=await eSign('marketing'),gm=await eSign('gm'),csh=await eSign('cashier'),cust=await eSign('customer'),adm=await eSign('admin'),adm2=await eSign('admin2');
  const catNow=await (await eCall('catalog',adm)).json();
  const skuId='cr6-emu-tea',ingId='cr6-emu-leaf';
  if(!catNow.items.some(i=>i.id===ingId))await eCall('items',adm,{id:ingId,name:'CR6 Tea Leaf',unit:'g',type:'ingredient'});
  if(!catNow.items.some(i=>i.id===skuId))await eCall('items',adm,{id:skuId,name:'CR6 Iced Tea',unit:'pc',type:'finished'});
  if(!catNow.boms.some(b=>b.itemId===skuId&&b.status==='published')||!catNow.prices.some(p=>p.itemId===skuId&&p.status==='published')){
   const bRes=await eCall(`items/${skuId}/boms`,adm,{effectiveDate:manilaDate(),components:[{itemId:ingId,qty:10}],reason:'Isolated CR6 emulator BOM'});assert.equal(bRes.status,201);const b=await bRes.json();
   const pRes=await eCall(`items/${skuId}/prices`,adm,{effectiveDate:manilaDate(),priceCentavos:13000,reason:'Isolated CR6 emulator price'});assert.equal(pRes.status,201);const p=await pRes.json();
   const rbRes=await eCall(`catalog/boms/${encodeURIComponent(b.id)}/publish-requests`,adm,{reason:'Publish CR6 BOM'});assert.equal(rbRes.status,201);const rb=await rbRes.json();
   const rpRes=await eCall(`catalog/prices/${encodeURIComponent(p.id)}/publish-requests`,adm,{reason:'Publish CR6 price'});assert.equal(rpRes.status,201);const rp=await rpRes.json();
   assert.equal((await eCall(`approvals/${rb.id}/approve`,adm2,{})).status,200);
   assert.equal((await eCall(`approvals/${rp.id}/approve`,adm2,{})).status,200);
  }

  assert.equal((await eCall('customer-intelligence/dashboard',gm)).status,403);
  assert.equal((await eCall('customer-intelligence/dashboard',mkt)).status,200);

  const saleId='emu-sale-'+randomUUID().slice(0,8);
  const sRes=await eCall('sales',csh,{saleId,branchId:'ozamiz-main',lines:[{itemId:skuId,qty:10}],payment:{method:'cash',tenderedCentavos:200000}});
  assert.equal(sRes.status,201);
  const earn=await eCall('loyalty/earn',csh,{saleId,memberCode:'RDV-MEM-001'});
  assert.equal(earn.status,201);
  assert.equal((await eCall('loyalty/earn',csh,{saleId,memberCode:'RDV-MEM-001'})).status,409);

  const qr=await (await eCall('rewards/qr',cust,{rewardId:'rew-discount50'})).json();
  const race=await Promise.all([
   eCall('loyalty/checkout/redeem',csh,{qrToken:qr.id,branchId:'ozamiz-main'}),
   eCall('loyalty/checkout/redeem',csh,{qrToken:qr.id,branchId:'ozamiz-main'})
  ]);
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
