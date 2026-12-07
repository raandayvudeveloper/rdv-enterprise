import {createHash,randomUUID} from 'node:crypto';
import {branches,entities,assertReason,assertMonth,branchScope,grantRoles,hasRole,manilaDate} from './domain.mjs';
import {assertBalancedLines} from './finance.mjs';
import {outboxWrite} from './outbox.mjs';

const validModes=['central','franchise-managed','external'];
const validSharing=['full','summary-only'];
const validPunchTypes=['clock-in','break-start','break-end','clock-out'];
const validCorrectionTypes=['missing-in','missing-out','adjust-break'];
const dayKeys=['sun','mon','tue','wed','thu','fri','sat'];

export function hashPin(pin){
 return createHash('sha256').update('rdv-pin:'+String(pin)).digest('hex');
}

function parseHhMm(hhmm,label='Time'){
 if(typeof hhmm!=='string'||!/^([01]\d|2[0-3]):([0-5]\d)$/.test(hhmm))throw Error(`${label} must be HH:MM (00:00–23:59)`);
 const [h,m]=hhmm.split(':').map(Number);
 return h*60+m;
}

export function computeShiftMinutes(startTime,endTime,unpaidBreakMinutes=0){
 const s=parseHhMm(startTime,'Start time');
 let e=parseHhMm(endTime,'End time');
 if(!Number.isInteger(unpaidBreakMinutes)||unpaidBreakMinutes<0||unpaidBreakMinutes>240)throw Error('unpaidBreakMinutes must be integer 0–240');
 if(e<=s)e+=1440;
 return Math.max(0,(e-s)-unpaidBreakMinutes);
}

export function computeRenderedMinutes(punchList,corrections=[]){
 const items=[...(punchList||[])].map(p=>({type:p.type,ts:Date.parse(p.timestamp)})).filter(x=>Number.isFinite(x.ts));
 let overrideBreakMin=null;
 for(const c of corrections||[]){
  if(c.status!=='approved')continue;
  if(c.correctionType==='missing-in'&&c.proposedTimestamp){
   const ts=Date.parse(c.proposedTimestamp);
   if(Number.isFinite(ts))items.push({type:'clock-in',ts});
  }else if(c.correctionType==='missing-out'&&c.proposedTimestamp){
   const ts=Date.parse(c.proposedTimestamp);
   if(Number.isFinite(ts))items.push({type:'clock-out',ts});
  }else if(c.correctionType==='adjust-break'&&Number.isInteger(c.proposedBreakMinutes)){
   overrideBreakMin=c.proposedBreakMinutes;
  }
 }
 items.sort((a,b)=>a.ts-b.ts);
 const firstIn=items.find(x=>x.type==='clock-in');
 const outs=items.filter(x=>x.type==='clock-out');
 const lastOut=outs.length?outs[outs.length-1]:null;
 if(!firstIn||!lastOut||lastOut.ts<=firstIn.ts){
  return {grossMinutes:0,breakMinutes:0,renderedMinutes:0,hasOpenPunch:Boolean(firstIn&&(!lastOut||lastOut.ts<=firstIn.ts))};
 }
 const grossMinutes=Math.floor((lastOut.ts-firstIn.ts)/60000);
 let breakMinutes=0,breakOpen=null;
 for(const ev of items){
  if(ev.ts<firstIn.ts||ev.ts>lastOut.ts)continue;
  if(ev.type==='break-start'&&breakOpen===null)breakOpen=ev.ts;
  else if(ev.type==='break-end'&&breakOpen!==null){
   if(ev.ts>breakOpen)breakMinutes+=Math.floor((ev.ts-breakOpen)/60000);
   breakOpen=null;
  }
 }
 if(overrideBreakMin!==null)breakMinutes=overrideBreakMin;
 return {grossMinutes,breakMinutes,renderedMinutes:Math.max(0,grossMinutes-breakMinutes),hasOpenPunch:false};
}

export function computeKpiScoreBps(measures,actuals={}){
 if(!Array.isArray(measures)||!measures.length)throw Error('Measures required');
 const totalW=measures.reduce((s,m)=>s+m.weightBps,0);
 if(totalW!==10000)throw Error('KPI measure weights must sum to 10000 bps (100%)');
 let weightedSum=0,hasPendingReview=false;
 const results=measures.map(m=>{
  const raw=actuals[m.key];
  if(raw===undefined||raw===null||raw===''){
   hasPendingReview=true;
   return {key:m.key,label:m.label,weightBps:m.weightBps,targetValue:m.targetValue,direction:m.direction,actualValue:null,scoreBps:null,pendingReview:true};
  }
  if(!Number.isInteger(raw)||raw<0)throw Error(`Actual for ${m.key} must be non-negative integer`);
  if(!Number.isInteger(m.targetValue)||m.targetValue<=0)throw Error(`Target for ${m.key} must be positive integer`);
  let ratioBps;
  if(m.direction==='lower'){
   ratioBps=raw<=m.targetValue?10000:Math.floor((m.targetValue*10000+Math.floor(raw/2))/raw);
  }else{
   ratioBps=Math.min(10000,Math.floor((raw*10000+Math.floor(m.targetValue/2))/m.targetValue));
  }
  weightedSum+=ratioBps*m.weightBps;
  return {key:m.key,label:m.label,weightBps:m.weightBps,targetValue:m.targetValue,direction:m.direction,actualValue:raw,scoreBps:ratioBps,pendingReview:false};
 });
 const scoreBps=hasPendingReview?null:Math.floor((weightedSum+5000)/10000);
 return {results,scoreBps,hasPendingReview};
}

export function computePayrollLine(employee,approvedRegularMin,approvedOtMin=0,deductionBps=800){
 if(!Number.isInteger(employee.hourlyRateCentavos)||employee.hourlyRateCentavos<=0)throw Error('Invalid employee hourly rate');
 if(!Number.isInteger(approvedRegularMin)||approvedRegularMin<0)throw Error('Invalid approvedRegularMin');
 if(!Number.isInteger(approvedOtMin)||approvedOtMin<0)throw Error('Invalid approvedOtMin');
 const basicPayCentavos=Math.floor((employee.hourlyRateCentavos*approvedRegularMin+30)/60);
 const otPayCentavos=Math.floor((employee.hourlyRateCentavos*125*approvedOtMin+3000)/6000);
 const grossCentavos=basicPayCentavos+otPayCentavos;
 const deductionsCentavos=Math.floor((grossCentavos*deductionBps+5000)/10000);
 const netPayCentavos=grossCentavos-deductionsCentavos;
 const employerContribCentavos=Math.floor((grossCentavos*1000+5000)/10000);
 return {
  employeeId:employee.id,employeeCode:employee.code,employeeName:employee.name,roleTitle:employee.roleTitle,
  approvedRegularMin,approvedOtMin,basicPayCentavos,otPayCentavos,grossCentavos,deductionsCentavos,netPayCentavos,employerContribCentavos,
  statutoryStatus:'illustrative-not-configured'
 };
}

export function hrSeed(){
 const hrPolicies=entities.map(e=>({
  id:e.id,
  entityId:e.id,
  payrollMode:e.id==='principal'?'franchise-managed':'central',
  headOfficeSharing:e.id==='principal'?'summary-only':'full',
  cameraPolicy:{required:true,faceRecognitionDefault:false,retentionDays:30},
  statutoryStatus:'illustrative-not-configured',
  updatedAt:'2026-11-01T00:00:00.000Z',
  updatedBy:'seed'
 }));

 const employees=[
  ['emp-001','EMP-001','Alex R.','employee','commissary','entity','commissary','Production lead',12500,'1234'],
  ['emp-002','EMP-002','Casey M.','logistics','logistics','entity','logistics','Driver',11250,'2345'],
  ['emp-003','EMP-003','Jamie L.','hr','holdings','entity','holdings','Admin officer',15000,'3456'],
  ['emp-004','EMP-004','Taylor S.','realestate','realestate','entity','realestate','Site coordinator',13000,'4567'],
  ['emp-005','EMP-005','Sam D.','cashier','principal','branch','ozamiz-main','Barista',9500,'5678'],
  ['emp-006','EMP-006','Robin P.','kitchen','principal','branch','ozamiz-main','Kitchen crew',9000,'6789']
 ].map(([id,code,name,accountId,employerEntityId,workplaceType,workplaceId,roleTitle,hourlyRateCentavos,pin])=>({
  id,code,name,accountId,employerEntityId,workplaceType,workplaceId,roleTitle,hourlyRateCentavos,
  pinHash:hashPin(pin),status:'active',createdAt:'2026-11-01T00:00:00.000Z',createdBy:'seed'
 }));

 const baseDays={
  mon:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  tue:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  wed:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  thu:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  fri:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  sat:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  sun:{startTime:'00:00',endTime:'00:00',unpaidBreakMinutes:0,restDay:true,scheduledMinutes:0}
 };
 const schedules=employees.map(e=>({
  id:'sched-'+e.id,employeeId:e.id,employerEntityId:e.employerEntityId,workplaceId:e.workplaceId,
  weekStart:'2026-12-07',days:structuredClone(baseDays),status:'published',updatedAt:'2026-11-01T00:00:00.000Z',updatedBy:'seed'
 }));

 const kpiTemplates=[
  {
   id:'kpi-prod-lead-v1',roleTitle:'Production lead',version:1,effectiveDate:'2026-11-01',status:'published',
   measures:[
    {key:'attainment',label:'Production attainment (%)',weightBps:4000,targetValue:95,direction:'higher'},
    {key:'quality',label:'Quality pass rate (%)',weightBps:3000,targetValue:98,direction:'higher'},
    {key:'waste',label:'Waste rate (% x10, <=30)',weightBps:2000,targetValue:30,direction:'lower'},
    {key:'checklist',label:'Checklist completion (%)',weightBps:1000,targetValue:100,direction:'higher'}
   ],
   createdBy:'seed',createdAt:'2026-11-01T00:00:00.000Z',publishedBy:'seed',publishedAt:'2026-11-01T00:00:00.000Z'
  },
  {
   id:'kpi-barista-v1',roleTitle:'Barista',version:1,effectiveDate:'2026-11-01',status:'published',
   measures:[
    {key:'speed',label:'Prep speed (sec <= 300)',weightBps:3000,targetValue:300,direction:'lower'},
    {key:'accuracy',label:'Order accuracy (%)',weightBps:3500,targetValue:98,direction:'higher'},
    {key:'quality',label:'Drink quality check (%)',weightBps:2000,targetValue:100,direction:'higher'},
    {key:'checklist',label:'Station checklist (%)',weightBps:1500,targetValue:100,direction:'higher'}
   ],
   createdBy:'seed',createdAt:'2026-11-01T00:00:00.000Z',publishedBy:'seed',publishedAt:'2026-11-01T00:00:00.000Z'
  },
  {
   id:'kpi-driver-v1',roleTitle:'Driver',version:1,effectiveDate:'2026-11-01',status:'published',
   measures:[
    {key:'ontime',label:'On-time arrival (%)',weightBps:4000,targetValue:95,direction:'higher'},
    {key:'pod',label:'Complete POD compliance (%)',weightBps:4000,targetValue:100,direction:'higher'},
    {key:'incidents',label:'Safety checklist (%)',weightBps:2000,targetValue:100,direction:'higher'}
   ],
   createdBy:'seed',createdAt:'2026-11-01T00:00:00.000Z',publishedBy:'seed',publishedAt:'2026-11-01T00:00:00.000Z'
  }
 ];

 return {hrPolicies,employees,schedules,kpiTemplates};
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

export function hrRoutes({store,json,body,fail,denied}){
 const isHr=user=>grantRoles(user).some(r=>['superadmin','hr'].includes(r));
 const isBranchMgr=user=>grantRoles(user).some(r=>['manager','gm'].includes(r));
 const isFin=user=>grantRoles(user).some(r=>['superadmin','finance'].includes(r));
 const deptEntity=user=>{
  for(const d of ['logistics','commissary','realestate'])if(hasRole(user,d))return d;
  return null;
 };
 const canSeeEmp=(user,emp)=>{
  if(isHr(user))return true;
  if(isBranchMgr(user))return emp.workplaceType==='branch'&&branchScope(user).includes(emp.workplaceId);
  const d=deptEntity(user);
  if(d)return emp.employerEntityId===d;
  return emp.accountId===user.id;
 };
 const canManageEmp=(user,emp)=>{
  if(isHr(user))return true;
  if(hasRole(user,'manager'))return emp.workplaceType==='branch'&&branchScope(user).includes(emp.workplaceId);
  const d=deptEntity(user);
  return !!(d&&emp.employerEntityId===d);
 };
 const sanitizeEmp=(user,emp,policies)=>{
  const {pinHash,...clean}=emp;
  const pol=policies.find(p=>p.id===emp.employerEntityId);
  const localBranch=hasRole(user,'manager')&&emp.workplaceType==='branch'&&branchScope(user).includes(emp.workplaceId);
  const localDept=deptEntity(user)===emp.employerEntityId;
  if(pol?.headOfficeSharing==='summary-only'&&!localBranch&&!localDept&&emp.accountId!==user.id){
   return {...clean,hourlyRateCentavos:null,salaryRestricted:true};
  }
  return clean;
 };
 const getEmp=async id=>{
  if(typeof id!=='string'||!id.trim())throw Error('employeeId is required');
  return store.get('employees',id.trim());
 };
 const auditWrite=(action,actor,now,details)=>{
  const id=randomUUID();
  return {c:'audit',id,create:true,data:{id,action,actor,createdAt:now,details}};
 };
 const auditTuple=(action,actor,now,details)=>['audit',{id:randomUUID(),action,actor,createdAt:now,details}];

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Not authorized for HR/People action'});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/hr/config'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   const [entityList,allBranches,hrPolicies]=await Promise.all([store.list('entities'),store.list('branches'),store.list('hrPolicies')]);
   return send(200,{
    entities:entityList,
    branches:isHr(user)?allBranches:allBranches.filter(b=>branchScope(user).includes(b.id)),
    hrPolicies,
    roles:['Production lead','Driver','Admin officer','Site coordinator','Barista','Kitchen crew']
   });
  }

  let m=match(/^\/api\/hr\/policies\/([a-z0-9-]+)$/);
  if(m&&method==='POST'){
   if(!hasRole(user,'superadmin'))return deny();
   const ent=await store.get('entities',m[1]);
   if(!ent)return send(404,{error:'Entity not found'});
   const input=await body(req);
   if(!validModes.includes(input.payrollMode))throw Error('payrollMode must be central, franchise-managed or external');
   if(!validSharing.includes(input.headOfficeSharing))throw Error('headOfficeSharing must be full or summary-only');
   assertReason(input);
   await store.commit([['hrPolicies',ent.id]],([pol])=>{
    const next={
     id:ent.id,entityId:ent.id,payrollMode:input.payrollMode,headOfficeSharing:input.headOfficeSharing,
     cameraPolicy:{required:input.cameraRequired!==false,faceRecognitionDefault:false,retentionDays:30},
     statutoryStatus:'illustrative-not-configured',updatedAt:now,updatedBy:user.id,reason:input.reason.trim()
    };
    return [{c:'hrPolicies',id:ent.id,upsert:true,data:next},auditWrite('hr.policy.updated',user.id,now,{entityId:ent.id,before:pol?.payrollMode||null,after:input.payrollMode,headOfficeSharing:input.headOfficeSharing,reason:input.reason.trim()})];
   });
   return send(200,{ok:true});
  }

  if(path==='/api/hr/employees'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   const [emps,policies]=await Promise.all([store.list('employees'),store.list('hrPolicies')]);
   const empFilter=url.searchParams.get('employerEntityId'),wpFilter=url.searchParams.get('workplaceId');
   let rows=emps.filter(e=>canSeeEmp(user,e));
   if(empFilter)rows=rows.filter(e=>e.employerEntityId===empFilter);
   if(wpFilter)rows=rows.filter(e=>e.workplaceId===wpFilter);
   return send(200,rows.sort((a,b)=>a.code.localeCompare(b.code)).map(e=>sanitizeEmp(user,e,policies)));
  }

  if(path==='/api/hr/employees'&&method==='POST'){
   if(!isHr(user))return deny();
   const input=await body(req);
   const id=assertText(input.id,3,40,'Employee ID').toLowerCase();
   if(!/^[a-z0-9-]+$/.test(id))throw Error('Employee ID must be lowercase letters, digits and dashes');
   const code=assertText(input.code,3,20,'Employee code').toUpperCase();
   const name=assertText(input.name,2,80,'Name');
   const roleTitle=assertText(input.roleTitle,2,60,'Role title');
   if(!Number.isInteger(input.hourlyRateCentavos)||input.hourlyRateCentavos<=0||input.hourlyRateCentavos>5000000)throw Error('hourlyRateCentavos must be positive integer centavos');
   if(typeof input.pin!=='string'||!/^\d{4,8}$/.test(input.pin))throw Error('PIN must be 4–8 digits');
   const ent=await store.get('entities',input.employerEntityId);
   if(!ent)throw Error('Unknown employerEntityId');
   if(!['entity','branch'].includes(input.workplaceType))throw Error('workplaceType must be entity or branch');
   if(input.workplaceType==='branch'&&!branches.some(b=>b.id===input.workplaceId))throw Error('Unknown branch workplaceId');
   if(input.workplaceType==='entity'&&!(await store.get('entities',input.workplaceId)))throw Error('Unknown entity workplaceId');
   assertReason(input);
   const emp={id,code,name,accountId:input.accountId||null,employerEntityId:ent.id,workplaceType:input.workplaceType,workplaceId:input.workplaceId,roleTitle,hourlyRateCentavos:input.hourlyRateCentavos,pinHash:hashPin(input.pin),status:'active',createdAt:now,createdBy:user.id};
   await store.append([['employees',emp],auditTuple('hr.employee.created',user.id,now,{employeeId:id,code,employerEntityId:ent.id,reason:input.reason.trim()})]);
   const {pinHash,...clean}=emp;
   return send(201,clean);
  }

  if(path==='/api/hr/schedules'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   const [emps,scheds]=await Promise.all([store.list('employees'),store.list('schedules')]);
   const allowedIds=new Set(emps.filter(e=>canSeeEmp(user,e)).map(e=>e.id));
   return send(200,scheds.filter(s=>allowedIds.has(s.employeeId)));
  }

  if(path==='/api/hr/schedules'&&method==='POST'){
   const input=await body(req);
   const emp=await getEmp(input.employeeId);
   if(!emp)return send(404,{error:'Employee not found'});
   if(!canManageEmp(user,emp))return deny();
   assertIsoDate(input.weekStart,'weekStart');
   if(!input.days||typeof input.days!=='object')throw Error('days map required');
   const days={};
   for(const dk of ['mon','tue','wed','thu','fri','sat','sun']){
    const d=input.days[dk];
    if(!d)throw Error(`Missing schedule day ${dk}`);
    if(d.restDay){days[dk]={startTime:'00:00',endTime:'00:00',unpaidBreakMinutes:0,restDay:true,scheduledMinutes:0};}
    else{
     const sm=computeShiftMinutes(d.startTime,d.endTime,d.unpaidBreakMinutes??0);
     days[dk]={startTime:d.startTime,endTime:d.endTime,unpaidBreakMinutes:d.unpaidBreakMinutes??0,restDay:false,scheduledMinutes:sm};
    }
   }
   const sched={id:'sched-'+emp.id,employeeId:emp.id,employerEntityId:emp.employerEntityId,workplaceId:emp.workplaceId,weekStart:input.weekStart,days,status:'published',updatedAt:now,updatedBy:user.id};
   await store.commit([['schedules',sched.id]],()=>[{c:'schedules',id:sched.id,upsert:true,data:sched},auditWrite('hr.schedule.saved',user.id,now,{employeeId:emp.id,weekStart:sched.weekStart})]);
   return send(200,sched);
  }

  if(path==='/api/hr/punches'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   const [emps,punches]=await Promise.all([store.list('employees'),store.list('punches')]);
   const allowedIds=new Set(emps.filter(e=>canSeeEmp(user,e)).map(e=>e.id));
   const empId=url.searchParams.get('employeeId');
   let rows=punches.filter(p=>allowedIds.has(p.employeeId));
   if(empId)rows=rows.filter(p=>p.employeeId===empId);
   return send(200,rows.sort((a,b)=>b.timestamp.localeCompare(a.timestamp)).map(({photoDataUrl,...meta})=>({...meta,hasPhoto:Boolean(photoDataUrl)})));
  }

  if(path==='/api/hr/punches'&&method==='POST'){
   const kioskAllowed=isHr(user)||grantRoles(user).some(r=>['manager','cashier','kitchen','logistics','commissary','realestate','employee'].includes(r));
   if(!kioskAllowed)return deny();
   const input=await body(req);
   const emps=await store.list('employees');
   const emp=emps.find(e=>e.id===input.employeeId||e.code===input.employeeCode);
   if(!emp)return send(404,{error:'Employee not found'});
   if(!isHr(user)){
    if(emp.accountId!==user.id&&!canSeeEmp(user,emp))return deny();
    if(hasRole(user,'employee')&&grantRoles(user).length===1&&emp.accountId!==user.id)return deny();
   }
   if(typeof input.pin!=='string'||hashPin(input.pin)!==emp.pinHash)return send(401,{error:'Invalid employee PIN'});
   if(!validPunchTypes.includes(input.type))throw Error('type must be clock-in, break-start, break-end or clock-out');
   const workDate=input.workDate||manilaDate();assertIsoDate(workDate,'workDate');
   const ts=input.timestamp||now;
   if(typeof ts!=='string'||!Number.isFinite(Date.parse(ts)))throw Error('Invalid timestamp');
   const deviceId=assertText(input.deviceId||'KIOSK-LOCAL',2,60,'deviceId');
   const pol=await store.get('hrPolicies',emp.employerEntityId);
   let photoDataUrl=null,cameraUnavailableReason=null;
   if(typeof input.photoDataUrl==='string'&&input.photoDataUrl.length>0){
    if(!input.photoDataUrl.startsWith('data:image/')||input.photoDataUrl.length>120000)throw Error('Invalid photoDataUrl format or size');
    photoDataUrl=input.photoDataUrl;
   }else{
    if(pol?.cameraPolicy?.required){
     cameraUnavailableReason=assertText(input.cameraUnavailableReason,5,200,'Camera fallback reason');
    }
   }
   const id=randomUUID();
   const punch={
    id,employeeId:emp.id,employeeCode:emp.code,employeeName:emp.name,employerEntityId:emp.employerEntityId,workplaceId:emp.workplaceId,
    workDate,type:input.type,timestamp:new Date(ts).toISOString(),deviceId,
    photoDataUrl,cameraUnavailableReason,faceRecognitionUsed:false,
    retentionDays:pol?.cameraPolicy?.retentionDays||30,immutable:true,recordedBy:user.id,createdAt:now
   };
   await store.append([['punches',punch],auditTuple('hr.punch.recorded',user.id,now,{punchId:id,employeeId:emp.id,type:punch.type,workDate,hasPhoto:Boolean(photoDataUrl),faceRecognitionUsed:false})]);
   const {photoDataUrl:_,...meta}=punch;
   return send(201,{...meta,hasPhoto:Boolean(photoDataUrl)});
  }

  m=match(/^\/api\/hr\/punches\/([0-9a-f-]{36})\/photo$/);
  if(m&&method==='GET'){
   const punch=await store.get('punches',m[1]);
   if(!punch)return send(404,{error:'Punch not found'});
   const emp=await store.get('employees',punch.employeeId);
   if(!emp)return send(404,{error:'Employee not found'});
   const ownEmployee=emp.accountId===user.id;
   const allowed=isHr(user)||ownEmployee||(hasRole(user,'manager')&&emp.workplaceType==='branch'&&branchScope(user).includes(emp.workplaceId))||(deptEntity(user)===emp.employerEntityId);
   if(!allowed)return deny();
   await store.append([auditTuple('hr.punch.photo.viewed',user.id,now,{punchId:punch.id,employeeId:punch.employeeId})]);
   return send(200,{id:punch.id,employeeId:punch.employeeId,workDate:punch.workDate,type:punch.type,timestamp:punch.timestamp,faceRecognitionUsed:false,retentionDays:punch.retentionDays,photoDataUrl:punch.photoDataUrl,cameraUnavailableReason:punch.cameraUnavailableReason});
  }

  if(path==='/api/hr/corrections'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   const [emps,corrs]=await Promise.all([store.list('employees'),store.list('attendanceCorrections')]);
   const allowedIds=new Set(emps.filter(e=>canSeeEmp(user,e)).map(e=>e.id));
   return send(200,corrs.filter(c=>allowedIds.has(c.employeeId)).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)));
  }

  if(path==='/api/hr/corrections'&&method==='POST'){
   const input=await body(req);
   const emp=await getEmp(input.employeeId);
   if(!emp)return send(404,{error:'Employee not found'});
   const canSubmit=canManageEmp(user,emp)||emp.accountId===user.id;
   if(!canSubmit)return deny();
   assertIsoDate(input.workDate,'workDate');
   if(!validCorrectionTypes.includes(input.correctionType))throw Error('correctionType must be missing-in, missing-out or adjust-break');
   let proposedTimestamp=null,proposedBreakMinutes=null;
   if(input.correctionType==='adjust-break'){
    if(!Number.isInteger(input.proposedBreakMinutes)||input.proposedBreakMinutes<0||input.proposedBreakMinutes>240)throw Error('proposedBreakMinutes must be integer 0–240');
    proposedBreakMinutes=input.proposedBreakMinutes;
   }else{
    if(typeof input.proposedTimestamp!=='string'||!Number.isFinite(Date.parse(input.proposedTimestamp)))throw Error('proposedTimestamp must be a valid timestamp');
    proposedTimestamp=new Date(input.proposedTimestamp).toISOString();
   }
   assertReason(input);
   const id=randomUUID();
   const corr={
    id,employeeId:emp.id,employeeCode:emp.code,employeeName:emp.name,employerEntityId:emp.employerEntityId,workplaceId:emp.workplaceId,
    workDate:input.workDate,correctionType:input.correctionType,proposedTimestamp,proposedBreakMinutes,
    originalPunchId:input.originalPunchId||null,reason:input.reason.trim(),status:'pending',submittedBy:user.id,submittedAt:now
   };
   await store.append([['attendanceCorrections',corr],auditTuple('hr.correction.submitted',user.id,now,{correctionId:id,employeeId:emp.id,workDate:corr.workDate,correctionType:corr.correctionType})]);
   return send(201,corr);
  }

  m=match(/^\/api\/hr\/corrections\/([0-9a-f-]{36})\/(approve|reject)$/);
  if(m&&method==='POST'){
   const pre=await store.get('attendanceCorrections',m[1]);
   if(!pre)return send(404,{error:'Correction request not found'});
   const emp=await store.get('employees',pre.employeeId);
   if(!emp||!canManageEmp(user,emp))return deny();
   const approve=m[2]==='approve';
   const input=await body(req);
   if(!approve)assertReason(input);
   await store.commit([['attendanceCorrections',pre.id]],([c])=>{
    if(!c)throw fail(404,'Correction request not found');
    if(c.status!=='pending')throw fail(409,'Correction request already decided');
    if(c.submittedBy===user.id)throw fail(403,'A different reviewer must decide this correction (maker-checker)');
    return [
     {c:'attendanceCorrections',id:c.id,data:{...c,status:approve?'approved':'rejected',decidedBy:user.id,decidedAt:now,...(approve?{}:{decisionReason:input.reason.trim()})}},
     auditWrite(approve?'hr.correction.approved':'hr.correction.rejected',user.id,now,{correctionId:c.id,employeeId:c.employeeId})
    ];
   });
   return send(200,{id:pre.id,status:approve?'approved':'rejected'});
  }

  if(path==='/api/hr/requests'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   const [emps,reqs]=await Promise.all([store.list('employees'),store.list('leaveOvertimeRequests')]);
   const allowedIds=new Set(emps.filter(e=>canSeeEmp(user,e)).map(e=>e.id));
   return send(200,reqs.filter(r=>allowedIds.has(r.employeeId)).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)));
  }

  if(path==='/api/hr/requests'&&method==='POST'){
   const input=await body(req);
   const emp=await getEmp(input.employeeId);
   if(!emp)return send(404,{error:'Employee not found'});
   if(!(canManageEmp(user,emp)||emp.accountId===user.id))return deny();
   if(!['leave','overtime'].includes(input.kind))throw Error('kind must be leave or overtime');
   assertIsoDate(input.workDate,'workDate');
   if(!Number.isInteger(input.minutes)||input.minutes<15||input.minutes>960)throw Error('minutes must be integer 15–960');
   assertReason(input);
   const id=randomUUID();
   const reqDoc={id,employeeId:emp.id,employeeCode:emp.code,employeeName:emp.name,employerEntityId:emp.employerEntityId,kind:input.kind,workDate:input.workDate,minutes:input.minutes,reason:input.reason.trim(),status:'pending',submittedBy:user.id,submittedAt:now};
   await store.append([['leaveOvertimeRequests',reqDoc],auditTuple('hr.request.submitted',user.id,now,{requestId:id,employeeId:emp.id,kind:reqDoc.kind,minutes:reqDoc.minutes})]);
   return send(201,reqDoc);
  }

  m=match(/^\/api\/hr\/requests\/([0-9a-f-]{36})\/decide$/);
  if(m&&method==='POST'){
   const pre=await store.get('leaveOvertimeRequests',m[1]);
   if(!pre)return send(404,{error:'Request not found'});
   const emp=await store.get('employees',pre.employeeId);
   if(!emp||!canManageEmp(user,emp))return deny();
   const input=await body(req);
   if(!['approved','rejected'].includes(input.status))throw Error('status must be approved or rejected');
   if(input.status==='rejected')assertReason(input);
   await store.commit([['leaveOvertimeRequests',pre.id]],([r])=>{
    if(!r)throw fail(404,'Request not found');
    if(r.status!=='pending')throw fail(409,'Request already decided');
    if(r.submittedBy===user.id)throw fail(403,'A different reviewer must decide this request');
    return [
     {c:'leaveOvertimeRequests',id:r.id,data:{...r,status:input.status,decidedBy:user.id,decidedAt:now,...(input.reason?{decisionReason:input.reason.trim()}:{})}},
     auditWrite('hr.request.'+input.status,user.id,now,{requestId:r.id,employeeId:r.employeeId})
    ];
   });
   return send(200,{id:pre.id,status:input.status});
  }

  if(path==='/api/hr/timesheets'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   const [emps,ts]=await Promise.all([store.list('employees'),store.list('timesheets')]);
   const allowedIds=new Set(emps.filter(e=>canSeeEmp(user,e)).map(e=>e.id));
   return send(200,ts.filter(t=>allowedIds.has(t.employeeId)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)));
  }

  if(path==='/api/hr/timesheets/build'&&method==='POST'){
   const input=await body(req);
   const emp=await getEmp(input.employeeId);
   if(!emp)return send(404,{error:'Employee not found'});
   if(!canManageEmp(user,emp))return deny();
   assertIsoDate(input.periodStart,'periodStart');assertIsoDate(input.periodEnd,'periodEnd');
   if(input.periodEnd<input.periodStart)throw Error('periodEnd must be >= periodStart');
   if(input.periodStart.slice(0,7)!==input.periodEnd.slice(0,7))throw Error('Timesheet range must stay within one YYYY-MM period');
   const period=input.periodStart.slice(0,7);
   const tsId=`ts__${emp.id}__${input.periodStart}__${input.periodEnd}`;
   const [sched,allPunches,allCorrs,allReqs]=await Promise.all([
    store.get('schedules','sched-'+emp.id),store.list('punches'),store.list('attendanceCorrections'),store.list('leaveOvertimeRequests')
   ]);
   let scheduledMinutes=0;
   if(sched){
    const cur=new Date(input.periodStart+'T00:00:00Z'),end=new Date(input.periodEnd+'T00:00:00Z');
    while(cur<=end){
     const dk=dayKeys[cur.getUTCDay()];
     scheduledMinutes+=sched.days[dk]?.scheduledMinutes||0;
     cur.setUTCDate(cur.getUTCDate()+1);
    }
   }
   const empPunches=allPunches.filter(p=>p.employeeId===emp.id&&p.workDate>=input.periodStart&&p.workDate<=input.periodEnd);
   const empCorrs=allCorrs.filter(c=>c.employeeId===emp.id&&c.workDate>=input.periodStart&&c.workDate<=input.periodEnd&&c.status==='approved');
   const workDates=new Set([...empPunches.map(p=>p.workDate),...empCorrs.map(c=>c.workDate)]);
   let renderedMinutes=0;
   for(const wd of workDates){
    renderedMinutes+=computeRenderedMinutes(empPunches.filter(p=>p.workDate===wd),empCorrs.filter(c=>c.workDate===wd)).renderedMinutes;
   }
   const approvedOtMinutes=allReqs.filter(r=>r.employeeId===emp.id&&r.kind==='overtime'&&r.status==='approved'&&r.workDate>=input.periodStart&&r.workDate<=input.periodEnd).reduce((s,r)=>s+r.minutes,0);
   const approvedLeaveMinutes=allReqs.filter(r=>r.employeeId===emp.id&&r.kind==='leave'&&r.status==='approved'&&r.workDate>=input.periodStart&&r.workDate<=input.periodEnd).reduce((s,r)=>s+r.minutes,0);

   let tsDoc=null;
   await store.commit([['timesheets',tsId]],([existing])=>{
    if(existing?.status==='approved')throw fail(409,'Approved timesheet cannot be overwritten');
    tsDoc={
     id:tsId,employeeId:emp.id,employeeCode:emp.code,employeeName:emp.name,employerEntityId:emp.employerEntityId,workplaceId:emp.workplaceId,
     period,periodStart:input.periodStart,periodEnd:input.periodEnd,
     scheduledMinutes,renderedMinutes,approvedLeaveMinutes,suggestedOtMinutes:approvedOtMinutes,
     approvedRegularMinutes:null,approvedOtMinutes:null,status:'pending-approval',updatedBy:user.id,updatedAt:now
    };
    return [{c:'timesheets',id:tsId,upsert:true,data:tsDoc},auditWrite('hr.timesheet.built',user.id,now,{timesheetId:tsId,employeeId:emp.id,renderedMinutes})];
   });
   return send(201,tsDoc);
  }

  m=match(/^\/api\/hr\/timesheets\/([a-zA-Z0-9_-]+)\/approve$/);
  if(m&&method==='POST'){
   const pre=await store.get('timesheets',m[1]);
   if(!pre)return send(404,{error:'Timesheet not found'});
   const emp=await store.get('employees',pre.employeeId);
   if(!emp||!canManageEmp(user,emp))return deny();
   const input=await body(req);
   if(!Number.isInteger(input.approvedRegularMinutes)||input.approvedRegularMinutes<0||input.approvedRegularMinutes>30000)throw Error('approvedRegularMinutes must be integer >= 0');
   const ot=input.approvedOtMinutes??0;
   if(!Number.isInteger(ot)||ot<0||ot>10000)throw Error('approvedOtMinutes must be integer >= 0');
   assertReason(input);
   let updated=null;
   await store.commit([['timesheets',pre.id]],([t])=>{
    if(!t)throw fail(404,'Timesheet not found');
    if(t.status==='approved')throw fail(409,'Timesheet already approved');
    updated={...t,approvedRegularMinutes:input.approvedRegularMinutes,approvedOtMinutes:ot,status:'approved',approvedBy:user.id,approvedAt:now,approvalReason:input.reason.trim(),updatedAt:now};
    return [{c:'timesheets',id:t.id,data:updated},auditWrite('hr.timesheet.approved',user.id,now,{timesheetId:t.id,employeeId:t.employeeId,approvedRegularMinutes:input.approvedRegularMinutes,approvedOtMinutes:ot})];
   });
   return send(200,updated);
  }

  if(path==='/api/hr/payroll-runs'&&method==='GET'){
   if(!(isHr(user)||isFin(user)||hasRole(user,'manager')||deptEntity(user)))return deny();
   const [runs,policies]=await Promise.all([store.list('payrollRuns'),store.list('hrPolicies')]);
   const empFilter=url.searchParams.get('employerEntityId');
   let rows=runs;
   if(empFilter)rows=rows.filter(r=>r.employerEntityId===empFilter);
   if(hasRole(user,'manager')&&!isHr(user)&&!isFin(user)){
    rows=rows.filter(r=>r.employerEntityId==='principal');
   }else if(deptEntity(user)&&!isHr(user)&&!isFin(user)){
    const d=deptEntity(user);rows=rows.filter(r=>r.employerEntityId===d);
   }
   const projected=rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(r=>{
    const pol=policies.find(p=>p.id===r.employerEntityId);
    const localBranch=hasRole(user,'manager')&&r.employerEntityId==='principal';
    const localDept=deptEntity(user)===r.employerEntityId;
    if(pol?.headOfficeSharing==='summary-only'&&!localBranch&&!localDept){
     const {lines,...rest}=r;
     return {...rest,lines:[],summaryOnly:true};
    }
    return {...r,summaryOnly:false};
   });
   return send(200,projected);
  }

  if(path==='/api/hr/payroll-runs'&&method==='POST'){
   if(!(isHr(user)||hasRole(user,'manager')))return deny();
   const input=await body(req);
   const ent=await store.get('entities',input.employerEntityId);
   if(!ent)return send(404,{error:'Employer entity not found'});
   assertMonth(input.period);
   const cutoffLabel=assertText(input.cutoffLabel,2,20,'cutoffLabel');
   if(!/^[a-zA-Z0-9-]+$/.test(cutoffLabel))throw Error('cutoffLabel must be letters, digits and dashes');
   assertReason(input);
   const pol=await store.get('hrPolicies',ent.id);
   if(pol?.payrollMode==='external')throw fail(409,'Employer uses external payroll; submit an external payroll summary report instead');
   if(pol?.payrollMode==='franchise-managed'&&!hasRole(user,'manager'))return deny();
   if(pol?.payrollMode==='central'&&!isHr(user))return deny();
   if(hasRole(user,'manager')&&!isHr(user)&&ent.id!=='principal')return deny();

   const runId=`pay__${ent.id}__${input.period}__${cutoffLabel}`;
   const [emps,allTs]=await Promise.all([store.list('employees'),store.list('timesheets')]);
   const approvedTs=allTs.filter(t=>t.employerEntityId===ent.id&&t.period===input.period&&t.status==='approved');
   if(!approvedTs.length)throw fail(409,`No approved timesheets found for ${ent.id} in ${input.period}`);

   const lines=approvedTs.map(t=>{
    const emp=emps.find(e=>e.id===t.employeeId);
    if(!emp)throw fail(404,`Employee ${t.employeeId} not found`);
    return computePayrollLine(emp,t.approvedRegularMinutes,t.approvedOtMinutes||0);
   });
   const totalGrossCentavos=lines.reduce((s,l)=>s+l.grossCentavos,0);
   const totalDeductionsCentavos=lines.reduce((s,l)=>s+l.deductionsCentavos,0);
   const totalNetPayCentavos=lines.reduce((s,l)=>s+l.netPayCentavos,0);
   const totalEmployerContribCentavos=lines.reduce((s,l)=>s+l.employerContribCentavos,0);
   const totalApprovedMinutes=lines.reduce((s,l)=>s+l.approvedRegularMin+l.approvedOtMin,0);

   let runDoc=null;
   await store.commit([['payrollRuns',runId]],([existing])=>{
    if(existing)throw fail(409,`Payroll run ${runId} already exists for this employer and cutoff`);
    runDoc={
     id:runId,employerEntityId:ent.id,payrollMode:pol?.payrollMode||'central',period:input.period,cutoffLabel,
     employeeCount:lines.length,totalApprovedMinutes,totalGrossCentavos,totalDeductionsCentavos,totalNetPayCentavos,totalEmployerContribCentavos,
     lines,status:'draft',payslipsReleased:false,financePosted:false,statutoryStatus:'illustrative-not-configured',
     preparedBy:user.id,reason:input.reason.trim(),createdAt:now
    };
    return [{c:'payrollRuns',id:runId,create:true,data:runDoc},auditWrite('hr.payroll.created',user.id,now,{runId,employerEntityId:ent.id,period:input.period,totalGrossCentavos})];
   });
   return send(201,runDoc);
  }

  m=match(/^\/api\/hr\/payroll-runs\/([a-zA-Z0-9_-]+)\/approve$/);
  if(m&&method==='POST'){
   const pre=await store.get('payrollRuns',m[1]);
   if(!pre)return send(404,{error:'Payroll run not found'});
   const allowLocalFranchise=pre.payrollMode==='franchise-managed'&&(hasRole(user,'superadmin')||hasRole(user,'manager'));
   const allowCentral=pre.payrollMode==='central'&&isHr(user);
   if(!(allowCentral||allowLocalFranchise))return deny();
   await store.commit([['payrollRuns',pre.id]],([r])=>{
    if(!r)throw fail(404,'Payroll run not found');
    if(r.status!=='draft')throw fail(409,`Cannot approve payroll run in status ${r.status}`);
    if(r.preparedBy===user.id)throw fail(403,'A different authorizer must approve this payroll run (maker-checker)');
    return [{c:'payrollRuns',id:r.id,data:{...r,status:'approved',approvedBy:user.id,approvedAt:now}},outboxWrite({eventType:'payroll.approved',aggregateId:r.id,scope:{entityId:r.employerEntityId},payload:{period:r.period,totalNetPayCentavos:r.totalNetPayCentavos},createdAt:now}),auditWrite('hr.payroll.approved',user.id,now,{runId:r.id,employerEntityId:r.employerEntityId,totalNetPayCentavos:r.totalNetPayCentavos})];
   });
   return send(200,{id:pre.id,status:'approved'});
  }

  m=match(/^\/api\/hr\/payroll-runs\/([a-zA-Z0-9_-]+)\/release$/);
  if(m&&method==='POST'){
   const pre=await store.get('payrollRuns',m[1]);
   if(!pre)return send(404,{error:'Payroll run not found'});
   const allowLocalFranchise=pre.payrollMode==='franchise-managed'&&(hasRole(user,'superadmin')||hasRole(user,'manager'));
   const allowCentral=pre.payrollMode==='central'&&isHr(user);
   if(!(allowCentral||allowLocalFranchise))return deny();
   await store.commit([['payrollRuns',pre.id]],([r])=>{
    if(!r)throw fail(404,'Payroll run not found');
    if(r.status!=='approved')throw fail(409,'Payroll run must be approved before releasing payslips');
    return [{c:'payrollRuns',id:r.id,data:{...r,status:'released',payslipsReleased:true,releasedBy:user.id,releasedAt:now}},auditWrite('hr.payroll.released',user.id,now,{runId:r.id,employerEntityId:r.employerEntityId})];
   });
   return send(200,{id:pre.id,status:'released'});
  }

  m=match(/^\/api\/hr\/payroll-runs\/([a-zA-Z0-9_-]+)\/post-finance$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('payrollRuns',m[1]);
   if(!pre)return send(404,{error:'Payroll run not found'});
   if(pre.payrollMode!=='central')throw fail(409,'Franchise-managed or external payroll is isolated and not auto-posted to central group GL');
   const chart=await store.list('accountsChart');
   const journalId='gl-pay__'+pre.id;
   const periodId=`${pre.employerEntityId}__${pre.period}`;
   await store.commit([['payrollRuns',pre.id],['accountingPeriods',periodId],['glJournals',journalId]],([r,pLock,existingGl])=>{
    if(!r)throw fail(404,'Payroll run not found');
    if(!['approved','released'].includes(r.status))throw fail(409,'Payroll run must be approved before posting to Finance GL');
    if(r.financePosted||existingGl)throw fail(409,'Payroll run already posted to Finance GL');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${r.period} is closed for ${r.employerEntityId}`);
    const totalCost=r.totalGrossCentavos+r.totalEmployerContribCentavos;
    const date=r.period===manilaDate().slice(0,7)?manilaDate():`${r.period}-15`;
    const bal=assertBalancedLines([
     {accountCode:'6100',debitCentavos:totalCost,creditCentavos:0,memo:`Payroll gross + employer share (${r.id})`},
     {accountCode:'2100',debitCentavos:0,creditCentavos:totalCost,memo:`Payroll liabilities (${r.id})`}
    ],chart);
    return [
     {c:'glJournals',id:journalId,create:true,data:{id:journalId,entityId:r.employerEntityId,period:r.period,date,description:`Payroll accrual ${r.employerEntityId} (${r.period} ${r.cutoffLabel})`,sourceType:'payroll-accrual',sourceId:r.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'payrollRuns',id:r.id,data:{...r,financePosted:true,financeJournalId:journalId,financePostedBy:user.id,financePostedAt:now}},
     auditWrite('hr.payroll.posted_finance',user.id,now,{runId:r.id,journalId,entityId:r.employerEntityId,totalCost})
    ];
   });
   return send(200,{id:pre.id,financeJournalId:journalId});
  }

  if(path==='/api/hr/external-payroll-reports'&&method==='GET'){
   if(!(isHr(user)||isFin(user)||hasRole(user,'manager')||deptEntity(user)))return deny();
   return send(200,(await store.list('externalPayrollReports')).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)));
  }

  if(path==='/api/hr/external-payroll-reports'&&method==='POST'){
   if(!(isHr(user)||isFin(user)||hasRole(user,'manager')||deptEntity(user)))return deny();
   const input=await body(req);
   const ent=await store.get('entities',input.employerEntityId);
   if(!ent)return send(404,{error:'Employer entity not found'});
   assertMonth(input.period);
   const cutoffLabel=assertText(input.cutoffLabel,2,20,'cutoffLabel');
   if(!/^[a-zA-Z0-9-]+$/.test(cutoffLabel))throw Error('cutoffLabel must be letters, digits and dashes');
   if(!Number.isInteger(input.employeeCount)||input.employeeCount<=0)throw Error('employeeCount must be positive integer');
   if(!Number.isInteger(input.totalWorkedHours)||input.totalWorkedHours<0)throw Error('totalWorkedHours must be non-negative integer');
   if(!Number.isInteger(input.totalLaborCostCentavos)||input.totalLaborCostCentavos<=0)throw Error('totalLaborCostCentavos must be positive integer centavos');
   const referenceRef=assertText(input.referenceRef,2,100,'Reference');
   const declarationNote=assertText(input.declarationNote,5,300,'Declaration note');
   const repId=`extpay__${ent.id}__${input.period}__${cutoffLabel}`;
   let repDoc=null;
   await store.commit([['externalPayrollReports',repId]],([existing])=>{
    if(existing)throw fail(409,`External payroll summary ${repId} already submitted`);
    repDoc={
     id:repId,employerEntityId:ent.id,period:input.period,cutoffLabel,
     employeeCount:input.employeeCount,totalWorkedHours:input.totalWorkedHours,totalLaborCostCentavos:input.totalLaborCostCentavos,
     referenceRef,declarationNote,reportingOnly:true,glPosted:false,status:'reported-unverified',
     submittedBy:user.id,submittedAt:now
    };
    return [{c:'externalPayrollReports',id:repId,create:true,data:repDoc},auditWrite('hr.external_payroll.submitted',user.id,now,{repId,employerEntityId:ent.id,period:input.period})];
   });
   return send(201,repDoc);
  }

  if(path==='/api/hr/kpi/templates'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   return send(200,(await store.list('kpiTemplates')).sort((a,b)=>a.roleTitle.localeCompare(b.roleTitle)||b.version-a.version));
  }

  if(path==='/api/hr/kpi/templates'&&method==='POST'){
   if(!isHr(user))return deny();
   const input=await body(req);
   const roleTitle=assertText(input.roleTitle,2,60,'roleTitle');
   assertIsoDate(input.effectiveDate,'effectiveDate');
   if(input.effectiveDate<manilaDate())throw Error('KPI effectiveDate cannot be backdated');
   if(!Array.isArray(input.measures)||!input.measures.length||input.measures.length>10)throw Error('Provide 1 to 10 KPI measures');
   const measures=input.measures.map((it,idx)=>{
    const key=assertText(it.key||`m${idx+1}`,1,30,'Measure key').toLowerCase().replace(/[^a-z0-9_-]/g,'');
    const label=assertText(it.label,2,80,'Measure label');
    if(!Number.isInteger(it.weightBps)||it.weightBps<=0||it.weightBps>10000)throw Error(`Measure ${label}: invalid weightBps`);
    if(!Number.isInteger(it.targetValue)||it.targetValue<=0)throw Error(`Measure ${label}: targetValue must be positive integer`);
    if(!['higher','lower'].includes(it.direction))throw Error(`Measure ${label}: direction must be higher or lower`);
    return {key,label,weightBps:it.weightBps,targetValue:it.targetValue,direction:it.direction};
   });
   if(measures.reduce((s,m)=>s+m.weightBps,0)!==10000)throw Error('KPI weights must total 10000 bps (100%)');
   assertReason(input);
   const existing=await store.list('kpiTemplates');
   const maxV=existing.filter(t=>t.roleTitle===roleTitle).reduce((mx,t)=>Math.max(mx,t.version),0);
   const id=randomUUID();
   const tmpl={id,roleTitle,version:maxV+1,effectiveDate:input.effectiveDate,status:'draft',measures,reason:input.reason.trim(),createdBy:user.id,createdAt:now};
   await store.append([['kpiTemplates',tmpl],auditTuple('hr.kpi.template.created',user.id,now,{templateId:id,roleTitle,version:tmpl.version,effectiveDate:tmpl.effectiveDate})]);
   return send(201,tmpl);
  }

  m=match(/^\/api\/hr\/kpi\/templates\/([a-zA-Z0-9_-]+)\/publish$/);
  if(m&&method==='POST'){
   if(!isHr(user))return deny();
   const pre=await store.get('kpiTemplates',m[1]);
   if(!pre)return send(404,{error:'KPI template not found'});
   let updated=null;
   await store.commit([['kpiTemplates',pre.id]],([t])=>{
    if(!t)throw fail(404,'KPI template not found');
    if(t.status!=='draft')throw fail(409,'Only draft KPI templates can be published');
    updated={...t,status:'published',publishedBy:user.id,publishedAt:now};
    return [{c:'kpiTemplates',id:t.id,data:updated},auditWrite('hr.kpi.template.published',user.id,now,{templateId:t.id,roleTitle:t.roleTitle,version:t.version,effectiveDate:t.effectiveDate})];
   });
   return send(200,updated);
  }

  if(path==='/api/hr/kpi/evaluations'&&method==='GET'){
   if(!(isHr(user)||isBranchMgr(user)||deptEntity(user)))return deny();
   const [emps,evals]=await Promise.all([store.list('employees'),store.list('kpiEvaluations')]);
   const allowedIds=new Set(emps.filter(e=>canSeeEmp(user,e)).map(e=>e.id));
   return send(200,evals.filter(ev=>allowedIds.has(ev.employeeId)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  if(path==='/api/hr/kpi/evaluations'&&method==='POST'){
   const input=await body(req);
   const emp=await getEmp(input.employeeId);
   if(!emp)return send(404,{error:'Employee not found'});
   if(!canManageEmp(user,emp))return deny();
   assertMonth(input.period);
   const evaluationDate=input.evaluationDate||manilaDate();
   assertIsoDate(evaluationDate,'evaluationDate');
   const feedback=assertText(input.feedback||'Reviewed by supervisor',3,400,'Feedback');
   const templates=(await store.list('kpiTemplates')).filter(t=>t.roleTitle===emp.roleTitle&&t.status==='published'&&t.effectiveDate<=evaluationDate).sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||b.version-a.version);
   const tmpl=templates[0];
   if(!tmpl)throw fail(409,`No published KPI template effective for ${emp.roleTitle} on ${evaluationDate}`);
   const calc=computeKpiScoreBps(tmpl.measures,input.actuals||{});
   const id=randomUUID();
   const ev={
    id,employeeId:emp.id,employeeCode:emp.code,employeeName:emp.name,employerEntityId:emp.employerEntityId,roleTitle:emp.roleTitle,
    period:input.period,evaluationDate,templateId:tmpl.id,templateVersion:tmpl.version,templateEffectiveDate:tmpl.effectiveDate,
    measuresSnapshot:structuredClone(tmpl.measures),results:calc.results,scoreBps:calc.scoreBps,hasPendingReview:calc.hasPendingReview,
    feedback,status:'draft',immutableSnapshot:false,noAutomaticPayrollPenalty:true,createdBy:user.id,createdAt:now
   };
   await store.append([['kpiEvaluations',ev],auditTuple('hr.kpi.evaluation.created',user.id,now,{evaluationId:id,employeeId:emp.id,templateVersion:tmpl.version,scoreBps:ev.scoreBps})]);
   return send(201,ev);
  }

  m=match(/^\/api\/hr\/kpi\/evaluations\/([0-9a-f-]{36})\/publish$/);
  if(m&&method==='POST'){
   if(!isHr(user))return deny();
   const pre=await store.get('kpiEvaluations',m[1]);
   if(!pre)return send(404,{error:'KPI evaluation not found'});
   let updated=null;
   await store.commit([['kpiEvaluations',pre.id]],([ev])=>{
    if(!ev)throw fail(404,'KPI evaluation not found');
    if(ev.status!=='draft')throw fail(409,'Evaluation already published');
    if(ev.hasPendingReview)throw fail(409,'Resolve missing or pending KPI measures before publishing');
    updated={...ev,status:'published',immutableSnapshot:true,publishedBy:user.id,publishedAt:now};
    return [{c:'kpiEvaluations',id:ev.id,data:updated},outboxWrite({eventType:'kpi.published',aggregateId:ev.id,scope:{employeeId:ev.employeeId},payload:{templateVersion:ev.templateVersion,...(Number.isInteger(ev.scoreBps)?{scoreBps:ev.scoreBps}:{})},createdAt:now}),auditWrite('hr.kpi.evaluation.published',user.id,now,{evaluationId:ev.id,employeeId:ev.employeeId,templateVersion:ev.templateVersion,scoreBps:ev.scoreBps})];
   });
   return send(200,updated);
  }

  if(path==='/api/people/me'&&method==='GET'){
   const emps=await store.list('employees');
   const emp=emps.find(e=>e.accountId===user.id);
   if(!emp)return deny();
   const [sched,punches,corrs,reqs,ts,runs,evals]=await Promise.all([
    store.get('schedules','sched-'+emp.id),store.list('punches'),store.list('attendanceCorrections'),
    store.list('leaveOvertimeRequests'),store.list('timesheets'),store.list('payrollRuns'),store.list('kpiEvaluations')
   ]);
   const {pinHash,...cleanProfile}=emp;
   const myPayslips=runs.filter(r=>r.status==='released'&&r.payslipsReleased&&r.employerEntityId===emp.employerEntityId).map(r=>{
    const line=(r.lines||[]).find(l=>l.employeeId===emp.id);
    if(!line)return null;
    return {runId:r.id,period:r.period,cutoffLabel:r.cutoffLabel,employerEntityId:r.employerEntityId,releasedAt:r.releasedAt,...line};
   }).filter(Boolean).sort((a,b)=>b.releasedAt.localeCompare(a.releasedAt));

   return send(200,{
    profile:cleanProfile,
    schedule:sched,
    punches:punches.filter(p=>p.employeeId===emp.id).sort((a,b)=>b.timestamp.localeCompare(a.timestamp)).map(({photoDataUrl,...meta})=>({...meta,hasPhoto:Boolean(photoDataUrl)})),
    corrections:corrs.filter(c=>c.employeeId===emp.id).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)),
    requests:reqs.filter(r=>r.employeeId===emp.id).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)),
    timesheets:ts.filter(t=>t.employeeId===emp.id).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),
    payslips:myPayslips,
    kpiEvaluations:evals.filter(ev=>ev.employeeId===emp.id&&ev.status==='published').sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt))
   });
  }

  m=match(/^\/api\/people\/kpi\/([0-9a-f-]{36})\/respond$/);
  if(m&&method==='POST'){
   const emps=await store.list('employees');
   const emp=emps.find(e=>e.accountId===user.id);
   if(!emp)return deny();
   const pre=await store.get('kpiEvaluations',m[1]);
   if(!pre)return send(404,{error:'KPI evaluation not found'});
   if(pre.employeeId!==emp.id||pre.status!=='published')return deny();
   const input=await body(req);
   if(!['acknowledge','request-review'].includes(input.action))throw Error('action must be acknowledge or request-review');
   const note=input.action==='request-review'?assertText(input.note,5,300,'Review request note'):(typeof input.note==='string'?input.note.trim():'Acknowledged');
   await store.commit([['kpiEvaluations',pre.id]],([ev])=>{
    if(!ev)throw fail(404,'KPI evaluation not found');
    if(ev.employeeId!==emp.id||ev.status!=='published')throw fail(403,'Forbidden');
    return [
     {c:'kpiEvaluations',id:ev.id,data:{...ev,employeeResponse:{action:input.action,note,respondedAt:now,respondedBy:user.id}}},
     auditWrite('people.kpi.'+input.action,user.id,now,{evaluationId:ev.id,employeeId:emp.id,note})
    ];
   });
   return send(200,{id:pre.id,action:input.action});
  }

  if(path==='/api/hr/jobs'&&method==='GET'){
   if(!isHr(user))return deny();
   return send(200,(await store.list('jobPostings')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  if(path==='/api/hr/jobs'&&method==='POST'){
   if(!isHr(user))return deny();
   const input=await body(req);
   const title=assertText(input.title,2,80,'Job title');
   const ent=await store.get('entities',input.employerEntityId);
   if(!ent)throw Error('Unknown employerEntityId');
   if(!['entity','branch'].includes(input.workplaceType))throw Error('workplaceType must be entity or branch');
   if(input.workplaceType==='branch'&&!branches.some(b=>b.id===input.workplaceId))throw Error('Unknown branch workplaceId');
   if(input.workplaceType==='entity'&&!(await store.get('entities',input.workplaceId)))throw Error('Unknown entity workplaceId');
   if(!Number.isInteger(input.openings)||input.openings<1||input.openings>50)throw Error('openings must be integer 1–50');
   if(!Number.isInteger(input.hourlyRateCentavos)||input.hourlyRateCentavos<=0||input.hourlyRateCentavos>5000000)throw Error('hourlyRateCentavos must be positive integer centavos');
   assertReason(input);
   const doc={id:'job-'+randomUUID().slice(0,8),title,employerEntityId:ent.id,workplaceType:input.workplaceType,workplaceId:input.workplaceId,openings:input.openings,remainingOpenings:input.openings,hourlyRateCentavos:input.hourlyRateCentavos,status:'open',reason:input.reason.trim(),createdBy:user.id,createdAt:now};
   await store.append([['jobPostings',doc],auditTuple('hr.job.created',user.id,now,{jobId:doc.id,title:doc.title,employerEntityId:doc.employerEntityId,openings:doc.openings})]);
   return send(201,doc);
  }

  if(path==='/api/hr/applicants'&&method==='GET'){
   if(!isHr(user))return deny();
   const jobId=url.searchParams.get('jobId');
   const rows=(await store.list('applicants')).filter(a=>!jobId||a.jobId===jobId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
   return send(200,rows);
  }

  if(path==='/api/hr/applicants'&&method==='POST'){
   if(!isHr(user))return deny();
   const input=await body(req);
   const job=await store.get('jobPostings',input.jobId);
   if(!job)return send(404,{error:'Job posting not found'});
   if(job.status!=='open')return send(409,{error:'Job posting is closed'});
   const fullName=assertText(input.fullName,2,80,'Full name');
   const contactNote=typeof input.contactNote==='string'&&input.contactNote.trim()?input.contactNote.trim().slice(0,120):'';
   const doc={id:'app-'+randomUUID().slice(0,8),jobId:job.id,jobTitle:job.title,employerEntityId:job.employerEntityId,workplaceType:job.workplaceType,workplaceId:job.workplaceId,fullName,...(contactNote?{contactNote}:{}),stage:'applied',notes:[],createdBy:user.id,createdAt:now};
   await store.append([['applicants',doc],auditTuple('hr.applicant.added',user.id,now,{applicantId:doc.id,jobId:job.id})]);
   return send(201,doc);
  }

  m=match(/^\/api\/hr\/applicants\/([a-zA-Z0-9_-]+)\/stage$/);
  if(m&&method==='POST'){
   if(!isHr(user))return deny();
   const input=await body(req);
   if(!['applied','screening','interview','offer','rejected'].includes(input.stage))throw Error('Invalid applicant stage');
   const note=typeof input.note==='string'&&input.note.trim()?input.note.trim().slice(0,240):'';
   const pre=await store.get('applicants',m[1]);
   if(!pre)return send(404,{error:'Applicant not found'});
   let updated=null;
   await store.commit([['applicants',pre.id]],([a])=>{
    if(!a)throw fail(404,'Applicant not found');
    if(a.stage==='hired')throw fail(409,'Hired applicant stage cannot be modified');
    const nextNotes=note?[...(a.notes||[]),{stage:input.stage,note,by:user.id,at:now}]:(a.notes||[]);
    updated={...a,stage:input.stage,notes:nextNotes,updatedBy:user.id,updatedAt:now};
    return [{c:'applicants',id:a.id,data:updated},auditWrite('hr.applicant.staged',user.id,now,{applicantId:a.id,stage:input.stage})];
   });
   return send(200,updated);
  }

  m=match(/^\/api\/hr\/applicants\/([a-zA-Z0-9_-]+)\/hire$/);
  if(m&&method==='POST'){
   if(!isHr(user))return deny();
   const input=await body(req);
   const employeeId=assertText(input.employeeId,3,40,'Employee ID').toLowerCase();
   if(!/^[a-z0-9-]+$/.test(employeeId))throw Error('Employee ID must be lowercase letters, digits and dashes');
   const employeeCode=assertText(input.employeeCode,3,20,'Employee code').toUpperCase();
   if(typeof input.pin!=='string'||!/^\d{4,8}$/.test(input.pin))throw Error('PIN must be 4–8 digits');
   assertReason(input);
   const pre=await store.get('applicants',m[1]);
   if(!pre)return send(404,{error:'Applicant not found'});
   let hiredApp=null,cleanEmp=null;
   await store.commit([['applicants',pre.id],['jobPostings',pre.jobId],['employees',employeeId]],([a,job,existingEmp])=>{
    if(!a)throw fail(404,'Applicant not found');
    if(a.stage==='hired')throw fail(409,'Applicant already hired');
    if(a.stage!=='offer')throw fail(409,'Applicant must be in offer stage before hiring');
    if(existingEmp)throw fail(409,'Employee ID already exists');
    const emp={
     id:employeeId,code:employeeCode,name:a.fullName,accountId:null,
     employerEntityId:a.employerEntityId,workplaceType:a.workplaceType,workplaceId:a.workplaceId,
     roleTitle:job?.title||a.jobTitle,hourlyRateCentavos:job?.hourlyRateCentavos||10000,
     pinHash:hashPin(input.pin),status:'active',hiredFromApplicantId:a.id,createdAt:now,createdBy:user.id
    };
    const {pinHash,...safe}=emp;
    cleanEmp=safe;
    hiredApp={...a,stage:'hired',hiredEmployeeId:emp.id,hiredBy:user.id,hiredAt:now};
    const writes=[
     {c:'employees',id:emp.id,create:true,data:emp},
     {c:'applicants',id:a.id,data:hiredApp},
     auditWrite('hr.applicant.hired',user.id,now,{applicantId:a.id,employeeId:emp.id,employeeCode:emp.code,jobId:a.jobId,reason:input.reason.trim()})
    ];
    if(job){
     const rem=Math.max(0,(job.remainingOpenings??job.openings)-1);
     writes.push({c:'jobPostings',id:job.id,data:{...job,remainingOpenings:rem,status:rem<=0?'closed':'open',updatedAt:now}});
    }
    return writes;
   });
   return send(201,{applicant:hiredApp,employee:cleanEmp});
  }

  if(path==='/api/hr/analytics'&&method==='GET'){
   if(!isHr(user))return deny();
   const empFilter=url.searchParams.get('employerEntityId');
   const [emps,jobs,apps,punches,evals,entityList]=await Promise.all([
    store.list('employees'),store.list('jobPostings'),store.list('applicants'),store.list('punches'),store.list('kpiEvaluations'),store.list('entities')
   ]);
   const filteredEmps=empFilter?emps.filter(e=>e.employerEntityId===empFilter):emps;
   const byEmployer=entityList.map(ent=>{
    const mine=filteredEmps.filter(e=>e.employerEntityId===ent.id);
    const sumRate=mine.reduce((s,e)=>s+(e.hourlyRateCentavos||0),0);
    return {employerEntityId:ent.id,employerName:ent.name,headcount:mine.length,activeCount:mine.filter(e=>e.status==='active').length,avgHourlyRateCentavos:mine.length?Math.floor((sumRate+Math.floor(mine.length/2))/mine.length):0};
   }).filter(x=>!empFilter||x.employerEntityId===empFilter);
   const byBranch=branches.map(b=>({branchId:b.id,branchName:b.name,headcount:filteredEmps.filter(e=>e.workplaceType==='branch'&&e.workplaceId===b.id).length})).filter(x=>x.headcount>0);
   const applicantsByStage={applied:0,screening:0,interview:0,offer:0,hired:0,rejected:0};
   const scopedApps=empFilter?apps.filter(a=>a.employerEntityId===empFilter):apps;
   for(const a of scopedApps)if(applicantsByStage[a.stage]!==undefined)applicantsByStage[a.stage]++;
   const scopedJobs=empFilter?jobs.filter(j=>j.employerEntityId===empFilter):jobs;
   const todayStr=manilaDate();
   const empIds=new Set(filteredEmps.map(e=>e.id));
   const punchesToday=punches.filter(p=>empIds.has(p.employeeId)&&p.timestamp&&manilaDate(new Date(p.timestamp))===todayStr).length;
   const pubEvals=evals.filter(ev=>ev.status==='published'&&empIds.has(ev.employeeId)&&Number.isInteger(ev.scoreBps));
   const sumKpi=pubEvals.reduce((s,ev)=>s+ev.scoreBps,0);
   const avgKpiScoreBps=pubEvals.length?Math.floor((sumKpi+Math.floor(pubEvals.length/2))/pubEvals.length):null;
   return send(200,{
    totalEmployees:filteredEmps.length,
    activeEmployees:filteredEmps.filter(e=>e.status==='active').length,
    byEmployer,
    byBranch,
    openJobsCount:scopedJobs.filter(j=>j.status==='open').length,
    applicantsByStage,
    punchesToday,
    publishedKpiCount:pubEvals.length,
    avgKpiScoreBps
   });
  }

  return false;
 };
}
