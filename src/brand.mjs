import {randomUUID} from 'node:crypto';
import {assertMonth,assertReason,assertRoyalty,branches,hasRole,manilaDate,monthEnd,rateAt,royaltyFor,royaltyStatement} from './domain.mjs';

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

export function previewRoyaltyImpact(branchIds,principalBps,holdingsBps,branchList,versions,sales,month){
 const date=monthEnd(month);
 return branchIds.map(branchId=>{
  const branch=branchList.find(b=>b.id===branchId);
  const current=rateAt(branch,versions,date);
  const s=sales.find(x=>x.branchId===branchId&&x.month===month);
  const grossCentavos=s?s.grossCentavos:0;
  const beforeTotalCentavos=royaltyFor(grossCentavos,current.principalBps)+royaltyFor(grossCentavos,current.holdingsBps);
  const afterTotalCentavos=royaltyFor(grossCentavos,principalBps)+royaltyFor(grossCentavos,holdingsBps);
  const isExempt=current.principalBps===0&&current.holdingsBps===0;
  return {
   branchId,
   name:branch.name,
   beforePrincipalBps:current.principalBps,
   beforeHoldingsBps:current.holdingsBps,
   afterPrincipalBps:principalBps,
   afterHoldingsBps:holdingsBps,
   grossCentavos,
   beforeTotalCentavos,
   afterTotalCentavos,
   deltaCentavos:afterTotalCentavos-beforeTotalCentavos,
   isExempt
  };
 });
}

function buildBalancedJournal(id,entityId,period,postingDate,sourceId,description,lines,actor,createdAt){
 const debitCentavos=lines.reduce((s,l)=>s+l.debitCentavos,0);
 const creditCentavos=lines.reduce((s,l)=>s+l.creditCentavos,0);
 if(debitCentavos<=0||debitCentavos!==creditCentavos)throw Error('Royalty journal does not balance');
 return {id,entityId,period,date:postingDate,postingDate,sourceType:'royalty-settlement',sourceId,description,lines,debitCentavos,creditCentavos,totalDebitCentavos:debitCentavos,totalCreditCentavos:creditCentavos,intercompany:false,counterpartyEntityId:null,status:'posted',taxStatus:'not-configured',createdBy:actor,createdAt};
}

export function brandRoutes({store,json,body,fail,denied}){
 const isAdmin=user=>hasRole(user,'superadmin');
 const isBrandFinance=user=>hasRole(user,'superadmin')||hasRole(user,'finance');
 const auditDoc=(action,actor,details)=>({id:randomUUID(),action,actor,createdAt:new Date().toISOString(),details});
 const auditTuple=(action,actor,details)=>['audit',auditDoc(action,actor,details)];
 const auditWrite=(action,actor,details)=>{const d=auditDoc(action,actor,details);return {c:'audit',id:d.id,create:true,data:d};};

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Not authorized for Brand & Franchising'});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/brand/royalty-requests'&&method==='GET'){
   if(!isAdmin(user))return deny();
   return send(200,(await store.list('royaltyRequests')).sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)));
  }

  if(path==='/api/brand/royalty-requests'&&method==='POST'){
   if(!isAdmin(user))return deny();
   const input=await body(req);
   assertRoyalty(input);
   const previewMonth=input.previewMonth||'2026-11';
   assertMonth(previewMonth);
   const [branchList,versions,sales]=await Promise.all([
    store.list('branches'),store.list('royaltyVersions'),store.list('salesSummaries')
   ]);
   const today=manilaDate();
   const exemptBranches=input.branchIds.filter(bid=>{
    const b=branchList.find(x=>x.id===bid);
    const cur=rateAt(b,versions,today);
    return cur.principalBps===0&&cur.holdingsBps===0;
   });
   if(exemptBranches.length&&input.includeExempt!==true){
    throw fail(400,'Exempt branches selected; explicitly confirm includeExempt: true');
   }
   const preview=previewRoyaltyImpact(input.branchIds,input.principalBps,input.holdingsBps,branchList,versions,sales,previewMonth);
   const request={
    id:randomUUID(),
    branchIds:[...input.branchIds],
    principalBps:input.principalBps,
    holdingsBps:input.holdingsBps,
    effectiveDate:input.effectiveDate,
    includeExempt:Boolean(input.includeExempt),
    exemptBranchesIncluded:exemptBranches,
    previewMonth,
    preview,
    reason:input.reason.trim(),
    status:'pending',
    requestedBy:user.id,
    requestedAt:now
   };
   await store.append([
    ['royaltyRequests',request],
    auditTuple('brand.royalty.requested',user.id,{requestId:request.id,branchIds:request.branchIds,principalBps:request.principalBps,holdingsBps:request.holdingsBps,effectiveDate:request.effectiveDate})
   ]);
   return send(201,request);
  }

  let m=match(/^\/api\/brand\/royalty-requests\/([0-9a-f-]{36})\/(approve|reject)$/);
  if(m&&method==='POST'){
   if(!isAdmin(user))return deny();
   const approve=m[2]==='approve';
   const input=await body(req);
   if(!approve)assertReason(input);
   const note=approve?null:input.reason.trim();
   const pre=await store.get('royaltyRequests',m[1]);
   if(!pre)return send(404,{error:'Royalty change request not found'});
   let updated=null;
   await store.commit([['royaltyRequests',pre.id]],([r])=>{
    if(!r)throw fail(404,'Royalty change request not found');
    if(r.status!=='pending')throw fail(409,'Royalty change request already decided');
    if(r.requestedBy===user.id)throw fail(403,'A different superadmin must decide this royalty request');
    if(!approve){
     updated={...r,status:'rejected',decidedBy:user.id,decidedAt:now,decisionReason:note};
     return [
      {c:'royaltyRequests',id:r.id,data:updated},
      auditWrite('brand.royalty.rejected',user.id,{requestId:r.id,reason:note})
     ];
    }
    if(r.effectiveDate<manilaDate())throw fail(409,'Effective date has passed; submit a new request');
    updated={...r,status:'approved',decidedBy:user.id,decidedAt:now};
    const versionWrites=r.branchIds.map(branchId=>{
     const vid=randomUUID();
     return {
      c:'royaltyVersions',id:vid,create:true,
      data:{id:vid,batchId:r.id,branchId,principalBps:r.principalBps,holdingsBps:r.holdingsBps,effectiveDate:r.effectiveDate,reason:r.reason,createdAt:now,actor:r.requestedBy,approvedBy:user.id,approvedAt:now,environment:'local-approved'}
     };
    });
    return [
     {c:'royaltyRequests',id:r.id,data:updated},
     ...versionWrites,
     auditWrite('brand.royalty.approved',user.id,{requestId:r.id,branchIds:r.branchIds,principalBps:r.principalBps,holdingsBps:r.holdingsBps,effectiveDate:r.effectiveDate})
    ];
   });
   return send(200,updated);
  }

  if(path==='/api/brand/beneficiaries'&&method==='GET'){
   if(!isBrandFinance(user))return deny();
   return send(200,(await store.list('branchBeneficiaries')).sort((a,b)=>a.branchId.localeCompare(b.branchId)));
  }

  m=match(/^\/api\/brand\/branches\/([a-z0-9-]+)\/beneficiary$/);
  if(m&&method==='POST'){
   if(!isAdmin(user))return deny();
   const branchId=m[1];
   if(!branches.some(b=>b.id===branchId))return send(404,{error:'Branch not found'});
   const input=await body(req);
   if(!['central-agent','direct'].includes(input.collectionMode))throw Error('collectionMode must be central-agent or direct');
   if(input.recipientConfirmed!==true)throw Error('recipientConfirmed must be true');
   assertReason(input);
   const [pEnt,hEnt]=await Promise.all([store.get('entities',input.principalEntityId),store.get('entities',input.holdingsEntityId)]);
   if(!pEnt||!hEnt)throw Error('Valid principalEntityId and holdingsEntityId required');
   const doc={id:branchId,branchId,principalEntityId:pEnt.id,holdingsEntityId:hEnt.id,collectionMode:input.collectionMode,recipientConfirmed:true,confirmedBy:user.id,confirmedAt:now,reason:input.reason.trim()};
   await store.commit([['branchBeneficiaries',branchId]],()=>[
    {c:'branchBeneficiaries',id:branchId,upsert:true,data:doc},
    auditWrite('brand.beneficiary.confirmed',user.id,{branchId,principalEntityId:pEnt.id,holdingsEntityId:hEnt.id,collectionMode:doc.collectionMode})
   ]);
   return send(200,doc);
  }

  if(path==='/api/brand/settlements'&&method==='GET'){
   if(!isBrandFinance(user))return deny();
   const month=url.searchParams.get('month');
   if(month)assertMonth(month);
   const [list,bens]=await Promise.all([store.list('royaltySettlements'),store.list('branchBeneficiaries')]);
   const rows=list.filter(s=>!month||s.month===month).map(s=>{
    const ben=s.status==='due'?bens.find(b=>b.branchId===s.branchId):null;
    return ben?.recipientConfirmed?{...s,recipientConfirmed:true,collectionMode:ben.collectionMode,principalEntityId:ben.principalEntityId,holdingsEntityId:ben.holdingsEntityId}:s;
   }).sort((a,b)=>b.month.localeCompare(a.month)||a.branchId.localeCompare(b.branchId));
   return send(200,rows);
  }

  if(path==='/api/brand/settlements/generate'&&method==='POST'){
   if(!isBrandFinance(user))return deny();
   const input=await body(req);
   assertMonth(input.month);
   const [branchList,versions,sales,beneficiaries]=await Promise.all([
    store.list('branches'),store.list('royaltyVersions'),store.list('salesSummaries'),store.list('branchBeneficiaries')
   ]);
   let targetBranches=branchList;
   if(input.branchIds!==undefined){
    if(!Array.isArray(input.branchIds)||!input.branchIds.length||input.branchIds.some(id=>!branchList.some(b=>b.id===id)))throw Error('Select valid branches');
    targetBranches=branchList.filter(b=>input.branchIds.includes(b.id));
   }
   const rows=royaltyStatement(input.month,targetBranches,versions,sales);
   const refs=rows.map(r=>['royaltySettlements',`rset:${input.month}:${r.branchId}`]);
   const createdIds=[];
   const resultList=[];
   await store.commit(refs,existingDocs=>{
    const writes=[];
    let createdCount=0;
    for(let i=0;i<rows.length;i++){
     const existing=existingDocs[i];
     if(existing){resultList.push(existing);continue;}
     const r=rows[i];
     const ben=beneficiaries.find(b=>b.branchId===r.branchId);
     const doc={
      id:`rset:${input.month}:${r.branchId}`,
      month:input.month,
      branchId:r.branchId,
      branchName:r.name,
      grossCentavos:r.grossCentavos,
      principalBps:r.principalBps,
      holdingsBps:r.holdingsBps,
      principalCentavos:r.principalCentavos,
      holdingsCentavos:r.holdingsCentavos,
      totalCentavos:r.totalCentavos,
      recipientConfirmed:Boolean(ben?.recipientConfirmed),
      collectionMode:ben?.collectionMode||'direct',
      principalEntityId:ben?.principalEntityId||'principal',
      holdingsEntityId:ben?.holdingsEntityId||'holdings',
      status:'due',
      journalIds:[],
      createdBy:user.id,
      createdAt:now
     };
     writes.push({c:'royaltySettlements',id:doc.id,create:true,data:doc});
     createdIds.push(doc.id);
     resultList.push(doc);
     createdCount++;
    }
    if(createdCount>0){
     writes.push(auditWrite('brand.settlements.generated',user.id,{month:input.month,createdCount}));
    }
    return writes;
   });
   return send(201,{month:input.month,createdIds,skippedCount:rows.length-createdIds.length,settlements:resultList});
  }

  m=match(/^\/api\/brand\/settlements\/([^/]+)\/bill$/);
  if(m&&method==='POST'){
   if(!isBrandFinance(user))return deny();
   const sid=decodeURIComponent(m[1]);
   const [preRaw,ben]=await Promise.all([store.get('royaltySettlements',sid),null]);
   if(!preRaw)return send(404,{error:'Royalty settlement not found'});
   const benDoc=await store.get('branchBeneficiaries',preRaw.branchId);
   const pre=preRaw.status==='due'&&benDoc?.recipientConfirmed?{...preRaw,recipientConfirmed:true,collectionMode:benDoc.collectionMode,principalEntityId:benDoc.principalEntityId,holdingsEntityId:benDoc.holdingsEntityId}:preRaw;
   if(!pre.recipientConfirmed)throw fail(400,'Recipient not confirmed; confirm branch beneficiary before billing');
   if(pre.totalCentavos<=0)throw fail(400,'Cannot bill zero-royalty exempt settlement');
   const period=pre.month;
   const postingDate=period===manilaDate().slice(0,7)?manilaDate():monthEnd(period);
   const targetEntities=pre.collectionMode==='central-agent'&&pre.principalCentavos>0&&pre.holdingsCentavos>0
    ?[pre.holdingsEntityId]
    :[...(pre.holdingsCentavos>0?[pre.holdingsEntityId]:[]),...(pre.principalCentavos>0?[pre.principalEntityId]:[])];
   const uniqueEntities=[...new Set(targetEntities)];
   const refs=[['royaltySettlements',pre.id],['branchBeneficiaries',pre.branchId],...uniqueEntities.map(eid=>['accountingPeriods',`${eid}__${period}`])];
   let updated=null;
   await store.commit(refs,docs=>{
    const sRaw=docs[0],bCur=docs[1];
    if(!sRaw)throw fail(404,'Royalty settlement not found');
    const s=bCur?.recipientConfirmed?{...sRaw,recipientConfirmed:true,collectionMode:bCur.collectionMode,principalEntityId:bCur.principalEntityId,holdingsEntityId:bCur.holdingsEntityId}:sRaw;
    if(s.status!=='due')throw fail(409,`Royalty settlement already ${s.status}`);
    for(let i=2;i<docs.length;i++){
     if(docs[i]?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${docs[i].entityId}`);
    }
    const writes=[];
    const journalIds=[];
    if(s.collectionMode==='central-agent'&&s.principalCentavos>0&&s.holdingsCentavos>0){
     const jid=`gl:rset:bill:${s.id}:holdings`;
     journalIds.push(jid);
     writes.push({c:'glJournals',id:jid,create:true,data:buildBalancedJournal(jid,s.holdingsEntityId,period,postingDate,s.id,`Central-agent royalty billing ${s.branchName} (${s.month})`,[
      {accountCode:'1100',accountName:'Trade receivables (AR)',debitCentavos:s.totalCentavos,creditCentavos:0},
      {accountCode:'4000',accountName:'Royalty revenue',debitCentavos:0,creditCentavos:s.holdingsCentavos},
      {accountCode:'2200',accountName:'Intercompany payable',debitCentavos:0,creditCentavos:s.principalCentavos}
     ],user.id,now)});
    }else{
     if(s.holdingsCentavos>0){
      const jid=`gl:rset:bill:${s.id}:${s.holdingsEntityId}`;
      journalIds.push(jid);
      writes.push({c:'glJournals',id:jid,create:true,data:buildBalancedJournal(jid,s.holdingsEntityId,period,postingDate,s.id,`Direct Holdings royalty billing ${s.branchName} (${s.month})`,[
       {accountCode:'1100',accountName:'Trade receivables (AR)',debitCentavos:s.holdingsCentavos,creditCentavos:0},
       {accountCode:'4000',accountName:'Royalty revenue',debitCentavos:0,creditCentavos:s.holdingsCentavos}
      ],user.id,now)});
     }
     if(s.principalCentavos>0){
      const jid=`gl:rset:bill:${s.id}:${s.principalEntityId}`;
      journalIds.push(jid);
      writes.push({c:'glJournals',id:jid,create:true,data:buildBalancedJournal(jid,s.principalEntityId,period,postingDate,s.id,`Direct Principal royalty billing ${s.branchName} (${s.month})`,[
       {accountCode:'1100',accountName:'Trade receivables (AR)',debitCentavos:s.principalCentavos,creditCentavos:0},
       {accountCode:'4000',accountName:'Royalty revenue',debitCentavos:0,creditCentavos:s.principalCentavos}
      ],user.id,now)});
     }
    }
    updated={...s,status:'billed',billedBy:user.id,billedAt:now,journalIds};
    writes.push({c:'royaltySettlements',id:s.id,data:updated});
    writes.push(auditWrite('brand.settlement.billed',user.id,{settlementId:s.id,branchId:s.branchId,month:s.month,collectionMode:s.collectionMode,totalCentavos:s.totalCentavos,journalIds}));
    return writes;
   });
   return send(200,updated);
  }

  m=match(/^\/api\/brand\/settlements\/([^/]+)\/pay$/);
  if(m&&method==='POST'){
   if(!isBrandFinance(user))return deny();
   const sid=decodeURIComponent(m[1]);
   const input=await body(req);
   const paymentRef=assertText(input.paymentRef,2,100,'Payment reference');
   const pre=await store.get('royaltySettlements',sid);
   if(!pre)return send(404,{error:'Royalty settlement not found'});
   const postingDate=manilaDate(),period=postingDate.slice(0,7);
   const targetEntities=pre.collectionMode==='central-agent'&&pre.principalCentavos>0&&pre.holdingsCentavos>0
    ?[pre.holdingsEntityId]
    :[...(pre.holdingsCentavos>0?[pre.holdingsEntityId]:[]),...(pre.principalCentavos>0?[pre.principalEntityId]:[])];
   const uniqueEntities=[...new Set(targetEntities)];
   const refs=[['royaltySettlements',pre.id],...uniqueEntities.map(eid=>['accountingPeriods',`${eid}__${period}`])];
   let updated=null;
   await store.commit(refs,docs=>{
    const s=docs[0];
    if(!s)throw fail(404,'Royalty settlement not found');
    if(s.status!=='billed')throw fail(409,'Royalty settlement must be billed before recording payment');
    for(let i=1;i<docs.length;i++){
     if(docs[i]?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${docs[i].entityId}`);
    }
    const writes=[];
    const payJournalIds=[];
    if(s.collectionMode==='central-agent'&&s.principalCentavos>0&&s.holdingsCentavos>0){
     const jid=`gl:rset:pay:${s.id}:holdings`;
     payJournalIds.push(jid);
     writes.push({c:'glJournals',id:jid,create:true,data:buildBalancedJournal(jid,s.holdingsEntityId,period,postingDate,s.id,`Central-agent royalty collection ${s.branchName} (${paymentRef})`,[
      {accountCode:'1010',accountName:'Petty cash',debitCentavos:s.totalCentavos,creditCentavos:0},
      {accountCode:'1100',accountName:'Trade receivables (AR)',debitCentavos:0,creditCentavos:s.totalCentavos}
     ],user.id,now)});
    }else{
     if(s.holdingsCentavos>0){
      const jid=`gl:rset:pay:${s.id}:${s.holdingsEntityId}`;
      payJournalIds.push(jid);
      writes.push({c:'glJournals',id:jid,create:true,data:buildBalancedJournal(jid,s.holdingsEntityId,period,postingDate,s.id,`Holdings royalty collection ${s.branchName} (${paymentRef})`,[
       {accountCode:'1010',accountName:'Petty cash',debitCentavos:s.holdingsCentavos,creditCentavos:0},
       {accountCode:'1100',accountName:'Trade receivables (AR)',debitCentavos:0,creditCentavos:s.holdingsCentavos}
      ],user.id,now)});
     }
     if(s.principalCentavos>0){
      const jid=`gl:rset:pay:${s.id}:${s.principalEntityId}`;
      payJournalIds.push(jid);
      writes.push({c:'glJournals',id:jid,create:true,data:buildBalancedJournal(jid,s.principalEntityId,period,postingDate,s.id,`Principal royalty collection ${s.branchName} (${paymentRef})`,[
       {accountCode:'1010',accountName:'Petty cash',debitCentavos:s.principalCentavos,creditCentavos:0},
       {accountCode:'1100',accountName:'Trade receivables (AR)',debitCentavos:0,creditCentavos:s.principalCentavos}
      ],user.id,now)});
     }
    }
    updated={...s,status:'paid',paymentRef,paidBy:user.id,paidAt:now,journalIds:[...(s.journalIds||[]),...payJournalIds]};
    writes.push({c:'royaltySettlements',id:s.id,data:updated});
    writes.push(auditWrite('brand.settlement.paid',user.id,{settlementId:s.id,paymentRef,totalCentavos:s.totalCentavos,payJournalIds}));
    return writes;
   });
   return send(200,updated);
  }

  m=match(/^\/api\/brand\/settlements\/([^/]+)\/settle$/);
  if(m&&method==='POST'){
   if(!isBrandFinance(user))return deny();
   const sid=decodeURIComponent(m[1]);
   const input=await body(req);
   const settlementRef=input.settlementRef?assertText(input.settlementRef,2,100,'Settlement reference'):'SETTLED';
   const pre=await store.get('royaltySettlements',sid);
   if(!pre)return send(404,{error:'Royalty settlement not found'});
   const postingDate=manilaDate(),period=postingDate.slice(0,7);
   const refs=[['royaltySettlements',pre.id],['accountingPeriods',`${pre.holdingsEntityId}__${period}`]];
   let updated=null;
   await store.commit(refs,([s,pLock])=>{
    if(!s)throw fail(404,'Royalty settlement not found');
    if(s.status!=='paid')throw fail(409,'Royalty settlement must be paid before settling');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${s.holdingsEntityId}`);
    const writes=[];
    const extraJournals=[];
    if(s.collectionMode==='central-agent'&&s.principalCentavos>0){
     const jid=`gl:rset:remit:${s.id}`;
     extraJournals.push(jid);
     writes.push({c:'glJournals',id:jid,create:true,data:buildBalancedJournal(jid,s.holdingsEntityId,period,postingDate,s.id,`Agent remittance to Principal ${s.branchName} (${settlementRef})`,[
      {accountCode:'2200',accountName:'Intercompany payable',debitCentavos:s.principalCentavos,creditCentavos:0},
      {accountCode:'1010',accountName:'Petty cash',debitCentavos:0,creditCentavos:s.principalCentavos}
     ],user.id,now)});
    }
    updated={...s,status:'settled',settlementRef,settledBy:user.id,settledAt:now,journalIds:[...(s.journalIds||[]),...extraJournals]};
    writes.push({c:'royaltySettlements',id:s.id,data:updated});
    writes.push(auditWrite('brand.settlement.settled',user.id,{settlementId:s.id,settlementRef,remittedPrincipalCentavos:s.collectionMode==='central-agent'?s.principalCentavos:0}));
    return writes;
   });
   return send(200,updated);
  }

  return false;
 };
}
