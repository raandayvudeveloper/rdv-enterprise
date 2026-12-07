import {randomUUID} from 'node:crypto';
import {assertReason,hasRole} from './domain.mjs';

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

export function outboxWrite({eventType,aggregateId,version=1,scope={},payload={},correlationId=null,createdAt}){
 const id=randomUUID();
 return {
  c:'outbox',
  id,
  create:true,
  data:{
   id,
   eventType,
   aggregateId:String(aggregateId),
   version,
   scope:scope||{},
   payload:payload||{},
   correlationId:correlationId||randomUUID(),
   status:'pending',
   attempts:0,
   maxAttempts:3,
   lastError:null,
   createdAt:createdAt||new Date().toISOString(),
   processedAt:null
  }
 };
}

export function outboxRoutes({store,json,body,fail,denied}){
 const isAdmin=user=>hasRole(user,'superadmin');
 const auditDoc=(action,actor,now,details)=>({id:randomUUID(),action,actor,createdAt:now,details});
 const auditWrite=(action,actor,now,details)=>{const d=auditDoc(action,actor,now,details);return {c:'audit',id:d.id,create:true,data:d};};

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Superadmin access required for outbox operations'});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/ops/outbox'&&method==='GET'){
   if(!isAdmin(user))return deny();
   const status=url.searchParams.get('status')||'all';
   if(!['all','pending','processed','dead-letter','reconciled'].includes(status))throw Error('Invalid outbox status filter');
   const all=(await store.list('outbox')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
   const summary={
    total:all.length,
    pending:all.filter(e=>e.status==='pending').length,
    processed:all.filter(e=>e.status==='processed').length,
    deadLetter:all.filter(e=>e.status==='dead-letter').length,
    reconciled:all.filter(e=>e.status==='reconciled').length
   };
   const events=(status==='all'?all:all.filter(e=>e.status===status)).slice(0,200);
   return send(200,{summary,events});
  }

  if(path==='/api/ops/outbox/process'&&method==='POST'){
   if(!isAdmin(user))return deny();
   const input=await body(req);
   const consumerId=typeof input.consumerId==='string'&&input.consumerId.trim()?input.consumerId.trim().slice(0,64):'local-audit-projector';
   const simulateFailureEventId=typeof input.simulateFailureEventId==='string'&&input.simulateFailureEventId.trim()?input.simulateFailureEventId.trim():null;
   const maxBatch=input.maxBatch===undefined?50:Number(input.maxBatch);
   if(!Number.isInteger(maxBatch)||maxBatch<1||maxBatch>50)throw Error('maxBatch must be integer 1–50');

   const pending=(await store.list('outbox')).filter(e=>e.status==='pending').sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).slice(0,maxBatch);
   let processedCount=0,deduplicatedCount=0,failedCount=0,deadLetterCount=0;

   for(const ev of pending){
    const deliveryKey=`${ev.id}__${consumerId}`;
    await store.commit([['outbox',ev.id],['outboxDeliveries',deliveryKey]],([cur,deliv])=>{
     if(!cur||cur.status!=='pending')return [];
     if(deliv){
      deduplicatedCount++;
      return [{c:'outbox',id:cur.id,data:{...cur,status:'processed',processedAt:now,lastError:null}}];
     }
     if(simulateFailureEventId&&simulateFailureEventId===cur.id){
      failedCount++;
      const nextAttempts=(cur.attempts||0)+1;
      const exhausted=nextAttempts>=(cur.maxAttempts||3);
      if(exhausted){
       deadLetterCount++;
       return [
        {c:'outbox',id:cur.id,data:{...cur,status:'dead-letter',attempts:nextAttempts,lastError:'Simulated consumer failure (exhausted retries)'}},
        auditWrite('ops.outbox.deadletter',user.id,now,{eventId:cur.id,eventType:cur.eventType,attempts:nextAttempts})
       ];
      }
      return [{c:'outbox',id:cur.id,data:{...cur,attempts:nextAttempts,lastError:'Simulated consumer failure'}}];
     }
     processedCount++;
     return [
      {c:'outboxDeliveries',id:deliveryKey,create:true,data:{id:deliveryKey,eventId:cur.id,eventType:cur.eventType,consumerId,deliveredAt:now}},
      {c:'outbox',id:cur.id,data:{...cur,status:'processed',attempts:(cur.attempts||0)+1,processedAt:now,lastError:null}}
     ];
    });
   }
   return send(200,{consumerId,processedCount,deduplicatedCount,failedCount,deadLetterCount});
  }

  let m=match(/^\/api\/ops\/outbox\/([0-9a-f-]{36})\/retry$/);
  if(m&&method==='POST'){
   if(!isAdmin(user))return deny();
   const input=await body(req);assertReason(input);
   const pre=await store.get('outbox',m[1]);
   if(!pre)return send(404,{error:'Outbox event not found'});
   let updated=null;
   await store.commit([['outbox',pre.id]],([ev])=>{
    if(!ev)throw fail(404,'Outbox event not found');
    if(ev.status!=='dead-letter')throw fail(409,'Only dead-letter events can be retried');
    updated={...ev,status:'pending',attempts:0,lastError:null,requeuedBy:user.id,requeuedAt:now,requeueReason:input.reason.trim()};
    return [{c:'outbox',id:ev.id,data:updated},auditWrite('ops.outbox.requeued',user.id,now,{eventId:ev.id,eventType:ev.eventType,reason:input.reason.trim()})];
   });
   return send(200,updated);
  }

  m=match(/^\/api\/ops\/outbox\/([0-9a-f-]{36})\/reconcile$/);
  if(m&&method==='POST'){
   if(!isAdmin(user))return deny();
   const input=await body(req);assertReason(input);
   const resolution=assertText(input.resolution,5,300,'Resolution');
   const pre=await store.get('outbox',m[1]);
   if(!pre)return send(404,{error:'Outbox event not found'});
   let updated=null;
   await store.commit([['outbox',pre.id]],([ev])=>{
    if(!ev)throw fail(404,'Outbox event not found');
    if(ev.status!=='dead-letter')throw fail(409,'Only dead-letter events can be reconciled');
    updated={...ev,status:'reconciled',reconciledBy:user.id,reconciledAt:now,resolution,reason:input.reason.trim()};
    return [{c:'outbox',id:ev.id,data:updated},auditWrite('ops.outbox.reconciled',user.id,now,{eventId:ev.id,eventType:ev.eventType,resolution,reason:input.reason.trim()})];
   });
   return send(200,updated);
  }

  return false;
 };
}
