import {randomUUID} from 'node:crypto';
import {entities,assertReason,grantRoles,manilaDate} from './domain.mjs';

const TAX_MODES=['not-configured','vat-inclusive','non-vat-percentage'];

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

function assertIsoDate(value,label='Date'){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value){
  throw Error(`${label} must be YYYY-MM-DD`);
 }
}

export function complianceSeed(){
 const taxProfiles=entities.map(e=>({
  id:`tax-${e.id}-v1`,
  entityId:e.id,
  version:1,
  mode:'not-configured',
  rateBps:0,
  effectiveDate:'2026-11-01',
  birSignoffRef:null,
  status:'not-configured',
  createdBy:'seed',
  createdAt:'2026-11-01T00:00:00.000Z'
 }));
 const statutoryTables=[{
  id:'stat-ph-v1',
  version:1,
  label:'PH Statutory Baseline (Not Configured)',
  sssEmployeeBps:0,
  sssEmployerBps:0,
  philhealthEmployeeBps:0,
  philhealthEmployerBps:0,
  pagibigFixedCentavos:0,
  withholdingBps:0,
  legalSignoffRef:null,
  effectiveDate:'2026-11-01',
  status:'not-configured',
  createdBy:'seed',
  createdAt:'2026-11-01T00:00:00.000Z'
 }];
 return {taxProfiles,statutoryTables};
}

export function computeTaxPreview(grossCentavos,profile){
 const gross=Math.max(0,Math.trunc(Number(grossCentavos)||0));
 if(!profile||profile.status!=='active'||profile.mode==='not-configured'){
  return {grossCentavos:gross,netSalesCentavos:gross,taxCentavos:0,mode:'not-configured',rateBps:0,taxStatus:'not-configured'};
 }
 if(profile.mode==='vat-inclusive'){
  const netSalesCentavos=Math.round((gross*10000)/(10000+profile.rateBps));
  const taxCentavos=gross-netSalesCentavos;
  return {grossCentavos:gross,netSalesCentavos,taxCentavos,mode:profile.mode,rateBps:profile.rateBps,profileId:profile.id,birSignoffRef:profile.birSignoffRef,taxStatus:'configured-local-preview'};
 }
 const taxCentavos=Math.round((gross*profile.rateBps)/10000);
 const netSalesCentavos=gross-taxCentavos;
 return {grossCentavos:gross,netSalesCentavos,taxCentavos,mode:profile.mode,rateBps:profile.rateBps,profileId:profile.id,birSignoffRef:profile.birSignoffRef,taxStatus:'configured-local-preview'};
}

export function computeStatutoryPreview(grossCentavos,table){
 const gross=Math.max(0,Math.trunc(Number(grossCentavos)||0));
 if(!table||table.status!=='active'){
  return {
   grossCentavos:gross,sssEmployeeCentavos:0,sssEmployerCentavos:0,
   philhealthEmployeeCentavos:0,philhealthEmployerCentavos:0,
   pagibigCentavos:0,withholdingCentavos:0,
   totalEmployeeDeductionCentavos:0,netPayCentavos:gross,statutoryStatus:'not-configured'
  };
 }
 const sssEmployeeCentavos=Math.round((gross*table.sssEmployeeBps)/10000);
 const sssEmployerCentavos=Math.round((gross*table.sssEmployerBps)/10000);
 const philhealthEmployeeCentavos=Math.round((gross*table.philhealthEmployeeBps)/10000);
 const philhealthEmployerCentavos=Math.round((gross*table.philhealthEmployerBps)/10000);
 const pagibigCentavos=Math.min(gross,table.pagibigFixedCentavos||0);
 const withholdingCentavos=Math.round((gross*table.withholdingBps)/10000);
 const totalEmployeeDeductionCentavos=sssEmployeeCentavos+philhealthEmployeeCentavos+pagibigCentavos+withholdingCentavos;
 const netPayCentavos=Math.max(0,gross-totalEmployeeDeductionCentavos);
 return {
  grossCentavos:gross,sssEmployeeCentavos,sssEmployerCentavos,
  philhealthEmployeeCentavos,philhealthEmployerCentavos,
  pagibigCentavos,withholdingCentavos,
  totalEmployeeDeductionCentavos,netPayCentavos,
  tableId:table.id,legalSignoffRef:table.legalSignoffRef,statutoryStatus:'configured-local-preview'
 };
}

export function complianceRoutes({store,json,body,fail,denied}){
 const canRead=user=>grantRoles(user).some(r=>['superadmin','finance','hr'].includes(r));
 const isTaxAdmin=user=>grantRoles(user).some(r=>['superadmin','finance'].includes(r));
 const isHrAdmin=user=>grantRoles(user).some(r=>['superadmin','hr'].includes(r));
 const auditDoc=(action,actor,now,details)=>({id:randomUUID(),action,actor,createdAt:now,details});
 const auditTuple=(action,actor,now,details)=>['audit',auditDoc(action,actor,now,details)];
 const auditWrite=(action,actor,now,details)=>{const d=auditDoc(action,actor,now,details);return {c:'audit',id:d.id,create:true,data:d};};

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async(msg='Not authorized for cutover compliance settings')=>{await denied(user,req,path);return send(403,{error:msg});};
  const match=re=>path.match(re);

  if(path==='/api/compliance/cutover-config'&&method==='GET'){
   if(!canRead(user))return deny();
   const [taxProfiles,statutoryTables]=await Promise.all([store.list('taxProfiles'),store.list('statutoryTables')]);
   return send(200,{
    entities,
    taxProfiles:taxProfiles.sort((a,b)=>b.version-a.version||a.entityId.localeCompare(b.entityId)),
    statutoryTables:statutoryTables.sort((a,b)=>b.version-a.version)
   });
  }

  if(path==='/api/compliance/tax-profiles'&&method==='POST'){
   if(!isTaxAdmin(user))return deny('Only Finance or Superadmin can draft tax profiles');
   const input=await body(req);
   if(!entities.some(e=>e.id===input.entityId))throw Error('Unknown entityId');
   if(!TAX_MODES.includes(input.mode))throw Error('mode must be not-configured, vat-inclusive, or non-vat-percentage');
   if(!Number.isInteger(input.rateBps)||input.rateBps<0||input.rateBps>2500)throw Error('rateBps must be integer basis points (0–2500)');
   if(input.mode==='not-configured'&&input.rateBps!==0)throw Error('not-configured mode requires rateBps = 0');
   assertIsoDate(input.effectiveDate,'effectiveDate');
   if(input.effectiveDate<manilaDate())throw Error('effectiveDate cannot be backdated');
   const birSignoffRef=input.mode==='not-configured'?null:assertText(input.birSignoffRef,4,80,'BIR signoff reference');
   assertReason(input);

   const existing=await store.list('taxProfiles');
   const nextVer=Math.max(0,...existing.filter(p=>p.entityId===input.entityId).map(p=>p.version||0))+1;
   const id=`tax-${input.entityId}-v${nextVer}`;
   const doc={
    id,entityId:input.entityId,version:nextVer,mode:input.mode,rateBps:input.rateBps,
    effectiveDate:input.effectiveDate,birSignoffRef,status:'draft',
    draftReason:input.reason.trim(),createdBy:user.id,createdAt:now
   };
   await store.append([['taxProfiles',doc],auditTuple('compliance.tax.drafted',user.id,now,{profileId:id,entityId:doc.entityId,mode:doc.mode,rateBps:doc.rateBps})]);
   return send(201,doc);
  }

  let m=match(/^\/api\/compliance\/tax-profiles\/([a-zA-Z0-9_-]+)\/approve$/);
  if(m&&method==='POST'){
   if(!isTaxAdmin(user))return deny('Only Finance or Superadmin can approve tax profiles');
   const input=await body(req);
   assertReason(input);
   const pre=await store.get('taxProfiles',m[1]);
   if(!pre)return send(404,{error:'Tax profile not found'});
   let approvedDoc=null;
   await store.commit([['taxProfiles',pre.id]],([p])=>{
    if(!p)throw fail(404,'Tax profile not found');
    if(p.status!=='draft')throw fail(409,`Tax profile already ${p.status}`);
    if(p.createdBy===user.id)throw fail(403,'A different reviewer must approve this tax configuration (maker-checker)');
    approvedDoc={...p,status:'active',approvedBy:user.id,approvedAt:now,approvalReason:input.reason.trim()};
    return [
     {c:'taxProfiles',id:p.id,data:approvedDoc},
     auditWrite('compliance.tax.approved',user.id,now,{profileId:p.id,entityId:p.entityId,mode:p.mode,rateBps:p.rateBps,birSignoffRef:p.birSignoffRef,reason:input.reason.trim()})
    ];
   });
   return send(200,approvedDoc);
  }

  if(path==='/api/compliance/tax-preview'&&method==='POST'){
   if(!isTaxAdmin(user))return deny('Only Finance or Superadmin can run tax previews');
   const input=await body(req);
   if(!entities.some(e=>e.id===input.entityId))throw Error('Unknown entityId');
   if(!Number.isInteger(input.grossCentavos)||input.grossCentavos<0||input.grossCentavos>1000000000)throw Error('grossCentavos must be whole centavos');
   const date=input.date||manilaDate();
   assertIsoDate(date,'date');
   const profiles=await store.list('taxProfiles');
   const active=profiles.filter(p=>p.entityId===input.entityId&&p.status==='active'&&p.effectiveDate<=date).sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||b.version-a.version)[0]||null;
   return send(200,computeTaxPreview(input.grossCentavos,active));
  }

  if(path==='/api/compliance/statutory-tables'&&method==='POST'){
   if(!isHrAdmin(user))return deny('Only HR or Superadmin can draft statutory payroll tables');
   const input=await body(req);
   const label=assertText(input.label,3,100,'Table label');
   const bpsFields=['sssEmployeeBps','sssEmployerBps','philhealthEmployeeBps','philhealthEmployerBps','withholdingBps'];
   for(const f of bpsFields){
    if(!Number.isInteger(input[f])||input[f]<0||input[f]>3000)throw Error(`${f} must be integer basis points (0–3000)`);
   }
   if(!Number.isInteger(input.pagibigFixedCentavos)||input.pagibigFixedCentavos<0||input.pagibigFixedCentavos>100000)throw Error('pagibigFixedCentavos must be whole centavos (0–100000)');
   assertIsoDate(input.effectiveDate,'effectiveDate');
   if(input.effectiveDate<manilaDate())throw Error('effectiveDate cannot be backdated');
   const legalSignoffRef=assertText(input.legalSignoffRef,4,80,'Legal / HR signoff reference');
   assertReason(input);

   const existing=await store.list('statutoryTables');
   const nextVer=Math.max(0,...existing.map(t=>t.version||0))+1;
   const id=`stat-ph-v${nextVer}`;
   const doc={
    id,version:nextVer,label,
    sssEmployeeBps:input.sssEmployeeBps,sssEmployerBps:input.sssEmployerBps,
    philhealthEmployeeBps:input.philhealthEmployeeBps,philhealthEmployerBps:input.philhealthEmployerBps,
    pagibigFixedCentavos:input.pagibigFixedCentavos,withholdingBps:input.withholdingBps,
    legalSignoffRef,effectiveDate:input.effectiveDate,status:'draft',
    draftReason:input.reason.trim(),createdBy:user.id,createdAt:now
   };
   await store.append([['statutoryTables',doc],auditTuple('compliance.statutory.drafted',user.id,now,{tableId:id,version:nextVer,label})]);
   return send(201,doc);
  }

  m=match(/^\/api\/compliance\/statutory-tables\/([a-zA-Z0-9_-]+)\/approve$/);
  if(m&&method==='POST'){
   if(!isHrAdmin(user))return deny('Only HR or Superadmin can approve statutory payroll tables');
   const input=await body(req);
   assertReason(input);
   const pre=await store.get('statutoryTables',m[1]);
   if(!pre)return send(404,{error:'Statutory table not found'});
   let approvedDoc=null;
   await store.commit([['statutoryTables',pre.id]],([t])=>{
    if(!t)throw fail(404,'Statutory table not found');
    if(t.status!=='draft')throw fail(409,`Statutory table already ${t.status}`);
    if(t.createdBy===user.id)throw fail(403,'A different reviewer must approve this statutory table (maker-checker)');
    approvedDoc={...t,status:'active',approvedBy:user.id,approvedAt:now,approvalReason:input.reason.trim()};
    return [
     {c:'statutoryTables',id:t.id,data:approvedDoc},
     auditWrite('compliance.statutory.approved',user.id,now,{tableId:t.id,version:t.version,legalSignoffRef:t.legalSignoffRef,reason:input.reason.trim()})
    ];
   });
   return send(200,approvedDoc);
  }

  return false;
 };
}
