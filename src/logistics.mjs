import {randomUUID} from 'node:crypto';
import {branches,assertReason,branchScope,grantRoles,hasRole} from './domain.mjs';
import {balanceDocId} from './catalog.mjs';
import {outboxWrite} from './outbox.mjs';

const idPattern=/^[a-z0-9][a-z0-9-]{1,39}$/;
const podIdPattern=/^[A-Za-z0-9_-]{8,64}$/;
const validTransitions={assigned:'loaded',loaded:'in-transit','in-transit':'arrived'};
const resolutionTypes=['return-to-central','in-transit-damage-writeoff','redelivery-scheduled','credit-issued'];

export function logisticsSeed(){
 return {
  vehicles:[
   {id:'trk-01',code:'TRK-01',type:'Chilled van',capacityKg:500,defaultDriver:'Driver 01',status:'available',currentDispatchId:null},
   {id:'trk-02',code:'TRK-02',type:'Box truck',capacityKg:1000,defaultDriver:'Driver 02',status:'available',currentDispatchId:null},
   {id:'trk-03',code:'TRK-03',type:'Chilled van',capacityKg:500,defaultDriver:'Driver 03',status:'available',currentDispatchId:null},
   {id:'trk-04',code:'TRK-04',type:'Box truck',capacityKg:1000,defaultDriver:'Driver 04',status:'available',currentDispatchId:null},
   {id:'trk-05',code:'TRK-05',type:'Chilled van',capacityKg:500,defaultDriver:'Driver 05',status:'maintenance',currentDispatchId:null}
  ],
  routeRates:[
   ['ozamiz-main',45000,60000],
   ['city-court',48000,65000],
   ['tangub-hall',35000,50000],
   ['panguil-bay',40000,55000],
   ['maranding',52000,70000],
   ['pagadian',180000,240000],
   ['danao',350000,450000],
   ['iligan',95000,130000],
   ['sm-cdo',220000,290000],
   ['airport',45000,60000]
  ].map(([branchId,estCostCentavos,serviceRateCentavos])=>({id:branchId,branchId,estCostCentavos,serviceRateCentavos,status:'active'}))
 };
}

export function prorateCentavos(chargeCentavos,receivedQty,sentQty){
 if(receivedQty<=0||sentQty<=0)return 0;
 if(receivedQty===sentQty)return chargeCentavos;
 return Math.floor((chargeCentavos*receivedQty+Math.floor(sentQty/2))/sentQty);
}

export function logisticsRoutes({store,json,body,fail,denied}){
 const isLog=user=>grantRoles(user).some(r=>['superadmin','logistics'].includes(r));
 const isCentral=user=>grantRoles(user).some(r=>['superadmin','commissary'].includes(r));
 const isFinance=user=>hasRole(user,'finance');
 const canReadBranchLogistics=(user,branchId)=>isLog(user)||isCentral(user)||isFinance(user)||(grantRoles(user).some(r=>['gm','manager'].includes(r))&&branchScope(user).includes(branchId));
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

  if(path==='/api/logistics/vehicles'&&method==='GET'){
   if(!(isLog(user)||isCentral(user)))return deny();
   return send(200,(await store.list('vehicles')).sort((a,b)=>a.code.localeCompare(b.code)));
  }

  if(path==='/api/logistics/vehicles'&&method==='POST'){
   if(!isLog(user))return deny();
   const input=await body(req);
   if(typeof input.id!=='string'||!idPattern.test(input.id))throw Error('Vehicle id must be lowercase letters, digits and dashes');
   if(typeof input.code!=='string'||input.code.trim().length<2||input.code.length>20)throw Error('Vehicle code must be 2–20 characters');
   if(typeof input.type!=='string'||input.type.trim().length<2||input.type.length>40)throw Error('Vehicle type must be 2–40 characters');
   if(!Number.isInteger(input.capacityKg)||input.capacityKg<100||input.capacityKg>20000)throw Error('Capacity must be integer kg from 100 to 20000');
   if(typeof input.defaultDriver!=='string'||input.defaultDriver.trim().length<2||input.defaultDriver.length>60)throw Error('Driver name must be 2–60 characters');
   assertReason(input);
   const vehicle={id:input.id,code:input.code.trim(),type:input.type.trim(),capacityKg:input.capacityKg,defaultDriver:input.defaultDriver.trim(),status:'available',currentDispatchId:null};
   await store.append([['vehicles',vehicle],auditTuple('vehicle.created',user.id,{vehicleId:vehicle.id,code:vehicle.code,reason:input.reason.trim()})]);
   return send(201,{id:vehicle.id});
  }

  let m=match(/^\/api\/logistics\/vehicles\/([a-z0-9-]+)\/status$/);
  if(m&&method==='POST'){
   if(!isLog(user))return deny();
   const input=await body(req);
   if(!['available','maintenance'].includes(input.status))throw Error('Vehicle status must be available or maintenance');
   assertReason(input);
   const pre=await store.get('vehicles',m[1]);
   if(!pre)return send(404,{error:'Vehicle not found'});
   await store.commit([['vehicles',pre.id]],([v])=>{
    if(!v)throw fail(404,'Vehicle not found');
    if(v.status==='on-delivery')throw fail(409,'Cannot change status while vehicle is on delivery');
    return [{c:'vehicles',id:v.id,data:{...v,status:input.status}},auditWrite('vehicle.status.changed',user.id,{vehicleId:v.id,before:v.status,after:input.status,reason:input.reason.trim()})];
   });
   return send(200,{ok:true});
  }

  if(path==='/api/logistics/route-rates'&&method==='GET'){
   if(!(isLog(user)||isCentral(user)||isFinance(user)))return deny();
   return send(200,await store.list('routeRates'));
  }

  m=match(/^\/api\/logistics\/route-rates\/([a-z0-9-]+)$/);
  if(m&&method==='POST'){
   if(!isLog(user))return deny();
   const branchId=m[1];
   if(!branches.some(b=>b.id===branchId))return send(404,{error:'Branch not found'});
   const input=await body(req);
   if(!Number.isInteger(input.estCostCentavos)||input.estCostCentavos<0||input.estCostCentavos>100000000)throw Error('estCostCentavos must be integer centavos >= 0');
   if(!Number.isInteger(input.serviceRateCentavos)||input.serviceRateCentavos<0||input.serviceRateCentavos>100000000)throw Error('serviceRateCentavos must be integer centavos >= 0');
   assertReason(input);
   const doc={id:branchId,branchId,estCostCentavos:input.estCostCentavos,serviceRateCentavos:input.serviceRateCentavos,status:'active',updatedBy:user.id,updatedAt:now};
   await store.commit([['routeRates',branchId]],()=>[{c:'routeRates',id:branchId,upsert:true,data:doc},auditWrite('route.rate.updated',user.id,{branchId,serviceRateCentavos:doc.serviceRateCentavos,reason:input.reason.trim()})]);
   return send(200,{ok:true});
  }

  if(path==='/api/dispatches'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),status=url.searchParams.get('status');
   const filterStatus=d=>!status||status==='all'||d.status===status;
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!canReadBranchLogistics(user,branchId))return deny();
    return send(200,(await store.list('dispatches')).filter(d=>d.branchId===branchId&&filterStatus(d)).sort((a,b)=>b.assignedAt.localeCompare(a.assignedAt)));
   }
   if(isLog(user)||isCentral(user)||isFinance(user)){
    return send(200,(await store.list('dispatches')).filter(filterStatus).sort((a,b)=>b.assignedAt.localeCompare(a.assignedAt)));
   }
   if(grantRoles(user).some(r=>['gm','manager'].includes(r))){
    const scope=branchScope(user);
    return send(200,(await store.list('dispatches')).filter(d=>scope.includes(d.branchId)&&filterStatus(d)).sort((a,b)=>b.assignedAt.localeCompare(a.assignedAt)));
   }
   return deny();
  }

  if(path==='/api/dispatches'&&method==='POST'){
   if(!isLog(user))return deny();
   const input=await body(req);
   if(typeof input.supplyOrderId!=='string'||!input.supplyOrderId.trim())throw Error('supplyOrderId is required');
   if(typeof input.vehicleId!=='string'||!idPattern.test(input.vehicleId))throw Error('Valid vehicleId is required');
   if(typeof input.driverName!=='string'||input.driverName.trim().length<2||input.driverName.length>60)throw Error('driverName must be 2–60 characters');
   if(input.helperName!==undefined&&(typeof input.helperName!=='string'||input.helperName.length>60))throw Error('helperName must be 60 characters or less');
   if(typeof input.etaWindow!=='string'||input.etaWindow.trim().length<2||input.etaWindow.length>40)throw Error('etaWindow must be 2–40 characters');
   assertReason(input);
   const preSo=await store.get('supplyOrders',input.supplyOrderId);
   if(!preSo)return send(404,{error:'Supply order not found'});
   const id=randomUUID(),notifId=randomUUID(),dispatchNumber='DSP-'+id.slice(0,8).toUpperCase();
   let dispatchDoc=null;
   await store.commit([['supplyOrders',preSo.id],['vehicles',input.vehicleId],['routeRates',preSo.branchId]],([so,veh,rate])=>{
    if(!so)throw fail(404,'Supply order not found');
    if(so.status!=='released')throw fail(409,'Supply order is already dispatched or completed');
    if(!veh)throw fail(404,'Vehicle not found');
    if(veh.status!=='available')throw fail(409,`Vehicle ${veh.code} is not available (${veh.status})`);
    dispatchDoc={
     id,dispatchNumber,supplyOrderId:so.id,orderNumber:so.orderNumber,branchId:so.branchId,billingMode:so.billingMode,
     vehicleId:veh.id,vehicleCode:veh.code,driverName:input.driverName.trim(),helperName:typeof input.helperName==='string'?input.helperName.trim():'',
     etaWindow:input.etaWindow.trim(),deliveryFeeCentavos:rate?rate.serviceRateCentavos:0,
     status:'assigned',
     manifest:so.lines.map(l=>({...l,loadedQty:null,receivedQty:null,varianceQty:null})),
     latestGps:null,pod:null,assignedBy:user.id,assignedAt:now,reason:input.reason.trim(),
     timeline:[{status:'assigned',at:now,by:user.id}]
    };
    return [
     {c:'dispatches',id,create:true,data:dispatchDoc},
     {c:'supplyOrders',id:so.id,data:{...so,status:'dispatched',dispatchId:id,dispatchNumber}},
     {c:'vehicles',id:veh.id,data:{...veh,status:'on-delivery',currentDispatchId:id}},
     {c:'notifications',id:notifId,create:true,data:{id:notifId,branchId:so.branchId,type:'dispatch.assigned',dispatchId:id,dispatchNumber,etaWindow:dispatchDoc.etaWindow,createdAt:now}},
     outboxWrite({eventType:'dispatch.assigned',aggregateId:id,scope:{branchId:so.branchId},payload:{dispatchNumber,supplyOrderId:so.id,vehicleId:veh.id},createdAt:now}),
     auditWrite('dispatch.assigned',user.id,{dispatchId:id,dispatchNumber,supplyOrderId:so.id,vehicleId:veh.id,branchId:so.branchId})
    ];
   });
   return send(201,dispatchDoc);
  }

  m=match(/^\/api\/dispatches\/([0-9a-f-]{36})\/status$/);
  if(m&&method==='POST'){
   if(!isLog(user))return deny();
   const input=await body(req);
   if(!['loaded','in-transit','arrived'].includes(input.status))throw Error('Status must be loaded, in-transit or arrived');
   if(input.note!==undefined&&(typeof input.note!=='string'||input.note.length>200))throw Error('Note must be 200 characters or less');
   const pre=await store.get('dispatches',m[1]);
   if(!pre)return send(404,{error:'Dispatch not found'});
   await store.commit([['dispatches',pre.id]],([d])=>{
    if(!d)throw fail(404,'Dispatch not found');
    if(validTransitions[d.status]!==input.status)throw fail(409,`Cannot transition dispatch from ${d.status} to ${input.status}`);
    const manifest=input.status==='loaded'?d.manifest.map(l=>({...l,loadedQty:l.qty})):d.manifest;
    const timeline=[...(d.timeline||[]),{status:input.status,at:now,by:user.id,...(input.note?{note:input.note.trim()}:{})}];
    const writes=[
     {c:'dispatches',id:d.id,data:{...d,status:input.status,manifest,timeline}},
     auditWrite('dispatch.status.changed',user.id,{dispatchId:d.id,from:d.status,to:input.status})
    ];
    if(input.status==='in-transit'||input.status==='arrived'){
     const notifId=randomUUID();
     writes.push({c:'notifications',id:notifId,create:true,data:{id:notifId,branchId:d.branchId,type:`dispatch.${input.status}`,dispatchId:d.id,dispatchNumber:d.dispatchNumber,createdAt:now}});
    }
    return writes;
   });
   return send(200,{id:pre.id,status:input.status});
  }

  m=match(/^\/api\/dispatches\/([0-9a-f-]{36})\/gps$/);
  if(m&&method==='GET'){
   const pre=await store.get('dispatches',m[1]);
   if(!pre)return send(404,{error:'Dispatch not found'});
   if(!(isLog(user)||(grantRoles(user).some(r=>['gm','manager'].includes(r))&&branchScope(user).includes(pre.branchId))))return deny();
   return send(200,(await store.list('gpsSamples')).filter(s=>s.dispatchId===pre.id).sort((a,b)=>b.recordedAt.localeCompare(a.recordedAt)));
  }

  if(m&&method==='POST'){
   if(!isLog(user))return deny();
   const input=await body(req);
   if(typeof input.lat!=='number'||!Number.isFinite(input.lat)||input.lat<-90||input.lat>90)throw Error('lat must be -90 to 90');
   if(typeof input.lng!=='number'||!Number.isFinite(input.lng)||input.lng<-180||input.lng>180)throw Error('lng must be -180 to 180');
   if(!Number.isInteger(input.speedKmh)||input.speedKmh<0||input.speedKmh>180)throw Error('speedKmh must be integer 0–180');
   if(typeof input.checkpointLabel!=='string'||input.checkpointLabel.trim().length<2||input.checkpointLabel.length>80)throw Error('checkpointLabel must be 2–80 characters');
   if(input.updatedEta!==undefined&&(typeof input.updatedEta!=='string'||input.updatedEta.length>40))throw Error('updatedEta must be 40 characters or less');
   const pre=await store.get('dispatches',m[1]);
   if(!pre)return send(404,{error:'Dispatch not found'});
   const sampleId=randomUUID();
   await store.commit([['dispatches',pre.id]],([d])=>{
    if(!d)throw fail(404,'Dispatch not found');
    if(!['loaded','in-transit','arrived'].includes(d.status))throw fail(409,'GPS updates apply only while loaded, in-transit or arrived');
    const sample={id:sampleId,dispatchId:d.id,branchId:d.branchId,vehicleId:d.vehicleId,lat:input.lat,lng:input.lng,speedKmh:input.speedKmh,checkpointLabel:input.checkpointLabel.trim(),recordedAt:now,recordedBy:user.id,retentionDays:30};
    return [
     {c:'gpsSamples',id:sampleId,create:true,data:sample},
     {c:'dispatches',id:d.id,data:{...d,latestGps:{lat:sample.lat,lng:sample.lng,speedKmh:sample.speedKmh,checkpointLabel:sample.checkpointLabel,recordedAt:now},...(input.updatedEta?{etaWindow:input.updatedEta.trim()}:{})}},
     auditWrite('dispatch.gps.recorded',user.id,{dispatchId:d.id,sampleId,checkpointLabel:sample.checkpointLabel})
    ];
   });
   return send(201,{id:sampleId});
  }

  m=match(/^\/api\/dispatches\/([0-9a-f-]{36})\/pod$/);
  if(m&&method==='POST'){
   if(!isLog(user))return deny();
   const input=await body(req);
   const podId=input.podId===undefined?randomUUID():input.podId;
   if(typeof podId!=='string'||!podIdPattern.test(podId))throw Error('podId must be 8–64 letters, digits, dash or underscore');
   if(typeof input.receiverName!=='string'||input.receiverName.trim().length<2||input.receiverName.length>80)throw Error('receiverName must be 2–80 characters');
   if(typeof input.evidenceNote!=='string'||input.evidenceNote.trim().length<5||input.evidenceNote.length>300)throw Error('evidenceNote must be 5–300 characters');
   const pre=await store.get('dispatches',m[1]);
   if(!pre)return send(404,{error:'Dispatch not found'});
   if(!Array.isArray(input.lines)||input.lines.length!==pre.manifest.length)throw Error('POD lines must match every manifest item');
   const seen=new Set();
   const podLines=pre.manifest.map(item=>{
    const l=input.lines.find(x=>x&&x.itemId===item.itemId);
    if(!l||seen.has(item.itemId))throw Error(`Missing POD line for ${item.itemId}`);
    seen.add(item.itemId);
    if(!Number.isInteger(l.deliveredQty)||l.deliveredQty<0||l.deliveredQty>item.qty)throw Error(`deliveredQty for ${item.itemId} must be integer 0–${item.qty}`);
    return {itemId:item.itemId,deliveredQty:l.deliveredQty};
   });
   await store.commit([['dispatches',pre.id]],([d])=>{
    if(!d)throw fail(404,'Dispatch not found');
    if(d.pod||['pod-submitted','confirmed','confirmed-with-exception'].includes(d.status))throw fail(409,'POD already submitted for this dispatch');
    if(d.status!=='arrived')throw fail(409,'Dispatch must arrive before submitting POD');
    const pod={podId,receiverName:input.receiverName.trim(),evidenceNote:input.evidenceNote.trim(),lines:podLines,submittedBy:user.id,submittedAt:now};
    const notifId=randomUUID();
    return [
     {c:'dispatches',id:d.id,data:{...d,status:'pod-submitted',pod,timeline:[...(d.timeline||[]),{status:'pod-submitted',at:now,by:user.id}]}},
     {c:'notifications',id:notifId,create:true,data:{id:notifId,branchId:d.branchId,type:'dispatch.pod.submitted',dispatchId:d.id,dispatchNumber:d.dispatchNumber,createdAt:now}},
     auditWrite('dispatch.pod.submitted',user.id,{dispatchId:d.id,podId,receiverName:pod.receiverName})
    ];
   });
   return send(200,{id:pre.id,status:'pod-submitted',podId});
  }

  m=match(/^\/api\/dispatches\/([0-9a-f-]{36})\/confirm-receipt$/);
  if(m&&method==='POST'){
   const pre=await store.get('dispatches',m[1]);
   if(!pre)return send(404,{error:'Dispatch not found'});
   if(!(hasRole(user,'superadmin')||(hasRole(user,'manager')&&branchScope(user).includes(pre.branchId))))return deny();
   const input=await body(req);
   if(input.note!==undefined&&(typeof input.note!=='string'||input.note.length>300))throw Error('Note must be 300 characters or less');
   const note=typeof input.note==='string'?input.note.trim():'';
   if(!Array.isArray(input.lines)||input.lines.length!==pre.manifest.length)throw Error('Receipt lines must match every manifest item');
   const seen=new Set();
   const recMap=new Map();
   for(const item of pre.manifest){
    const l=input.lines.find(x=>x&&x.itemId===item.itemId);
    if(!l||seen.has(item.itemId))throw Error(`Missing receipt line for ${item.itemId}`);
    seen.add(item.itemId);
    if(!Number.isInteger(l.receivedQty)||l.receivedQty<0||l.receivedQty>item.qty)throw Error(`receivedQty for ${item.itemId} must be integer 0–${item.qty}`);
    const disc=typeof l.discrepancyReason==='string'?l.discrepancyReason.trim():'';
    if(l.receivedQty<item.qty&&disc.length<5&&note.length<5)throw Error(`Discrepancy reason or note (5+ chars) required for partial receipt of ${item.itemName}`);
    recMap.set(item.itemId,{receivedQty:l.receivedQty,discrepancyReason:disc});
   }

   let result=null;
   const billId=randomUUID(),disputeId=randomUUID();
   await store.commit([['dispatches',pre.id],['supplyOrders',pre.supplyOrderId],['vehicles',pre.vehicleId],...pre.manifest.map(l=>['stockBalances',balanceDocId(pre.branchId,l.itemId)])],([disp,so,veh,...bals])=>{
    if(!disp)throw fail(404,'Dispatch not found');
    if(['confirmed','confirmed-with-exception'].includes(disp.status))throw fail(409,'Delivery receipt already confirmed; duplicate posting blocked');
    if(disp.status!=='pod-submitted')throw fail(409,'POD must be submitted before branch receipt confirmation');
    const confirmedManifest=disp.manifest.map(l=>{
     const r=recMap.get(l.itemId);
     const varianceQty=r.receivedQty-l.qty;
     const billedChargeCentavos=prorateCentavos(l.chargeCentavos,r.receivedQty,l.qty);
     return {...l,receivedQty:r.receivedQty,varianceQty,billedChargeCentavos,...(r.discrepancyReason?{discrepancyReason:r.discrepancyReason}:{})};
    });
    const varianceItems=confirmedManifest.filter(l=>l.varianceQty!==0);
    const hasVariance=varianceItems.length>0;
    const finalStatus=hasVariance?'confirmed-with-exception':'confirmed';
    const writes=[];
    confirmedManifest.forEach((l,idx)=>{
     if(l.receivedQty>0){
      const after=(bals[idx]?bals[idx].balance:0)+l.receivedQty;
      writes.push(balanceWrite(disp.branchId,l.itemId,after));
      writes.push({c:'stockMovements',id:`receipt:${disp.id}:${idx}`,create:true,data:{id:`receipt:${disp.id}:${idx}`,branchId:disp.branchId,itemId:l.itemId,qtyDelta:l.receivedQty,reason:'receipt',sourceId:disp.id,createdAt:now}});
     }
    });
    const goodsTotalCentavos=confirmedManifest.reduce((t,l)=>t+l.billedChargeCentavos,0);
    const docType=disp.billingMode==='invoice'?'invoice':'internal-transfer';
    const docNumber=(docType==='invoice'?'INV-LOG-':'TRF-LOG-')+billId.slice(0,8).toUpperCase();
    const billingDocument={id:billId,docType,docNumber,dispatchId:disp.id,dispatchNumber:disp.dispatchNumber,supplyOrderId:disp.supplyOrderId,branchId:disp.branchId,lines:confirmedManifest.map(l=>({itemId:l.itemId,itemName:l.itemName,sentQty:l.qty,receivedQty:l.receivedQty,billedChargeCentavos:l.billedChargeCentavos})),goodsTotalCentavos,deliveryFeeCentavos:disp.deliveryFeeCentavos,grandTotalCentavos:goodsTotalCentavos+disp.deliveryFeeCentavos,status:'matched',confirmedBy:user.id,createdAt:now};
    writes.push({c:'billingDocuments',id:billId,create:true,data:billingDocument});
    let dispute=null;
    if(hasVariance){
     dispute={id:disputeId,disputeNumber:'DISP-'+disputeId.slice(0,6).toUpperCase(),dispatchId:disp.id,dispatchNumber:disp.dispatchNumber,supplyOrderId:disp.supplyOrderId,branchId:disp.branchId,status:'open',items:varianceItems.map(v=>({itemId:v.itemId,itemName:v.itemName,unit:v.unit,sentQty:v.qty,receivedQty:v.receivedQty,varianceQty:v.varianceQty,discrepancyReason:v.discrepancyReason||note})),note,reportedBy:user.id,createdAt:now};
     writes.push({c:'deliveryDisputes',id:disputeId,create:true,data:dispute});
     writes.push(auditWrite('delivery.dispute.opened',user.id,{disputeId,disputeNumber:dispute.disputeNumber,dispatchId:disp.id,branchId:disp.branchId}));
    }
    writes.push({c:'dispatches',id:disp.id,data:{...disp,status:finalStatus,manifest:confirmedManifest,confirmedBy:user.id,confirmedAt:now,billingDocId:billId,...(dispute?{disputeId}:{}),timeline:[...(disp.timeline||[]),{status:finalStatus,at:now,by:user.id}]}});
    if(so)writes.push({c:'supplyOrders',id:so.id,data:{...so,status:'completed',completedAt:now,billingDocId:billId}});
    if(veh&&veh.currentDispatchId===disp.id)writes.push({c:'vehicles',id:veh.id,data:{...veh,status:'available',currentDispatchId:null}});
    writes.push(outboxWrite({eventType:'delivery.confirmed',aggregateId:disp.id,scope:{branchId:disp.branchId},payload:{status:finalStatus,billingDocId:billId,grandTotalCentavos:billingDocument.grandTotalCentavos},createdAt:now}));
    writes.push(auditWrite('delivery.receipt.confirmed',user.id,{dispatchId:disp.id,status:finalStatus,billingDocId:billId,grandTotalCentavos:billingDocument.grandTotalCentavos}));
    result={dispatchId:disp.id,status:finalStatus,billingDocument,dispute};
    return writes;
   });
   return send(200,result);
  }

  if(path==='/api/delivery-disputes'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!canReadBranchLogistics(user,branchId))return deny();
    return send(200,(await store.list('deliveryDisputes')).filter(d=>d.branchId===branchId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   }
   if(isLog(user)||isCentral(user)||isFinance(user))return send(200,(await store.list('deliveryDisputes')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   if(grantRoles(user).some(r=>['gm','manager'].includes(r))){
    const scope=branchScope(user);
    return send(200,(await store.list('deliveryDisputes')).filter(d=>scope.includes(d.branchId)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   }
   return deny();
  }

  m=match(/^\/api\/delivery-disputes\/([0-9a-f-]{36})\/resolve$/);
  if(m&&method==='POST'){
   if(!isCentral(user))return deny();
   const input=await body(req);
   if(!resolutionTypes.includes(input.resolutionType))throw Error('Invalid resolutionType');
   if(typeof input.resolution!=='string'||input.resolution.trim().length<5||input.resolution.length>500)throw Error('Resolution must be 5–500 characters');
   const pre=await store.get('deliveryDisputes',m[1]);
   if(!pre)return send(404,{error:'Delivery dispute not found'});
   if(pre.status!=='open')return send(409,{error:'Delivery dispute already resolved'});
   const restore=input.resolutionType==='return-to-central';
   const refs=[['deliveryDisputes',pre.id],...(restore?pre.items.map(i=>['centralStock',i.itemId]):[])];
   await store.commit(refs,([d,...cStocks])=>{
    if(!d)throw fail(404,'Delivery dispute not found');
    if(d.status!=='open')throw fail(409,'Delivery dispute already resolved');
    const writes=[{c:'deliveryDisputes',id:d.id,data:{...d,status:'resolved',resolutionType:input.resolutionType,resolution:input.resolution.trim(),resolvedBy:user.id,resolvedAt:now}},auditWrite('delivery.dispute.resolved',user.id,{disputeId:d.id,resolutionType:input.resolutionType})];
    if(restore){
     d.items.forEach((it,idx)=>{
      const cur=cStocks[idx]?cStocks[idx].balance:0;
      writes.push({c:'centralStock',id:it.itemId,upsert:true,data:{id:it.itemId,itemId:it.itemId,balance:cur+(-it.varianceQty)}});
     });
    }
    return writes;
   });
   return send(200,{id:pre.id,status:'resolved'});
  }

  if(path==='/api/logistics/billing'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!canReadBranchLogistics(user,branchId))return deny();
    return send(200,(await store.list('billingDocuments')).filter(b=>b.branchId===branchId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   }
   if(isLog(user)||isCentral(user)||isFinance(user))return send(200,(await store.list('billingDocuments')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   if(grantRoles(user).some(r=>['gm','manager'].includes(r))){
    const scope=branchScope(user);
    return send(200,(await store.list('billingDocuments')).filter(b=>scope.includes(b.branchId)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   }
   return deny();
  }

  return false;
 };
}
