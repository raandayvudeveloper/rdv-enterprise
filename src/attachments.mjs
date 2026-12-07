import {createHash,randomUUID} from 'node:crypto';
import {branches,entities,branchScope,grantRoles,hasRole} from './domain.mjs';

const allowedMimes=['image/png','image/jpeg','image/webp','application/pdf'];
const maxBytes=65536;
const validModules=['brand','holdings','capital','customer','finance','hr','commissary','logistics','realestate','cafe','catalog','people','investor','rewards','ops'];

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

export function validateMagicBytes(mimeType,buf){
 if(!allowedMimes.includes(mimeType))throw Error('Unsupported MIME type; allowed: image/png, image/jpeg, image/webp, application/pdf');
 if(!Buffer.isBuffer(buf)||buf.length<4||buf.length>maxBytes)throw Error(`Attachment binary size must be 1–${maxBytes} bytes`);
 if(mimeType==='image/png'){
  if(!(buf[0]===0x89&&buf[1]===0x50&&buf[2]===0x4e&&buf[3]===0x47))throw Error('File header does not match image/png magic bytes');
  return;
 }
 if(mimeType==='image/jpeg'){
  if(!(buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff))throw Error('File header does not match image/jpeg magic bytes');
  return;
 }
 if(mimeType==='image/webp'){
  if(buf.length<12||buf.subarray(0,4).toString('ascii')!=='RIFF'||buf.subarray(8,12).toString('ascii')!=='WEBP')throw Error('File header does not match image/webp magic bytes');
  return;
 }
 if(mimeType==='application/pdf'){
  if(buf.subarray(0,5).toString('ascii')!=='%PDF-')throw Error('File header does not match application/pdf magic bytes');
 }
}

export function canAccessAttachmentScope(user,{scopeType,scopeId,moduleId}){
 if(moduleId==='customer'){
  return hasRole(user,'superadmin')||hasRole(user,'marketing');
 }
 if(scopeType==='owner'){
  return scopeId===user.id;
 }
 if(scopeType==='branch'){
  if(!branches.some(b=>b.id===scopeId))return false;
  if(hasRole(user,'superadmin')||hasRole(user,'commissary')||hasRole(user,'finance'))return true;
  return grantRoles(user).some(r=>['gm','manager','cashier'].includes(r))&&branchScope(user).includes(scopeId);
 }
 if(scopeType==='entity'){
  if(!entities.some(e=>e.id===scopeId))return false;
  if(hasRole(user,'superadmin')||hasRole(user,'finance')||hasRole(user,'hr'))return true;
  if(scopeId==='commissary'&&hasRole(user,'commissary'))return true;
  if(scopeId==='logistics'&&hasRole(user,'logistics'))return true;
  if(scopeId==='realestate'&&hasRole(user,'realestate'))return true;
  if((scopeId==='holdings'||scopeId==='capital')&&hasRole(user,'capital'))return true;
  return false;
 }
 return false;
}

export function attachmentRoutes({store,json,body,denied}){
 const auditTuple=(action,actor,now,details)=>['audit',{id:randomUUID(),action,actor,createdAt:now,details}];
 const metaOf=({dataBase64,...rest})=>rest;

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async(msg='Not authorized for private attachment scope')=>{await denied(user,req,path);return send(403,{error:msg});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/attachments'&&method==='GET'){
   const moduleId=url.searchParams.get('moduleId');
   const scopeId=url.searchParams.get('scopeId');
   if(moduleId==='customer'&&!(hasRole(user,'superadmin')||hasRole(user,'marketing')))return deny('Customer Intelligence attachments are restricted to Marketing and Superadmin');
   const all=(await store.list('attachments')).filter(a=>canAccessAttachmentScope(user,a)&&(!moduleId||a.moduleId===moduleId)&&(!scopeId||a.scopeId===scopeId)).sort((a,b)=>b.uploadedAt.localeCompare(a.uploadedAt)).map(metaOf);
   return send(200,all);
  }

  if(path==='/api/attachments'&&method==='POST'){
   const input=await body(req);
   if(!validModules.includes(input.moduleId))throw Error('Invalid moduleId');
   if(!['branch','entity','owner'].includes(input.scopeType))throw Error('scopeType must be branch, entity, or owner');
   const scopeId=assertText(input.scopeId,2,60,'scopeId');
   if(input.scopeType==='branch'&&!branches.some(b=>b.id===scopeId))throw Error('Unknown branch scopeId');
   if(input.scopeType==='entity'&&!entities.some(e=>e.id===scopeId))throw Error('Unknown entity scopeId');
   if(!canAccessAttachmentScope(user,{scopeType:input.scopeType,scopeId,moduleId:input.moduleId}))return deny();

   const fileName=assertText(input.fileName,3,120,'fileName').replace(/[/\\]/g,'_');
   const mimeType=String(input.mimeType||'').trim().toLowerCase();
   const rawB64=typeof input.dataBase64==='string'?input.dataBase64.replace(/\s+/g,''):'';
   if(!rawB64||!/^[A-Za-z0-9+/=]+$/.test(rawB64))throw Error('Valid base64 attachment dataBase64 is required');
   const buf=Buffer.from(rawB64,'base64');
   validateMagicBytes(mimeType,buf);
   const retentionDays=input.retentionDays===undefined?365:Number(input.retentionDays);
   if(!Number.isInteger(retentionDays)||retentionDays<30||retentionDays>3650)throw Error('retentionDays must be integer 30–3650');

   const sha256=createHash('sha256').update(buf).digest('hex');
   const retentionUntil=new Date(Date.now()+retentionDays*86400000).toISOString().slice(0,10);
   const doc={
    id:'att-'+randomUUID().slice(0,12),
    moduleId:input.moduleId,
    scopeType:input.scopeType,
    scopeId,
    fileName,
    mimeType,
    sizeBytes:buf.length,
    sha256,
    scanStatus:'local-magic-byte-verified',
    storageMode:'private-local-vault',
    retentionDays,
    retentionUntil,
    dataBase64:buf.toString('base64'),
    uploadedBy:user.id,
    uploadedAt:now
   };
   await store.append([['attachments',doc],auditTuple('attachment.uploaded',user.id,now,{attachmentId:doc.id,moduleId:doc.moduleId,scopeType:doc.scopeType,scopeId:doc.scopeId,mimeType:doc.mimeType,sizeBytes:doc.sizeBytes,sha256})]);
   return send(201,metaOf(doc));
  }

  const m=match(/^\/api\/attachments\/([a-zA-Z0-9_-]+)\/content$/);
  if(m&&method==='GET'){
   const doc=await store.get('attachments',m[1]);
   if(!doc||!canAccessAttachmentScope(user,doc))return deny('Not authorized to access this private attachment');
   await store.append([auditTuple('attachment.accessed',user.id,now,{attachmentId:doc.id,moduleId:doc.moduleId,scopeType:doc.scopeType,scopeId:doc.scopeId})]);
   return send(200,{
    id:doc.id,fileName:doc.fileName,mimeType:doc.mimeType,sha256:doc.sha256,
    sizeBytes:doc.sizeBytes,scanStatus:doc.scanStatus,retentionUntil:doc.retentionUntil,
    dataBase64:doc.dataBase64
   });
  }

  return false;
 };
}
