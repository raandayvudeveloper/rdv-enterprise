import {randomUUID} from 'node:crypto';
import {entities,assertReason,assertMonth,monthEnd,grantRoles,hasRole,manilaDate} from './domain.mjs';
import {assertBalancedLines,computeEntityStatements} from './finance.mjs';

export function computeClaimRetention(grossCentavos,retentionBps){
 if(!Number.isInteger(grossCentavos)||grossCentavos<=0)throw Error('grossCertifiedCentavos must be positive integer centavos');
 if(!Number.isInteger(retentionBps)||retentionBps<0||retentionBps>5000)throw Error('retentionBps must be integer 0–5000 bps');
 const retentionCentavos=Math.floor((grossCentavos*retentionBps+5000)/10000);
 return {grossCentavos,retentionBps,retentionCentavos,netPayableCentavos:grossCentavos-retentionCentavos};
}

export function realestateSeed(){
 const properties=[
  {id:'re-001',code:'RE-001',name:'Tangub commercial property',legalTitleHolder:'RDV Real Estate (registered name to verify)',location:'Tangub City',tenure:'Owned',classification:'Investment property',costCenter:'RE-001 / Property operations',status:'occupied',carryingCentavos:800000000,indicativeEstimateCentavos:920000000,estimateStatus:'uncertified'},
  {id:'re-002',code:'RE-002',name:'Ozamiz commercial unit',legalTitleHolder:'RDV Real Estate (registered name to verify)',location:'Ozamiz City',tenure:'Owned',classification:'Investment property',costCenter:'RE-002 / Property operations',status:'occupied',carryingCentavos:500000000,indicativeEstimateCentavos:600000000,estimateStatus:'review-due'},
  {id:'re-003',code:'RE-003',name:'Development site A',legalTitleHolder:'RDV Real Estate (registered name to verify)',location:'Tangub Growth Corridor',tenure:'Owned',classification:'Construction in progress',costCenter:'RE-003 / Development',status:'construction',carryingCentavos:215000000,indicativeEstimateCentavos:null,estimateStatus:'not-valued'},
  {id:'re-004',code:'RE-004',name:'Commercial lot B',legalTitleHolder:'RDV Real Estate (registered name to verify)',location:'Ozamiz Expansion Lot',tenure:'Owned',classification:'Land',costCenter:'RE-004 / Land bank',status:'vacant',carryingCentavos:200000000,indicativeEstimateCentavos:430000000,estimateStatus:'current'}
 ];

 const acquisitions=[
  {id:'acq-001',code:'ACQ-001',name:'Commercial parcel A',location:'Ozamiz North',askingCentavos:650000000,estAcqCostCentavos:20000000,estAnnualNoiCentavos:54000000,dueDiligence:'Title / zoning review',status:'review',noCommitmentMade:true,requestedBy:'seed',createdAt:'2026-11-01T00:00:00.000Z'},
  {id:'acq-002',code:'ACQ-002',name:'Expansion lot C',location:'Tangub South',askingCentavos:380000000,estAcqCostCentavos:12000000,estAnnualNoiCentavos:32000000,dueDiligence:'Site inspection',status:'draft',noCommitmentMade:true,requestedBy:'seed',createdAt:'2026-11-01T00:00:00.000Z'}
 ];

 const constructionProjects=[
  {
   id:'prj-001',code:'PRJ-001',propertyId:'re-003',name:'Development site A buildout',
   approvedBudgetCentavos:420000000,actualCostCentavos:215000000,openCommitmentsCentavos:75000000,progressPct:52,
   status:'in-progress',
   milestones:[
    {id:'ms-1',name:'Design & permit',weightPct:20,progressPct:100,targetMonth:'2026-10'},
    {id:'ms-2',name:'Site works',weightPct:20,progressPct:100,targetMonth:'2026-11'},
    {id:'ms-3',name:'Structural works',weightPct:30,progressPct:70,targetMonth:'2026-12'},
    {id:'ms-4',name:'MEP & interiors',weightPct:20,progressPct:10,targetMonth:'2027-02'},
    {id:'ms-5',name:'Testing & handover',weightPct:10,progressPct:0,targetMonth:'2027-04'}
   ]
  }
 ];

 const leases=[
  {id:'ls-001',code:'LS-001',propertyId:'re-001',unitLabel:'Unit 01',intercompany:true,counterpartyEntityId:'logistics',tenantName:'RDV Logistics (100% controlled)',monthlyBaseRentCentavos:8500000,securityDepositCentavos:17000000,termStart:'2026-11-01',termEnd:'2027-10-31',status:'active'},
  {id:'ls-002',code:'LS-002',propertyId:'re-002',unitLabel:'Unit 01',intercompany:false,counterpartyEntityId:null,tenantName:'External tenant A',monthlyBaseRentCentavos:6000000,securityDepositCentavos:12000000,termStart:'2026-11-01',termEnd:'2027-10-31',status:'active'}
 ];

 const propertyPermits=[
  {id:'prm-001',name:'Land title',targetRef:'RE-001',docRef:'TCT-RE001-SEC',reviewSchedule:'Annual review',status:'verified'},
  {id:'prm-002',name:'Building permit',targetRef:'PRJ-001',docRef:'BP-2026-PRJ001',reviewSchedule:'Before construction',status:'verified'},
  {id:'prm-003',name:'Fire safety documentation',targetRef:'RE-002',docRef:'FSIC-RE002',reviewSchedule:'Renewal review',status:'due'},
  {id:'prm-004',name:'Occupancy permit',targetRef:'PRJ-001',docRef:'Pending completion',reviewSchedule:'Before occupancy',status:'pending'}
 ];

 const maintenanceOrders=[
  {id:'wo-001',code:'WO-001',propertyId:'re-001',task:'Electrical inspection',assignee:'EMP-004',dueDate:'2026-12-12',costCentavos:0,status:'scheduled',createdAt:'2026-11-15T00:00:00.000Z'},
  {id:'wo-002',code:'WO-002',propertyId:'re-002',task:'Plumbing preventive check',assignee:'EMP-004',dueDate:'2026-12-08',costCentavos:0,status:'in-progress',createdAt:'2026-11-18T00:00:00.000Z'}
 ];

 return {properties,acquisitions,constructionProjects,leases,propertyPermits,maintenanceOrders};
}

function assertIsoDate(value,label='Date'){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value){
  throw Error(`${label} must be YYYY-MM-DD`);
 }
}

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

export function realestateRoutes({store,json,body,fail,denied}){
 const isRe=user=>grantRoles(user).some(r=>['superadmin','realestate'].includes(r));
 const isFin=user=>grantRoles(user).some(r=>['superadmin','finance'].includes(r));
 const canRead=user=>isRe(user)||isFin(user);
 const periodId=(entityId,period)=>`${entityId}__${period}`;
 const auditWrite=(action,actor,now,details)=>{const id=randomUUID();return {c:'audit',id,create:true,data:{id,action,actor,createdAt:now,details}};};
 const auditTuple=(action,actor,now,details)=>['audit',{id:randomUUID(),action,actor,createdAt:now,details}];
 const resolvePeriodAndDate=(inputPeriod,inputDate)=>{
  const period=inputPeriod||manilaDate().slice(0,7);
  assertMonth(period);
  const defaultDate=period===manilaDate().slice(0,7)?manilaDate():monthEnd(period);
  const date=inputDate||defaultDate;
  assertIsoDate(date,'Date');
  if(date.slice(0,7)!==period)throw Error(`Date ${date} must belong to period ${period}`);
  return {period,date};
 };

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Not authorized for Real Estate action'});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/realestate/overview'&&method==='GET'){
   if(!canRead(user))return deny();
   const period=url.searchParams.get('period')||manilaDate().slice(0,7);
   assertMonth(period);
   const [properties,acquisitions,constructionProjects,contractorClaims,leases,rentInvoices,propertyPermits,maintenanceOrders,journals,chart]=await Promise.all([
    store.list('properties'),
    store.list('acquisitions'),
    store.list('constructionProjects'),
    store.list('contractorClaims'),
    store.list('leases'),
    store.list('rentInvoices'),
    store.list('propertyPermits'),
    store.list('maintenanceOrders'),
    store.list('glJournals'),
    store.list('accountsChart')
   ]);
   const reJournals=journals.filter(j=>j.entityId==='realestate'&&j.period===period);
   return send(200,{
    period,
    properties:properties.sort((a,b)=>a.code.localeCompare(b.code)),
    acquisitions:acquisitions.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    constructionProjects,
    contractorClaims:contractorClaims.sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)),
    leases:leases.sort((a,b)=>a.code.localeCompare(b.code)),
    rentInvoices:rentInvoices.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    propertyPermits,
    maintenanceOrders:maintenanceOrders.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
    financeSummary:computeEntityStatements(reJournals,chart)
   });
  }

  if(path==='/api/realestate/properties'&&method==='POST'){
   if(!isRe(user))return deny();
   const input=await body(req);
   const name=assertText(input.name,3,100,'Property name');
   const location=assertText(input.location,2,100,'Location');
   const classification=assertText(input.classification||'Investment property',3,60,'Classification');
   if(!Number.isInteger(input.carryingCentavos)||input.carryingCentavos<0)throw Error('carryingCentavos must be non-negative integer centavos');
   let indicative=null;
   if(input.indicativeEstimateCentavos!==undefined&&input.indicativeEstimateCentavos!==null){
    if(!Number.isInteger(input.indicativeEstimateCentavos)||input.indicativeEstimateCentavos<0)throw Error('indicativeEstimateCentavos must be non-negative integer centavos');
    indicative=input.indicativeEstimateCentavos;
   }
   const id='re-'+randomUUID().slice(0,8);
   const prop={
    id,code:'RE-'+id.slice(3,7).toUpperCase(),name,location,tenure:'Owned',classification,
    legalTitleHolder:'RDV Real Estate (registered name to verify)',costCenter:`${id.toUpperCase()} / Property operations`,
    status:input.status==='construction'?'construction':'vacant',carryingCentavos:input.carryingCentavos,
    indicativeEstimateCentavos:indicative,estimateStatus:indicative===null?'not-valued':'uncertified',
    createdBy:user.id,createdAt:now
   };
   await store.append([['properties',prop],auditTuple('realestate.property.created',user.id,now,{propertyId:id,code:prop.code,carryingCentavos:prop.carryingCentavos})]);
   return send(201,prop);
  }

  if(path==='/api/realestate/acquisitions'&&method==='POST'){
   if(!isRe(user))return deny();
   const input=await body(req);
   const name=assertText(input.name,3,100,'Opportunity name');
   const location=assertText(input.location,2,100,'Location');
   const dueDiligence=assertText(input.dueDiligence||'Initial screening',3,140,'Due diligence note');
   if(!Number.isInteger(input.askingCentavos)||input.askingCentavos<=0)throw Error('askingCentavos must be positive integer');
   if(!Number.isInteger(input.estAcqCostCentavos)||input.estAcqCostCentavos<0)throw Error('estAcqCostCentavos must be >= 0 integer');
   if(!Number.isInteger(input.estAnnualNoiCentavos)||input.estAnnualNoiCentavos<0)throw Error('estAnnualNoiCentavos must be >= 0 integer');
   const id=randomUUID();
   const acq={
    id,code:'ACQ-'+id.slice(0,6).toUpperCase(),name,location,
    askingCentavos:input.askingCentavos,estAcqCostCentavos:input.estAcqCostCentavos,estAnnualNoiCentavos:input.estAnnualNoiCentavos,
    dueDiligence,status:'review',noCommitmentMade:true,requestedBy:user.id,createdAt:now
   };
   await store.append([['acquisitions',acq],auditTuple('realestate.acquisition.submitted',user.id,now,{acquisitionId:id,askingCentavos:acq.askingCentavos})]);
   return send(201,acq);
  }

  let m=match(/^\/api\/realestate\/acquisitions\/([a-z0-9-]+)\/decide$/);
  if(m&&method==='POST'){
   if(!hasRole(user,'superadmin'))return deny();
   const input=await body(req);
   if(!['approve','reject'].includes(input.decision))throw Error('Decision must be approve or reject');
   assertReason(input);
   const pre=await store.get('acquisitions',m[1]);
   if(!pre)return send(404,{error:'Acquisition proposal not found'});
   await store.commit([['acquisitions',pre.id]],([a])=>{
    if(!a)throw fail(404,'Acquisition proposal not found');
    if(!['review','draft'].includes(a.status))throw fail(409,`Acquisition already ${a.status}`);
    if(a.requestedBy===user.id)throw fail(403,'A different executive must decide this acquisition (maker-checker)');
    const nextStatus=input.decision==='approve'?'approved':'rejected';
    return [
     {c:'acquisitions',id:a.id,data:{...a,status:nextStatus,decidedBy:user.id,decidedAt:now,decisionReason:input.reason.trim()}},
     auditWrite('realestate.acquisition.decided',user.id,now,{acquisitionId:a.id,decision:nextStatus,reason:input.reason.trim()})
    ];
   });
   return send(200,{id:pre.id,status:input.decision==='approve'?'approved':'rejected'});
  }

  m=match(/^\/api\/realestate\/projects\/([a-z0-9-]+)\/milestone$/);
  if(m&&method==='POST'){
   if(!isRe(user))return deny();
   const input=await body(req);
   if(typeof input.milestoneId!=='string'||!input.milestoneId)throw Error('milestoneId is required');
   if(!Number.isInteger(input.progressPct)||input.progressPct<0||input.progressPct>100)throw Error('progressPct must be integer 0–100');
   assertReason(input);
   const pre=await store.get('constructionProjects',m[1]);
   if(!pre)return send(404,{error:'Construction project not found'});
   let updated=null;
   await store.commit([['constructionProjects',pre.id]],([prj])=>{
    if(!prj)throw fail(404,'Construction project not found');
    const ms=prj.milestones.find(x=>x.id===input.milestoneId);
    if(!ms)throw fail(404,'Milestone not found');
    const milestones=prj.milestones.map(x=>x.id===input.milestoneId?{...x,progressPct:input.progressPct}:x);
    const totalPct=Math.floor(milestones.reduce((s,x)=>s+x.weightPct*x.progressPct,0)/100);
    updated={...prj,milestones,progressPct:totalPct,updatedBy:user.id,updatedAt:now};
    return [
     {c:'constructionProjects',id:prj.id,data:updated},
     auditWrite('realestate.milestone.updated',user.id,now,{projectId:prj.id,milestoneId:input.milestoneId,progressPct:input.progressPct,overallPct:totalPct,reason:input.reason.trim()})
    ];
   });
   return send(200,updated);
  }

  if(path==='/api/realestate/claims'&&method==='POST'){
   if(!isRe(user))return deny();
   const input=await body(req);
   if(typeof input.projectId!=='string'||!input.projectId)throw Error('projectId is required');
   const prj=await store.get('constructionProjects',input.projectId);
   if(!prj)return send(404,{error:'Construction project not found'});
   const contractorName=assertText(input.contractorName,2,100,'Contractor name');
   const description=assertText(input.description,5,200,'Claim description');
   const evidenceRef=assertText(input.evidenceRef,2,120,'Certification / invoice reference');
   const {period,date}=resolvePeriodAndDate(input.period,input.date);
   const ret=computeClaimRetention(input.grossCertifiedCentavos,input.retentionBps??1000);
   const pLock=await store.get('accountingPeriods',periodId('realestate',period));
   if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for realestate`);
   const id=randomUUID();
   const claim={
    id,claimNumber:'CLM-'+id.slice(0,6).toUpperCase(),projectId:prj.id,propertyId:prj.propertyId,
    contractorName,period,date,description,evidenceRef,
    grossCertifiedCentavos:ret.grossCentavos,retentionBps:ret.retentionBps,retentionCentavos:ret.retentionCentavos,netPayableCentavos:ret.netPayableCentavos,
    costClassification:'capex',status:'submitted',submittedBy:user.id,submittedAt:now
   };
   await store.append([['contractorClaims',claim],auditTuple('realestate.claim.submitted',user.id,now,{claimId:id,projectId:prj.id,grossCertifiedCentavos:claim.grossCertifiedCentavos})]);
   return send(201,claim);
  }

  m=match(/^\/api\/realestate\/claims\/([0-9a-f-]{36})\/approve$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('contractorClaims',m[1]);
   if(!pre)return send(404,{error:'Contractor claim not found'});
   await store.commit([['contractorClaims',pre.id]],([c])=>{
    if(!c)throw fail(404,'Contractor claim not found');
    if(c.status!=='submitted')throw fail(409,`Cannot approve claim in status ${c.status}`);
    if(c.submittedBy===user.id)throw fail(403,'A different reviewer must approve this contractor claim (maker-checker)');
    return [
     {c:'contractorClaims',id:c.id,data:{...c,status:'approved',approvedBy:user.id,approvedAt:now}},
     auditWrite('realestate.claim.approved',user.id,now,{claimId:c.id,grossCertifiedCentavos:c.grossCertifiedCentavos})
    ];
   });
   return send(200,{id:pre.id,status:'approved'});
  }

  m=match(/^\/api\/realestate\/claims\/([0-9a-f-]{36})\/post-capex$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('contractorClaims',m[1]);
   if(!pre)return send(404,{error:'Contractor claim not found'});
   const chart=await store.list('accountsChart');
   const journalId='gl-capex__'+pre.id;
   await store.commit([
    ['contractorClaims',pre.id],
    ['constructionProjects',pre.projectId],
    ['properties',pre.propertyId],
    ['accountingPeriods',periodId('realestate',pre.period)],
    ['glJournals',journalId]
   ],([c,prj,prop,pLock,existingGl])=>{
    if(!c)throw fail(404,'Contractor claim not found');
    if(c.status==='posted'||existingGl)throw fail(409,'Contractor claim already posted to CAPEX GL');
    if(c.status!=='approved')throw fail(409,'Contractor claim must be approved before CAPEX posting');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${c.period} is closed for realestate`);
    const bal=assertBalancedLines([
     {accountCode:'1500',debitCentavos:c.grossCertifiedCentavos,creditCentavos:0,memo:`CAPEX ${c.claimNumber} (${c.evidenceRef})`},
     {accountCode:'2000',debitCentavos:0,creditCentavos:c.grossCertifiedCentavos,memo:`Contractor payable + retention ${c.contractorName}`}
    ],chart);
    const aparId='apar-capex__'+c.id;
    const writes=[
     {c:'glJournals',id:journalId,create:true,data:{id:journalId,entityId:'realestate',period:c.period,date:c.date,description:`CAPEX ${c.claimNumber}: ${c.description}`,sourceType:'construction-capex',sourceId:c.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'apArLedger',id:aparId,create:true,data:{id:aparId,docNumber:c.claimNumber,type:'AP',entityId:'realestate',period:c.period,accountCode:'2000',amountCentavos:c.netPayableCentavos,retentionHeldCentavos:c.retentionCentavos,counterpartyName:c.contractorName,sourceType:'construction-capex',sourceId:c.id,status:'open',createdBy:user.id,createdAt:now}},
     {c:'contractorClaims',id:c.id,data:{...c,status:'posted',postedBy:user.id,postedAt:now,journalId}},
     auditWrite('realestate.claim.posted_capex',user.id,now,{claimId:c.id,journalId,grossCertifiedCentavos:c.grossCertifiedCentavos,retentionCentavos:c.retentionCentavos})
    ];
    if(prj)writes.push({c:'constructionProjects',id:prj.id,data:{...prj,actualCostCentavos:prj.actualCostCentavos+c.grossCertifiedCentavos}});
    if(prop)writes.push({c:'properties',id:prop.id,data:{...prop,carryingCentavos:prop.carryingCentavos+c.grossCertifiedCentavos}});
    return writes;
   });
   return send(200,{id:pre.id,journalId,status:'posted',costClassification:'capex'});
  }

  if(path==='/api/realestate/leases'&&method==='POST'){
   if(!isRe(user))return deny();
   const input=await body(req);
   if(typeof input.propertyId!=='string'||!input.propertyId)throw Error('propertyId is required');
   const prop=await store.get('properties',input.propertyId);
   if(!prop)return send(404,{error:'Property not found'});
   const intercompany=Boolean(input.intercompany);
   let counterpartyEntityId=null;
   let tenantName=assertText(input.tenantName,2,100,'Tenant name');
   if(intercompany){
    if(typeof input.counterpartyEntityId!=='string'||input.counterpartyEntityId==='realestate'||!entities.some(e=>e.id===input.counterpartyEntityId))throw Error('Valid counterpartyEntityId != realestate required for intercompany lease');
    counterpartyEntityId=input.counterpartyEntityId;
   }
   if(!Number.isInteger(input.monthlyBaseRentCentavos)||input.monthlyBaseRentCentavos<=0)throw Error('monthlyBaseRentCentavos must be positive integer centavos');
   const deposit=input.securityDepositCentavos??0;
   if(!Number.isInteger(deposit)||deposit<0)throw Error('securityDepositCentavos must be non-negative integer centavos');
   const id='ls-'+randomUUID().slice(0,8);
   const lease={
    id,code:'LS-'+id.slice(3,7).toUpperCase(),propertyId:prop.id,unitLabel:assertText(input.unitLabel||'Unit 01',2,40,'Unit'),
    intercompany,counterpartyEntityId,tenantName,monthlyBaseRentCentavos:input.monthlyBaseRentCentavos,
    securityDepositCentavos:deposit,depositSeparateLiability:true,termStart:manilaDate(),termEnd:'2027-12-31',
    status:'active',createdBy:user.id,createdAt:now
   };
   await store.append([['leases',lease],auditTuple('realestate.lease.created',user.id,now,{leaseId:id,propertyId:prop.id,intercompany,counterpartyEntityId,monthlyBaseRentCentavos:lease.monthlyBaseRentCentavos})]);
   return send(201,lease);
  }

  if(path==='/api/realestate/rent-invoices'&&method==='POST'){
   if(!canRead(user))return deny();
   const input=await body(req);
   if(typeof input.leaseId!=='string'||!input.leaseId)throw Error('leaseId is required');
   const lease=await store.get('leases',input.leaseId);
   if(!lease)return send(404,{error:'Lease not found'});
   const {period,date}=resolvePeriodAndDate(input.period,input.date);
   const invId=`rent__${lease.id}__${period}`;
   const journalId='gl-rent__'+invId;
   const aparId='apar-rent__'+invId;
   const chart=await store.list('accountsChart');
   const debitCode=lease.intercompany?'1200':'1100';
   const creditCode=lease.intercompany?'4200':'4100';
   const docNumber='RNT-'+lease.code.replace('LS-','')+'-'+period.replace('-','');

   let invoiceDoc=null;
   await store.commit([
    ['leases',lease.id],
    ['rentInvoices',invId],
    ['accountingPeriods',periodId('realestate',period)],
    ['glJournals',journalId]
   ],([l,existingInv,pLock,existingGl])=>{
    if(!l)throw fail(404,'Lease not found');
    if(existingInv||existingGl)throw fail(409,`Rent invoice already billed for ${l.code} in ${period}`);
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for realestate`);
    const bal=assertBalancedLines([
     {accountCode:debitCode,debitCentavos:l.monthlyBaseRentCentavos,creditCentavos:0,memo:`Rent AR ${docNumber}`},
     {accountCode:creditCode,debitCentavos:0,creditCentavos:l.monthlyBaseRentCentavos,memo:`Base rent ${l.code} (deposit excluded)`}
    ],chart);
    invoiceDoc={
     id:invId,docNumber,leaseId:l.id,leaseCode:l.code,propertyId:l.propertyId,
     intercompany:l.intercompany,counterpartyEntityId:l.counterpartyEntityId,tenantName:l.tenantName,
     period,date,baseRentCentavos:l.monthlyBaseRentCentavos,securityDepositExcluded:true,
     status:'unpaid',counterpartyPosted:false,journalId,aparId,createdBy:user.id,createdAt:now
    };
    return [
     {c:'rentInvoices',id:invId,create:true,data:invoiceDoc},
     {c:'glJournals',id:journalId,create:true,data:{id:journalId,entityId:'realestate',period,date,description:`Rent billing ${docNumber} (${l.tenantName})`,sourceType:'rent-billing',sourceId:invId,intercompany:l.intercompany,counterpartyEntityId:l.counterpartyEntityId,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'apArLedger',id:aparId,create:true,data:{id:aparId,docNumber,type:'AR',entityId:'realestate',period,accountCode:debitCode,amountCentavos:l.monthlyBaseRentCentavos,counterpartyName:l.counterpartyEntityId||l.tenantName,sourceType:'rent-billing',sourceId:invId,status:'open',createdBy:user.id,createdAt:now}},
     auditWrite('realestate.rent.billed',user.id,now,{invoiceId:invId,leaseId:l.id,period,baseRentCentavos:l.monthlyBaseRentCentavos,intercompany:l.intercompany})
    ];
   });
   return send(201,invoiceDoc);
  }

  m=match(/^\/api\/realestate\/rent-invoices\/([a-zA-Z0-9_-]+)\/post-counterparty$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('rentInvoices',m[1]);
   if(!pre)return send(404,{error:'Rent invoice not found'});
   if(!pre.intercompany||!pre.counterpartyEntityId)throw fail(409,'Only intercompany leases support counterparty expense mirroring');
   const chart=await store.list('accountsChart');
   const cpGlId='gl-rent-cp__'+pre.id;
   await store.commit([
    ['rentInvoices',pre.id],
    ['accountingPeriods',periodId(pre.counterpartyEntityId,pre.period)],
    ['glJournals',cpGlId]
   ],([inv,pLock,existingGl])=>{
    if(!inv)throw fail(404,'Rent invoice not found');
    if(inv.counterpartyPosted||existingGl)throw fail(409,'Counterparty intercompany rent expense already posted');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${inv.period} is closed for ${inv.counterpartyEntityId}`);
    const bal=assertBalancedLines([
     {accountCode:'6200',debitCentavos:inv.baseRentCentavos,creditCentavos:0,memo:`Intercompany rent ${inv.docNumber}`},
     {accountCode:'2200',debitCentavos:0,creditCentavos:inv.baseRentCentavos,memo:'Payable to Real Estate'}
    ],chart);
    return [
     {c:'glJournals',id:cpGlId,create:true,data:{id:cpGlId,entityId:inv.counterpartyEntityId,period:inv.period,date:inv.date,description:`Intercompany rent expense ${inv.docNumber}`,sourceType:'intercompany-rent-expense',sourceId:inv.id,intercompany:true,counterpartyEntityId:'realestate',taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'rentInvoices',id:inv.id,data:{...inv,counterpartyPosted:true,counterpartyJournalId:cpGlId}},
     auditWrite('realestate.rent.counterparty_posted',user.id,now,{invoiceId:inv.id,counterpartyEntityId:inv.counterpartyEntityId,cpGlId})
    ];
   });
   return send(200,{id:pre.id,counterpartyJournalId:cpGlId,counterpartyPosted:true});
  }

  m=match(/^\/api\/realestate\/rent-invoices\/([a-zA-Z0-9_-]+)\/collect$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);assertReason(input);
   const pre=await store.get('rentInvoices',m[1]);
   if(!pre)return send(404,{error:'Rent invoice not found'});
   const {period,date}=resolvePeriodAndDate(input.period||pre.period,input.date);
   const chart=await store.list('accountsChart');
   const colGlId='gl-rent-col__'+pre.id;
   await store.commit([
    ['rentInvoices',pre.id],
    ['apArLedger',pre.aparId],
    ['accountingPeriods',periodId('realestate',period)],
    ['glJournals',colGlId]
   ],([inv,apar,pLock,existingGl])=>{
    if(!inv)throw fail(404,'Rent invoice not found');
    if(inv.status==='paid'||existingGl)throw fail(409,'Rent invoice already collected');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for realestate`);
    const arCode=inv.intercompany?'1200':'1100';
    const bal=assertBalancedLines([
     {accountCode:'1000',debitCentavos:inv.baseRentCentavos,creditCentavos:0,memo:`Collect rent ${inv.docNumber}`},
     {accountCode:arCode,debitCentavos:0,creditCentavos:inv.baseRentCentavos,memo:`Settle ${inv.docNumber} (no duplicate income)`}
    ],chart);
    const writes=[
     {c:'glJournals',id:colGlId,create:true,data:{id:colGlId,entityId:'realestate',period,date,description:`Rent collection ${inv.docNumber}: ${input.reason.trim()}`,sourceType:'rent-collection',sourceId:inv.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'rentInvoices',id:inv.id,data:{...inv,status:'paid',collectedBy:user.id,collectedAt:now,collectionJournalId:colGlId}},
     auditWrite('realestate.rent.collected',user.id,now,{invoiceId:inv.id,collectionJournalId:colGlId,amountCentavos:inv.baseRentCentavos})
    ];
    if(apar)writes.push({c:'apArLedger',id:apar.id,data:{...apar,status:'settled',settledBy:user.id,settledAt:now,settlementReason:input.reason.trim(),settlementJournalId:colGlId}});
    return writes;
   });
   return send(200,{id:pre.id,status:'paid',collectionJournalId:colGlId});
  }

  if(path==='/api/realestate/maintenance'&&method==='POST'){
   if(!isRe(user))return deny();
   const input=await body(req);
   if(typeof input.propertyId!=='string'||!input.propertyId)throw Error('propertyId is required');
   const prop=await store.get('properties',input.propertyId);
   if(!prop)return send(404,{error:'Property not found'});
   const task=assertText(input.task,3,160,'Maintenance task');
   const assignee=assertText(input.assignee||'RE-MAINT',2,60,'Assignee');
   assertIsoDate(input.dueDate||manilaDate(),'Due date');
   const costCentavos=input.costCentavos??0;
   if(!Number.isInteger(costCentavos)||costCentavos<0)throw Error('costCentavos must be non-negative integer');
   const id=randomUUID();
   const wo={id,code:'WO-'+id.slice(0,6).toUpperCase(),propertyId:prop.id,task,assignee,dueDate:input.dueDate||manilaDate(),costCentavos,status:'scheduled',createdBy:user.id,createdAt:now};
   await store.append([['maintenanceOrders',wo],auditTuple('realestate.maintenance.created',user.id,now,{workOrderId:id,propertyId:prop.id})]);
   return send(201,wo);
  }

  m=match(/^\/api\/realestate\/maintenance\/([a-z0-9-]+)\/complete$/);
  if(m&&method==='POST'){
   if(!isRe(user))return deny();
   const input=await body(req);
   const pre=await store.get('maintenanceOrders',m[1]);
   if(!pre)return send(404,{error:'Work order not found'});
   const cost=input.costCentavos??pre.costCentavos??0;
   if(!Number.isInteger(cost)||cost<0)throw Error('costCentavos must be non-negative integer');
   const period=input.period||manilaDate().slice(0,7);
   assertMonth(period);
   const date=input.date||(period===manilaDate().slice(0,7)?manilaDate():monthEnd(period));
   assertIsoDate(date,'Date');
   let expenseId=null;
   await store.commit([['maintenanceOrders',pre.id]],([wo])=>{
    if(!wo)throw fail(404,'Work order not found');
    if(wo.status==='complete')throw fail(409,'Work order already completed');
    const writes=[
     auditWrite('realestate.maintenance.completed',user.id,now,{workOrderId:wo.id,costCentavos:cost})
    ];
    if(cost>0){
     expenseId=randomUUID();
     const hasReceipt=input.hasReceipt!==false;
     const receiptRef=hasReceipt?assertText(input.receiptRef||wo.code,2,120,'Receipt reference'):null;
     const missingReceiptReason=hasReceipt?null:assertText(input.missingReceiptReason,10,300,'Missing receipt reason');
     writes.push({c:'financeExpenses',id:expenseId,create:true,data:{
      id:expenseId,expenseNumber:'EXP-'+wo.code,entityId:'realestate',period,date,
      amountCentavos:cost,description:`OPEX maintenance ${wo.code}: ${wo.task}`,paymentSource:input.paymentSource||'cash',
      categoryAccountCode:'6100',intercompany:false,counterpartyEntityId:null,
      hasReceipt,receiptRef,missingReceiptReason,missingReceiptReview:!hasReceipt,
      taxTreatment:hasReceipt?'tax-not-configured-pending-review':'non-deductible-pending-review',
      taxStatus:'not-configured',status:'submitted',submittedBy:user.id,submittedAt:now
     }});
    }
    writes.push({c:'maintenanceOrders',id:wo.id,data:{...wo,costCentavos:cost,status:'complete',completedBy:user.id,completedAt:now,...(expenseId?{expenseId}:{})}});
    return writes;
   });
   return send(200,{id:pre.id,status:'complete',expenseId});
  }

  if(path==='/api/realestate/permits'&&method==='POST'){
   if(!isRe(user))return deny();
   const input=await body(req);
   const name=assertText(input.name,3,80,'Permit / document name');
   const targetRef=assertText(input.targetRef,2,40,'Property or project ref');
   const docRef=assertText(input.docRef,2,120,'Document reference');
   const reviewSchedule=assertText(input.reviewSchedule||'Annual review',3,60,'Review schedule');
   const status=['verified','due','pending','active'].includes(input.status)?input.status:'pending';
   const id='prm-'+randomUUID().slice(0,8);
   const doc={id,name,targetRef,docRef,reviewSchedule,status,updatedBy:user.id,updatedAt:now};
   await store.append([['propertyPermits',doc],auditTuple('realestate.permit.recorded',user.id,now,{permitId:id,targetRef,status})]);
   return send(201,doc);
  }

  return false;
 };
}
