import {createHash,createHmac,timingSafeEqual} from 'node:crypto';

const OFFLINE_SIGNING_KEY=process.env.RDV_OFFLINE_KEY||'rdv-local-dev-offline-signing-key-v1';

function canonicalize(value){
 if(Array.isArray(value))return value.map(canonicalize);
 if(value&&typeof value==='object'){
  const out={};
  for(const k of Object.keys(value).sort())out[k]=canonicalize(value[k]);
  return out;
 }
 return value;
}

export function computeSnapshotDigest(payload){
 const subset={
  branchId:payload?.branchId||'',
  businessDate:payload?.businessDate||'',
  items:payload?.items||[],
  prices:payload?.prices||[],
  boms:payload?.boms||[],
  terminals:payload?.terminals||[]
 };
 return createHash('sha256').update(JSON.stringify(canonicalize(subset))).digest('hex');
}

export function signCatalogSnapshot(payload){
 const catalogDigest=computeSnapshotDigest(payload);
 const signature=createHmac('sha256',OFFLINE_SIGNING_KEY).update(catalogDigest).digest('hex');
 return {...payload,catalogDigest,signature};
}

export function verifyCatalogSnapshotSignature(snapshot){
 if(!snapshot||typeof snapshot!=='object')return false;
 if(typeof snapshot.catalogDigest!=='string'||typeof snapshot.signature!=='string')return false;
 try{
  const expectedDigest=computeSnapshotDigest(snapshot);
  if(expectedDigest!==snapshot.catalogDigest)return false;
  const expectedSig=createHmac('sha256',OFFLINE_SIGNING_KEY).update(expectedDigest).digest('hex');
  const a=Buffer.from(expectedSig,'hex'),b=Buffer.from(snapshot.signature,'hex');
  if(a.length!==b.length)return false;
  return timingSafeEqual(a,b);
 }catch{
  return false;
 }
}

export function verifyCatalogSnapshot(snapshot,nowIso=new Date().toISOString()){
 if(!snapshot||typeof snapshot!=='object')return false;
 if(typeof snapshot.expiresAt==='string'&&snapshot.expiresAt<=nowIso)return false;
 return verifyCatalogSnapshotSignature(snapshot);
}

export function sortOfflineEvents(events){
 return [...events].sort((a,b)=>
  String(a.clientCapturedAt||'').localeCompare(String(b.clientCapturedAt||''))
  ||String(a.saleId||'').localeCompare(String(b.saleId||''))
 );
}
