import {randomUUID} from 'node:crypto';
import {entities,assertReason,assertMonth,grantRoles,hasRole,manilaDate} from './domain.mjs';
import {outboxWrite} from './outbox.mjs';

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

export function capitalSeed(){
 const investors=[
  {id:'inv-001',code:'INV-001',accountId:'investor',fullName:'Elena Cruz',email:'elena.cruz@example.invalid',investorType:'individual',city:'Cagayan de Oro',ageBand:'35-44',contactPreference:'portal',status:'activated',createdAt:'2026-11-01T00:00:00.000Z'},
  {id:'inv-002',code:'INV-002',accountId:null,fullName:'Marco Reyes',email:'marco.reyes@example.invalid',investorType:'individual',city:'Ozamiz City',ageBand:'45-54',contactPreference:'portal',status:'activated',createdAt:'2026-11-01T00:00:00.000Z'},
  {id:'inv-003',code:'INV-003',accountId:null,fullName:'Sofia Tan',email:'sofia.tan@example.invalid',investorType:'corporate',city:'Cebu City',ageBand:'25-34',contactPreference:'email',status:'invited',createdAt:'2026-11-01T00:00:00.000Z'}
 ];

 const investments=[
  {id:'ivm-001',code:'IVM-001',investorId:'inv-001',entityId:'holdings',entityName:'RAAN DAY VU HOLDINGS CORP.',instrument:'Equity',equityBps:250,principalCentavos:50000000,indicativeValuationCentavos:58000000,effectiveDate:'2026-11-01',holdingsVerified:true,holdingsVerifiedBy:'seed',financeVerified:true,financeVerifiedBy:'seed',status:'approved',createdAt:'2026-11-01T00:00:00.000Z'},
  {id:'ivm-002',code:'IVM-002',investorId:'inv-001',entityId:'realestate',entityName:'Real Estate (registered name to verify)',instrument:'Equity',equityBps:500,principalCentavos:30000000,indicativeValuationCentavos:34000000,effectiveDate:'2026-11-01',holdingsVerified:true,holdingsVerifiedBy:'seed',financeVerified:true,financeVerifiedBy:'seed',status:'approved',createdAt:'2026-11-01T00:00:00.000Z'},
  {id:'ivm-003',code:'IVM-003',investorId:'inv-002',entityId:'logistics',entityName:'Logistics (registered name to verify)',instrument:'Equity',equityBps:400,principalCentavos:40000000,indicativeValuationCentavos:45000000,effectiveDate:'2026-11-01',holdingsVerified:true,holdingsVerifiedBy:'seed',financeVerified:true,financeVerifiedBy:'seed',status:'approved',createdAt:'2026-11-01T00:00:00.000Z'}
 ];

 const investorDistributions=[
  {id:'idst-001',investorId:'inv-001',investmentId:'ivm-001',entityId:'holdings',period:'2026-11',declaredCentavos:4500000,paidCentavos:3500000,paymentRef:'PAY-2026-014',status:'partial',declaredAt:'2026-11-15T00:00:00.000Z'},
  {id:'idst-002',investorId:'inv-002',investmentId:'ivm-003',entityId:'logistics',period:'2026-11',declaredCentavos:3200000,paidCentavos:3200000,paymentRef:'PAY-2026-018',status:'paid',declaredAt:'2026-11-15T00:00:00.000Z'}
 ];

 const publishedReports=[
  {id:'rep-2026-11-holdings',entityId:'holdings',entityName:'RAAN DAY VU HOLDINGS CORP.',period:'2026-11',frequency:'monthly',title:'Holdings Monthly Snapshot — Nov 2026',revenueCentavos:42000000,expensesCentavos:34000000,netProfitCentavos:8000000,commentary:'Approved illustrative entity performance snapshot (not a personal return commitment).',grantedInvestorIds:['inv-001'],status:'published',immutableSnapshot:true,createdBy:'seed',createdAt:'2026-11-30T00:00:00.000Z',publishedBy:'seed',publishedAt:'2026-12-01T00:00:00.000Z'},
  {id:'rep-2026-12-draft',entityId:'realestate',entityName:'Real Estate (registered name to verify)',period:'2026-12',frequency:'monthly',title:'Real Estate Dec 2026 Draft',revenueCentavos:14500000,expensesCentavos:4200000,netProfitCentavos:10300000,commentary:'Internal draft pending approval.',grantedInvestorIds:['inv-001'],status:'draft',immutableSnapshot:false,createdBy:'seed',createdAt:'2026-12-05T00:00:00.000Z'}
 ];

 const capitalBulletins=[
  {id:'bul-001',title:'Ozamiz Airport Expansion Round (Information Brief)',body:'Management is exploring an expansion capital round. Request the approved brief or message RDV Capital privately.',disclaimer:'Interest is not an investment commitment or reservation of shares.',targetInvestorIds:['inv-001'],status:'published',createdBy:'seed',createdAt:'2026-12-01T00:00:00.000Z',complianceApprovedBy:'seed',publishedAt:'2026-12-02T00:00:00.000Z'},
  {id:'bul-002',title:'Draft CDO Logistics Fleet Expansion',body:'Internal draft opportunity pending compliance review.',disclaimer:'Interest is not an investment commitment.',targetInvestorIds:['inv-001'],status:'draft',createdBy:'seed',createdAt:'2026-12-05T00:00:00.000Z'}
 ];

 return {investors,investments,investorDistributions,publishedReports,capitalBulletins};
}

export function capitalRoutes({store,json,body,fail,denied}){
 const isCap=user=>grantRoles(user).some(r=>['superadmin','capital'].includes(r));
 const isHoldings=user=>hasRole(user,'superadmin');
 const isFin=user=>grantRoles(user).some(r=>['superadmin','finance'].includes(r));
 const isInvestor=user=>hasRole(user,'investor');
 const auditWrite=(action,actor,now,details)=>{const id=randomUUID();return {c:'audit',id,create:true,data:{id,action,actor,createdAt:now,details}};};
 const auditTuple=(action,actor,now,details)=>['audit',{id:randomUUID(),action,actor,createdAt:now,details}];

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Not authorized for RDV Capital action'});};
  const match=re=>path.match(re);

  if(path==='/api/capital/overview'&&method==='GET'){
   if(!isCap(user))return deny();
   const [investors,investments,investorDistributions,publishedReports,capitalBulletins,capitalMessages,bulletinInterests]=await Promise.all([
    store.list('investors'),
    store.list('investments'),
    store.list('investorDistributions'),
    store.list('publishedReports'),
    store.list('capitalBulletins'),
    store.list('capitalMessages'),
    store.list('bulletinInterests')
   ]);
   return send(200,{
    entities,
    investors:investors.sort((a,b)=>a.code.localeCompare(b.code)),
    investments:investments.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    investorDistributions:investorDistributions.sort((a,b)=>b.declaredAt.localeCompare(a.declaredAt)),
    publishedReports:publishedReports.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    capitalBulletins:capitalBulletins.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    capitalMessages:capitalMessages.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    bulletinInterests
   });
  }

  if(path==='/api/capital/investors'&&method==='POST'){
   if(!isCap(user))return deny();
   const input=await body(req);
   const fullName=assertText(input.fullName,2,100,'Full name');
   const email=assertText(input.email,5,120,'Email').toLowerCase();
   const investorType=['individual','corporate'].includes(input.investorType)?input.investorType:'individual';
   const city=assertText(input.city||'Not provided',2,80,'City / region');
   const ageBand=assertText(input.ageBand||'Not provided',2,30,'Age band');
   const id='inv-'+randomUUID().slice(0,8);
   const inv={
    id,code:'INV-'+id.slice(4,8).toUpperCase(),accountId:null,fullName,email,investorType,city,ageBand,
    contactPreference:'portal',status:'invited',createdBy:user.id,createdAt:now
   };
   await store.append([['investors',inv],auditTuple('capital.investor.created',user.id,now,{investorId:id,investorType})]);
   return send(201,inv);
  }

  if(path==='/api/capital/investors/import'&&method==='POST'){
   if(!isCap(user))return deny();
   const input=await body(req);
   if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>100)throw Error('Provide 1 to 100 investor rows for import');
   const existing=await store.list('investors');
   const emails=new Set(existing.map(x=>x.email.toLowerCase()));
   const rows=[];
   let skippedCount=0;
   for(let i=0;i<input.rows.length;i++){
    const r=input.rows[i];
    if(!r||typeof r.fullName!=='string'||r.fullName.trim().length<2||typeof r.email!=='string'||!r.email.includes('@')){skippedCount++;continue;}
    const email=r.email.trim().toLowerCase();
    if(emails.has(email)){skippedCount++;continue;}
    emails.add(email);
    const id='inv-'+randomUUID().slice(0,8);
    rows.push(['investors',{
     id,code:'INV-'+id.slice(4,8).toUpperCase(),accountId:null,
     fullName:r.fullName.trim().slice(0,100),email,
     investorType:['individual','corporate'].includes(r.investorType)?r.investorType:'individual',
     city:(typeof r.city==='string'&&r.city.trim())?r.city.trim().slice(0,80):'Not provided',
     ageBand:(typeof r.ageBand==='string'&&r.ageBand.trim())?r.ageBand.trim().slice(0,30):'Not provided',
     contactPreference:'portal',status:'invited',createdBy:user.id,createdAt:now
    }]);
   }
   rows.push(auditTuple('capital.investors.imported',user.id,now,{importedCount:rows.length,skippedCount}));
   await store.append(rows);
   return send(201,{importedCount:rows.length-1,skippedCount});
  }

  if(path==='/api/capital/investments'&&method==='POST'){
   if(!isCap(user))return deny();
   const input=await body(req);
   const inv=await store.get('investors',input.investorId);
   if(!inv)return send(404,{error:'Investor not found'});
   const ent=entities.find(e=>e.id===input.entityId);
   if(!ent)return send(404,{error:'Issuing entity not found'});
   if(!Number.isInteger(input.equityBps)||input.equityBps<=0||input.equityBps>10000)throw Error('equityBps must be integer 1–10000');
   if(!Number.isInteger(input.principalCentavos)||input.principalCentavos<=0)throw Error('principalCentavos must be positive integer');
   const val=input.indicativeValuationCentavos??input.principalCentavos;
   if(!Number.isInteger(val)||val<0)throw Error('indicativeValuationCentavos must be >= 0 integer');
   assertReason(input);
   const id='ivm-'+randomUUID().slice(0,8);
   const rec={
    id,code:'IVM-'+id.slice(4,8).toUpperCase(),investorId:inv.id,entityId:ent.id,entityName:ent.name,
    instrument:assertText(input.instrument||'Equity',2,40,'Instrument'),equityBps:input.equityBps,
    principalCentavos:input.principalCentavos,indicativeValuationCentavos:val,
    effectiveDate:manilaDate(),holdingsVerified:false,financeVerified:false,
    status:'pending-verification',reason:input.reason.trim(),createdBy:user.id,createdAt:now
   };
   await store.append([['investments',rec],auditTuple('capital.investment.assigned',user.id,now,{investmentId:id,investorId:inv.id,entityId:ent.id,principalCentavos:rec.principalCentavos})]);
   return send(201,rec);
  }

  let m=match(/^\/api\/capital\/investments\/([a-z0-9-]+)\/verify-equity$/);
  if(m&&method==='POST'){
   if(!isHoldings(user))return deny();
   const pre=await store.get('investments',m[1]);
   if(!pre)return send(404,{error:'Investment not found'});
   let nextStatus=pre.status;
   await store.commit([['investments',pre.id]],([r])=>{
    if(!r)throw fail(404,'Investment not found');
    if(r.holdingsVerified)throw fail(409,'Equity already verified by Holdings');
    nextStatus=r.financeVerified?'approved':'pending-verification';
    return [
     {c:'investments',id:r.id,data:{...r,holdingsVerified:true,holdingsVerifiedBy:user.id,holdingsVerifiedAt:now,status:nextStatus}},
     auditWrite('capital.investment.equity_verified',user.id,now,{investmentId:r.id,status:nextStatus})
    ];
   });
   return send(200,{id:pre.id,holdingsVerified:true,status:nextStatus});
  }

  m=match(/^\/api\/capital\/investments\/([a-z0-9-]+)\/verify-payment$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('investments',m[1]);
   if(!pre)return send(404,{error:'Investment not found'});
   let nextStatus=pre.status;
   await store.commit([['investments',pre.id]],([r])=>{
    if(!r)throw fail(404,'Investment not found');
    if(r.financeVerified)throw fail(409,'Payment already verified by Finance');
    nextStatus=r.holdingsVerified?'approved':'pending-verification';
    return [
     {c:'investments',id:r.id,data:{...r,financeVerified:true,financeVerifiedBy:user.id,financeVerifiedAt:now,status:nextStatus}},
     auditWrite('capital.investment.payment_verified',user.id,now,{investmentId:r.id,status:nextStatus})
    ];
   });
   return send(200,{id:pre.id,financeVerified:true,status:nextStatus});
  }

  if(path==='/api/capital/reports'&&method==='POST'){
   if(!isCap(user))return deny();
   const input=await body(req);
   const ent=entities.find(e=>e.id===input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   assertMonth(input.period);
   if(!['monthly','quarterly','annual'].includes(input.frequency))throw Error('frequency must be monthly, quarterly or annual');
   const title=assertText(input.title,4,120,'Report title');
   const commentary=assertText(input.commentary||'Approved snapshot.',4,400,'Commentary');
   if(!Number.isInteger(input.revenueCentavos)||!Number.isInteger(input.expensesCentavos))throw Error('Amounts must be integer centavos');
   if(!Array.isArray(input.grantedInvestorIds)||!input.grantedInvestorIds.length)throw Error('Grant at least one investor');
   const id='rep-'+randomUUID().slice(0,8);
   const rep={
    id,entityId:ent.id,entityName:ent.name,period:input.period,frequency:input.frequency,title,
    revenueCentavos:input.revenueCentavos,expensesCentavos:input.expensesCentavos,netProfitCentavos:input.revenueCentavos-input.expensesCentavos,
    commentary,grantedInvestorIds:[...new Set(input.grantedInvestorIds)],status:'draft',immutableSnapshot:false,
    createdBy:user.id,createdAt:now
   };
   await store.append([['publishedReports',rep],auditTuple('capital.report.drafted',user.id,now,{reportId:id,entityId:ent.id,period:rep.period})]);
   return send(201,rep);
  }

  m=match(/^\/api\/capital\/reports\/([a-z0-9-]+)\/publish$/);
  if(m&&method==='POST'){
   if(!isCap(user))return deny();
   const pre=await store.get('publishedReports',m[1]);
   if(!pre)return send(404,{error:'Report not found'});
   await store.commit([['publishedReports',pre.id]],([r])=>{
    if(!r)throw fail(404,'Report not found');
    if(r.status==='published')throw fail(409,'Report snapshot already published');
    if(r.createdBy===user.id)throw fail(403,'A different Capital staff or executive must approve publication (maker-checker)');
    return [
     {c:'publishedReports',id:r.id,data:{...r,status:'published',immutableSnapshot:true,publishedBy:user.id,publishedAt:now}},
     outboxWrite({eventType:'investor.report.published',aggregateId:r.id,scope:{entityId:r.entityId},payload:{grantedCount:r.grantedInvestorIds.length},createdAt:now}),
     auditWrite('capital.report.published',user.id,now,{reportId:r.id,entityId:r.entityId,grantedCount:r.grantedInvestorIds.length})
    ];
   });
   return send(200,{id:pre.id,status:'published'});
  }

  if(path==='/api/capital/bulletins'&&method==='POST'){
   if(!isCap(user))return deny();
   const input=await body(req);
   const title=assertText(input.title,4,120,'Bulletin title');
   const bodyText=assertText(input.body,5,600,'Bulletin body');
   if(!Array.isArray(input.targetInvestorIds)||!input.targetInvestorIds.length)throw Error('Select at least one target investor');
   const id='bul-'+randomUUID().slice(0,8);
   const bul={
    id,title,body:bodyText,disclaimer:'Interest is not an investment commitment or reservation of shares.',
    targetInvestorIds:[...new Set(input.targetInvestorIds)],status:'draft',createdBy:user.id,createdAt:now
   };
   await store.append([['capitalBulletins',bul],auditTuple('capital.bulletin.drafted',user.id,now,{bulletinId:id,targetCount:bul.targetInvestorIds.length})]);
   return send(201,bul);
  }

  m=match(/^\/api\/capital\/bulletins\/([a-z0-9-]+)\/approve-publish$/);
  if(m&&method==='POST'){
   if(!hasRole(user,'superadmin'))return deny();
   const pre=await store.get('capitalBulletins',m[1]);
   if(!pre)return send(404,{error:'Bulletin not found'});
   await store.commit([['capitalBulletins',pre.id]],([b])=>{
    if(!b)throw fail(404,'Bulletin not found');
    if(b.status==='published')throw fail(409,'Bulletin already published');
    if(b.createdBy===user.id)throw fail(403,'Compliance reviewer must differ from bulletin author');
    return [
     {c:'capitalBulletins',id:b.id,data:{...b,status:'published',complianceApprovedBy:user.id,publishedAt:now}},
     outboxWrite({eventType:'bulletin.published',aggregateId:b.id,scope:{},payload:{targetCount:b.targetInvestorIds.length},createdAt:now}),
     auditWrite('capital.bulletin.published',user.id,now,{bulletinId:b.id})
    ];
   });
   return send(200,{id:pre.id,status:'published'});
  }

  m=match(/^\/api\/capital\/messages\/([a-z0-9-]+)\/reply$/);
  if(m&&method==='POST'){
   if(!isCap(user))return deny();
   const inv=await store.get('investors',m[1]);
   if(!inv)return send(404,{error:'Investor not found'});
   const input=await body(req);
   const message=assertText(input.message,2,600,'Message');
   const id=randomUUID();
   const msg={id,investorId:inv.id,senderType:'capital',senderId:user.id,subject:assertText(input.subject||'Capital reply',2,100,'Subject'),message,privateOneToOne:true,createdAt:now};
   await store.append([['capitalMessages',msg],auditTuple('capital.message.replied',user.id,now,{messageId:id,investorId:inv.id})]);
   return send(201,msg);
  }

  // ---------- RDV Capital Investor Portal (/api/investor/*, investor self-only) ----------
  const myInvProfile=async()=>{
   const list=await store.list('investors');
   return list.find(i=>i.accountId===user.id)||null;
  };

  if(path==='/api/investor/portfolio'&&method==='GET'){
   if(!isInvestor(user))return deny();
   const meInv=await myInvProfile();
   if(!meInv)return send(200,{investor:null,investments:[],distributions:[],reports:[],bulletins:[],messages:[],interests:[]});
   const [investments,dists,reports,bulletins,messages,interests]=await Promise.all([
    store.list('investments'),
    store.list('investorDistributions'),
    store.list('publishedReports'),
    store.list('capitalBulletins'),
    store.list('capitalMessages'),
    store.list('bulletinInterests')
   ]);
   return send(200,{
    investor:meInv,
    investments:investments.filter(x=>x.investorId===meInv.id&&x.status==='approved'),
    distributions:dists.filter(x=>x.investorId===meInv.id),
    reports:reports.filter(r=>r.status==='published'&&(r.grantedInvestorIds||[]).includes(meInv.id)),
    bulletins:bulletins.filter(b=>b.status==='published'&&(b.targetInvestorIds||[]).includes(meInv.id)),
    messages:messages.filter(m=>m.investorId===meInv.id).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)),
    interests:interests.filter(x=>x.investorId===meInv.id)
   });
  }

  m=match(/^\/api\/investor\/reports\/([a-z0-9-]+)$/);
  if(m&&method==='GET'){
   if(!isInvestor(user))return deny();
   const meInv=await myInvProfile();
   const rep=await store.get('publishedReports',m[1]);
   if(!meInv||!rep||rep.status!=='published'||!(rep.grantedInvestorIds||[]).includes(meInv.id)){
    return deny();
   }
   return send(200,rep);
  }

  m=match(/^\/api\/investor\/bulletins\/([a-z0-9-]+)\/interest$/);
  if(m&&method==='POST'){
   if(!isInvestor(user))return deny();
   const meInv=await myInvProfile();
   const bul=await store.get('capitalBulletins',m[1]);
   if(!meInv||!bul||bul.status!=='published'||!(bul.targetInvestorIds||[]).includes(meInv.id)){
    return deny();
   }
   const input=await body(req);
   const note=assertText(input.note||'Requesting approved brief',2,400,'Note');
   const intId=`int__${bul.id}__${meInv.id}`;
   let doc=null;
   await store.commit([['bulletinInterests',intId]],([existing])=>{
    if(existing)throw fail(409,'Interest already submitted for this opportunity');
    doc={id:intId,bulletinId:bul.id,investorId:meInv.id,note,isCommitment:false,notice:'Interest is not a binding investment commitment',createdAt:now};
    return [
     {c:'bulletinInterests',id:intId,create:true,data:doc},
     auditWrite('investor.bulletin.interest',user.id,now,{bulletinId:bul.id,investorId:meInv.id,isCommitment:false})
    ];
   });
   return send(201,doc);
  }

  if(path==='/api/investor/messages'&&method==='POST'){
   if(!isInvestor(user))return deny();
   const meInv=await myInvProfile();
   if(!meInv)return deny();
   const input=await body(req);
   const message=assertText(input.message,2,600,'Message');
   const subject=assertText(input.subject||'Investor inquiry',2,100,'Subject');
   const id=randomUUID();
   const msg={id,investorId:meInv.id,senderType:'investor',senderId:user.id,subject,message,privateOneToOne:true,createdAt:now};
   await store.append([['capitalMessages',msg],auditTuple('investor.message.sent',user.id,now,{messageId:id,investorId:meInv.id})]);
   return send(201,msg);
  }

  return false;
 };
}
