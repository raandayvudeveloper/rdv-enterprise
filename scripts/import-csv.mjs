import {copyFile,mkdir,readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {branches,entities} from '../src/domain.mjs';
import {balancesFrom,balanceDocId} from '../src/catalog.mjs';
import {assertBalancedLines} from '../src/finance.mjs';
import {hashPin} from '../src/hr.mjs';
import {evaluateReadinessSnapshot} from '../src/readiness.mjs';
import {openStore} from '../src/store.mjs';

function arg(name,fallback){
 const i=process.argv.indexOf(name);
 return i>=0&&i+1<process.argv.length?process.argv[i+1]:fallback;
}

function hasFlag(name){
 return process.argv.includes(name);
}

export function parseCsv(text){
 const lines=String(text||'').replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n').filter(l=>l.trim().length>0);
 if(!lines.length)return [];
 const parseRow=line=>{
  const cells=[];let cur='',inQuotes=false;
  for(let i=0;i<line.length;i+=1){
   const ch=line[i];
   if(inQuotes){
    if(ch==='"'&&line[i+1]==='"'){cur+='"';i+=1;}
    else if(ch==='"')inQuotes=false;
    else cur+=ch;
   }else{
    if(ch==='"')inQuotes=true;
    else if(ch===','){cells.push(cur.trim());cur='';}
    else cur+=ch;
   }
  }
  cells.push(cur.trim());
  return cells;
 };
 const headers=parseRow(lines[0]);
 return lines.slice(1).map((line,idx)=>{
  const vals=parseRow(line);
  const obj={_row:idx+2};
  headers.forEach((h,i)=>{obj[h]=vals[i]??'';});
  return obj;
 });
}

function parseNonNegInt(raw){
 if(typeof raw!=='string'||!/^\d+$/.test(raw.trim()))return null;
 const n=Number(raw.trim());
 return Number.isSafeInteger(n)?n:null;
}

export async function importMigrationCsv({
 mode='demo',
 dataDir='.local',
 itemsPath='samples/migration/loyverse-items.csv',
 stockPath='samples/migration/erpnext-stock.csv',
 tbPath='samples/migration/erpnext-opening-tb.csv',
 employeesPath=null,
 apply=false
}={}){
 const [itemsRaw,stockRaw,tbRaw,empRaw]=await Promise.all([
  readFile(resolve(itemsPath),'utf8'),
  readFile(resolve(stockPath),'utf8'),
  readFile(resolve(tbPath),'utf8'),
  employeesPath?readFile(resolve(employeesPath),'utf8'):Promise.resolve(null)
 ]);

 const errors=[];
 const itemRows=parseCsv(itemsRaw);
 const stockRows=parseCsv(stockRaw);
 const tbRows=parseCsv(tbRaw);
 const empRows=empRaw?parseCsv(empRaw):[];

 const branchIds=new Set(branches.map(b=>b.id));
 const entityIds=new Set(entities.map(e=>e.id));

 const itemIds=new Set();
 for(const r of itemRows){
  if(!/^[a-z0-9][a-z0-9-]{1,39}$/.test(r.itemId||''))errors.push(`Items row ${r._row}: invalid itemId "${r.itemId}"`);
  else if(itemIds.has(r.itemId))errors.push(`Items row ${r._row}: duplicate itemId "${r.itemId}"`);
  else itemIds.add(r.itemId);
  if(!r.name||r.name.length<2||r.name.length>80)errors.push(`Items row ${r._row}: invalid name "${r.name}"`);
  if(!['ingredient','packaging','finished'].includes(r.type))errors.push(`Items row ${r._row}: invalid type "${r.type}"`);
  if(!['g','pc'].includes(r.unit))errors.push(`Items row ${r._row}: invalid unit "${r.unit}"`);
  if(parseNonNegInt(r.priceCentavos)===null)errors.push(`Items row ${r._row}: priceCentavos must be non-negative integer`);
 }

 for(const r of stockRows){
  if(!branchIds.has(r.branchId))errors.push(`Stock row ${r._row}: unknown branchId "${r.branchId}"`);
  if(!itemIds.has(r.itemId))errors.push(`Stock row ${r._row}: itemId "${r.itemId}" missing from items CSV`);
  if(parseNonNegInt(r.openingQty)===null)errors.push(`Stock row ${r._row}: openingQty must be non-negative integer`);
 }

 const tbByEntity={};
 for(const r of tbRows){
  if(!entityIds.has(r.entityId))errors.push(`TB row ${r._row}: unknown entityId "${r.entityId}"`);
  if(!r.accountCode)errors.push(`TB row ${r._row}: missing accountCode`);
  const dr=parseNonNegInt(r.debitCentavos),cr=parseNonNegInt(r.creditCentavos);
  if(dr===null||cr===null)errors.push(`TB row ${r._row}: debitCentavos/creditCentavos must be integer centavos`);
  else{
   if(!tbByEntity[r.entityId])tbByEntity[r.entityId]={debitCentavos:0,creditCentavos:0,balanced:false,lines:[]};
   tbByEntity[r.entityId].debitCentavos+=dr;
   tbByEntity[r.entityId].creditCentavos+=cr;
   if(dr>0||cr>0)tbByEntity[r.entityId].lines.push({accountCode:r.accountCode,debitCentavos:dr,creditCentavos:cr,memo:'CSV opening TB import'});
  }
 }
 for(const [eid,totals] of Object.entries(tbByEntity)){
  totals.balanced=totals.debitCentavos===totals.creditCentavos;
  if(!totals.balanced)errors.push(`TB entity "${eid}" is imbalanced: debit=${totals.debitCentavos} credit=${totals.creditCentavos}`);
 }

 const empIds=new Set();
 for(const r of empRows){
  if(!/^[a-z0-9][a-z0-9-]{2,39}$/.test(r.employeeId||''))errors.push(`Employees row ${r._row}: invalid employeeId "${r.employeeId}"`);
  else if(empIds.has(r.employeeId))errors.push(`Employees row ${r._row}: duplicate employeeId "${r.employeeId}"`);
  else empIds.add(r.employeeId);
  if(!r.code||r.code.length<3)errors.push(`Employees row ${r._row}: missing code`);
  if(!r.name||r.name.length<2)errors.push(`Employees row ${r._row}: missing name`);
  if(!entityIds.has(r.employerEntityId))errors.push(`Employees row ${r._row}: unknown employerEntityId "${r.employerEntityId}"`);
  if(r.workplaceType==='branch'&&!branchIds.has(r.workplaceId))errors.push(`Employees row ${r._row}: unknown branch workplaceId "${r.workplaceId}"`);
  else if(r.workplaceType==='entity'&&!entityIds.has(r.workplaceId))errors.push(`Employees row ${r._row}: unknown entity workplaceId "${r.workplaceId}"`);
  else if(!['branch','entity'].includes(r.workplaceType))errors.push(`Employees row ${r._row}: invalid workplaceType "${r.workplaceType}"`);
  const rate=parseNonNegInt(r.hourlyRateCentavos);
  if(rate===null||rate<=0)errors.push(`Employees row ${r._row}: hourlyRateCentavos must be positive integer`);
  if(!/^\d{4,8}$/.test(r.pin||''))errors.push(`Employees row ${r._row}: pin must be 4–8 digits`);
 }

 if(errors.length){
  return {ok:false,dryRun:!apply,applied:false,liveConnection:false,errors};
 }

 if(!apply){
  return {
   ok:true,
   dryRun:true,
   applied:false,
   liveConnection:false,
   summary:{
    itemsCount:itemRows.length,
    stockCount:stockRows.length,
    tbRowsCount:tbRows.length,
    employeesCount:empRows.length,
    balanced:true,
    tbByEntity:Object.fromEntries(Object.entries(tbByEntity).map(([k,v])=>[k,{debitCentavos:v.debitCentavos,creditCentavos:v.creditCentavos,balanced:v.balanced}]))
   },
   errors:[]
  };
 }

 const prevDir=process.env.RDV_DATA_DIR;
 process.env.RDV_DATA_DIR=dataDir;
 const store=await openStore(mode);
 try{
  let backupFile=null;
  if(mode==='demo'){
   const stateFile=resolve(dataDir,'state.json');
   if(existsSync(stateFile)){
    const bDir=resolve(dataDir,'backups');
    await mkdir(bDir,{recursive:true});
    backupFile=join(bDir,`pre-import-${Date.now()}.json`);
    await copyFile(stateFile,backupFile);
   }
  }

  const chart=await store.list('accountsChart');
  const now='2026-07-01T00:00:00.000Z';

  const itemDocs=itemRows.map(r=>({
   id:r.itemId,name:r.name,unit:r.unit,type:r.type,status:'active'
  }));
  const priceDocs=itemRows
   .filter(r=>r.type==='finished'&&Number(r.priceCentavos)>0)
   .map(r=>({
    id:`price-imp-${r.itemId}-v1`,itemId:r.itemId,version:1,priceCentavos:Number(r.priceCentavos),
    effectiveDate:'2026-01-01',status:'published',reason:'CSV migration import',
    createdBy:'migration-import',createdAt:now,publishedBy:'migration-import',publishedAt:now
   }));
  const stockMoves=stockRows.map(r=>({
   id:`import-opening:${r.branchId}:${r.itemId}`,branchId:r.branchId,itemId:r.itemId,
   qtyDelta:Number(r.openingQty),reason:'opening',sourceId:'migration-import',createdAt:now
  }));
  const tbJournals=Object.entries(tbByEntity).filter(([,v])=>v.lines.length>0).map(([eid,v])=>{
   const bal=assertBalancedLines(v.lines,chart);
   return {
    id:`gl-import-tb__${eid}`,entityId:eid,period:'2026-07',date:'2026-07-01',
    description:`CSV Opening Trial Balance Import (${eid})`,sourceType:'opening',sourceId:'migration-import',
    intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',
    lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,
    status:'posted',createdBy:'migration-import',createdAt:now
   };
  });
  const empDocs=empRows.map(r=>({
   id:r.employeeId,code:r.code,name:r.name,accountId:null,
   employerEntityId:r.employerEntityId,workplaceType:r.workplaceType,workplaceId:r.workplaceId,
   roleTitle:r.roleTitle,hourlyRateCentavos:Number(r.hourlyRateCentavos),
   pinHash:hashPin(r.pin),status:'active',createdAt:now,createdBy:'migration-import'
  }));

  const upsertCol=async(col,docs)=>{
   if(!docs.length)return;
   await store.commit(docs.map(d=>[col,d.id]),()=>docs.map(d=>({c:col,id:d.id,upsert:true,data:d})));
  };

  await upsertCol('items',itemDocs);
  await upsertCol('prices',priceDocs);
  await upsertCol('stockMovements',stockMoves);
  await upsertCol('glJournals',tbJournals);
  await upsertCol('employees',empDocs);

  const allMovements=await store.list('stockMovements');
  const nextBalances=balancesFrom(allMovements);
  await upsertCol('stockBalances',nextBalances);

  const [finalEntities,finalJournals,finalChart,finalBalances,finalMovements,finalOutbox,finalTax,finalStat,finalSignoffs]=await Promise.all([
   store.list('entities'),store.list('glJournals'),store.list('accountsChart'),
   store.list('stockBalances'),store.list('stockMovements'),store.list('outbox'),
   store.list('taxProfiles'),store.list('statutoryTables'),store.list('readinessSignoffs')
  ]);
  const readiness=evaluateReadinessSnapshot({
   entities:finalEntities,glJournals:finalJournals,accountsChart:finalChart,
   stockBalances:finalBalances,stockMovements:finalMovements,outbox:finalOutbox,
   taxProfiles:finalTax,statutoryTables:finalStat,readinessSignoffs:finalSignoffs
  });

  return {
   ok:readiness.allAutomatedPassed,
   dryRun:false,
   applied:true,
   liveConnection:false,
   backupFile,
   counts:{
    itemsUpserted:itemDocs.length,
    pricesUpserted:priceDocs.length,
    stockMovementsUpserted:stockMoves.length,
    tbJournalsUpserted:tbJournals.length,
    employeesUpserted:empDocs.length
   },
   readiness:readiness.automatedChecks
  };
 }finally{
  if(prevDir===undefined)delete process.env.RDV_DATA_DIR;
  else process.env.RDV_DATA_DIR=prevDir;
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const res=await importMigrationCsv({
  mode:arg('--mode',process.env.RDV_MODE||'demo'),
  dataDir:arg('--data-dir',process.env.RDV_DATA_DIR||'.local'),
  itemsPath:arg('--items','samples/migration/loyverse-items.csv'),
  stockPath:arg('--stock','samples/migration/erpnext-stock.csv'),
  tbPath:arg('--tb','samples/migration/erpnext-opening-tb.csv'),
  employeesPath:arg('--employees',null),
  apply:hasFlag('--apply')
 });
 console.log(JSON.stringify(res,null,2));
 if(!res.ok)process.exit(1);
}
