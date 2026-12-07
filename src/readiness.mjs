import {randomUUID} from 'node:crypto';
import {assertReason,hasRole} from './domain.mjs';
import {computeTrialBalance} from './finance.mjs';

export const signoffGates=[
 {id:'corporate-entities',title:'Corporate Legal Entities, Equity Splits & Branch Operators',ownerRole:'Legal / Holdings'},
 {id:'bir-tax',title:'BIR Tax Registration, VAT/Non-VAT & POS Permit-to-Use (PTU)',ownerRole:'Tax / Finance'},
 {id:'statutory-payroll',title:'Statutory Payroll Tables (SSS, PhilHealth, Pag-IBIG, BIR WHT)',ownerRole:'HR / Legal'},
 {id:'firebase-prod-security',title:'Production Firebase Project, Auth/MFA & Security Rules Review',ownerRole:'Security / Engineering'},
 {id:'migration-integrations',title:'Approved ERPNext / Loyverse Migration & External Integration Plan',ownerRole:'Operations / Engineering'},
 {id:'dpa-privacy',title:'Data Privacy Act (RA 10173) DPO & Retention Signoff',ownerRole:'DPO / Legal'}
];

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

export function evaluateReadinessSnapshot({entities,glJournals,accountsChart,stockBalances,stockMovements,outbox,taxProfiles,statutoryTables,readinessSignoffs}){
 const unbalancedEntities=(entities||[]).filter(e=>{
  const journals=(glJournals||[]).filter(j=>j.entityId===e.id);
  return !computeTrialBalance(journals,accountsChart||[]).balanced;
 }).map(e=>e.id);

 const movementMap=new Map();
 for(const m of stockMovements||[]){
  const key=`${m.branchId}__${m.itemId}`;
  movementMap.set(key,(movementMap.get(key)||0)+(m.qtyDelta||0));
 }
 const mismatchedStock=[];
 for(const b of stockBalances||[]){
  const expected=movementMap.get(b.id)||0;
  if(b.balance!==expected)mismatchedStock.push(b.id);
 }

 const deadLetterCount=(outbox||[]).filter(e=>e.status==='dead-letter').length;
 const unauditedTax=(taxProfiles||[]).filter(t=>t.status==='active'&&(!t.approvedBy||!t.birSignoffRef)).map(t=>t.id);
 const unauditedStat=(statutoryTables||[]).filter(s=>s.status==='active'&&(!s.approvedBy||!s.legalSignoffRef)).map(s=>s.id);

 const automatedChecks={
  glBalanced:{passed:unbalancedEntities.length===0,detail:unbalancedEntities.length?`Unbalanced: ${unbalancedEntities.join(', ')}`:'All entity GL ledgers balanced'},
  stockLedgerBalanced:{passed:mismatchedStock.length===0,detail:mismatchedStock.length?`Mismatch: ${mismatchedStock.join(', ')}`:`${(stockBalances||[]).length} balance docs match ledger`},
  zeroDeadLetters:{passed:deadLetterCount===0,detail:deadLetterCount?`${deadLetterCount} dead-letter outbox event(s)`:'0 dead-letter outbox events'},
  complianceAudited:{passed:unauditedTax.length===0&&unauditedStat.length===0,detail:(unauditedTax.length||unauditedStat.length)?'Active tax/statutory profile missing maker-checker signoff':'No unapproved tax/statutory configurations active'}
 };
 const allAutomatedPassed=Object.values(automatedChecks).every(c=>c.passed);

 const signoffMap=new Map((readinessSignoffs||[]).map(s=>[s.id,s]));
 const signoffs=signoffGates.map(g=>{
  const rec=signoffMap.get(g.id);
  return rec?{...g,...rec}:({...g,status:'pending',documentRef:null,signerName:null,submittedBy:null,submittedAt:null,verifiedBy:null,verifiedAt:null});
 });
 const signedCount=signoffs.filter(s=>s.status==='signed').length;
 const goLiveEligible=allAutomatedPassed&&signedCount===signoffGates.length;
 return {
  automatedChecks,
  allAutomatedPassed,
  signoffs,
  signedCount,
  totalGates:signoffGates.length,
  goLiveEligible,
  modeNote:'Local RC only — goLiveEligible requires all automated checks + all 6 two-person human signoffs'
 };
}

export function readinessRoutes({store,json,body,fail,denied}){
 const isAdmin=user=>hasRole(user,'superadmin');
 const auditWrite=(action,actor,now,details)=>{const id=randomUUID();return {c:'audit',id,create:true,data:{id,action,actor,createdAt:now,details}};};

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Superadmin access required for readiness signoffs'});};
  const match=re=>path.match(re);

  if(path==='/api/ops/readiness'&&method==='GET'){
   if(!isAdmin(user))return deny();
   const [entities,glJournals,accountsChart,stockBalances,stockMovements,outbox,taxProfiles,statutoryTables,readinessSignoffs]=await Promise.all([
    store.list('entities'),store.list('glJournals'),store.list('accountsChart'),
    store.list('stockBalances'),store.list('stockMovements'),store.list('outbox'),
    store.list('taxProfiles'),store.list('statutoryTables'),store.list('readinessSignoffs')
   ]);
   return send(200,evaluateReadinessSnapshot({entities,glJournals,accountsChart,stockBalances,stockMovements,outbox,taxProfiles,statutoryTables,readinessSignoffs}));
  }

  let m=match(/^\/api\/ops\/signoffs\/([a-z0-9-]+)\/submit$/);
  if(m&&method==='POST'){
   if(!isAdmin(user))return deny();
   const gate=signoffGates.find(g=>g.id===m[1]);
   if(!gate)return send(404,{error:'Unknown signoff gate'});
   const input=await body(req);
   const documentRef=assertText(input.documentRef,3,100,'Document reference');
   const signerName=assertText(input.signerName,2,80,'Signer name');
   assertReason(input);
   let saved=null;
   await store.commit([['readinessSignoffs',gate.id]],([existing])=>{
    if(existing?.status==='signed')throw fail(409,'Signoff gate already verified and signed');
    saved={id:gate.id,gateId:gate.id,title:gate.title,ownerRole:gate.ownerRole,status:'submitted',documentRef,signerName,submitReason:input.reason.trim(),submittedBy:user.id,submittedAt:now,verifiedBy:null,verifiedAt:null};
    return [{c:'readinessSignoffs',id:gate.id,upsert:true,data:saved},auditWrite('ops.signoff.submitted',user.id,now,{gateId:gate.id,documentRef,signerName})];
   });
   return send(200,saved);
  }

  m=match(/^\/api\/ops\/signoffs\/([a-z0-9-]+)\/verify$/);
  if(m&&method==='POST'){
   if(!isAdmin(user))return deny();
   const gate=signoffGates.find(g=>g.id===m[1]);
   if(!gate)return send(404,{error:'Unknown signoff gate'});
   const input=await body(req);
   assertReason(input);
   let verifiedDoc=null;
   await store.commit([['readinessSignoffs',gate.id]],([existing])=>{
    if(!existing||existing.status!=='submitted')throw fail(409,'Signoff evidence must be submitted before verification');
    if(existing.submittedBy===user.id)throw fail(403,'A second superadmin must verify this signoff gate (maker-checker)');
    verifiedDoc={...existing,status:'signed',verifyReason:input.reason.trim(),verifiedBy:user.id,verifiedAt:now};
    return [{c:'readinessSignoffs',id:gate.id,data:verifiedDoc},auditWrite('ops.signoff.verified',user.id,now,{gateId:gate.id,documentRef:existing.documentRef})];
   });
   return send(200,verifiedDoc);
  }

  return false;
 };
}
