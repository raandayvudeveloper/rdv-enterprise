import {randomUUID} from 'node:crypto';
import {branches,assertReason,branchScope,grantRoles,hasRole,manilaDate} from './domain.mjs';
import {balanceDocId,assertWhole,reconciliation,versionAt,assertDate} from './catalog.mjs';
import {outboxWrite} from './outbox.mjs';

const stockTypes=['ingredient','packaging'];
const idPattern=/^[a-z0-9][a-z0-9-]{1,39}$/;
const policyTypes=['commissary-exclusive','approved-local','exception-only'];
const wasteCategories=['spoilage','prep-waste','damaged','expired'];
const etaOptions=['Today','Tomorrow','2–3 days'];
const billingModes=['internal-transfer','invoice'];
const signalTypes=['count-variance','negative-stock','unexplained-excess'];
const caseOutcomes=['count-error','late-posting','recipe-drift','waste-unrecorded','approved-exception','corrective-action'];
const noteKinds=['branch-explanation','recount-requested','central-finding'];
const investigativeLabel='Investigative signal — not proof of unauthorized purchase';

export function commissarySeed(){
 const allBranchIds=branches.map(b=>b.id);
 return {
  extraItems:[
   {id:'fresh-lettuce',name:'Fresh lettuce (sample)',unit:'g',type:'ingredient',status:'active'}
  ],
  suppliers:[
   {id:'rdv-commissary',name:'RDV Commissary (Central)',type:'central',branchIds:allBranchIds,status:'active'},
   {id:'local-produce-oz',name:'Ozamiz Fresh Produce Co. (sample)',type:'approved-local',branchIds:['ozamiz-main','city-court','airport'],status:'active'},
   {id:'local-produce-all',name:'Regional Fresh Farms (sample)',type:'approved-local',branchIds:allBranchIds,status:'active'}
  ],
  sourcingPolicies:[
   {id:'espresso-beans',itemId:'espresso-beans',policy:'commissary-exclusive',approvedSupplierIds:['rdv-commissary'],packQty:1000,supplyPriceCentavos:72000,maxLocalSpendCentavos:0},
   {id:'paper-cup-12oz',itemId:'paper-cup-12oz',policy:'commissary-exclusive',approvedSupplierIds:['rdv-commissary'],packQty:100,supplyPriceCentavos:50000,maxLocalSpendCentavos:0},
   {id:'lid',itemId:'lid',policy:'commissary-exclusive',approvedSupplierIds:['rdv-commissary'],packQty:100,supplyPriceCentavos:20000,maxLocalSpendCentavos:0},
   {id:'ice-cup',itemId:'ice-cup',policy:'commissary-exclusive',approvedSupplierIds:['rdv-commissary'],packQty:100,supplyPriceCentavos:30000,maxLocalSpendCentavos:0},
   {id:'fresh-lettuce',itemId:'fresh-lettuce',policy:'approved-local',approvedSupplierIds:['local-produce-oz','local-produce-all'],packQty:1000,supplyPriceCentavos:10000,maxLocalSpendCentavos:150000}
  ],
  replenishmentRules:[
   {id:'espresso-beans',itemId:'espresso-beans',minDays:2,targetDays:5,leadTimeDays:1,safetyStockQty:500,packSizeQty:1000,defaultDailyDemandQty:1000,releaseMode:'review'},
   {id:'paper-cup-12oz',itemId:'paper-cup-12oz',minDays:2,targetDays:5,leadTimeDays:1,safetyStockQty:50,packSizeQty:100,defaultDailyDemandQty:50,releaseMode:'review'},
   {id:'lid',itemId:'lid',minDays:2,targetDays:5,leadTimeDays:1,safetyStockQty:50,packSizeQty:100,defaultDailyDemandQty:50,releaseMode:'review'},
   {id:'ice-cup',itemId:'ice-cup',minDays:2,targetDays:5,leadTimeDays:1,safetyStockQty:50,packSizeQty:100,defaultDailyDemandQty:30,releaseMode:'review'}
  ],
  centralStock:[
   {id:'espresso-beans',itemId:'espresso-beans',balance:120000},
   {id:'paper-cup-12oz',itemId:'paper-cup-12oz',balance:20000},
   {id:'lid',itemId:'lid',balance:20000},
   {id:'ice-cup',itemId:'ice-cup',balance:10000}
  ]
 };
}

export function estimateLineCharge(qty,policy){
 return Math.floor((qty*policy.supplyPriceCentavos+Math.floor(policy.packQty/2))/policy.packQty);
}

export function computeReplenishment({branchId,itemId,balance,inboundQty,rule,salesConsumption7d}){
 const dailyDemandQty=salesConsumption7d>0?Math.ceil(salesConsumption7d/7):rule.defaultDailyDemandQty;
 const targetQty=dailyDemandQty*(rule.targetDays+rule.leadTimeDays)+rule.safetyStockQty;
 const rawNeed=Math.max(0,targetQty-balance-inboundQty);
 const suggestedQty=rawNeed>0?Math.ceil(rawNeed/rule.packSizeQty)*rule.packSizeQty:0;
 const daysLeft=dailyDemandQty>0?Math.round((balance*10)/dailyDemandQty)/10:null;
 const etaLabel=balance<=dailyDemandQty*rule.leadTimeDays?'Today':(balance<=dailyDemandQty*rule.minDays?'Tomorrow':'2–3 days');
 const safeguardPause=balance<0;
 const status=balance<0?'Negative / Review':(daysLeft!==null&&daysLeft<rule.minDays?'Critical':(suggestedQty>0?'Low stock':'Healthy'));
 return {branchId,itemId,balance,inboundQty,dailyDemandQty,targetQty,suggestedQty,daysLeft,etaLabel,safeguardPause,status};
}

export function commissaryRoutes({store,json,body,fail,denied}){
 const central=user=>grantRoles(user).some(r=>['superadmin','commissary'].includes(r));
 const branchMgr=user=>hasRole(user,'manager');
 const branchStaff=user=>grantRoles(user).some(r=>['manager','cashier'].includes(r));
 const canSeeBranchStock=(user,branchId)=>central(user)||(grantRoles(user).some(r=>['gm','manager','cashier'].includes(r))&&branchScope(user).includes(branchId));
 const auditDoc=(action,actor,details)=>({id:randomUUID(),action,actor,createdAt:new Date().toISOString(),details});
 const auditTuple=(action,actor,details)=>['audit',auditDoc(action,actor,details)];
 const auditWrite=(action,actor,details)=>{const d=auditDoc(action,actor,details);return {c:'audit',id:d.id,create:true,data:d};};
 const balanceWrite=(branchId,itemId,balance)=>{const id=balanceDocId(branchId,itemId);return {c:'stockBalances',id,upsert:true,data:{id,branchId,itemId,balance}};};

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Not authorized for this action'});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/commissary/policies'&&method==='GET'){
   if(!(central(user)||hasRole(user,'gm')||branchStaff(user)))return deny();
   const [suppliers,sourcingPolicies,replenishmentRules,centralStock]=await Promise.all([
    store.list('suppliers'),store.list('sourcingPolicies'),store.list('replenishmentRules'),store.list('centralStock')
   ]);
   if(central(user))return send(200,{suppliers,sourcingPolicies,replenishmentRules,centralStock});
   const scope=branchScope(user);
   return send(200,{
    suppliers:suppliers.filter(s=>s.branchIds.some(id=>scope.includes(id))),
    sourcingPolicies
   });
  }

  if(path==='/api/commissary/suppliers'&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);
   if(typeof input.id!=='string'||!idPattern.test(input.id))throw Error('Supplier id must be lowercase letters, digits and dashes');
   if(typeof input.name!=='string'||input.name.trim().length<2||input.name.length>80)throw Error('Supplier name must be 2–80 characters');
   if(!['central','approved-local'].includes(input.type))throw Error('Supplier type must be central or approved-local');
   if(!Array.isArray(input.branchIds)||!input.branchIds.length||new Set(input.branchIds).size!==input.branchIds.length||input.branchIds.some(id=>!branches.some(b=>b.id===id)))throw Error('Select valid unique branches');
   assertReason(input);
   const supplier={id:input.id,name:input.name.trim(),type:input.type,branchIds:[...input.branchIds],status:'active'};
   await store.append([['suppliers',supplier],auditTuple('supplier.created',user.id,{supplierId:supplier.id,type:supplier.type,reason:input.reason.trim()})]);
   return send(201,{id:supplier.id});
  }

  let m=match(/^\/api\/commissary\/sourcing-policies\/([a-z0-9-]+)$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const itemId=m[1],input=await body(req);
   const item=await store.get('items',itemId);
   if(!item||!stockTypes.includes(item.type))return send(404,{error:'Stock item not found'});
   if(!policyTypes.includes(input.policy))throw Error('Invalid sourcing policy');
   if(!Array.isArray(input.approvedSupplierIds)||!input.approvedSupplierIds.length||new Set(input.approvedSupplierIds).size!==input.approvedSupplierIds.length)throw Error('Select at least one unique supplier');
   const suppliers=await store.list('suppliers');
   for(const sid of input.approvedSupplierIds)if(!suppliers.some(s=>s.id===sid))throw Error(`Unknown supplier: ${sid}`);
   assertWhole(input.packQty,100000);
   if(!Number.isInteger(input.supplyPriceCentavos)||input.supplyPriceCentavos<0||input.supplyPriceCentavos>100000000)throw Error('Supply price must be integer centavos >= 0');
   if(!Number.isInteger(input.maxLocalSpendCentavos)||input.maxLocalSpendCentavos<0||input.maxLocalSpendCentavos>100000000)throw Error('Max local spend cap must be integer centavos >= 0');
   assertReason(input);
   const doc={id:itemId,itemId,policy:input.policy,approvedSupplierIds:[...input.approvedSupplierIds],packQty:input.packQty,supplyPriceCentavos:input.supplyPriceCentavos,maxLocalSpendCentavos:input.maxLocalSpendCentavos,updatedBy:user.id,updatedAt:now};
   await store.commit([['sourcingPolicies',itemId]],()=>[{c:'sourcingPolicies',id:itemId,upsert:true,data:doc},auditWrite('sourcing.policy.updated',user.id,{itemId,policy:doc.policy,reason:input.reason.trim()})]);
   return send(200,{ok:true});
  }

  m=match(/^\/api\/commissary\/replenishment-rules\/([a-z0-9-]+)$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const itemId=m[1],input=await body(req);
   const item=await store.get('items',itemId);
   if(!item||!stockTypes.includes(item.type))return send(404,{error:'Stock item not found'});
   assertWhole(input.minDays,30);
   assertWhole(input.targetDays,60);
   if(input.targetDays<input.minDays)throw Error('targetDays must be >= minDays');
   if(!Number.isInteger(input.leadTimeDays)||input.leadTimeDays<0||input.leadTimeDays>14)throw Error('leadTimeDays must be 0–14');
   if(!Number.isInteger(input.safetyStockQty)||input.safetyStockQty<0||input.safetyStockQty>1000000)throw Error('safetyStockQty must be 0–1000000');
   assertWhole(input.packSizeQty,100000);
   assertWhole(input.defaultDailyDemandQty,100000);
   assertReason(input);
   const doc={id:itemId,itemId,minDays:input.minDays,targetDays:input.targetDays,leadTimeDays:input.leadTimeDays,safetyStockQty:input.safetyStockQty,packSizeQty:input.packSizeQty,defaultDailyDemandQty:input.defaultDailyDemandQty,releaseMode:'review',updatedBy:user.id,updatedAt:now};
   await store.commit([['replenishmentRules',itemId]],()=>[{c:'replenishmentRules',id:itemId,upsert:true,data:doc},auditWrite('replenishment.rule.updated',user.id,{itemId,targetDays:doc.targetDays,reason:input.reason.trim()})]);
   return send(200,{ok:true});
  }

  if(path==='/api/waste'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!canSeeBranchStock(user,branchId))return deny();
    return send(200,(await store.list('wasteReports')).filter(w=>w.branchId===branchId).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)));
   }
   if(!central(user))return deny();
   return send(200,(await store.list('wasteReports')).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)));
  }

  if(path==='/api/waste'&&method==='POST'){
   if(!branchStaff(user))return deny();
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!branchScope(user).includes(input.branchId))return deny();
   assertWhole(input.qty,100000);
   if(!wasteCategories.includes(input.category))throw Error('Invalid waste category');
   assertReason(input);
   if(input.evidenceNote!==undefined&&(typeof input.evidenceNote!=='string'||input.evidenceNote.length>200))throw Error('Evidence note must be 200 characters or less');
   const item=await store.get('items',input.itemId);
   if(!item||!stockTypes.includes(item.type))throw Error('Waste reports apply to stock items');
   const report={id:randomUUID(),branchId:input.branchId,itemId:item.id,qty:input.qty,category:input.category,reason:input.reason.trim(),evidenceNote:typeof input.evidenceNote==='string'?input.evidenceNote.trim():'',status:'submitted',submittedBy:user.id,submittedAt:now};
   await store.append([['wasteReports',report],auditTuple('waste.submitted',user.id,{wasteId:report.id,branchId:report.branchId,itemId:report.itemId,qty:report.qty})]);
   return send(201,{id:report.id});
  }

  m=match(/^\/api\/waste\/([0-9a-f-]{36})\/approve$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const pre=await store.get('wasteReports',m[1]);
   if(!pre)return send(404,{error:'Waste report not found'});
   if(pre.status!=='submitted')return send(409,{error:'Waste report already decided'});
   let balanceAfter=0;
   await store.commit([['wasteReports',pre.id],['stockBalances',balanceDocId(pre.branchId,pre.itemId)]],([w,bal])=>{
    if(!w)throw fail(404,'Waste report not found');
    if(w.status!=='submitted')throw fail(409,'Waste report already decided');
    balanceAfter=(bal?bal.balance:0)-w.qty;
    return [
     {c:'wasteReports',id:w.id,data:{...w,status:'posted',decidedBy:user.id,decidedAt:now}},
     balanceWrite(w.branchId,w.itemId,balanceAfter),
     {c:'stockMovements',id:`waste:${w.id}`,create:true,data:{id:`waste:${w.id}`,branchId:w.branchId,itemId:w.itemId,qtyDelta:-w.qty,reason:'waste',sourceId:w.id,createdAt:now}},
     auditWrite('waste.posted',user.id,{wasteId:w.id,branchId:w.branchId,itemId:w.itemId,qty:w.qty,balanceAfter})
    ];
   });
   return send(200,{id:pre.id,status:'posted',balanceAfter});
  }

  m=match(/^\/api\/waste\/([0-9a-f-]{36})\/reject$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);assertReason(input);
   const pre=await store.get('wasteReports',m[1]);
   if(!pre)return send(404,{error:'Waste report not found'});
   await store.commit([['wasteReports',pre.id]],([w])=>{
    if(!w)throw fail(404,'Waste report not found');
    if(w.status!=='submitted')throw fail(409,'Waste report already decided');
    return [{c:'wasteReports',id:w.id,data:{...w,status:'rejected',decidedBy:user.id,decidedAt:now,decisionReason:input.reason.trim()}},auditWrite('waste.rejected',user.id,{wasteId:w.id,reason:input.reason.trim()})];
   });
   return send(200,{id:pre.id,status:'rejected'});
  }

  if(path==='/api/purchase-requests'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!(central(user)||hasRole(user,'finance')||(grantRoles(user).some(r=>['gm','manager'].includes(r))&&branchScope(user).includes(branchId))))return deny();
    return send(200,(await store.list('purchaseRequests')).filter(r=>r.branchId===branchId).sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)));
   }
   if(central(user)||hasRole(user,'finance'))return send(200,(await store.list('purchaseRequests')).sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)));
   if(grantRoles(user).some(r=>['gm','manager'].includes(r))){
    const scope=branchScope(user);
    return send(200,(await store.list('purchaseRequests')).filter(r=>scope.includes(r.branchId)).sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)));
   }
   return deny();
  }

  if(path==='/api/purchase-requests'&&method==='POST'){
   if(!branchMgr(user))return deny();
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!branchScope(user).includes(input.branchId))return deny();
   assertWhole(input.qty,100000);
   if(!Number.isInteger(input.estimatedCostCentavos)||input.estimatedCostCentavos<=0||input.estimatedCostCentavos>100000000)throw Error('Estimated cost must be whole centavos > 0');
   assertReason(input);
   const [item,supplier,policy]=await Promise.all([store.get('items',input.itemId),store.get('suppliers',input.supplierId),store.get('sourcingPolicies',input.itemId)]);
   if(!item||!stockTypes.includes(item.type))throw Error('Purchase requests apply to stock items');
   if(!supplier||supplier.status!=='active')throw Error('Unknown or inactive supplier');
   if(!policy)throw Error('No sourcing policy configured for this item');
   const just=typeof input.exceptionJustification==='string'?input.exceptionJustification.trim():'';
   let kind='approved-local',overCap=false;
   if(policy.policy==='commissary-exclusive'||policy.policy==='exception-only'){
    if(just.length<10){
     await store.append([auditTuple('purchase.policy.blocked',user.id,{branchId:input.branchId,itemId:input.itemId,supplierId:input.supplierId,policy:policy.policy})]);
     return send(403,{error:'Commissary-exclusive SKU requires formal exception justification (10+ characters) and central exception approval'});
    }
    kind='exclusive-exception';
   }else{
    if(!policy.approvedSupplierIds.includes(supplier.id)||!supplier.branchIds.includes(input.branchId)){
     await store.append([auditTuple('purchase.policy.blocked',user.id,{branchId:input.branchId,itemId:input.itemId,supplierId:input.supplierId,policy:policy.policy})]);
     return send(403,{error:'Supplier is not approved for local purchase of this SKU at this branch'});
    }
    overCap=input.estimatedCostCentavos>policy.maxLocalSpendCentavos;
    if(overCap&&just.length<10)throw Error('Estimated cost exceeds local spending cap; provide exception justification (10+ characters)');
    kind=overCap?'local-over-cap':'approved-local';
   }
   const pr={id:randomUUID(),branchId:input.branchId,itemId:item.id,supplierId:supplier.id,qty:input.qty,estimatedCostCentavos:input.estimatedCostCentavos,kind,overCap,reason:input.reason.trim(),exceptionJustification:just,status:'pending',requestedBy:user.id,requestedAt:now};
   await store.append([['purchaseRequests',pr],auditTuple('purchase.request.submitted',user.id,{requestId:pr.id,branchId:pr.branchId,itemId:pr.itemId,kind:pr.kind})]);
   return send(201,{id:pr.id,kind:pr.kind,status:pr.status});
  }

  m=match(/^\/api\/purchase-requests\/([0-9a-f-]{36})\/approve$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);
   if(input.approvedCostCapCentavos!==undefined&&(!Number.isInteger(input.approvedCostCapCentavos)||input.approvedCostCapCentavos<=0))throw Error('approvedCostCapCentavos must be whole centavos > 0');
   const pre=await store.get('purchaseRequests',m[1]);
   if(!pre)return send(404,{error:'Purchase request not found'});
   await store.commit([['purchaseRequests',pre.id]],([pr])=>{
    if(!pr)throw fail(404,'Purchase request not found');
    if(pr.status!=='pending')throw fail(409,'Purchase request already decided');
    const cap=input.approvedCostCapCentavos??pr.estimatedCostCentavos;
    return [{c:'purchaseRequests',id:pr.id,data:{...pr,status:'approved',approvedBy:user.id,approvedAt:now,approvedCostCapCentavos:cap,decisionNote:typeof input.decisionNote==='string'?input.decisionNote.trim():''}},auditWrite('purchase.request.approved',user.id,{requestId:pr.id,approvedCostCapCentavos:cap})];
   });
   return send(200,{id:pre.id,status:'approved'});
  }

  m=match(/^\/api\/purchase-requests\/([0-9a-f-]{36})\/reject$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);assertReason(input);
   const pre=await store.get('purchaseRequests',m[1]);
   if(!pre)return send(404,{error:'Purchase request not found'});
   await store.commit([['purchaseRequests',pre.id]],([pr])=>{
    if(!pr)throw fail(404,'Purchase request not found');
    if(pr.status!=='pending')throw fail(409,'Purchase request already decided');
    return [{c:'purchaseRequests',id:pr.id,data:{...pr,status:'rejected',rejectedBy:user.id,rejectedAt:now,decisionReason:input.reason.trim()}},auditWrite('purchase.request.rejected',user.id,{requestId:pr.id,reason:input.reason.trim()})];
   });
   return send(200,{id:pre.id,status:'rejected'});
  }

  m=match(/^\/api\/purchase-requests\/([0-9a-f-]{36})\/receive$/);
  if(m&&method==='POST'){
   if(!branchMgr(user))return deny();
   const input=await body(req);
   const pre=await store.get('purchaseRequests',m[1]);
   if(!pre)return send(404,{error:'Purchase request not found'});
   if(!branchScope(user).includes(pre.branchId))return deny();
   assertWhole(input.receivedQty,pre.qty);
   if(!Number.isInteger(input.actualCostCentavos)||input.actualCostCentavos<=0||input.actualCostCentavos>pre.approvedCostCapCentavos)throw Error('Actual cost must be > 0 and within approved cap');
   if(typeof input.receiptRef!=='string'||input.receiptRef.trim().length<3||input.receiptRef.length>80)throw Error('Receipt reference must be 3–80 characters');
   await store.commit([['purchaseRequests',pre.id]],([pr])=>{
    if(!pr)throw fail(404,'Purchase request not found');
    if(pr.status!=='approved')throw fail(409,'Purchase request must be approved before receiving');
    return [{c:'purchaseRequests',id:pr.id,data:{...pr,status:'receipt-submitted',receivedQty:input.receivedQty,actualCostCentavos:input.actualCostCentavos,receiptRef:input.receiptRef.trim(),receiptNote:typeof input.note==='string'?input.note.trim():'',receivedBy:user.id,receivedAt:now}},auditWrite('purchase.receipt.submitted',user.id,{requestId:pr.id,receivedQty:input.receivedQty,receiptRef:input.receiptRef.trim()})];
   });
   return send(200,{id:pre.id,status:'receipt-submitted'});
  }

  m=match(/^\/api\/purchase-requests\/([0-9a-f-]{36})\/verify-receipt$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const pre=await store.get('purchaseRequests',m[1]);
   if(!pre)return send(404,{error:'Purchase request not found'});
   if(pre.status!=='receipt-submitted')return send(409,{error:'Receipt has not been submitted or is already posted'});
   let balanceAfter=0,expenseLinkRef='';
   await store.commit([['purchaseRequests',pre.id],['stockBalances',balanceDocId(pre.branchId,pre.itemId)]],([pr,bal])=>{
    if(!pr)throw fail(404,'Purchase request not found');
    if(pr.status!=='receipt-submitted')throw fail(409,'Receipt already posted');
    balanceAfter=(bal?bal.balance:0)+pr.receivedQty;
    expenseLinkRef='EXP-LP-'+pr.id.slice(0,8).toUpperCase();
    return [
     {c:'purchaseRequests',id:pr.id,data:{...pr,status:'posted',verifiedBy:user.id,verifiedAt:now,expenseLinkRef}},
     balanceWrite(pr.branchId,pr.itemId,balanceAfter),
     {c:'stockMovements',id:`pr:${pr.id}`,create:true,data:{id:`pr:${pr.id}`,branchId:pr.branchId,itemId:pr.itemId,qtyDelta:pr.receivedQty,reason:'local-purchase',sourceId:pr.id,createdAt:now}},
     auditWrite('purchase.receipt.posted',user.id,{requestId:pr.id,branchId:pr.branchId,itemId:pr.itemId,receivedQty:pr.receivedQty,balanceAfter,expenseLinkRef})
    ];
   });
   return send(200,{id:pre.id,status:'posted',balanceAfter,expenseLinkRef});
  }

  if(path==='/api/commissary/replenishment-preview'&&method==='GET'){
   if(!central(user))return deny();
   const filterBranch=url.searchParams.get('branchId');
   if(filterBranch&&!branches.some(b=>b.id===filterBranch))throw Error('Unknown branch');
   const [items,balances,movements,rules,policies,orders,centralStock]=await Promise.all([
    store.list('items'),store.list('stockBalances'),store.list('stockMovements'),store.list('replenishmentRules'),store.list('sourcingPolicies'),store.list('supplyOrders'),store.list('centralStock')
   ]);
   const cutoff=Date.now()-7*86400000;
   const targetBranches=filterBranch?branches.filter(b=>b.id===filterBranch):branches;
   const rows=[];
   for(const b of targetBranches){
    for(const rule of rules){
     const item=items.find(i=>i.id===rule.itemId);
     if(!item)continue;
     const bal=balances.find(x=>x.id===balanceDocId(b.id,rule.itemId))?.balance??0;
     const sales7d=movements.filter(x=>x.branchId===b.id&&x.itemId===rule.itemId&&x.reason==='sale'&&Date.parse(x.createdAt)>=cutoff).reduce((t,x)=>t-x.qtyDelta,0);
     const inbound=orders.filter(o=>o.branchId===b.id&&o.status==='released').flatMap(o=>o.lines).filter(l=>l.itemId===rule.itemId).reduce((t,l)=>t+l.qty,0);
     const policy=policies.find(p=>p.itemId===rule.itemId);
     const cBal=centralStock.find(c=>c.itemId===rule.itemId)?.balance??0;
     const calc=computeReplenishment({branchId:b.id,itemId:rule.itemId,balance:bal,inboundQty:inbound,rule,salesConsumption7d:sales7d});
     rows.push({...calc,branchName:b.name,itemName:item.name,unit:item.unit,centralBalance:cBal,estimatedChargeCentavos:policy?estimateLineCharge(calc.suggestedQty,policy):0});
    }
   }
   const rank={ 'Negative / Review':0, Critical:1, 'Low stock':2, Healthy:3 };
   rows.sort((a,b)=>(rank[a.status]??9)-(rank[b.status]??9)||a.branchName.localeCompare(b.branchName));
   return send(200,rows);
  }

  if(path==='/api/supply-orders'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!(central(user)||hasRole(user,'logistics')||hasRole(user,'finance')||(grantRoles(user).some(r=>['gm','manager'].includes(r))&&branchScope(user).includes(branchId))))return deny();
    return send(200,(await store.list('supplyOrders')).filter(o=>o.branchId===branchId).sort((a,b)=>b.releasedAt.localeCompare(a.releasedAt)));
   }
   if(central(user)||hasRole(user,'logistics')||hasRole(user,'finance'))return send(200,(await store.list('supplyOrders')).sort((a,b)=>b.releasedAt.localeCompare(a.releasedAt)));
   if(grantRoles(user).some(r=>['gm','manager'].includes(r))){
    const scope=branchScope(user);
    return send(200,(await store.list('supplyOrders')).filter(o=>scope.includes(o.branchId)).sort((a,b)=>b.releasedAt.localeCompare(a.releasedAt)));
   }
   return deny();
  }

  if(path==='/api/supply-orders'&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!etaOptions.includes(input.etaLabel))throw Error('etaLabel must be Today, Tomorrow or 2–3 days');
   if(!billingModes.includes(input.billingMode))throw Error('billingMode must be internal-transfer or invoice');
   assertReason(input);
   if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>20)throw Error('Provide 1–20 supply order lines');
   const seen=new Set();
   for(const l of input.lines){if(!l||typeof l.itemId!=='string'||seen.has(l.itemId))throw Error('Supply order lines must use unique items');seen.add(l.itemId);assertWhole(l.qty,100000);}
   const [items,policies]=await Promise.all([store.list('items'),store.list('sourcingPolicies')]);
   const pricedLines=input.lines.map(l=>{
    const item=items.find(i=>i.id===l.itemId),policy=policies.find(p=>p.itemId===l.itemId);
    if(!item||!stockTypes.includes(item.type))throw Error(`Unknown stock item: ${l.itemId}`);
    if(!policy)throw Error(`No sourcing policy for ${l.itemId}`);
    const chargeCentavos=estimateLineCharge(l.qty,policy);
    return {itemId:item.id,itemName:item.name,unit:item.unit,qty:l.qty,chargeCentavos};
   });
   const totalCentavos=pricedLines.reduce((t,l)=>t+l.chargeCentavos,0);
   const id=randomUUID(),notifId=randomUUID(),orderNumber='SO-'+id.slice(0,8).toUpperCase();
   let orderDoc=null;
   await store.commit(pricedLines.map(l=>['centralStock',l.itemId]),stocks=>{
    const writes=[];
    pricedLines.forEach((l,i)=>{
     const cur=stocks[i]?stocks[i].balance:0;
     if(cur<l.qty)throw fail(409,`Insufficient central commissary stock for ${l.itemName}`);
     writes.push({c:'centralStock',id:l.itemId,upsert:true,data:{id:l.itemId,itemId:l.itemId,balance:cur-l.qty}});
    });
    orderDoc={id,orderNumber,branchId:input.branchId,etaLabel:input.etaLabel,billingMode:input.billingMode,lines:pricedLines,totalCentavos,status:'released',reason:input.reason.trim(),releasedBy:user.id,releasedAt:now};
    writes.push({c:'supplyOrders',id,create:true,data:orderDoc});
    writes.push({c:'notifications',id:notifId,create:true,data:{id:notifId,branchId:input.branchId,type:'supply.order.released',orderId:id,orderNumber,etaLabel:input.etaLabel,billingMode:input.billingMode,totalCentavos,createdAt:now}});
    writes.push(outboxWrite({eventType:'replenishment.released',aggregateId:id,scope:{branchId:input.branchId},payload:{orderNumber,totalCentavos,billingMode:input.billingMode},createdAt:now}));
    writes.push(auditWrite('supply.order.released',user.id,{orderId:id,orderNumber,branchId:input.branchId,totalCentavos,etaLabel:input.etaLabel}));
    return writes;
   });
   return send(201,orderDoc);
  }

  if(path==='/api/compliance/dashboard'&&method==='GET'){
   if(!central(user))return deny();
   const [items,balances,movements,counts,cases]=await Promise.all([
    store.list('items'),store.list('stockBalances'),store.list('stockMovements'),store.list('counts'),store.list('complianceCases')
   ]);
   const stockItems=items.filter(i=>stockTypes.includes(i.type));
   const signals=[];
   for(const b of branches){
    for(const item of stockItems){
     const bal=balances.find(x=>x.id===balanceDocId(b.id,item.id))||null;
     const rec=reconciliation(movements,counts,bal,b.id,item.id);
     if(rec.balance<0||rec.gapFlag){
      signals.push({
       branchId:b.id,branchName:b.name,itemId:item.id,itemName:item.name,unit:item.unit,
       balance:rec.balance,
       expectedQty:rec.latestCount?rec.latestCount.theoreticalQty:0,
       observedQty:rec.latestCount?rec.latestCount.countedQty:rec.balance,
       varianceQty:rec.latestCount?rec.latestCount.varianceQty:rec.balance,
       signalType:rec.balance<0?'negative-stock':'count-variance',
       label:investigativeLabel
      });
     }
    }
   }
   return send(200,{
    signals,
    openCasesCount:cases.filter(c=>c.status==='open').length,
    highPriorityCount:signals.filter(s=>s.balance<0||Math.abs(s.varianceQty)>=1000).length
   });
  }

  if(path==='/api/compliance/cases'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!(central(user)||(grantRoles(user).some(r=>['gm','manager'].includes(r))&&branchScope(user).includes(branchId))))return deny();
    return send(200,(await store.list('complianceCases')).filter(c=>c.branchId===branchId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   }
   if(central(user))return send(200,(await store.list('complianceCases')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   if(grantRoles(user).some(r=>['gm','manager'].includes(r))){
    const scope=branchScope(user);
    return send(200,(await store.list('complianceCases')).filter(c=>scope.includes(c.branchId)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   }
   return deny();
  }

  if(path==='/api/compliance/cases'&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!signalTypes.includes(input.signalType))throw Error('Invalid signalType');
   if(!Number.isInteger(input.expectedQty)||!Number.isInteger(input.observedQty))throw Error('expectedQty and observedQty must be integers');
   if(typeof input.summary!=='string'||input.summary.trim().length<5||input.summary.length>500)throw Error('Provide a summary (5–500 characters)');
   const item=await store.get('items',input.itemId);
   if(!item||!stockTypes.includes(item.type))throw Error('Compliance cases apply to stock items');
   const id=randomUUID(),caseDoc={
    id,caseNumber:'VAR-'+id.slice(0,6).toUpperCase(),
    branchId:input.branchId,itemId:item.id,signalType:input.signalType,
    expectedQty:input.expectedQty,observedQty:input.observedQty,gapQty:input.observedQty-input.expectedQty,
    summary:input.summary.trim(),label:investigativeLabel,
    status:'open',notes:[],openedBy:user.id,createdAt:now
   };
   await store.append([['complianceCases',caseDoc],auditTuple('compliance.case.opened',user.id,{caseId:id,caseNumber:caseDoc.caseNumber,branchId:caseDoc.branchId,itemId:caseDoc.itemId,gapQty:caseDoc.gapQty})]);
   return send(201,caseDoc);
  }

  m=match(/^\/api\/compliance\/cases\/([0-9a-f-]{36})\/note$/);
  if(m&&method==='POST'){
   const pre=await store.get('complianceCases',m[1]);
   if(!pre)return send(404,{error:'Compliance case not found'});
   const isCentral=central(user),isBranchOrGm=grantRoles(user).some(r=>['gm','manager'].includes(r))&&branchScope(user).includes(pre.branchId);
   if(!isCentral&&!isBranchOrGm)return deny();
   const input=await body(req);
   if(!noteKinds.includes(input.kind))throw Error('Invalid note kind');
   if(!isCentral&&input.kind!=='branch-explanation')return deny();
   if(typeof input.text!=='string'||input.text.trim().length<5||input.text.length>500)throw Error('Note must be 5–500 characters');
   await store.commit([['complianceCases',pre.id]],([c])=>{
    if(!c)throw fail(404,'Compliance case not found');
    if(c.status!=='open')throw fail(409,'Case is already resolved');
    const note={id:randomUUID(),kind:input.kind,text:input.text.trim(),author:user.id,createdAt:now};
    return [{c:'complianceCases',id:c.id,data:{...c,notes:[...(c.notes||[]),note]}},auditWrite('compliance.case.noted',user.id,{caseId:c.id,kind:note.kind})];
   });
   return send(200,{ok:true});
  }

  m=match(/^\/api\/compliance\/cases\/([0-9a-f-]{36})\/resolve$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);
   if(!caseOutcomes.includes(input.outcome))throw Error('Invalid case outcome');
   if(typeof input.resolution!=='string'||input.resolution.trim().length<5||input.resolution.length>500)throw Error('Resolution must be 5–500 characters');
   const pre=await store.get('complianceCases',m[1]);
   if(!pre)return send(404,{error:'Compliance case not found'});
   await store.commit([['complianceCases',pre.id]],([c])=>{
    if(!c)throw fail(404,'Compliance case not found');
    if(c.status!=='open')throw fail(409,'Case is already resolved');
    return [{c:'complianceCases',id:c.id,data:{...c,status:'resolved',outcome:input.outcome,resolution:input.resolution.trim(),resolvedBy:user.id,resolvedAt:now}},auditWrite('compliance.case.resolved',user.id,{caseId:c.id,outcome:input.outcome})];
   });
   return send(200,{id:pre.id,status:'resolved'});
  }

  if(path==='/api/commissary/batches'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!(central(user)||(grantRoles(user).some(r=>['gm','manager'].includes(r))&&branchScope(user).includes(branchId))))return deny();
    return send(200,(await store.list('productionBatches')).filter(b=>b.branchId===branchId).sort((a,b)=>b.producedAt.localeCompare(a.producedAt)));
   }
   if(central(user))return send(200,(await store.list('productionBatches')).sort((a,b)=>b.producedAt.localeCompare(a.producedAt)));
   if(grantRoles(user).some(r=>['gm','manager'].includes(r))){
    const scope=branchScope(user);
    return send(200,(await store.list('productionBatches')).filter(b=>scope.includes(b.branchId)).sort((a,b)=>b.producedAt.localeCompare(a.producedAt)));
   }
   return deny();
  }

  if(path==='/api/commissary/batches'&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);
   if(typeof input.batchId!=='string'||!/^[A-Za-z0-9_-]{4,64}$/.test(input.batchId))throw Error('batchId must be 4–64 letters, digits, underscores, or dashes');
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   assertWhole(input.qtyProduced,100000);
   assertReason(input);
   let expiryDate='';
   if(input.expiryDate!==undefined&&input.expiryDate!==null&&input.expiryDate!==''){
    assertDate(input.expiryDate);
    expiryDate=input.expiryDate;
   }
   const [items,boms]=await Promise.all([store.list('items'),store.list('boms')]);
   const finishedItem=items.find(i=>i.id===input.finishedItemId);
   if(!finishedItem||finishedItem.type!=='finished'||finishedItem.productionMode!=='preproduced'){
    throw Error('Finished item must exist and use productionMode: preproduced');
   }
   const bom=versionAt(boms,finishedItem.id,manilaDate());
   if(!bom)throw Error('Published recipe required before preproduction batch');
   const refs=[
    ['productionBatches',input.batchId],
    ...bom.components.map(c=>['stockBalances',balanceDocId(input.branchId,c.itemId)]),
    ['stockBalances',balanceDocId(input.branchId,finishedItem.id)]
   ];
   let resultDoc=null,idempotent=false;
   await store.commit(refs,docs=>{
    const existing=docs[0];
    if(existing){idempotent=true;resultDoc=existing;return [];}
    const writes=[];
    const consumedComponents=[];
    bom.components.forEach((c,idx)=>{
     const qtyUsed=c.qty*input.qtyProduced;
     const curBal=docs[idx+1]?docs[idx+1].balance:0;
     const after=curBal-qtyUsed;
     consumedComponents.push({itemId:c.itemId,qty:qtyUsed});
     writes.push(balanceWrite(input.branchId,c.itemId,after));
     writes.push({c:'stockMovements',id:`prod:${input.batchId}:in:${idx}`,create:true,data:{id:`prod:${input.batchId}:in:${idx}`,branchId:input.branchId,itemId:c.itemId,qtyDelta:-qtyUsed,type:'production-consume',reason:'production-consume',sourceId:input.batchId,createdAt:now}});
    });
    const finBalDoc=docs[docs.length-1];
    const finAfter=(finBalDoc?finBalDoc.balance:0)+input.qtyProduced;
    writes.push(balanceWrite(input.branchId,finishedItem.id,finAfter));
    writes.push({c:'stockMovements',id:`prod:${input.batchId}:out`,create:true,data:{id:`prod:${input.batchId}:out`,branchId:input.branchId,itemId:finishedItem.id,qtyDelta:input.qtyProduced,type:'production-output',reason:'production-output',sourceId:input.batchId,createdAt:now}});
    resultDoc={
     id:input.batchId,batchId:input.batchId,branchId:input.branchId,finishedItemId:finishedItem.id,finishedItemName:finishedItem.name,
     bomId:bom.id,qtyProduced:input.qtyProduced,...(expiryDate?{expiryDate}:{}),consumedComponents,
     reason:input.reason.trim(),status:'completed',producedBy:user.id,producedAt:now
    };
    writes.unshift({c:'productionBatches',id:resultDoc.id,create:true,data:resultDoc});
    writes.push(auditWrite('commissary.batch.produced',user.id,{batchId:resultDoc.id,branchId:resultDoc.branchId,finishedItemId:finishedItem.id,qtyProduced:input.qtyProduced}));
    return writes;
   });
   return send(idempotent?200:201,resultDoc);
  }

  return false;
 };
}
