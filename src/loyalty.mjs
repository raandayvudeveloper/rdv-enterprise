import {randomUUID} from 'node:crypto';
import {branches,assertReason,grantRoles,hasRole,manilaDate} from './domain.mjs';
import {resolveSale,versionAt} from './catalog.mjs';
import {outboxWrite} from './outbox.mjs';

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

export function maskPhone(phone){
 const s=String(phone||'').trim();
 if(s.length<=6)return '***';
 return `${s.slice(0,4)}***${s.slice(-4)}`;
}

export function maskEmail(email){
 const s=String(email||'').trim();
 const idx=s.indexOf('@');
 if(idx<=1)return '***';
 return `${s[0]}***${s.slice(idx)}`;
}

export function tierForSpend(lifetimeSpendCentavos,policy){
 const spend=Math.max(0,Number(lifetimeSpendCentavos)||0);
 const tiers=Array.isArray(policy?.tiers)?[...policy.tiers].sort((a,b)=>a.minSpendCentavos-b.minSpendCentavos):[];
 let matched=tiers[0]||{name:'Bronze',minSpendCentavos:0,multiplierBps:10000};
 for(const t of tiers){
  if(spend>=t.minSpendCentavos)matched=t;
 }
 return matched;
}

export function computePointsEarned(eligibleCentavos,policy,tierMultiplierBps=10000){
 const spend=Math.max(0,Number(eligibleCentavos)||0);
 const unit=Math.max(100,Number(policy?.earnUnitCentavos)||2500);
 const perUnit=Math.max(1,Number(policy?.earnPointsPerUnit)||1);
 const mult=Math.max(1000,Number(tierMultiplierBps)||10000);
 const basePoints=Math.floor(spend/unit)*perUnit;
 return Math.floor((basePoints*mult)/10000);
}

export function loyaltySeed(){
 const loyaltyPolicies=[
  {
   id:'lpol-v1',
   version:1,
   status:'published',
   effectiveFrom:'2026-11-01',
   earnUnitCentavos:2500,
   earnPointsPerUnit:1,
   pointValueCentavos:100,
   tiers:[
    {name:'Bronze',minSpendCentavos:0,multiplierBps:10000},
    {name:'Silver',minSpendCentavos:500000,multiplierBps:12500},
    {name:'Gold',minSpendCentavos:1500000,multiplierBps:15000}
   ],
   fraudVelocityLimitPerDay:5,
   fraudHighPointsThreshold:400,
   createdBy:'seed',
   createdAt:'2026-11-01T00:00:00.000Z',
   publishedBy:'seed',
   publishedAt:'2026-11-01T00:00:00.000Z'
  }
 ];

 const customers=[
  {
   id:'cust-001',
   accountId:'customer',
   memberCode:'RDV-MEM-001',
   displayName:'Andrea Villanueva',
   phone:'+639171234567',
   email:'andrea.v@example.invalid',
   verified:true,
   verifiedAt:'2026-11-05T00:00:00.000Z',
   govIdRequired:false,
   ageBand:'25-34',
   city:'Ozamiz City',
   preferredBranchId:'ozamiz-main',
   marketingOptOut:false,
   lifetimeSpendCentavos:640000,
   tier:'Silver',
   rfmSegment:'Loyal Regular',
   status:'active',
   deletionRequested:false,
   createdAt:'2026-11-01T00:00:00.000Z'
  },
  {
   id:'cust-002',
   accountId:null,
   memberCode:'RDV-MEM-002',
   displayName:'Paolo Mendoza',
   phone:'+639189876543',
   email:'paolo.m@example.invalid',
   verified:false,
   verifiedAt:null,
   govIdRequired:false,
   ageBand:'35-44',
   city:'Cagayan de Oro',
   preferredBranchId:'sm-cdo',
   marketingOptOut:true,
   lifetimeSpendCentavos:185000,
   tier:'Bronze',
   rfmSegment:'Occasional',
   status:'active',
   deletionRequested:false,
   createdAt:'2026-11-02T00:00:00.000Z'
  },
  {
   id:'cust-003',
   accountId:null,
   memberCode:'RDV-MEM-003',
   displayName:'Clarisse Lim',
   phone:'+639205558899',
   email:'clarisse.l@example.invalid',
   verified:true,
   verifiedAt:'2026-11-03T00:00:00.000Z',
   govIdRequired:false,
   ageBand:'25-34',
   city:'Iligan City',
   preferredBranchId:'iligan',
   marketingOptOut:false,
   lifetimeSpendCentavos:1920000,
   tier:'Gold',
   rfmSegment:'VIP Champion',
   status:'active',
   deletionRequested:false,
   createdAt:'2026-11-03T00:00:00.000Z'
  }
 ];

 const pointsBalances=[
  {id:'cust-001',customerId:'cust-001',pointsBalance:180,totalEarned:260,totalRedeemed:80,updatedAt:'2026-12-01T00:00:00.000Z'},
  {id:'cust-002',customerId:'cust-002',pointsBalance:0,totalEarned:0,totalRedeemed:0,updatedAt:'2026-11-02T00:00:00.000Z'},
  {id:'cust-003',customerId:'cust-003',pointsBalance:540,totalEarned:720,totalRedeemed:180,updatedAt:'2026-12-01T00:00:00.000Z'}
 ];

 const loyaltyRewards=[
  {id:'rew-discount50',code:'REW-50OFF',title:'₱50 Cafe Voucher',pointsCost:50,valueCentavos:5000,active:true,createdAt:'2026-11-01T00:00:00.000Z'},
  {id:'rew-americano',code:'REW-AMERICANO',title:'Free Iced Americano',pointsCost:120,valueCentavos:12000,active:true,createdAt:'2026-11-01T00:00:00.000Z'},
  {id:'rew-pastry',code:'REW-PASTRY',title:'Free Artisanal Pastry',pointsCost:150,valueCentavos:15000,active:true,createdAt:'2026-11-01T00:00:00.000Z'}
 ];

 const campaigns=[
  {
   id:'cmp-holiday',
   title:'December Holiday Stars',
   channel:'in-app',
   targetSegment:'all',
   targetBranchId:'',
   message:'Celebrate December with bonus points on handcrafted espresso beverages.',
   status:'active',
   eligibleCount:2,
   skippedOptOutCount:1,
   createdBy:'seed',
   createdAt:'2026-12-01T00:00:00.000Z',
   activatedBy:'seed',
   activatedAt:'2026-12-01T00:00:00.000Z'
  }
 ];

 return {loyaltyPolicies,customers,pointsBalances,loyaltyRewards,campaigns};
}

export function loyaltyRoutes({store,json,body,fail,denied}){
 const isCRM=user=>grantRoles(user).some(r=>['marketing','superadmin'].includes(r));
 const isCustomer=user=>hasRole(user,'customer');
 const isCheckout=user=>grantRoles(user).some(r=>['cashier','manager','superadmin'].includes(r));
 const isSettlementViewer=user=>grantRoles(user).some(r=>['finance','marketing','superadmin'].includes(r));
 const isFinance=user=>grantRoles(user).some(r=>['finance','superadmin'].includes(r));

 const auditTuple=(action,actor,now,details)=>['audit',{id:randomUUID(),action,actor,createdAt:now,details}];
 const auditWrite=(action,actor,now,details)=>{const id=randomUUID();return {c:'audit',id,create:true,data:{id,action,actor,createdAt:now,details}};};
 const activePolicyFrom=policies=>policies.filter(p=>p.status==='published').sort((a,b)=>b.version-a.version||(b.publishedAt||'').localeCompare(a.publishedAt||''))[0]||policies[0];
 const stripSettlementPII=s=>({
  id:s.id,
  period:s.period,
  redemptionId:s.redemptionId,
  memberCode:s.memberCode,
  rewardCode:s.rewardCode,
  homeBranchId:s.homeBranchId,
  redeemBranchId:s.redeemBranchId,
  crossBranch:Boolean(s.crossBranch),
  pointsRedeemed:s.pointsRedeemed,
  settlementCentavos:s.settlementCentavos,
  status:s.status,
  settledBy:s.settledBy||null,
  settledAt:s.settledAt||null,
  createdAt:s.createdAt
 });

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async(msg='Not authorized for Customer Intelligence or Loyalty action')=>{await denied(user,req,path);return send(403,{error:msg});};
  const match=re=>path.match(re);
  const fullUrl=new URL(req.url,'http://localhost');

  // --- CUSTOMER INTELLIGENCE (Marketing & Superadmin ONLY) ---
  if(path==='/api/customer-intelligence/dashboard'&&method==='GET'){
   if(!isCRM(user))return deny('Customer Intelligence is restricted to Marketing and Superadmin');
   const [policies,customers,balances,rewards,campaigns,events,settlements,fraudSignals,supportTickets]=await Promise.all([
    store.list('loyaltyPolicies'),
    store.list('customers'),
    store.list('pointsBalances'),
    store.list('loyaltyRewards'),
    store.list('campaigns'),
    store.list('pointsEvents'),
    store.list('loyaltySettlements'),
    store.list('fraudSignals'),
    store.list('customerSupportTickets')
   ]);
   const balMap=new Map(balances.map(b=>[b.customerId,b]));
   const safeCustomers=customers.map(c=>({
    id:c.id,
    memberCode:c.memberCode,
    displayName:c.displayName,
    maskedPhone:maskPhone(c.phone),
    maskedEmail:maskEmail(c.email),
    verified:Boolean(c.verified),
    ageBand:c.ageBand||'Unspecified',
    city:c.city||'Unspecified',
    preferredBranchId:c.preferredBranchId||'',
    marketingOptOut:Boolean(c.marketingOptOut),
    deletionRequested:Boolean(c.deletionRequested),
    lifetimeSpendCentavos:c.lifetimeSpendCentavos||0,
    tier:c.tier||'Bronze',
    rfmSegment:c.rfmSegment||'Standard',
    pointsBalance:balMap.get(c.id)?.pointsBalance??0,
    status:c.status||'active'
   }));
   const segmentCounts={};
   for(const c of safeCustomers){
    segmentCounts[c.tier]=(segmentCounts[c.tier]||0)+1;
   }
   const branchStats=branches.map(b=>{
    const members=safeCustomers.filter(c=>c.preferredBranchId===b.id);
    const branchSpend=members.reduce((t,c)=>t+c.lifetimeSpendCentavos,0);
    return {branchId:b.id,branchName:b.name,memberCount:members.length,verifiedCount:members.filter(c=>c.verified).length,lifetimeSpendCentavos:branchSpend};
   });
   return send(200,{
    policies:policies.sort((a,b)=>b.version-a.version),
    activePolicy:activePolicyFrom(policies),
    customers:safeCustomers,
    rewards:rewards.sort((a,b)=>a.pointsCost-b.pointsCost),
    campaigns:campaigns.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    pointsEvents:events.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,50),
    settlements:settlements.map(stripSettlementPII).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    fraudSignals:fraudSignals.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    supportTickets:supportTickets.map(({id,memberCode,displayName,category,subject,message,status,createdAt,resolution,resolvedBy,resolvedAt})=>({id,memberCode,displayName,category,subject,message,status,createdAt,...(resolution?{resolution}:{}),...(resolvedBy?{resolvedBy}:{}),...(resolvedAt?{resolvedAt}:{})})).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    segmentCounts,
    branchStats
   });
  }

  let sm=match(/^\/api\/customer-intelligence\/support\/([a-zA-Z0-9_-]+)\/resolve$/);
  if(sm&&method==='POST'){
   if(!isCRM(user))return deny('Customer Intelligence is restricted to Marketing and Superadmin');
   const input=await body(req);
   const resolution=assertText(input.resolution,5,400,'Resolution');
   const pre=await store.get('customerSupportTickets',sm[1]);
   if(!pre)return send(404,{error:'Support ticket not found'});
   let updated=null;
   await store.commit([['customerSupportTickets',pre.id]],([t])=>{
    if(!t)throw fail(404,'Support ticket not found');
    if(t.status==='resolved')throw fail(409,'Support ticket already resolved');
    updated={...t,status:'resolved',resolution,resolvedBy:user.id,resolvedAt:now};
    const notifId=randomUUID();
    return [
     {c:'customerSupportTickets',id:t.id,data:updated},
     {c:'notifications',id:notifId,create:true,data:{id:notifId,customerId:t.customerId,kind:'support-reply',message:`Support (${t.subject}): ${resolution}`,createdAt:now}},
     auditWrite('crm.support.resolved',user.id,now,{ticketId:t.id,memberCode:t.memberCode})
    ];
   });
   return send(200,updated);
  }

  if(path==='/api/customer-intelligence/policies'&&method==='POST'){
   if(!isCRM(user))return deny('Customer Intelligence is restricted to Marketing and Superadmin');
   const input=await body(req);
   const earnUnitCentavos=Math.trunc(Number(input.earnUnitCentavos));
   const earnPointsPerUnit=Math.trunc(Number(input.earnPointsPerUnit));
   const pointValueCentavos=Math.trunc(Number(input.pointValueCentavos));
   if(!Number.isInteger(earnUnitCentavos)||earnUnitCentavos<100||earnUnitCentavos>1000000)return send(400,{error:'earnUnitCentavos must be integer centavos (100–1000000)'});
   if(!Number.isInteger(earnPointsPerUnit)||earnPointsPerUnit<1||earnPointsPerUnit>100)return send(400,{error:'earnPointsPerUnit must be 1–100'});
   if(!Number.isInteger(pointValueCentavos)||pointValueCentavos<1||pointValueCentavos>10000)return send(400,{error:'pointValueCentavos must be 1–10000'});
   const policies=await store.list('loyaltyPolicies');
   const nextVersion=Math.max(0,...policies.map(p=>p.version||0))+1;
   const tiers=Array.isArray(input.tiers)&&input.tiers.length>=2?input.tiers:[
    {name:'Bronze',minSpendCentavos:0,multiplierBps:10000},
    {name:'Silver',minSpendCentavos:500000,multiplierBps:12500},
    {name:'Gold',minSpendCentavos:1500000,multiplierBps:15000}
   ];
   const id=`lpol-v${nextVersion}`;
   const doc={
    id,version:nextVersion,status:'draft',effectiveFrom:String(input.effectiveFrom||manilaDate()),
    earnUnitCentavos,earnPointsPerUnit,pointValueCentavos,tiers,
    fraudVelocityLimitPerDay:Math.max(2,Math.trunc(Number(input.fraudVelocityLimitPerDay)||5)),
    fraudHighPointsThreshold:Math.max(50,Math.trunc(Number(input.fraudHighPointsThreshold)||400)),
    createdBy:user.id,createdAt:now
   };
   await store.append([['loyaltyPolicies',doc],auditTuple('crm.policy.drafted',user.id,now,{policyId:id,version:nextVersion})]);
   return send(201,doc);
  }

  let m=match(/^\/api\/customer-intelligence\/policies\/([a-zA-Z0-9_-]+)\/publish$/);
  if(m&&method==='POST'){
   if(!isCRM(user))return deny('Customer Intelligence is restricted to Marketing and Superadmin');
   const input=await body(req);
   assertReason(input);
   const reason=input.reason.trim();
   const pol=await store.get('loyaltyPolicies',m[1]);
   if(!pol)return send(404,{error:'Policy not found'});
   if(pol.status==='published')return send(409,{error:'Policy already published'});
   await store.commit([['loyaltyPolicies',pol.id]],([p])=>{
    if(!p)throw fail(404,'Policy not found');
    if(p.status==='published')throw fail(409,'Policy already published');
    return [
     {c:'loyaltyPolicies',id:p.id,data:{...p,status:'published',publishedBy:user.id,publishedAt:now,publishReason:reason}},
     auditWrite('crm.policy.published',user.id,now,{policyId:p.id,version:p.version,reason})
    ];
   });
   return send(200,await store.get('loyaltyPolicies',pol.id));
  }

  if(path==='/api/customer-intelligence/campaigns'&&method==='POST'){
   if(!isCRM(user))return deny('Customer Intelligence is restricted to Marketing and Superadmin');
   const input=await body(req);
   const title=assertText(input.title,3,100,'Campaign title');
   const message=assertText(input.message,5,300,'Campaign message');
   const channel=['in-app','sms','email'].includes(input.channel)?input.channel:'in-app';
   const targetSegment=String(input.targetSegment||'all').trim();
   const targetBranchId=String(input.targetBranchId||'').trim();
   const id='cmp-'+randomUUID().slice(0,8);
   const doc={id,title,channel,targetSegment,targetBranchId,message,status:'draft',eligibleCount:0,skippedOptOutCount:0,createdBy:user.id,createdAt:now};
   await store.append([['campaigns',doc],auditTuple('crm.campaign.created',user.id,now,{campaignId:id,title})]);
   return send(201,doc);
  }

  m=match(/^\/api\/customer-intelligence\/campaigns\/([a-zA-Z0-9_-]+)\/activate$/);
  if(m&&method==='POST'){
   if(!isCRM(user))return deny('Customer Intelligence is restricted to Marketing and Superadmin');
   const input=await body(req);
   assertReason(input);
   const reason=input.reason.trim();
   const cmp=await store.get('campaigns',m[1]);
   if(!cmp)return send(404,{error:'Campaign not found'});
   if(cmp.status==='active')return send(409,{error:'Campaign already active'});
   const customers=await store.list('customers');
   const inSegment=customers.filter(c=>{
    if(c.deletionRequested)return false;
    if(cmp.targetBranchId&&c.preferredBranchId!==cmp.targetBranchId)return false;
    if(cmp.targetSegment&&cmp.targetSegment!=='all'&&c.tier!==cmp.targetSegment)return false;
    return true;
   });
   const eligible=inSegment.filter(c=>!c.marketingOptOut);
   const skippedOptOut=inSegment.filter(c=>c.marketingOptOut);
   await store.commit([['campaigns',cmp.id]],([cur])=>{
    if(!cur)throw fail(404,'Campaign not found');
    if(cur.status==='active')throw fail(409,'Campaign already active');
    return [
     {c:'campaigns',id:cur.id,data:{...cur,status:'active',eligibleCustomerIds:eligible.map(c=>c.id),eligibleCount:eligible.length,skippedOptOutCount:skippedOptOut.length,activatedBy:user.id,activatedAt:now,activationReason:reason}},
     auditWrite('crm.campaign.activated',user.id,now,{campaignId:cur.id,eligibleCount:eligible.length,skippedOptOutCount:skippedOptOut.length,reason})
    ];
   });
   return send(200,await store.get('campaigns',cmp.id));
  }

  if(path==='/api/customer-intelligence/export'&&method==='GET'){
   if(!isCRM(user))return deny('Customer Intelligence export is restricted to Marketing and Superadmin');
   const reason=(fullUrl.searchParams.get('reason')||'').trim();
   assertReason({reason});
   const [customers,balances]=await Promise.all([store.list('customers'),store.list('pointsBalances')]);
   const balMap=new Map(balances.map(b=>[b.customerId,b.pointsBalance]));
   const rows=customers.map(c=>({
    memberCode:c.memberCode,
    displayName:c.displayName,
    maskedPhone:maskPhone(c.phone),
    maskedEmail:maskEmail(c.email),
    tier:c.tier,
    rfmSegment:c.rfmSegment,
    ageBand:c.ageBand,
    city:c.city,
    preferredBranchId:c.preferredBranchId,
    marketingOptOut:Boolean(c.marketingOptOut),
    lifetimeSpendCentavos:c.lifetimeSpendCentavos||0,
    pointsBalance:balMap.get(c.id)??0
   }));
   await store.append([auditTuple('crm.export.generated',user.id,now,{rowCount:rows.length,reason})]);
   return send(200,{generatedAt:now,generatedBy:user.id,reason,rowCount:rows.length,rows});
  }

  // --- POS & FINANCE NARROW LOYALTY ENDPOINTS ---
  if(path==='/api/loyalty/checkout/lookup'&&method==='POST'){
   if(!isCheckout(user))return deny('Not authorized for POS loyalty lookup');
   const input=await body(req);
   const memberCode=String(input.memberCode||'').trim().toUpperCase();
   const qrToken=String(input.qrToken||'').trim().toUpperCase();
   if(!memberCode&&!qrToken)return send(400,{error:'Provide memberCode or qrToken'});
   const [customers,balances,rewards]=await Promise.all([store.list('customers'),store.list('pointsBalances'),store.list('loyaltyRewards')]);
   let token=null,cust=null;
   if(qrToken){
    token=await store.get('redeemTokens',qrToken);
    if(!token)return send(404,{error:'QR token not found'});
    if(token.used)return send(409,{error:'QR token already redeemed'});
    if(token.expiresAt<=now)return send(400,{error:'QR token expired'});
    cust=customers.find(c=>c.id===token.customerId);
   }else{
    cust=customers.find(c=>c.memberCode===memberCode);
   }
   if(!cust)return send(404,{error:'Member not found'});
   const bal=balances.find(b=>b.customerId===cust.id)||{pointsBalance:0};
   // Strictly narrow response: ZERO phone, email, ageBand, city, RFM, or spending history
   const firstNameInitial=cust.displayName?`${cust.displayName.split(' ')[0]} ${cust.displayName.split(' ')[1]?.[0]||''}.`.trim():cust.memberCode;
   await store.append([auditTuple('loyalty.checkout.lookup',user.id,now,{memberCode:cust.memberCode,viaQr:Boolean(qrToken)})]);
   return send(200,{
    customerId:cust.id,
    memberCode:cust.memberCode,
    label:firstNameInitial,
    tier:cust.tier,
    verified:Boolean(cust.verified),
    pointsBalance:bal.pointsBalance,
    token:token?{qrToken:token.id,rewardId:token.rewardId,expiresAt:token.expiresAt,rewardTitle:rewards.find(r=>r.id===token.rewardId)?.title||token.rewardId}:null,
    eligibleRewards:cust.verified?rewards.filter(r=>r.active&&r.pointsCost<=bal.pointsBalance).map(r=>({id:r.id,code:r.code,title:r.title,pointsCost:r.pointsCost,valueCentavos:r.valueCentavos})):[]
   });
  }

  if(path==='/api/loyalty/earn'&&method==='POST'){
   if(!isCheckout(user))return deny('Not authorized to award POS loyalty points');
   const input=await body(req);
   const saleId=String(input.saleId||'').trim();
   const memberCode=String(input.memberCode||'').trim().toUpperCase();
   const customerId=String(input.customerId||'').trim();
   if(!saleId)return send(400,{error:'saleId is required'});
   if(!memberCode&&!customerId)return send(400,{error:'customerId or memberCode is required'});

   const [sale,customers,policies,allEvents]=await Promise.all([
    store.get('sales',saleId),
    store.list('customers'),
    store.list('loyaltyPolicies'),
    store.list('pointsEvents')
   ]);
   if(!sale)return send(404,{error:'Settled sale not found'});
   if(sale.status!=='posted')return send(409,{error:'Only posted non-refunded sales can earn points'});
   const cust=customers.find(c=>customerId?c.id===customerId:c.memberCode===memberCode);
   if(!cust)return send(404,{error:'Member not found'});
   if(!cust.verified)return send(403,{error:'Customer phone OTP verification is required to earn points'});
   if(cust.deletionRequested)return send(409,{error:'Customer deletion requested; cannot earn points'});

   const policy=activePolicyFrom(policies);
   const tierObj=tierForSpend(cust.lifetimeSpendCentavos||0,policy);
   const eligibleCentavos=sale.response?.totalCentavos??0;
   const earned=computePointsEarned(eligibleCentavos,policy,tierObj.multiplierBps);
   const earnId=`earn__${saleId}`;
   const today=manilaDate();
   const todayEarns=allEvents.filter(e=>e.customerId===cust.id&&e.type==='earn'&&manilaDate(new Date(e.createdAt))===today).length;

   let eventDoc=null;
   await store.commit([['customers',cust.id],['pointsBalances',cust.id],['pointsEvents',earnId]],([c,bal,existingEarn])=>{
    const b=bal||{id:cust.id,customerId:cust.id,pointsBalance:0,totalEarned:0,totalRedeemed:0,updatedAt:now};
    if(!c||!c.verified)throw fail(403,'Verified customer required');
    if(existingEarn)throw fail(409,'Points already earned for this sale');
    const newSpend=(c.lifetimeSpendCentavos||0)+eligibleCentavos;
    const newTier=tierForSpend(newSpend,policy).name;
    eventDoc={id:earnId,type:'earn',saleId,branchId:sale.branchId,customerId:c.id,memberCode:c.memberCode,policyId:policy.id,eligibleCentavos,pointsDelta:earned,createdBy:user.id,createdAt:now};
    const writes=[
     {c:'customers',id:c.id,data:{...c,lifetimeSpendCentavos:newSpend,tier:newTier}},
     {c:'pointsBalances',id:c.id,data:{...b,pointsBalance:b.pointsBalance+earned,totalEarned:b.totalEarned+earned,updatedAt:now}},
     {c:'pointsEvents',id:earnId,create:true,data:eventDoc},
     outboxWrite({eventType:'loyalty.earned',aggregateId:earnId,scope:{branchId:sale.branchId},payload:{saleId,customerId:c.id,pointsDelta:earned},createdAt:now}),
     auditWrite('loyalty.points.earned',user.id,now,{saleId,customerId:c.id,pointsDelta:earned,branchId:sale.branchId})
    ];
    if(earned>=(policy.fraudHighPointsThreshold||400)||(todayEarns+1)>=(policy.fraudVelocityLimitPerDay||5)){
     const sigId='sig-'+randomUUID().slice(0,8);
     writes.push({c:'fraudSignals',id:sigId,create:true,data:{id:sigId,type:earned>=(policy.fraudHighPointsThreshold||400)?'high_points_earn':'daily_velocity',severity:'medium',customerId:c.id,memberCode:c.memberCode,branchId:sale.branchId,saleId,pointsDelta:earned,status:'open',createdAt:now}});
    }
    return writes;
   });
   return send(201,{event:eventDoc,balance:await store.get('pointsBalances',cust.id)});
  }

  m=match(/^\/api\/loyalty\/reverse\/([a-zA-Z0-9_-]+)$/);
  if(m&&method==='POST'){
   if(!isCheckout(user))return deny('Not authorized to reverse loyalty points');
   const saleId=m[1];
   const input=await body(req);
   const reasonObj={reason:input.reason||'Sale refunded at POS'};
   assertReason(reasonObj);
   const reason=reasonObj.reason.trim();
   const earnId=`earn__${saleId}`;
   const revId=`rev-earn__${saleId}`;
   const [sale,earnEv]=await Promise.all([store.get('sales',saleId),store.get('pointsEvents',earnId)]);
   if(!sale)return send(404,{error:'Sale not found'});
   if(sale.status!=='refunded')return send(409,{error:'Sale must be refunded before reversing loyalty points'});
   if(!earnEv)return send(404,{error:'No loyalty earn event recorded for this sale'});

   let revDoc=null;
   await store.commit([['pointsEvents',revId],['pointsBalances',earnEv.customerId]],([existingRev,b])=>{
    if(existingRev)throw fail(409,'Loyalty points already reversed for this sale');
    if(!b)throw fail(404,'Customer balance not found');
    const clawback=Math.min(b.pointsBalance,earnEv.pointsDelta);
    const shortfallPoints=earnEv.pointsDelta-clawback;
    revDoc={id:revId,type:'earn_reversal',saleId,branchId:sale.branchId,customerId:earnEv.customerId,memberCode:earnEv.memberCode,pointsDelta:-clawback,originalEarned:earnEv.pointsDelta,shortfallPoints,reason,createdBy:user.id,createdAt:now};
    const writes=[
     {c:'pointsBalances',id:b.id,data:{...b,pointsBalance:b.pointsBalance-clawback,updatedAt:now}},
     {c:'pointsEvents',id:revId,create:true,data:revDoc},
     outboxWrite({eventType:'loyalty.reversed',aggregateId:revId,scope:{branchId:sale.branchId},payload:{saleId,customerId:earnEv.customerId,clawback},createdAt:now}),
     auditWrite('loyalty.points.reversed',user.id,now,{saleId,customerId:earnEv.customerId,clawback,shortfallPoints,reason})
    ];
    if(shortfallPoints>0){
     const sigId='sig-'+randomUUID().slice(0,8);
     writes.push({c:'fraudSignals',id:sigId,create:true,data:{id:sigId,type:'refund_shortfall',severity:'high',customerId:earnEv.customerId,memberCode:earnEv.memberCode,branchId:sale.branchId,saleId,shortfallPoints,status:'open',createdAt:now}});
    }
    return writes;
   });
   return send(201,{reversal:revDoc,balance:await store.get('pointsBalances',earnEv.customerId)});
  }

  if(path==='/api/loyalty/checkout/redeem'&&method==='POST'){
   if(!isCheckout(user))return deny('Not authorized to redeem loyalty rewards');
   const input=await body(req);
   const qrToken=String(input.qrToken||'').trim().toUpperCase();
   const branchId=String(input.branchId||'').trim();
   if(!qrToken||!branchId)return send(400,{error:'qrToken and branchId are required'});
   if(!branches.some(b=>b.id===branchId))return send(400,{error:'Invalid branchId'});

   const preTok=await store.get('redeemTokens',qrToken);
   if(!preTok)return send(404,{error:'QR token not found'});
   if(preTok.used)return send(409,{error:'QR token already redeemed'});
   if(preTok.expiresAt<=now)return send(400,{error:'QR token expired'});

   let redemption=null,settlement=null;
   try{
    await store.commit([['redeemTokens',qrToken],['customers',preTok.customerId],['pointsBalances',preTok.customerId],['loyaltyRewards',preTok.rewardId]],([tok,cust,bal,reward])=>{
     if(!tok||tok.used)throw fail(409,'QR token already redeemed');
     if(tok.expiresAt<=now)throw fail(400,'QR token expired');
     if(!cust||!cust.verified)throw fail(403,'Customer phone OTP verification required');
     if(!reward||!reward.active)throw fail(400,'Reward unavailable');
     if(!bal||bal.pointsBalance<reward.pointsCost)throw fail(409,'Insufficient points balance');

     const redId=`red__${qrToken}`;
     const setId=`lset__${qrToken}`;
     const homeBranchId=cust.preferredBranchId||branchId;
     const crossBranch=homeBranchId!==branchId;

     redemption={id:redId,type:'redeem',qrToken,branchId,customerId:cust.id,memberCode:cust.memberCode,rewardId:reward.id,rewardCode:reward.code,pointsDelta:-reward.pointsCost,valueCentavos:reward.valueCentavos,createdBy:user.id,createdAt:now};
     settlement={id:setId,period:manilaDate().slice(0,7),redemptionId:redId,memberCode:cust.memberCode,rewardCode:reward.code,homeBranchId,redeemBranchId:branchId,crossBranch,pointsRedeemed:reward.pointsCost,settlementCentavos:reward.valueCentavos,status:'open',createdAt:now};

     return [
      {c:'redeemTokens',id:qrToken,data:{...tok,used:true,usedAt:now,usedBranchId:branchId,usedBy:user.id}},
      {c:'pointsBalances',id:cust.id,data:{...bal,pointsBalance:bal.pointsBalance-reward.pointsCost,totalRedeemed:bal.totalRedeemed+reward.pointsCost,updatedAt:now}},
      {c:'pointsEvents',id:redId,create:true,data:redemption},
      {c:'loyaltySettlements',id:setId,create:true,data:settlement},
      outboxWrite({eventType:'loyalty.redeemed',aggregateId:redId,scope:{branchId},payload:{qrToken,rewardCode:reward.code,pointsCost:reward.pointsCost},createdAt:now}),
      auditWrite('loyalty.reward.redeemed',user.id,now,{qrToken,rewardCode:reward.code,pointsCost:reward.pointsCost,branchId,homeBranchId,crossBranch})
     ];
    });
   }catch(err){
    if(err?.status)throw err;
    const latest=await store.get('redeemTokens',qrToken);
    if(latest?.used)return send(409,{error:'QR token already redeemed'});
    throw fail(409,err?.message||'Concurrent redemption conflict');
   }
   return send(201,{redemption,settlement:stripSettlementPII(settlement),balance:await store.get('pointsBalances',preTok.customerId)});
  }

  if(path==='/api/loyalty/settlements'&&method==='GET'){
   if(!isSettlementViewer(user))return deny('Not authorized for loyalty cross-branch settlements');
   const settlements=await store.list('loyaltySettlements');
   return send(200,{settlements:settlements.map(stripSettlementPII).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))});
  }

  m=match(/^\/api\/loyalty\/settlements\/([a-zA-Z0-9_-]+)\/settle$/);
  if(m&&method==='POST'){
   if(!isFinance(user))return deny('Only Finance or Superadmin can settle loyalty clearing balances');
   const input=await body(req);
   assertReason(input);
   const reason=input.reason.trim();
   const s=await store.get('loyaltySettlements',m[1]);
   if(!s)return send(404,{error:'Settlement not found'});
   if(s.status==='settled')return send(409,{error:'Settlement already settled'});
   await store.commit([['loyaltySettlements',s.id]],([cur])=>{
    if(!cur)throw fail(404,'Settlement not found');
    if(cur.status==='settled')throw fail(409,'Settlement already settled');
    return [
     {c:'loyaltySettlements',id:cur.id,data:{...cur,status:'settled',settledBy:user.id,settledAt:now,settlementReason:reason}},
     auditWrite('loyalty.settlement.settled',user.id,now,{settlementId:cur.id,settlementCentavos:cur.settlementCentavos,reason})
    ];
   });
   return send(200,stripSettlementPII(await store.get('loyaltySettlements',s.id)));
  }

  // --- CUSTOMER PORTAL (RDV Rewards, customer self-only) ---
  if(path.startsWith('/api/rewards/')){
   if(!isCustomer(user))return deny('RDV Rewards self-service is restricted to customer accounts');
   const customers=await store.list('customers');
   const cust=customers.find(c=>c.accountId===user.id);
   if(!cust)return send(404,{error:'No customer membership profile linked to this account'});

   if(path==='/api/rewards/me'&&method==='GET'){
    const [bal,policies,rewards,events,tokens,campaigns]=await Promise.all([
     store.get('pointsBalances',cust.id),
     store.list('loyaltyPolicies'),
     store.list('loyaltyRewards'),
     store.list('pointsEvents'),
     store.list('redeemTokens'),
     store.list('campaigns')
    ]);
    const myCampaigns=cust.marketingOptOut||cust.deletionRequested?[]:campaigns.filter(c=>c.status==='active'&&(!c.eligibleCustomerIds||c.eligibleCustomerIds.includes(cust.id))).map(c=>({id:c.id,title:c.title,message:c.message,channel:c.channel,activatedAt:c.activatedAt}));
    return send(200,{
     customer:{
      id:cust.id,
      memberCode:cust.memberCode,
      displayName:cust.displayName,
      maskedPhone:maskPhone(cust.phone),
      verified:Boolean(cust.verified),
      verifiedAt:cust.verifiedAt||null,
      govIdRequired:false,
      ageBand:cust.ageBand||'',
      city:cust.city||'',
      preferredBranchId:cust.preferredBranchId||'',
      marketingOptOut:Boolean(cust.marketingOptOut),
      deletionRequested:Boolean(cust.deletionRequested),
      tier:cust.tier,
      lifetimeSpendCentavos:cust.lifetimeSpendCentavos||0
     },
     balance:bal||{pointsBalance:0,totalEarned:0,totalRedeemed:0},
     activePolicy:activePolicyFrom(policies),
     rewards:rewards.filter(r=>r.active),
     events:events.filter(e=>e.customerId===cust.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
     activeTokens:tokens.filter(t=>t.customerId===cust.id&&!t.used&&t.expiresAt>now).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
     campaigns:myCampaigns,
     branches:branches.map(b=>({id:b.id,name:b.name,status:b.status}))
    });
   }

   if(path==='/api/rewards/otp/request'&&method==='POST'){
    const input=await body(req);
    const phone=assertText(input.phone||cust.phone,7,20,'Mobile number');
    const challenges=await store.list('otpChallenges');
    const cutoff=new Date(Date.now()-10*60*1000).toISOString();
    const recent=challenges.filter(ch=>ch.customerId===cust.id&&ch.createdAt>=cutoff);
    if(recent.length>=3)return send(429,{error:'OTP rate limit reached (max 3 requests per 10 minutes)'});
    const code=String(100000+Math.floor(Math.random()*900000));
    const challengeId='otp-'+randomUUID().slice(0,8);
    const expiresAt=new Date(Date.now()+10*60*1000).toISOString();
    const doc={id:challengeId,customerId:cust.id,phone,code,used:false,expiresAt,createdAt:now};
    await store.append([['otpChallenges',doc],auditTuple('rewards.otp.requested',user.id,now,{customerId:cust.id,maskedPhone:maskPhone(phone),govIdRequired:false})]);
    return send(201,{challengeId,demoOtp:code,expiresAt,maskedPhone:maskPhone(phone),govIdRequired:false});
   }

   if(path==='/api/rewards/otp/verify'&&method==='POST'){
    const input=await body(req);
    const challengeId=String(input.challengeId||'').trim();
    const code=String(input.code||'').trim();
    if(!challengeId||!code)return send(400,{error:'challengeId and code are required'});
    const pre=await store.get('otpChallenges',challengeId);
    if(!pre||pre.customerId!==cust.id)return send(404,{error:'OTP challenge not found'});
    await store.commit([['otpChallenges',challengeId],['customers',cust.id]],([ch,c])=>{
     if(!ch||ch.customerId!==cust.id)throw fail(404,'OTP challenge not found');
     if(ch.used)throw fail(409,'OTP challenge already used');
     if(ch.expiresAt<=now)throw fail(400,'OTP challenge expired');
     if(ch.code!==code)throw fail(400,'Invalid OTP code');
     return [
      {c:'otpChallenges',id:challengeId,data:{...ch,used:true,verifiedAt:now}},
      {c:'customers',id:c.id,data:{...c,phone:ch.phone,verified:true,verifiedAt:now,govIdRequired:false}},
      auditWrite('rewards.otp.verified',user.id,now,{customerId:c.id,govIdRequired:false})
     ];
    });
    return send(200,{verified:true,govIdRequired:false,maskedPhone:maskPhone(pre.phone)});
   }

   if(path==='/api/rewards/qr'&&method==='POST'){
    const input=await body(req);
    const rewardId=String(input.rewardId||'').trim();
    if(!cust.verified)return send(403,{error:'Verify mobile phone via OTP before generating a reward QR token'});
    if(cust.deletionRequested)return send(409,{error:'Account deletion requested'});
    const [reward,bal]=await Promise.all([store.get('loyaltyRewards',rewardId),store.get('pointsBalances',cust.id)]);
    if(!reward||!reward.active)return send(404,{error:'Reward not found or inactive'});
    if(!bal||bal.pointsBalance<reward.pointsCost)return send(400,{error:`Need ${reward.pointsCost} points (balance: ${bal?.pointsBalance??0})`});
    const qrToken='QR-'+randomUUID().slice(0,8).toUpperCase();
    const expiresAt=new Date(Date.now()+5*60*1000).toISOString();
    const doc={id:qrToken,customerId:cust.id,memberCode:cust.memberCode,rewardId:reward.id,pointsCost:reward.pointsCost,used:false,expiresAt,createdAt:now};
    await store.append([['redeemTokens',doc],auditTuple('rewards.qr.issued',user.id,now,{customerId:cust.id,qrToken,rewardId:reward.id})]);
    return send(201,doc);
   }

   if(path==='/api/rewards/privacy'&&method==='POST'){
    const input=await body(req);
    const nextBranch=input.preferredBranchId!==undefined?String(input.preferredBranchId||'').trim():cust.preferredBranchId;
    if(nextBranch&&!branches.some(b=>b.id===nextBranch))return send(400,{error:'Invalid preferredBranchId'});
    const nextAge=input.ageBand!==undefined?String(input.ageBand||'').trim().slice(0,30):cust.ageBand;
    const nextCity=input.city!==undefined?String(input.city||'').trim().slice(0,60):cust.city;
    const nextOptOut=input.marketingOptOut!==undefined?Boolean(input.marketingOptOut):Boolean(cust.marketingOptOut);
    const reqDel=input.requestDeletion===true?true:Boolean(cust.deletionRequested);
    await store.commit([['customers',cust.id]],([c])=>{
     return [
      {c:'customers',id:c.id,data:{...c,preferredBranchId:nextBranch,ageBand:nextAge,city:nextCity,marketingOptOut:reqDel?true:nextOptOut,deletionRequested:reqDel,...(reqDel&&!c.deletionRequestedAt?{deletionRequestedAt:now}:{})}},
      auditWrite(reqDel?'rewards.deletion.requested':'rewards.privacy.updated',user.id,now,{customerId:c.id,marketingOptOut:reqDel?true:nextOptOut,requestDeletion:reqDel})
     ];
    });
    const updated=await store.get('customers',cust.id);
    return send(200,{preferredBranchId:updated.preferredBranchId,ageBand:updated.ageBand,city:updated.city,marketingOptOut:updated.marketingOptOut,deletionRequested:updated.deletionRequested});
   }

   if(path==='/api/rewards/menu'&&method==='GET'){
    const today=manilaDate();
    const [items,boms,prices]=await Promise.all([store.list('items'),store.list('boms'),store.list('prices')]);
    const menu=items.filter(i=>i.type==='finished'&&i.status==='active').map(i=>{
     const p=versionAt(prices,i.id,today),b=versionAt(boms,i.id,today);
     if(!p||!b)return null;
     return {id:i.id,name:i.name,station:i.station||'bar',unitPriceCentavos:p.priceCentavos,effectiveDate:p.effectiveDate};
    }).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name));
    return send(200,{branches:branches.map(b=>({id:b.id,name:b.name})),items:menu});
   }

   if(path==='/api/rewards/orders'&&method==='GET'){
    const [orders,tickets,notifications]=await Promise.all([store.list('orders'),store.list('tickets'),store.list('notifications')]);
    const myOrders=orders.filter(o=>o.customerId===cust.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(o=>{
     const t=tickets.find(tk=>tk.orderId===o.id||tk.saleId===o.id);
     return {id:o.id,branchId:o.branchId,branchName:branches.find(b=>b.id===o.branchId)?.name||o.branchId,status:o.status,ticketStatus:t?t.status:null,lines:o.lines,previewTotalCentavos:o.previewTotalCentavos,note:o.note||'',createdAt:o.createdAt};
    });
    const myNotes=notifications.filter(n=>n.customerId===cust.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,25);
    return send(200,{orders:myOrders,notifications:myNotes});
   }

   if(path==='/api/rewards/orders'&&method==='POST'){
    if(cust.deletionRequested)return send(403,{error:'Account deletion requested; mobile ordering disabled'});
    const input=await body(req);
    if(!branches.some(b=>b.id===input.branchId))return send(400,{error:'Select a valid pickup branch'});
    if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>20)return send(400,{error:'Provide 1–20 order lines'});
    const normalizedLines=input.lines.map(l=>{
     if(!l||typeof l.itemId!=='string')throw Error('Each line needs an itemId');
     if(!Number.isInteger(l.qty)||l.qty<1||l.qty>20)throw Error('Quantity must be integer 1–20');
     const mod=typeof l.modifiers==='string'?l.modifiers.trim().slice(0,120):'';
     return {itemId:l.itemId,qty:l.qty,...(mod?{modifiers:mod}:{})};
    });
    const pickupNote=typeof input.pickupNote==='string'?input.pickupNote.trim().slice(0,60):'';
    const [items,boms,prices]=await Promise.all([store.list('items'),store.list('boms'),store.list('prices')]);
    const preview=resolveSale(normalizedLines,items,boms,prices,manilaDate());
    const orderId='rew_'+randomUUID().replace(/-/g,'').slice(0,12);
    const note=(`RDV Rewards Pickup · ${cust.memberCode}${pickupNote?' · '+pickupNote:''}`).slice(0,120);
    const order={id:orderId,branchId:input.branchId,terminalId:null,cashierId:null,orderType:'takeaway',channel:'rdv-rewards',customerId:cust.id,memberCode:cust.memberCode,note,status:'open',lines:normalizedLines,previewTotalCentavos:preview.totalCentavos,createdAt:now};
    const notif={id:randomUUID(),customerId:cust.id,branchId:input.branchId,kind:'order-placed',message:`Pickup order ${orderId} sent to ${branches.find(b=>b.id===input.branchId)?.name||input.branchId} — pay at counter (${(preview.totalCentavos/100).toFixed(2)} PHP).`,createdAt:now};
    await store.append([['orders',order],['notifications',notif],auditTuple('rewards.order.placed',user.id,now,{orderId,branchId:input.branchId,memberCode:cust.memberCode,totalCentavos:preview.totalCentavos})]);
    return send(201,order);
   }

   if(path==='/api/rewards/support'&&method==='GET'){
    const tickets=(await store.list('customerSupportTickets')).filter(t=>t.customerId===cust.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    return send(200,tickets);
   }

   if(path==='/api/rewards/support'&&method==='POST'){
    const input=await body(req);
    const category=['order','points','account','branch'].includes(input.category)?input.category:'order';
    const subject=assertText(input.subject,3,100,'Subject');
    const message=assertText(input.message,5,400,'Message');
    const doc={id:'sup-'+randomUUID().slice(0,8),customerId:cust.id,memberCode:cust.memberCode,displayName:cust.displayName,category,subject,message,status:'open',createdAt:now};
    await store.append([['customerSupportTickets',doc],auditTuple('rewards.support.submitted',user.id,now,{ticketId:doc.id,memberCode:cust.memberCode,category})]);
    return send(201,doc);
   }
  }

  return false;
 };
}
