import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {branches,entities} from '../src/domain.mjs';

function arg(name,fallback){
 const idx=process.argv.indexOf(name);
 return idx>=0&&idx+1<process.argv.length?process.argv[idx+1]:fallback;
}

function parseCsv(text){
 const lines=text.replace(/\r\n/g,'\n').replace(/\r/g,'\n').split('\n').filter(l=>l.trim().length>0);
 if(!lines.length)return [];
 const parseRow=line=>{
  const cells=[];let cur='',inQuotes=false;
  for(let i=0;i<line.length;i++){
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

const itemsPath=resolve(arg('--items','samples/migration/loyverse-items.csv'));
const stockPath=resolve(arg('--stock','samples/migration/erpnext-stock.csv'));
const tbPath=resolve(arg('--tb','samples/migration/erpnext-opening-tb.csv'));

const [itemsRaw,stockRaw,tbRaw]=await Promise.all([
 readFile(itemsPath,'utf8'),
 readFile(stockPath,'utf8'),
 readFile(tbPath,'utf8')
]);

const errors=[];
const itemRows=parseCsv(itemsRaw);
const stockRows=parseCsv(stockRaw);
const tbRows=parseCsv(tbRaw);

const itemIds=new Set();
for(const r of itemRows){
 if(!/^[a-z0-9][a-z0-9-]{1,39}$/.test(r.itemId||''))errors.push(`Items row ${r._row}: invalid itemId "${r.itemId}"`);
 else if(itemIds.has(r.itemId))errors.push(`Items row ${r._row}: duplicate itemId "${r.itemId}"`);
 else itemIds.add(r.itemId);
 if(!['ingredient','packaging','finished'].includes(r.type))errors.push(`Items row ${r._row}: invalid type "${r.type}"`);
 if(!['g','pc'].includes(r.unit))errors.push(`Items row ${r._row}: invalid unit "${r.unit}"`);
 if(parseNonNegInt(r.priceCentavos)===null)errors.push(`Items row ${r._row}: priceCentavos must be non-negative integer ("${r.priceCentavos}")`);
}

const branchIds=new Set(branches.map(b=>b.id));
for(const r of stockRows){
 if(!branchIds.has(r.branchId))errors.push(`Stock row ${r._row}: unknown branchId "${r.branchId}"`);
 if(!itemIds.has(r.itemId))errors.push(`Stock row ${r._row}: itemId "${r.itemId}" missing from items CSV`);
 if(parseNonNegInt(r.openingQty)===null)errors.push(`Stock row ${r._row}: openingQty must be non-negative integer ("${r.openingQty}")`);
}

const entityIds=new Set(entities.map(e=>e.id));
const tbByEntity={};
for(const r of tbRows){
 if(!entityIds.has(r.entityId))errors.push(`TB row ${r._row}: unknown entityId "${r.entityId}"`);
 if(!r.accountCode)errors.push(`TB row ${r._row}: missing accountCode`);
 const dr=parseNonNegInt(r.debitCentavos),cr=parseNonNegInt(r.creditCentavos);
 if(dr===null||cr===null)errors.push(`TB row ${r._row}: debitCentavos/creditCentavos must be whole centavo integers`);
 else{
  if(!tbByEntity[r.entityId])tbByEntity[r.entityId]={debitCentavos:0,creditCentavos:0,balanced:false};
  tbByEntity[r.entityId].debitCentavos+=dr;
  tbByEntity[r.entityId].creditCentavos+=cr;
 }
}

let allBalanced=true;
for(const [eid,totals] of Object.entries(tbByEntity)){
 totals.balanced=totals.debitCentavos===totals.creditCentavos;
 if(!totals.balanced){
  allBalanced=false;
  errors.push(`TB entity "${eid}" is imbalanced: debit=${totals.debitCentavos} credit=${totals.creditCentavos}`);
 }
}

const report={
 ok:errors.length===0,
 dryRun:true,
 liveConnection:false,
 summary:{
  itemsCount:itemRows.length,
  stockCount:stockRows.length,
  tbRowsCount:tbRows.length,
  balanced:allBalanced,
  tbByEntity
 },
 errors
};

if(!report.ok){
 console.error(JSON.stringify(report,null,2));
 process.exit(1);
}
console.log(JSON.stringify(report,null,2));
