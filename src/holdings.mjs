import {randomUUID} from 'node:crypto';
import {branches,entities,assertReason,assertMonth,monthEnd,hasRole,manilaDate,rateAt} from './domain.mjs';
import {assertBalancedLines,computeConsolidation,isControlledEntity} from './finance.mjs';

export function holdingsSeed(){
 const branchOperators=branches.map(b=>({
  id:b.id,
  branchId:b.id,
  branchName:b.name,
  operatorEntityId:null,
  operatorLabel:'To confirm',
  holdingsStakeBps:null,
  controlStatus:'unconfirmed',
  updatedAt:'2026-11-01T00:00:00.000Z',
  updatedBy:'seed'
 }));

 const shareholders=[
  {id:'sh-001',name:'Founding Controlling Block (to confirm)',shareClass:'Common A',shares:null,ownershipBps:null,status:'to-configure',updatedAt:'2026-11-01T00:00:00.000Z'},
  {id:'sh-002',name:'Unissued / Treasury Reserve',shareClass:'Treasury',shares:null,ownershipBps:null,status:'to-configure',updatedAt:'2026-11-01T00:00:00.000Z'}
 ];

 const capitalRequests=[
  {id:'cap-001',code:'CAP-001',recipientEntityId:'logistics',fundingEntityId:'holdings',instrument:'intercompany-loan',amountCentavos:20000000,purpose:'Fleet replacement reserve',period:'2026-12',status:'pending',requestedBy:'seed',requestedAt:'2026-11-01T00:00:00.000Z'},
  {id:'cap-002',code:'CAP-002',recipientEntityId:'realestate',fundingEntityId:'holdings',instrument:'equity',amountCentavos:40000000,purpose:'Development project CAPEX tranche',period:'2026-12',status:'pending',requestedBy:'seed',requestedAt:'2026-11-01T00:00:00.000Z'}
 ];

 const intercompanyLoans=[
  {id:'ic-001',code:'IC-001',lenderEntityId:'holdings',borrowerEntityId:'logistics',principalCentavos:30000000,interestRateBps:600,status:'active',createdAt:'2026-11-01T00:00:00.000Z'},
  {id:'ic-002',code:'IC-002',lenderEntityId:'holdings',borrowerEntityId:'realestate',principalCentavos:50000000,interestRateBps:600,status:'active',createdAt:'2026-11-01T00:00:00.000Z'}
 ];

 const entityValuations=[
  {id:'val-logistics',entityId:'logistics',investedCostCentavos:60000000,indicativeValueCentavos:80000000,method:'Asset-based estimate',glImpact:'none',updatedAt:'2026-11-01T00:00:00.000Z',updatedBy:'seed'},
  {id:'val-realestate',entityId:'realestate',investedCostCentavos:60000000,indicativeValueCentavos:100000000,method:'Market estimate (uncertified)',glImpact:'none',updatedAt:'2026-11-01T00:00:00.000Z',updatedBy:'seed'}
 ];

 return {branchOperators,shareholders,capitalRequests,intercompanyLoans,entityValuations};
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

export function holdingsRoutes({store,json,body,fail,denied}){
 const isHoldings=user=>hasRole(user,'superadmin');
 const isFin=user=>hasRole(user,'finance')||hasRole(user,'superadmin');
 const periodId=(entityId,period)=>`${entityId}__${period}`;
 const auditWrite=(action,actor,now,details)=>{const id=randomUUID();return {c:'audit',id,create:true,data:{id,action,actor,createdAt:now,details}};};
 const auditTuple=(action,actor,now,details)=>['audit',{id:randomUUID(),action,actor,createdAt:now,details}];
 const resolvePeriodAndDate=(inputPeriod,inputDate)=>{
  const period=inputPeriod||manilaDate().slice(0,7);
  assertMonth(period);
  const defaultDate=period===manilaDate().slice(0,7)?manilaDate():monthEnd(period);
  const date=inputDate||defaultDate;
  assertIsoDate(date,'Date');
  if(date.slice(0,7)!==period)throw Error(`Date ${date} must fall inside period ${period}`);
  return {period,date};
 };

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Not authorized for Holdings action'});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/holdings/overview'&&method==='GET'){
   if(!isHoldings(user))return deny();
   const period=url.searchParams.get('period')||manilaDate().slice(0,7);
   assertMonth(period);
   const [entityList,branchList,royaltyVersions,branchOperators,branchOperatorRequests,shareholders,capitalRequests,dividends,intercompanyLoans,entityValuations,journals,chart,employees,investors,investments]=await Promise.all([
    store.list('entities'),
    store.list('branches'),
    store.list('royaltyVersions'),
    store.list('branchOperators'),
    store.list('branchOperatorRequests'),
    store.list('shareholders'),
    store.list('capitalRequests'),
    store.list('dividends'),
    store.list('intercompanyLoans'),
    store.list('entityValuations'),
    store.list('glJournals'),
    store.list('accountsChart'),
    store.list('employees'),
    store.list('investors'),
    store.list('investments')
   ]);
   const consolidation=computeConsolidation(entityList,journals,chart,period);
   const royaltySummary=branchList.map(b=>({branchId:b.id,name:b.name,...rateAt(b,royaltyVersions,manilaDate()),beneficiaryAssumption:b.beneficiaryAssumption}));
   return send(200,{
    period,
    entities:entityList.map(e=>({...e,controlled:isControlledEntity(e)})),
    branchOperators:branchOperators.sort((a,b)=>a.branchId.localeCompare(b.branchId)),
    branchOperatorRequests:branchOperatorRequests.sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)),
    shareholders,
    capitalRequests:capitalRequests.sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)),
    dividends:dividends.sort((a,b)=>b.declaredAt.localeCompare(a.declaredAt)),
    intercompanyLoans,
    entityValuations,
    consolidation,
    royaltySummary,
    holdingsHeadcount:employees.filter(e=>e.employerEntityId==='holdings').length,
    capitalReadiness:{investorCount:investors.length,pendingVerificationCount:investments.filter(x=>x.status!=='approved').length}
   });
  }

  let m=match(/^\/api\/holdings\/branch-operators\/([a-z0-9-]+)\/request$/);
  if(m&&method==='POST'){
   if(!isHoldings(user))return deny();
   const branch=await store.get('branches',m[1]);
   if(!branch)return send(404,{error:'Branch not found'});
   const input=await body(req);
   const operatorLabel=assertText(input.operatorLabel,2,100,'Operator label');
   let operatorEntityId=null;
   if(input.operatorEntityId!==undefined&&input.operatorEntityId!==null&&input.operatorEntityId!==''){
    if(!entities.some(e=>e.id===input.operatorEntityId))throw Error('Unknown operatorEntityId');
    operatorEntityId=input.operatorEntityId;
   }
   let holdingsStakeBps=null;
   if(input.holdingsStakeBps!==undefined&&input.holdingsStakeBps!==null){
    if(!Number.isInteger(input.holdingsStakeBps)||input.holdingsStakeBps<0||input.holdingsStakeBps>10000)throw Error('holdingsStakeBps must be integer 0–10000');
    holdingsStakeBps=input.holdingsStakeBps;
   }
   if(!['confirmed-controlled','confirmed-minority','independent-franchise','unconfirmed'].includes(input.controlStatus)){
    throw Error('Invalid controlStatus');
   }
   assertReason(input);
   const id=randomUUID();
   const reqDoc={
    id,branchId:branch.id,branchName:branch.name,operatorEntityId,operatorLabel,
    holdingsStakeBps,controlStatus:input.controlStatus,reason:input.reason.trim(),
    status:'pending',requestedBy:user.id,requestedAt:now
   };
   await store.append([['branchOperatorRequests',reqDoc],auditTuple('holdings.branch_operator.requested',user.id,now,{requestId:id,branchId:branch.id,operatorLabel,controlStatus:reqDoc.controlStatus})]);
   return send(201,reqDoc);
  }

  m=match(/^\/api\/holdings\/branch-operators\/requests\/([0-9a-f-]{36})\/decide$/);
  if(m&&method==='POST'){
   if(!isHoldings(user))return deny();
   const input=await body(req);
   if(!['approve','reject'].includes(input.decision))throw Error('Decision must be approve or reject');
   const approve=input.decision==='approve';
   if(!approve)assertReason(input);
   const pre=await store.get('branchOperatorRequests',m[1]);
   if(!pre)return send(404,{error:'Branch operator request not found'});
   await store.commit([['branchOperatorRequests',pre.id],['branchOperators',pre.branchId]],([r,op])=>{
    if(!r)throw fail(404,'Branch operator request not found');
    if(r.status!=='pending')throw fail(409,'Branch operator request already decided');
    if(r.requestedBy===user.id)throw fail(403,'A different superadmin must decide this branch mapping (maker-checker)');
    const writes=[
     {c:'branchOperatorRequests',id:r.id,data:{...r,status:approve?'approved':'rejected',decidedBy:user.id,decidedAt:now,...(approve?{}:{decisionReason:input.reason.trim()})}},
     auditWrite(approve?'holdings.branch_operator.approved':'holdings.branch_operator.rejected',user.id,now,{requestId:r.id,branchId:r.branchId})
    ];
    if(approve){
     writes.push({c:'branchOperators',id:r.branchId,upsert:true,data:{...(op||{id:r.branchId,branchId:r.branchId,branchName:r.branchName}),operatorEntityId:r.operatorEntityId,operatorLabel:r.operatorLabel,holdingsStakeBps:r.holdingsStakeBps,controlStatus:r.controlStatus,updatedAt:now,updatedBy:user.id}});
    }
    return writes;
   });
   return send(200,{id:pre.id,status:approve?'approved':'rejected'});
  }

  if(path==='/api/holdings/shareholders'&&method==='POST'){
   if(!isHoldings(user))return deny();
   const input=await body(req);
   const name=assertText(input.name,2,100,'Shareholder name');
   const shareClass=assertText(input.shareClass||'Common A',2,40,'Share class');
   if(!Number.isInteger(input.shares)||input.shares<=0)throw Error('shares must be positive integer');
   if(!Number.isInteger(input.ownershipBps)||input.ownershipBps<=0||input.ownershipBps>10000)throw Error('ownershipBps must be integer 1–10000');
   assertReason(input);
   const current=await store.list('shareholders');
   const confirmedTotal=current.filter(s=>s.id!==input.id&&typeof s.ownershipBps==='number').reduce((sum,s)=>sum+s.ownershipBps,0);
   if(confirmedTotal+input.ownershipBps>10000)throw fail(409,`Total shareholder ownership (${confirmedTotal+input.ownershipBps} bps) exceeds 10000 bps (100%)`);
   const id=input.id&&current.some(s=>s.id===input.id)?input.id:'sh-'+randomUUID().slice(0,8);
   const row={id,name,shareClass,shares:input.shares,ownershipBps:input.ownershipBps,status:'verified',reason:input.reason.trim(),updatedBy:user.id,updatedAt:now};
   await store.commit([['shareholders',id]],()=>[
    {c:'shareholders',id,upsert:true,data:row},
    auditWrite('holdings.shareholder.updated',user.id,now,{shareholderId:id,ownershipBps:row.ownershipBps,shares:row.shares,reason:row.reason})
   ]);
   return send(201,row);
  }

  if(path==='/api/holdings/capital-requests'&&method==='POST'){
   if(!isHoldings(user))return deny();
   const input=await body(req);
   if(typeof input.recipientEntityId!=='string'||input.recipientEntityId==='holdings'||!entities.some(e=>e.id===input.recipientEntityId))throw Error('Valid recipientEntityId != holdings required');
   if(!['equity','intercompany-loan'].includes(input.instrument))throw Error('instrument must be equity or intercompany-loan');
   if(!Number.isInteger(input.amountCentavos)||input.amountCentavos<=0)throw Error('amountCentavos must be positive integer');
   const purpose=assertText(input.purpose,5,180,'Purpose');
   assertReason(input);
   const period=input.period||manilaDate().slice(0,7);
   assertMonth(period);
   const id=randomUUID();
   const reqDoc={
    id,code:'CAP-'+id.slice(0,6).toUpperCase(),recipientEntityId:input.recipientEntityId,
    fundingEntityId:'holdings',instrument:input.instrument,amountCentavos:input.amountCentavos,
    purpose,period,reason:input.reason.trim(),status:'pending',requestedBy:user.id,requestedAt:now
   };
   await store.append([['capitalRequests',reqDoc],auditTuple('holdings.capital.requested',user.id,now,{capitalRequestId:id,recipientEntityId:reqDoc.recipientEntityId,amountCentavos:reqDoc.amountCentavos})]);
   return send(201,reqDoc);
  }

  m=match(/^\/api\/holdings\/capital-requests\/([a-z0-9-]+)\/approve$/);
  if(m&&method==='POST'){
   if(!isHoldings(user))return deny();
   const pre=await store.get('capitalRequests',m[1]);
   if(!pre)return send(404,{error:'Capital request not found'});
   await store.commit([['capitalRequests',pre.id]],([r])=>{
    if(!r)throw fail(404,'Capital request not found');
    if(r.status!=='pending')throw fail(409,`Capital request already ${r.status}`);
    if(r.requestedBy===user.id)throw fail(403,'A different superadmin must approve this capital request (maker-checker)');
    return [
     {c:'capitalRequests',id:r.id,data:{...r,status:'approved',approvedBy:user.id,approvedAt:now}},
     auditWrite('holdings.capital.approved',user.id,now,{capitalRequestId:r.id,amountCentavos:r.amountCentavos})
    ];
   });
   return send(200,{id:pre.id,status:'approved'});
  }

  m=match(/^\/api\/holdings\/capital-requests\/([a-z0-9-]+)\/disburse$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('capitalRequests',m[1]);
   if(!pre)return send(404,{error:'Capital request not found'});
   const input=await body(req);
   const {period,date}=resolvePeriodAndDate(input.period||pre.period,input.date);
   const chart=await store.list('accountsChart');
   const glOutId='gl-cap-out__'+pre.id,glInId='gl-cap-in__'+pre.id;
   await store.commit([
    ['capitalRequests',pre.id],
    ['accountingPeriods',periodId('holdings',period)],
    ['accountingPeriods',periodId(pre.recipientEntityId,period)],
    ['glJournals',glOutId]
   ],([r,hLock,rLock,existingGl])=>{
    if(!r)throw fail(404,'Capital request not found');
    if(r.status==='disbursed'||existingGl)throw fail(409,'Capital request already disbursed');
    if(r.status!=='approved')throw fail(409,'Capital request must be approved before disbursement');
    if(hLock?.status==='closed')throw fail(409,`Period ${period} closed for holdings`);
    if(rLock?.status==='closed')throw fail(409,`Period ${period} closed for ${r.recipientEntityId}`);
    const outDebit=r.instrument==='intercompany-loan'?'1200':'1500';
    const inCredit=r.instrument==='intercompany-loan'?'2200':'3000';
    const balOut=assertBalancedLines([
     {accountCode:outDebit,debitCentavos:r.amountCentavos,creditCentavos:0,memo:`Capital funding ${r.code} (${r.instrument})`},
     {accountCode:'1000',debitCentavos:0,creditCentavos:r.amountCentavos,memo:`Transfer to ${r.recipientEntityId}`}
    ],chart);
    const balIn=assertBalancedLines([
     {accountCode:'1000',debitCentavos:r.amountCentavos,creditCentavos:0,memo:`Capital received from Holdings ${r.code}`},
     {accountCode:inCredit,debitCentavos:0,creditCentavos:r.amountCentavos,memo:r.purpose}
    ],chart);
    const writes=[
     {c:'glJournals',id:glOutId,create:true,data:{id:glOutId,entityId:'holdings',period,date,description:`Holdings funding ${r.code} -> ${r.recipientEntityId} (not OPEX)`,sourceType:'capital-disbursement',sourceId:r.id,intercompany:false,counterpartyEntityId:r.recipientEntityId,taxStatus:'not-configured',lines:balOut.lines,totalDebitCentavos:balOut.totalDebitCentavos,totalCreditCentavos:balOut.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'glJournals',id:glInId,create:true,data:{id:glInId,entityId:r.recipientEntityId,period,date,description:`Funding inflow ${r.code} from Holdings`,sourceType:'capital-inflow',sourceId:r.id,intercompany:false,counterpartyEntityId:'holdings',taxStatus:'not-configured',lines:balIn.lines,totalDebitCentavos:balIn.totalDebitCentavos,totalCreditCentavos:balIn.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'capitalRequests',id:r.id,data:{...r,status:'disbursed',disbursedBy:user.id,disbursedAt:now,glOutId,glInId}},
     auditWrite('holdings.capital.disbursed',user.id,now,{capitalRequestId:r.id,recipientEntityId:r.recipientEntityId,amountCentavos:r.amountCentavos,instrument:r.instrument})
    ];
    if(r.instrument==='intercompany-loan'){
     const loanId='loan__'+r.id;
     writes.push({c:'intercompanyLoans',id:loanId,create:true,data:{id:loanId,code:'IC-'+r.code.replace('CAP-',''),lenderEntityId:'holdings',borrowerEntityId:r.recipientEntityId,principalCentavos:r.amountCentavos,interestRateBps:600,status:'active',capitalRequestId:r.id,createdAt:now}});
    }
    return writes;
   });
   return send(200,{id:pre.id,status:'disbursed',glOutId,glInId});
  }

  if(path==='/api/holdings/dividends'&&method==='POST'){
   if(!isHoldings(user))return deny();
   const input=await body(req);
   const ent=await store.get('entities',input.declaringEntityId);
   if(!ent||ent.id==='holdings')throw Error('Valid subsidiary declaringEntityId required');
   if(ent.ownershipBps===null||ent.ownershipBps<=0)throw fail(409,`Ownership stake for ${ent.name} is unconfirmed; verify equity before declaring dividends`);
   if(!Number.isInteger(input.grossDividendCentavos)||input.grossDividendCentavos<=0)throw Error('grossDividendCentavos must be positive integer');
   const boardResolutionRef=assertText(input.boardResolutionRef,2,100,'Board resolution ref');
   assertReason(input);
   const {period,date}=resolvePeriodAndDate(input.period,input.date);
   const entitledCentavos=Math.floor((input.grossDividendCentavos*ent.ownershipBps+5000)/10000);
   const controlled=isControlledEntity(ent);
   const id=randomUUID(),divNumber='DIV-'+id.slice(0,6).toUpperCase();
   const glDeclId='gl-div-decl__'+id,aparId='apar-div__'+id;
   const chart=await store.list('accountsChart');
   let divDoc=null;

   await store.commit([['accountingPeriods',periodId('holdings',period)]],([pLock])=>{
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for holdings`);
    const debitCode=controlled?'1200':'1100';
    const creditCode=controlled?'4210':'4100';
    const bal=assertBalancedLines([
     {accountCode:debitCode,debitCentavos:entitledCentavos,creditCentavos:0,memo:`Dividend receivable ${divNumber}`},
     {accountCode:creditCode,debitCentavos:0,creditCentavos:entitledCentavos,memo:`Declared dividend from ${ent.id}`}
    ],chart);
    divDoc={
     id,divNumber,declaringEntityId:ent.id,declaringEntityName:ent.name,
     ownershipBps:ent.ownershipBps,controlled,period,date,
     grossDividendCentavos:input.grossDividendCentavos,entitledCentavos,
     boardResolutionRef,reason:input.reason.trim(),
     status:'declared',glDeclId,aparId,declaredBy:user.id,declaredAt:now
    };
    return [
     {c:'dividends',id,create:true,data:divDoc},
     {c:'glJournals',id:glDeclId,create:true,data:{id:glDeclId,entityId:'holdings',period,date,description:`Dividend declared ${divNumber} (${ent.name})`,sourceType:'dividend-declaration',sourceId:id,intercompany:controlled,counterpartyEntityId:ent.id,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'apArLedger',id:aparId,create:true,data:{id:aparId,docNumber:divNumber,type:'AR',entityId:'holdings',period,accountCode:debitCode,amountCentavos:entitledCentavos,counterpartyName:ent.name,sourceType:'dividend-declaration',sourceId:id,status:'open',createdBy:user.id,createdAt:now}},
     auditWrite('holdings.dividend.declared',user.id,now,{dividendId:id,declaringEntityId:ent.id,entitledCentavos,controlled})
    ];
   });
   return send(201,divDoc);
  }

  m=match(/^\/api\/holdings\/dividends\/([0-9a-f-]{36})\/receive$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);assertReason(input);
   const pre=await store.get('dividends',m[1]);
   if(!pre)return send(404,{error:'Dividend record not found'});
   const {period,date}=resolvePeriodAndDate(input.period||pre.period,input.date);
   const chart=await store.list('accountsChart');
   const glRecId='gl-div-rec__'+pre.id;
   await store.commit([
    ['dividends',pre.id],
    ['apArLedger',pre.aparId],
    ['accountingPeriods',periodId('holdings',period)],
    ['glJournals',glRecId]
   ],([d,apar,pLock,existingGl])=>{
    if(!d)throw fail(404,'Dividend record not found');
    if(d.status==='received'||existingGl)throw fail(409,'Dividend cash receipt already recorded');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for holdings`);
    const arCode=d.controlled?'1200':'1100';
    const bal=assertBalancedLines([
     {accountCode:'1000',debitCentavos:d.entitledCentavos,creditCentavos:0,memo:`Dividend cash received ${d.divNumber}`},
     {accountCode:arCode,debitCentavos:0,creditCentavos:d.entitledCentavos,memo:`Clear ${d.divNumber} AR (no duplicate income)`}
    ],chart);
    const writes=[
     {c:'glJournals',id:glRecId,create:true,data:{id:glRecId,entityId:'holdings',period,date,description:`Dividend settlement ${d.divNumber}: ${input.reason.trim()}`,sourceType:'dividend-receipt',sourceId:d.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'dividends',id:d.id,data:{...d,status:'received',receivedBy:user.id,receivedAt:now,glRecId}},
     auditWrite('holdings.dividend.received',user.id,now,{dividendId:d.id,glRecId,entitledCentavos:d.entitledCentavos})
    ];
    if(apar)writes.push({c:'apArLedger',id:apar.id,data:{...apar,status:'settled',settledBy:user.id,settledAt:now,settlementReason:input.reason.trim(),settlementJournalId:glRecId}});
    return writes;
   });
   return send(200,{id:pre.id,status:'received',glRecId});
  }

  if(path==='/api/holdings/valuations'&&method==='POST'){
   if(!isHoldings(user))return deny();
   const input=await body(req);
   if(!entities.some(e=>e.id===input.entityId))throw Error('Unknown entityId');
   if(!Number.isInteger(input.investedCostCentavos)||input.investedCostCentavos<0)throw Error('investedCostCentavos must be >= 0 integer');
   if(!Number.isInteger(input.indicativeValueCentavos)||input.indicativeValueCentavos<0)throw Error('indicativeValueCentavos must be >= 0 integer');
   const methodText=assertText(input.method,3,80,'Valuation method');
   assertReason(input);
   const id='val-'+input.entityId;
   const row={id,entityId:input.entityId,investedCostCentavos:input.investedCostCentavos,indicativeValueCentavos:input.indicativeValueCentavos,method:methodText,glImpact:'none',reason:input.reason.trim(),updatedBy:user.id,updatedAt:now};
   await store.commit([['entityValuations',id]],()=>[
    {c:'entityValuations',id,upsert:true,data:row},
    auditWrite('holdings.valuation.updated',user.id,now,{valuationId:id,indicativeValueCentavos:row.indicativeValueCentavos,glImpact:'none'})
   ]);
   return send(200,row);
  }

  return false;
 };
}
