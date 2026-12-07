import {randomUUID} from 'node:crypto';
import {entities,assertReason,assertMonth,monthEnd,grantRoles,hasRole,manilaDate} from './domain.mjs';
import {sendCsv} from './export-utils.mjs';
import {outboxWrite} from './outbox.mjs';

const validModes=['central','franchise-managed','external'];
const expenseAccounts=['5100','6100','6200'];
const revenueAccounts=['4000','4100','4200'];
const paymentSources=['cash','petty-cash','ap'];

export function isControlledEntity(entity){
 return !!entity&&(entity.id==='holdings'||entity.ownershipBps===10000);
}

export function financeSeed(){
 const accountsChart=[
  ['1000','Cash and bank','asset','debit'],
  ['1010','Petty cash','asset','debit'],
  ['1100','Trade receivables (AR)','asset','debit'],
  ['1150','Employee cash advances','asset','debit'],
  ['1200','Intercompany receivable','asset','debit'],
  ['1500','Property and fleet','asset','debit'],
  ['2000','Accounts payable (AP)','liability','credit'],
  ['2100','Payroll liabilities','liability','credit'],
  ['2200','Intercompany payable','liability','credit'],
  ['3000','Owner equity / opening balances','equity','credit'],
  ['4000','Royalty revenue','revenue','credit'],
  ['4100','Service and sales revenue','revenue','credit'],
  ['4200','Intercompany revenue','revenue','credit'],
  ['4210','Internal dividend income','revenue','credit'],
  ['5100','Direct costs','expense','debit'],
  ['6100','Operating expenses','expense','debit'],
  ['6200','Intercompany expense','expense','debit']
 ].map(([code,name,type,normalBalance])=>({id:code,code,name,type,normalBalance}));

 const financePolicies=entities.map(e=>({
  id:e.id,
  entityId:e.id,
  mode:isControlledEntity(e)?'central':'franchise-managed',
  taxStatus:'not-configured',
  updatedAt:'2026-11-01T00:00:00.000Z',
  updatedBy:'seed'
 }));

 const pettyCashFunds=entities.map(e=>({
  id:e.id,
  entityId:e.id,
  custodian:'Entity Finance Custodian',
  openingFloatCentavos:2500000,
  balanceCentavos:2500000,
  updatedAt:'2026-11-01T00:00:00.000Z'
 }));

 return {accountsChart,financePolicies,pettyCashFunds};
}

function assertIsoDate(value,label='Date'){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value){
  throw Error(`${label} must be YYYY-MM-DD`);
 }
}

function assertPositiveCentavos(value,label='Amount'){
 if(!Number.isInteger(value)||value<=0||value>10000000000)throw Error(`${label} must be positive integer centavos`);
}

function assertText(value,min,max,label){
 if(typeof value!=='string'||value.trim().length<min||value.length>max)throw Error(`${label} must be ${min}–${max} characters`);
 return value.trim();
}

export function validateReceiptInfo(input){
 if(!input||typeof input.hasReceipt!=='boolean')throw Error('hasReceipt must be true or false');
 if(input.hasReceipt){
  const receiptRef=assertText(input.receiptRef,2,120,'Receipt reference');
  return {hasReceipt:true,receiptRef,missingReceiptReason:null,missingReceiptReview:false,taxTreatment:'tax-not-configured-pending-review'};
 }
 const missingReceiptReason=assertText(input.missingReceiptReason,10,300,'Missing receipt reason');
 return {hasReceipt:false,receiptRef:null,missingReceiptReason,missingReceiptReview:true,taxTreatment:'non-deductible-pending-review'};
}

export function assertBalancedLines(lines,accountsChart){
 if(!Array.isArray(lines)||lines.length<2||lines.length>20)throw Error('Journal requires 2 to 20 lines');
 const byCode=new Map(accountsChart.map(a=>[a.code,a]));
 let totalDebitCentavos=0,totalCreditCentavos=0;
 const normalized=lines.map((l,idx)=>{
  if(!l||typeof l.accountCode!=='string'||!byCode.has(l.accountCode))throw Error(`Line ${idx+1}: unknown account code`);
  const d=l.debitCentavos??0,c=l.creditCentavos??0;
  if(!Number.isInteger(d)||d<0||!Number.isInteger(c)||c<0)throw Error(`Line ${idx+1}: amounts must be non-negative integer centavos`);
  if((d>0&&c>0)||(d===0&&c===0))throw Error(`Line ${idx+1}: supply either debitCentavos or creditCentavos > 0`);
  if(l.memo!==undefined&&(typeof l.memo!=='string'||l.memo.length>140))throw Error(`Line ${idx+1}: memo must be 140 characters or less`);
  totalDebitCentavos+=d;
  totalCreditCentavos+=c;
  const acct=byCode.get(l.accountCode);
  return {accountCode:acct.code,accountName:acct.name,debitCentavos:d,creditCentavos:c,...(l.memo?.trim()?{memo:l.memo.trim()}:{})};
 });
 if(totalDebitCentavos<=0||totalDebitCentavos!==totalCreditCentavos){
  throw Error(`Journal is unbalanced: debits ${totalDebitCentavos} !== credits ${totalCreditCentavos}`);
 }
 return {lines:normalized,totalDebitCentavos,totalCreditCentavos};
}

export function computeTrialBalance(journals,accountsChart){
 const map=new Map(accountsChart.map(a=>[a.code,{...a,debitCentavos:0,creditCentavos:0,netCentavos:0}]));
 for(const j of journals){
  for(const l of j.lines||[]){
   const row=map.get(l.accountCode);
   if(!row)continue;
   row.debitCentavos+=l.debitCentavos;
   row.creditCentavos+=l.creditCentavos;
  }
 }
 let totalDebitCentavos=0,totalCreditCentavos=0;
 const rows=[...map.values()].sort((a,b)=>a.code.localeCompare(b.code)).map(r=>{
  totalDebitCentavos+=r.debitCentavos;
  totalCreditCentavos+=r.creditCentavos;
  const netCentavos=r.normalBalance==='debit'?(r.debitCentavos-r.creditCentavos):(r.creditCentavos-r.debitCentavos);
  return {...r,netCentavos};
 });
 return {rows,totalDebitCentavos,totalCreditCentavos,balanced:totalDebitCentavos===totalCreditCentavos,journalCount:journals.length};
}

export function computeEntityStatements(journals,accountsChart){
 const tb=computeTrialBalance(journals,accountsChart);
 let revenueCentavos=0,directCostsCentavos=0,operatingExpensesCentavos=0,assetsCentavos=0,liabilitiesCentavos=0,equityCentavos=0;
 for(const r of tb.rows){
  if(r.type==='revenue')revenueCentavos+=r.netCentavos;
  else if(r.code==='5100')directCostsCentavos+=r.netCentavos;
  else if(r.type==='expense')operatingExpensesCentavos+=r.netCentavos;
  else if(r.type==='asset')assetsCentavos+=r.netCentavos;
  else if(r.type==='liability')liabilitiesCentavos+=r.netCentavos;
  else if(r.type==='equity')equityCentavos+=r.netCentavos;
 }
 const grossProfitCentavos=revenueCentavos-directCostsCentavos;
 const netIncomeCentavos=grossProfitCentavos-operatingExpensesCentavos;
 let intercompanyRevenueCentavos=0,intercompanyExpenseCentavos=0;
 for(const j of journals){
  if(!j.intercompany)continue;
  for(const l of j.lines||[]){
   if(l.accountCode==='4200')intercompanyRevenueCentavos+=l.creditCentavos-l.debitCentavos;
   if(l.accountCode==='6200')intercompanyExpenseCentavos+=l.debitCentavos-l.creditCentavos;
  }
 }
 return {
  revenueCentavos,directCostsCentavos,grossProfitCentavos,operatingExpensesCentavos,netIncomeCentavos,
  assetsCentavos,liabilitiesCentavos,equityCentavos,
  intercompanyRevenueCentavos,intercompanyExpenseCentavos,
  trialBalanceBalanced:tb.balanced,journalCount:tb.journalCount,taxStatus:'not-configured'
 };
}

export function computeConsolidation(entityList,journals,accountsChart,period){
 const periodJournals=journals.filter(j=>j.period===period);
 const controlled=entityList.filter(isControlledEntity);
 const excluded=entityList.filter(e=>!isControlledEntity(e));
 const controlledIds=new Set(controlled.map(e=>e.id));

 const controlledEntities=controlled.map(e=>{
  const st=computeEntityStatements(periodJournals.filter(j=>j.entityId===e.id),accountsChart);
  return {id:e.id,name:e.name,ownershipBps:e.ownershipBps,...st};
 });

 const standaloneSum={
  revenueCentavos:controlledEntities.reduce((s,e)=>s+e.revenueCentavos,0),
  directCostsCentavos:controlledEntities.reduce((s,e)=>s+e.directCostsCentavos,0),
  operatingExpensesCentavos:controlledEntities.reduce((s,e)=>s+e.operatingExpensesCentavos,0),
  netIncomeCentavos:controlledEntities.reduce((s,e)=>s+e.netIncomeCentavos,0)
 };

 let icRev=0,icExp=0,icDiv=0;
 for(const j of periodJournals){
  if(!j.intercompany||!controlledIds.has(j.entityId)||!controlledIds.has(j.counterpartyEntityId))continue;
  for(const l of j.lines||[]){
   if(l.accountCode==='4200')icRev+=l.creditCentavos-l.debitCentavos;
   if(l.accountCode==='4210')icDiv+=l.creditCentavos-l.debitCentavos;
   if(l.accountCode==='6200')icExp+=l.debitCentavos-l.creditCentavos;
  }
 }
 const nonNegRev=Math.max(0,icRev),nonNegExp=Math.max(0,icExp);
 const eliminatedCentavos=Math.min(nonNegRev,nonNegExp);
 const internalDividendEliminatedCentavos=Math.max(0,icDiv);
 const unmatchedIntercompanyCentavos=Math.abs(icRev-icExp);

 const revenueCentavos=standaloneSum.revenueCentavos-eliminatedCentavos-internalDividendEliminatedCentavos;
 const directCostsCentavos=standaloneSum.directCostsCentavos;
 const operatingExpensesCentavos=standaloneSum.operatingExpensesCentavos-eliminatedCentavos;
 const grossProfitCentavos=revenueCentavos-directCostsCentavos;
 const netIncomeCentavos=grossProfitCentavos-operatingExpensesCentavos;

 return {
  period,
  controlledEntities,
  excludedEntities:excluded.map(e=>({
   id:e.id,
   name:e.name,
   ownershipBps:e.ownershipBps,
   reason:'Ownership/control unconfirmed or independent franchise — excluded from group consolidation'
  })),
  standaloneSum,
  eliminations:{
   intercompanyRevenueCentavos:icRev,
   intercompanyExpenseCentavos:icExp,
   eliminatedCentavos,
   internalDividendEliminatedCentavos,
   totalIncomeEliminatedCentavos:eliminatedCentavos+internalDividendEliminatedCentavos,
   unmatchedIntercompanyCentavos
  },
  consolidated:{revenueCentavos,directCostsCentavos,grossProfitCentavos,operatingExpensesCentavos,netIncomeCentavos},
  taxStatus:'not-configured'
 };
}

function addIsoDays(isoDate,days){
 const ms=Date.parse(isoDate+'T00:00:00Z');
 return new Date(ms+days*86400000).toISOString().slice(0,10);
}

export function computeBudgetVariance(budgets,journals,entityId,period){
 const entityBudgets=budgets.filter(b=>b.entityId===entityId&&b.period===period).sort((a,b)=>a.accountCode.localeCompare(b.accountCode));
 const periodJournals=journals.filter(j=>j.entityId===entityId&&j.period===period);
 const rows=entityBudgets.map(b=>{
  const isRev=b.accountCode.startsWith('4')||b.accountCode.startsWith('3');
  let actualCentavos=0;
  for(const j of periodJournals){
   for(const l of j.lines||[]){
    if(l.accountCode!==b.accountCode)continue;
    actualCentavos+=isRev?(l.creditCentavos-l.debitCentavos):(l.debitCentavos-l.creditCentavos);
   }
  }
  const varianceCentavos=b.budgetCentavos-actualCentavos;
  const utilizationBps=b.budgetCentavos>0?Math.floor((actualCentavos*10000+Math.floor(b.budgetCentavos/2))/b.budgetCentavos):0;
  return {
   accountCode:b.accountCode,
   accountName:b.accountName||b.accountCode,
   budgetCentavos:b.budgetCentavos,
   actualCentavos,
   varianceCentavos,
   utilizationBps,
   overBudget:!isRev&&actualCentavos>b.budgetCentavos,
   reason:b.reason||'',
   updatedAt:b.updatedAt
  };
 });
 const totalBudgetCentavos=rows.reduce((s,r)=>s+r.budgetCentavos,0);
 const totalActualCentavos=rows.reduce((s,r)=>s+r.actualCentavos,0);
 return {entityId,period,rows,totalBudgetCentavos,totalActualCentavos,totalVarianceCentavos:totalBudgetCentavos-totalActualCentavos};
}

export function computeCashForecast(journals,apArLedger,rentInvoices,payrollRuns,entityId,asOfDate){
 let currentCashCentavos=0;
 for(const j of journals){
  if(j.entityId!==entityId)continue;
  const jDate=j.date||j.postingDate||'';
  if(asOfDate&&jDate&&jDate>asOfDate)continue;
  for(const l of j.lines||[]){
   if(l.accountCode==='1000'||l.accountCode==='1010')currentCashCentavos+=l.debitCentavos-l.creditCentavos;
  }
 }
 const receivables=[];
 for(const a of apArLedger||[]){
  if(a.entityId===entityId&&a.type==='AR'&&a.status==='open'){
   const amt=a.amountCentavos-(a.paidCentavos||0);
   if(amt>0)receivables.push({amountCentavos:amt,dueDate:a.dueDate||asOfDate});
  }
 }
 for(const r of rentInvoices||[]){
  if(entityId==='realestate'&&r.status!=='paid'&&r.status!=='cancelled'){
   const amt=(r.amountCentavos??r.totalCentavos??0)-(r.paidCentavos||0);
   if(amt>0)receivables.push({amountCentavos:amt,dueDate:r.dueDate||asOfDate});
  }
 }
 const payables=[];
 for(const a of apArLedger||[]){
  if(a.entityId===entityId&&a.type==='AP'&&a.status==='open'){
   const amt=a.amountCentavos-(a.paidCentavos||0);
   if(amt>0)payables.push({amountCentavos:amt,dueDate:a.dueDate||asOfDate});
  }
 }
 for(const p of payrollRuns||[]){
  if(p.employerId===entityId&&p.status==='approved'&&!p.paidAt){
   const amt=p.totalGrossCentavos||(p.totalNetCentavos||0);
   if(amt>0)payables.push({amountCentavos:amt,dueDate:p.payDate||asOfDate});
  }
 }
 const horizons=[30,60,90].map(days=>{
  const cutoff=addIsoDays(asOfDate,days);
  const projectedInflowsCentavos=receivables.filter(x=>!x.dueDate||x.dueDate<=cutoff).reduce((s,x)=>s+x.amountCentavos,0);
  const projectedOutflowsCentavos=payables.filter(x=>!x.dueDate||x.dueDate<=cutoff).reduce((s,x)=>s+x.amountCentavos,0);
  const projectedNetChangeCentavos=projectedInflowsCentavos-projectedOutflowsCentavos;
  return {
   days,
   cutoffDate:cutoff,
   projectedInflowsCentavos,
   projectedOutflowsCentavos,
   projectedNetChangeCentavos,
   projectedEndingCashCentavos:currentCashCentavos+projectedNetChangeCentavos
  };
 });
 return {entityId,asOfDate,currentCashCentavos,openReceivableCount:receivables.length,openPayableCount:payables.length,horizons,indicativeOnly:true,glPosted:false};
}

export function computeMonthlyDepreciation(asset){
 const base=Math.max(0,(asset.costCentavos||0)-(asset.salvageCentavos||0));
 const remaining=Math.max(0,base-(asset.accumulatedDepCentavos||0));
 if(!remaining||!Number.isInteger(asset.usefulLifeMonths)||asset.usefulLifeMonths<=0)return 0;
 const monthly=Math.floor((base+Math.floor(asset.usefulLifeMonths/2))/asset.usefulLifeMonths);
 return Math.min(monthly,remaining);
}

export function financeRoutes({store,json,body,fail,denied}){
 const isFin=user=>grantRoles(user).some(r=>['superadmin','finance'].includes(r));
 const deptEntities=user=>{
  const rs=grantRoles(user),list=[];
  if(rs.includes('logistics'))list.push('logistics');
  if(rs.includes('commissary'))list.push('commissary');
  if(rs.includes('realestate'))list.push('realestate');
  return list;
 };
 const periodId=(entityId,period)=>`${entityId}__${period}`;
 const resolvePeriodAndDate=(inputPeriod,inputDate)=>{
  const period=inputPeriod||manilaDate().slice(0,7);
  assertMonth(period);
  const defaultDate=period===manilaDate().slice(0,7)?manilaDate():monthEnd(period);
  const date=inputDate||defaultDate;
  assertIsoDate(date,'Date');
  if(date.slice(0,7)!==period)throw Error(`Date ${date} must fall inside accounting period ${period}`);
  return {period,date};
 };
 const auditWrite=(action,actor,now,details)=>{
  const id=randomUUID();
  return {c:'audit',id,create:true,data:{id,action,actor,createdAt:now,details}};
 };
 const auditTuple=(action,actor,now,details)=>['audit',{id:randomUUID(),action,actor,createdAt:now,details}];

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Not authorized for Main Financials action'});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/finance/config'&&method==='GET'){
   if(!isFin(user))return deny();
   const [entityList,accountsChart,financePolicies,pettyCashFunds,periods]=await Promise.all([
    store.list('entities'),
    store.list('accountsChart'),
    store.list('financePolicies'),
    store.list('pettyCashFunds'),
    store.list('accountingPeriods')
   ]);
   return send(200,{
    entities:entityList.map(e=>({...e,controlled:isControlledEntity(e)})),
    accountsChart:accountsChart.sort((a,b)=>a.code.localeCompare(b.code)),
    financePolicies,
    pettyCashFunds,
    periods
   });
  }

  let m=match(/^\/api\/finance\/policies\/([a-z0-9-]+)$/);
  if(m&&method==='POST'){
   if(!hasRole(user,'superadmin'))return deny();
   const input=await body(req);
   if(!validModes.includes(input.mode))throw Error('Mode must be central, franchise-managed or external');
   assertReason(input);
   const ent=await store.get('entities',m[1]);
   if(!ent)return send(404,{error:'Entity not found'});
   await store.commit([['financePolicies',ent.id]],([pol])=>{
    const next={id:ent.id,entityId:ent.id,mode:input.mode,taxStatus:pol?.taxStatus||'not-configured',updatedAt:now,updatedBy:user.id,reason:input.reason.trim()};
    return [{c:'financePolicies',id:ent.id,upsert:true,data:next},auditWrite('finance.policy.updated',user.id,now,{entityId:ent.id,before:pol?.mode||null,after:input.mode,reason:input.reason.trim()})];
   });
   return send(200,{ok:true});
  }

  if(path==='/api/finance/expenses'&&method==='GET'){
   const depts=deptEntities(user);
   if(!isFin(user)&&!depts.length)return deny();
   const entityId=url.searchParams.get('entityId'),period=url.searchParams.get('period'),status=url.searchParams.get('status');
   if(entityId&&!isFin(user)&&!depts.includes(entityId))return deny();
   let rows=await store.list('financeExpenses');
   if(!isFin(user))rows=rows.filter(r=>depts.includes(r.entityId));
   if(entityId)rows=rows.filter(r=>r.entityId===entityId);
   if(period){assertMonth(period);rows=rows.filter(r=>r.period===period);}
   if(status&&status!=='all')rows=rows.filter(r=>r.status===status);
   return send(200,rows.sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)));
  }

  if(path==='/api/finance/expenses'&&method==='POST'){
   const depts=deptEntities(user);
   if(!isFin(user)&&!depts.length)return deny();
   const input=await body(req);
   if(typeof input.entityId!=='string'||!input.entityId.trim())throw Error('entityId is required');
   if(!isFin(user)&&!depts.includes(input.entityId))return deny();
   const ent=await store.get('entities',input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const {period,date}=resolvePeriodAndDate(input.period,input.date);
   assertPositiveCentavos(input.amountCentavos,'amountCentavos');
   const description=assertText(input.description,5,200,'Description');
   if(!paymentSources.includes(input.paymentSource))throw Error('paymentSource must be cash, petty-cash or ap');
   const intercompany=Boolean(input.intercompany);
   let counterpartyEntityId=null;
   let categoryAccountCode=input.categoryAccountCode||'6100';
   if(!expenseAccounts.includes(categoryAccountCode))throw Error('categoryAccountCode must be 5100, 6100 or 6200');
   if(intercompany){
    if(typeof input.counterpartyEntityId!=='string'||input.counterpartyEntityId===ent.id)throw Error('Intercompany expense requires a different counterpartyEntityId');
    const cp=await store.get('entities',input.counterpartyEntityId);
    if(!cp)throw Error('Unknown counterpartyEntityId');
    counterpartyEntityId=cp.id;
    categoryAccountCode='6200';
   }else if(categoryAccountCode==='6200'){
    throw Error('Account 6200 requires intercompany: true and counterpartyEntityId');
   }
   const receipt=validateReceiptInfo(input);
   const pLock=await store.get('accountingPeriods',periodId(ent.id,period));
   if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${ent.id}`);
   const id=randomUUID();
   const expense={
    id,expenseNumber:'EXP-'+id.slice(0,8).toUpperCase(),entityId:ent.id,period,date,
    amountCentavos:input.amountCentavos,description,paymentSource:input.paymentSource,
    categoryAccountCode,intercompany,counterpartyEntityId,
    ...receipt,taxStatus:'not-configured',status:'submitted',submittedBy:user.id,submittedAt:now
   };
   await store.append([['financeExpenses',expense],auditTuple('finance.expense.submitted',user.id,now,{expenseId:id,entityId:ent.id,period,amountCentavos:expense.amountCentavos,hasReceipt:expense.hasReceipt})]);
   return send(201,expense);
  }

  m=match(/^\/api\/finance\/expenses\/([a-zA-Z0-9_-]+)\/approve$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('financeExpenses',m[1]);
   if(!pre)return send(404,{error:'Expense not found'});
   await store.commit([['financeExpenses',pre.id]],([exp])=>{
    if(!exp)throw fail(404,'Expense not found');
    if(exp.status!=='submitted')throw fail(409,`Cannot approve expense in status ${exp.status}`);
    if(exp.submittedBy===user.id)throw fail(403,'A different reviewer must approve this expense (maker-checker)');
    return [
     {c:'financeExpenses',id:exp.id,data:{...exp,status:'approved',approvedBy:user.id,approvedAt:now}},
     outboxWrite({eventType:'expense.approved',aggregateId:exp.id,scope:{entityId:exp.entityId},payload:{amountCentavos:exp.amountCentavos,period:exp.period},createdAt:now}),
     auditWrite('finance.expense.approved',user.id,now,{expenseId:exp.id,entityId:exp.entityId,amountCentavos:exp.amountCentavos})
    ];
   });
   return send(200,{id:pre.id,status:'approved'});
  }

  m=match(/^\/api\/finance\/expenses\/([a-zA-Z0-9_-]+)\/reject$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);assertReason(input);
   const pre=await store.get('financeExpenses',m[1]);
   if(!pre)return send(404,{error:'Expense not found'});
   await store.commit([['financeExpenses',pre.id]],([exp])=>{
    if(!exp)throw fail(404,'Expense not found');
    if(exp.status!=='submitted')throw fail(409,`Cannot reject expense in status ${exp.status}`);
    return [
     {c:'financeExpenses',id:exp.id,data:{...exp,status:'rejected',rejectedBy:user.id,rejectedAt:now,rejectionReason:input.reason.trim()}},
     auditWrite('finance.expense.rejected',user.id,now,{expenseId:exp.id,entityId:exp.entityId,reason:input.reason.trim()})
    ];
   });
   return send(200,{id:pre.id,status:'rejected'});
  }

  m=match(/^\/api\/finance\/expenses\/([a-zA-Z0-9_-]+)\/post$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('financeExpenses',m[1]);
   if(!pre)return send(404,{error:'Expense not found'});
   const chart=await store.list('accountsChart');
   const journalId='gl-exp__'+pre.id;
   await store.commit([['financeExpenses',pre.id],['accountingPeriods',periodId(pre.entityId,pre.period)],['pettyCashFunds',pre.entityId],['glJournals',journalId]],([exp,pLock,fund,existingGl])=>{
    if(!exp)throw fail(404,'Expense not found');
    if(exp.status==='posted'||existingGl)throw fail(409,'Expense already posted to GL');
    if(exp.status!=='approved')throw fail(409,'Expense must be approved before posting to GL');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${exp.period} is closed for ${exp.entityId}`);
    const creditCode=exp.paymentSource==='petty-cash'?'1010':(exp.paymentSource==='ap'?(exp.intercompany?'2200':'2000'):'1000');
    const bal=assertBalancedLines([
     {accountCode:exp.categoryAccountCode,debitCentavos:exp.amountCentavos,creditCentavos:0,memo:exp.description},
     {accountCode:creditCode,debitCentavos:0,creditCentavos:exp.amountCentavos,memo:exp.expenseNumber}
    ],chart);
    const writes=[
     {c:'glJournals',id:journalId,create:true,data:{id:journalId,entityId:exp.entityId,period:exp.period,date:exp.date,description:`${exp.expenseNumber}: ${exp.description}`,sourceType:'expense',sourceId:exp.id,intercompany:exp.intercompany,counterpartyEntityId:exp.counterpartyEntityId,taxStatus:'not-configured',taxTreatment:exp.taxTreatment,missingReceiptReview:exp.missingReceiptReview,lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'financeExpenses',id:exp.id,data:{...exp,status:'posted',postedBy:user.id,postedAt:now,journalId}},
     auditWrite('finance.expense.posted',user.id,now,{expenseId:exp.id,journalId,entityId:exp.entityId,amountCentavos:exp.amountCentavos})
    ];
    if(exp.paymentSource==='petty-cash'){
     if(!fund||fund.balanceCentavos<exp.amountCentavos)throw fail(409,'Insufficient petty cash balance for this entity');
     writes.push({c:'pettyCashFunds',id:fund.id,data:{...fund,balanceCentavos:fund.balanceCentavos-exp.amountCentavos,updatedAt:now}});
    }
    if(exp.paymentSource==='ap'){
     const aparId='apar-exp__'+exp.id;
     writes.push({c:'apArLedger',id:aparId,create:true,data:{id:aparId,docNumber:'AP-'+exp.id.slice(0,8).toUpperCase(),type:'AP',entityId:exp.entityId,period:exp.period,accountCode:creditCode,amountCentavos:exp.amountCentavos,counterpartyName:exp.counterpartyEntityId||exp.description,sourceType:'expense',sourceId:exp.id,status:'open',createdBy:user.id,createdAt:now}});
    }
    return writes;
   });
   return send(200,{id:pre.id,journalId,status:'posted'});
  }

  if(path==='/api/finance/income'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),period=url.searchParams.get('period');
   let rows=await store.list('financeIncome');
   if(entityId)rows=rows.filter(r=>r.entityId===entityId);
   if(period){assertMonth(period);rows=rows.filter(r=>r.period===period);}
   return send(200,rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  if(path==='/api/finance/income'&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   if(typeof input.entityId!=='string'||!input.entityId.trim())throw Error('entityId is required');
   const ent=await store.get('entities',input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const {period,date}=resolvePeriodAndDate(input.period,input.date);
   assertPositiveCentavos(input.amountCentavos,'amountCentavos');
   const description=assertText(input.description,5,200,'Description');
   if(!['cash','ar'].includes(input.settlementType))throw Error('settlementType must be cash or ar');
   const intercompany=Boolean(input.intercompany);
   let counterpartyEntityId=null;
   let revenueAccountCode=input.revenueAccountCode||'4100';
   if(!revenueAccounts.includes(revenueAccountCode))throw Error('revenueAccountCode must be 4000, 4100 or 4200');
   if(intercompany){
    if(typeof input.counterpartyEntityId!=='string'||input.counterpartyEntityId===ent.id)throw Error('Intercompany income requires a different counterpartyEntityId');
    const cp=await store.get('entities',input.counterpartyEntityId);
    if(!cp)throw Error('Unknown counterpartyEntityId');
    counterpartyEntityId=cp.id;
    revenueAccountCode='4200';
   }else if(revenueAccountCode==='4200'){
    throw Error('Account 4200 requires intercompany: true and counterpartyEntityId');
   }
   const pLock=await store.get('accountingPeriods',periodId(ent.id,period));
   if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${ent.id}`);
   const id=randomUUID();
   const income={
    id,incomeNumber:'INC-'+id.slice(0,8).toUpperCase(),entityId:ent.id,period,date,
    amountCentavos:input.amountCentavos,description,settlementType:input.settlementType,
    revenueAccountCode,intercompany,counterpartyEntityId,taxStatus:'not-configured',
    status:'draft',createdBy:user.id,createdAt:now
   };
   await store.append([['financeIncome',income],auditTuple('finance.income.created',user.id,now,{incomeId:id,entityId:ent.id,period,amountCentavos:income.amountCentavos})]);
   return send(201,income);
  }

  m=match(/^\/api\/finance\/income\/([0-9a-f-]{36})\/post$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('financeIncome',m[1]);
   if(!pre)return send(404,{error:'Income entry not found'});
   const chart=await store.list('accountsChart');
   const journalId='gl-inc__'+pre.id;
   await store.commit([['financeIncome',pre.id],['accountingPeriods',periodId(pre.entityId,pre.period)],['glJournals',journalId]],([inc,pLock,existingGl])=>{
    if(!inc)throw fail(404,'Income entry not found');
    if(inc.status==='posted'||existingGl)throw fail(409,'Income entry already posted to GL');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${inc.period} is closed for ${inc.entityId}`);
    const debitCode=inc.settlementType==='ar'?(inc.intercompany?'1200':'1100'):'1000';
    const bal=assertBalancedLines([
     {accountCode:debitCode,debitCentavos:inc.amountCentavos,creditCentavos:0,memo:inc.incomeNumber},
     {accountCode:inc.revenueAccountCode,debitCentavos:0,creditCentavos:inc.amountCentavos,memo:inc.description}
    ],chart);
    const writes=[
     {c:'glJournals',id:journalId,create:true,data:{id:journalId,entityId:inc.entityId,period:inc.period,date:inc.date,description:`${inc.incomeNumber}: ${inc.description}`,sourceType:'income',sourceId:inc.id,intercompany:inc.intercompany,counterpartyEntityId:inc.counterpartyEntityId,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'financeIncome',id:inc.id,data:{...inc,status:'posted',postedBy:user.id,postedAt:now,journalId}},
     auditWrite('finance.income.posted',user.id,now,{incomeId:inc.id,journalId,entityId:inc.entityId,amountCentavos:inc.amountCentavos})
    ];
    if(inc.settlementType==='ar'){
     const aparId='apar-inc__'+inc.id;
     writes.push({c:'apArLedger',id:aparId,create:true,data:{id:aparId,docNumber:'AR-'+inc.id.slice(0,8).toUpperCase(),type:'AR',entityId:inc.entityId,period:inc.period,accountCode:debitCode,amountCentavos:inc.amountCentavos,counterpartyName:inc.counterpartyEntityId||inc.description,sourceType:'income',sourceId:inc.id,status:'open',createdBy:user.id,createdAt:now}});
    }
    return writes;
   });
   return send(200,{id:pre.id,journalId,status:'posted'});
  }

  if(path==='/api/finance/advances'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),status=url.searchParams.get('status');
   let rows=await store.list('cashAdvances');
   if(entityId)rows=rows.filter(r=>r.entityId===entityId);
   if(status&&status!=='all')rows=rows.filter(r=>r.status===status);
   return send(200,rows.sort((a,b)=>b.requestedAt.localeCompare(a.requestedAt)));
  }

  if(path==='/api/finance/advances'&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   if(typeof input.entityId!=='string'||!input.entityId.trim())throw Error('entityId is required');
   const ent=await store.get('entities',input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const {period,date}=resolvePeriodAndDate(input.period,input.date);
   const employeeName=assertText(input.employeeName,2,80,'employeeName');
   const purpose=assertText(input.purpose,5,200,'purpose');
   assertPositiveCentavos(input.amountCentavos,'amountCentavos');
   const pLock=await store.get('accountingPeriods',periodId(ent.id,period));
   if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${ent.id}`);
   const id=randomUUID();
   const adv={id,advanceNumber:'ADV-'+id.slice(0,8).toUpperCase(),entityId:ent.id,period,date,employeeName,purpose,amountCentavos:input.amountCentavos,status:'requested',requestedBy:user.id,requestedAt:now};
   await store.append([['cashAdvances',adv],auditTuple('finance.advance.requested',user.id,now,{advanceId:id,entityId:ent.id,amountCentavos:adv.amountCentavos})]);
   return send(201,adv);
  }

  m=match(/^\/api\/finance\/advances\/([0-9a-f-]{36})\/release$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('cashAdvances',m[1]);
   if(!pre)return send(404,{error:'Cash advance not found'});
   const chart=await store.list('accountsChart');
   const releaseJournalId='gl-adv-rel__'+pre.id;
   await store.commit([['cashAdvances',pre.id],['accountingPeriods',periodId(pre.entityId,pre.period)],['pettyCashFunds',pre.entityId],['glJournals',releaseJournalId]],([adv,pLock,fund,existingGl])=>{
    if(!adv)throw fail(404,'Cash advance not found');
    if(adv.status!=='requested'||existingGl)throw fail(409,`Cannot release advance in status ${adv.status}`);
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${adv.period} is closed for ${adv.entityId}`);
    if(!fund||fund.balanceCentavos<adv.amountCentavos)throw fail(409,'Insufficient petty cash balance');
    const bal=assertBalancedLines([
     {accountCode:'1150',debitCentavos:adv.amountCentavos,creditCentavos:0,memo:`${adv.advanceNumber} to ${adv.employeeName}`},
     {accountCode:'1010',debitCentavos:0,creditCentavos:adv.amountCentavos,memo:`Petty cash release ${adv.advanceNumber}`}
    ],chart);
    return [
     {c:'glJournals',id:releaseJournalId,create:true,data:{id:releaseJournalId,entityId:adv.entityId,period:adv.period,date:adv.date,description:`${adv.advanceNumber} released to ${adv.employeeName}: ${adv.purpose}`,sourceType:'cash-advance-release',sourceId:adv.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'pettyCashFunds',id:fund.id,data:{...fund,balanceCentavos:fund.balanceCentavos-adv.amountCentavos,updatedAt:now}},
     {c:'cashAdvances',id:adv.id,data:{...adv,status:'released',releasedBy:user.id,releasedAt:now,releaseJournalId}},
     auditWrite('finance.advance.released',user.id,now,{advanceId:adv.id,entityId:adv.entityId,amountCentavos:adv.amountCentavos,releaseJournalId})
    ];
   });
   return send(200,{id:pre.id,status:'released',releaseJournalId});
  }

  m=match(/^\/api\/finance\/advances\/([0-9a-f-]{36})\/liquidate$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('cashAdvances',m[1]);
   if(!pre)return send(404,{error:'Cash advance not found'});
   const input=await body(req);
   const {period,date}=resolvePeriodAndDate(input.period||pre.period,input.date);
   if(!Array.isArray(input.items)||input.items.length<1||input.items.length>20)throw Error('Provide 1 to 20 liquidated expense lines');
   const validatedItems=input.items.map((item,idx)=>{
    if(!item)throw Error(`Item ${idx+1} is required`);
    const desc=assertText(item.description,3,200,`Item ${idx+1} description`);
    assertPositiveCentavos(item.amountCentavos,`Item ${idx+1} amountCentavos`);
    const receipt=validateReceiptInfo(item);
    return {description:desc,amountCentavos:item.amountCentavos,...receipt};
   });
   const totalExpenseCentavos=validatedItems.reduce((s,i)=>s+i.amountCentavos,0);
   const advanceCentavos=pre.amountCentavos;
   const cashReturnCentavos=Math.max(0,advanceCentavos-totalExpenseCentavos);
   const reimbursementDueCentavos=Math.max(0,totalExpenseCentavos-advanceCentavos);
   const chart=await store.list('accountsChart');
   const liquidationJournalId='gl-adv-liq__'+pre.id;

   await store.commit([['cashAdvances',pre.id],['accountingPeriods',periodId(pre.entityId,period)],['pettyCashFunds',pre.entityId],['glJournals',liquidationJournalId]],([adv,pLock,fund,existingGl])=>{
    if(!adv)throw fail(404,'Cash advance not found');
    if(adv.status!=='released'||existingGl)throw fail(409,`Cannot liquidate advance in status ${adv.status}`);
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${adv.entityId}`);
    const rawLines=[
     {accountCode:'6100',debitCentavos:totalExpenseCentavos,creditCentavos:0,memo:`Liquidated expenses for ${adv.advanceNumber}`}
    ];
    if(cashReturnCentavos>0)rawLines.push({accountCode:'1010',debitCentavos:cashReturnCentavos,creditCentavos:0,memo:`Unused advance returned (${adv.advanceNumber})`});
    rawLines.push({accountCode:'1150',debitCentavos:0,creditCentavos:advanceCentavos,memo:`Clear cash advance ${adv.advanceNumber}`});
    if(reimbursementDueCentavos>0)rawLines.push({accountCode:'2000',debitCentavos:0,creditCentavos:reimbursementDueCentavos,memo:`Employee reimbursement due (${adv.employeeName})`});
    const bal=assertBalancedLines(rawLines,chart);
    const hasMissingReceipt=validatedItems.some(i=>i.missingReceiptReview);
    const writes=[
     {c:'glJournals',id:liquidationJournalId,create:true,data:{id:liquidationJournalId,entityId:adv.entityId,period,date,description:`${adv.advanceNumber} liquidated by ${adv.employeeName}`,sourceType:'cash-advance-liquidation',sourceId:adv.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',missingReceiptReview:hasMissingReceipt,taxTreatment:hasMissingReceipt?'non-deductible-pending-review':'tax-not-configured-pending-review',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'cashAdvances',id:adv.id,data:{...adv,status:'liquidated',liquidatedBy:user.id,liquidatedAt:now,liquidationPeriod:period,liquidatedItems:validatedItems,totalExpenseCentavos,cashReturnCentavos,reimbursementDueCentavos,liquidationJournalId}},
     auditWrite('finance.advance.liquidated',user.id,now,{advanceId:adv.id,entityId:adv.entityId,totalExpenseCentavos,cashReturnCentavos,reimbursementDueCentavos,liquidationJournalId})
    ];
    if(cashReturnCentavos>0){
     if(!fund)throw fail(404,'Petty cash fund missing');
     writes.push({c:'pettyCashFunds',id:fund.id,data:{...fund,balanceCentavos:fund.balanceCentavos+cashReturnCentavos,updatedAt:now}});
    }
    if(reimbursementDueCentavos>0){
     const aparId='apar-reimb__'+adv.id;
     writes.push({c:'apArLedger',id:aparId,create:true,data:{id:aparId,docNumber:'RMB-'+adv.id.slice(0,8).toUpperCase(),type:'AP',entityId:adv.entityId,period,accountCode:'2000',amountCentavos:reimbursementDueCentavos,counterpartyName:adv.employeeName,sourceType:'advance-reimbursement',sourceId:adv.id,status:'open',createdBy:user.id,createdAt:now}});
    }
    return writes;
   });
   return send(200,{id:pre.id,status:'liquidated',totalExpenseCentavos,cashReturnCentavos,reimbursementDueCentavos,liquidationJournalId});
  }

  if(path==='/api/finance/ap-ar'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),type=url.searchParams.get('type'),status=url.searchParams.get('status');
   let rows=await store.list('apArLedger');
   if(entityId)rows=rows.filter(r=>r.entityId===entityId);
   if(type)rows=rows.filter(r=>r.type===type);
   if(status&&status!=='all')rows=rows.filter(r=>r.status===status);
   return send(200,rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  m=match(/^\/api\/finance\/ap-ar\/from-billing\/([0-9a-f-]{36})$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const bill=await store.get('billingDocuments',m[1]);
   if(!bill)return send(404,{error:'Billing document not found'});
   const input=await body(req);
   const {period,date}=resolvePeriodAndDate(input.period||(bill.createdAt||'').slice(0,7)||manilaDate().slice(0,7),input.date);
   const chart=await store.list('accountsChart');
   const postings=[];
   if(bill.deliveryFeeCentavos>0){
    postings.push({entityId:'logistics',amountCentavos:bill.deliveryFeeCentavos,glId:'gl-bill-log__'+bill.id,aparId:'apar-bill-log__'+bill.id,memo:`Logistics delivery fee ${bill.docNumber}`});
   }
   if(bill.goodsTotalCentavos>0){
    postings.push({entityId:'commissary',amountCentavos:bill.goodsTotalCentavos,glId:'gl-bill-comm__'+bill.id,aparId:'apar-bill-comm__'+bill.id,memo:`Commissary supply goods ${bill.docNumber}`});
   }
   if(!postings.length)throw fail(409,'Billing document has zero chargeable amount');
   const refs=[['billingDocuments',bill.id],...postings.map(p=>['accountingPeriods',periodId(p.entityId,period)]),...postings.map(p=>['glJournals',p.glId])];
   await store.commit(refs,docs=>{
    const bDoc=docs[0];
    if(!bDoc)throw fail(404,'Billing document not found');
    if(bDoc.financePosted)throw fail(409,'Billing document already posted to GL');
    const locks=docs.slice(1,1+postings.length);
    const gls=docs.slice(1+postings.length);
    for(let i=0;i<postings.length;i++){
     if(locks[i]?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${postings[i].entityId}`);
     if(gls[i])throw fail(409,'Billing document already posted to GL');
    }
    const writes=[{c:'billingDocuments',id:bDoc.id,data:{...bDoc,financePosted:true,financePostedAt:now,financePostedBy:user.id,financePeriod:period}}];
    for(const p of postings){
     const bal=assertBalancedLines([
      {accountCode:'1100',debitCentavos:p.amountCentavos,creditCentavos:0,memo:p.memo},
      {accountCode:'4100',debitCentavos:0,creditCentavos:p.amountCentavos,memo:p.memo}
     ],chart);
     writes.push({c:'glJournals',id:p.glId,create:true,data:{id:p.glId,entityId:p.entityId,period,date,description:p.memo,sourceType:'billing-document',sourceId:bDoc.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}});
     writes.push({c:'apArLedger',id:p.aparId,create:true,data:{id:p.aparId,docNumber:bDoc.docNumber,type:'AR',entityId:p.entityId,period,accountCode:'1100',amountCentavos:p.amountCentavos,counterpartyName:bDoc.branchId,sourceType:'billing-document',sourceId:bDoc.id,status:'open',createdBy:user.id,createdAt:now}});
    }
    writes.push(auditWrite('finance.billing.posted',user.id,now,{billingDocId:bDoc.id,docNumber:bDoc.docNumber,period,entities:postings.map(p=>p.entityId)}));
    return writes;
   });
   return send(200,{billingDocId:bill.id,posted:postings.map(p=>({entityId:p.entityId,glId:p.glId,aparId:p.aparId,amountCentavos:p.amountCentavos}))});
  }

  m=match(/^\/api\/finance\/ap-ar\/([a-zA-Z0-9_-]+)\/settle$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const pre=await store.get('apArLedger',m[1]);
   if(!pre)return send(404,{error:'AP/AR record not found'});
   const input=await body(req);assertReason(input);
   const {period,date}=resolvePeriodAndDate(input.period||pre.period,input.date);
   const chart=await store.list('accountsChart');
   const settlementJournalId='gl-settle__'+pre.id;
   await store.commit([['apArLedger',pre.id],['accountingPeriods',periodId(pre.entityId,period)],['glJournals',settlementJournalId]],([rec,pLock,existingGl])=>{
    if(!rec)throw fail(404,'AP/AR record not found');
    if(rec.status!=='open'||existingGl)throw fail(409,`AP/AR record is already ${rec.status}`);
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${rec.entityId}`);
    const lines=rec.type==='AR'
     ?[{accountCode:'1000',debitCentavos:rec.amountCentavos,creditCentavos:0,memo:`Collect ${rec.docNumber}`},{accountCode:rec.accountCode,debitCentavos:0,creditCentavos:rec.amountCentavos,memo:rec.counterpartyName}]
     :[{accountCode:rec.accountCode,debitCentavos:rec.amountCentavos,creditCentavos:0,memo:`Pay ${rec.docNumber}`},{accountCode:'1000',debitCentavos:0,creditCentavos:rec.amountCentavos,memo:rec.counterpartyName}];
    const bal=assertBalancedLines(lines,chart);
    return [
     {c:'glJournals',id:settlementJournalId,create:true,data:{id:settlementJournalId,entityId:rec.entityId,period,date,description:`Settlement ${rec.docNumber}: ${input.reason.trim()}`,sourceType:'ap-ar-settlement',sourceId:rec.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'apArLedger',id:rec.id,data:{...rec,status:'settled',settledBy:user.id,settledAt:now,settlementReason:input.reason.trim(),settlementJournalId}},
     auditWrite('finance.apar.settled',user.id,now,{aparId:rec.id,type:rec.type,entityId:rec.entityId,amountCentavos:rec.amountCentavos,settlementJournalId})
    ];
   });
   return send(200,{id:pre.id,status:'settled',settlementJournalId});
  }

  if(path==='/api/finance/journals'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),period=url.searchParams.get('period');
   let rows=await store.list('glJournals');
   if(entityId)rows=rows.filter(r=>r.entityId===entityId);
   if(period){assertMonth(period);rows=rows.filter(r=>r.period===period);}
   return send(200,rows.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  if(path==='/api/finance/journals'&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   if(typeof input.entityId!=='string'||!input.entityId.trim())throw Error('entityId is required');
   const ent=await store.get('entities',input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const {period,date}=resolvePeriodAndDate(input.period,input.date);
   const description=assertText(input.description,5,200,'Description');
   const intercompany=Boolean(input.intercompany);
   let counterpartyEntityId=null;
   if(intercompany){
    if(typeof input.counterpartyEntityId!=='string'||input.counterpartyEntityId===ent.id)throw Error('Intercompany journal requires a different counterpartyEntityId');
    const cp=await store.get('entities',input.counterpartyEntityId);
    if(!cp)throw Error('Unknown counterpartyEntityId');
    counterpartyEntityId=cp.id;
   }
   const chart=await store.list('accountsChart');
   const bal=assertBalancedLines(input.lines,chart);
   const id=randomUUID();
   let entry=null;
   await store.commit([['accountingPeriods',periodId(ent.id,period)]],([pLock])=>{
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${ent.id}`);
    entry={id,entityId:ent.id,period,date,description,sourceType:'manual',sourceId:null,intercompany,counterpartyEntityId,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now};
    return [
     {c:'glJournals',id,create:true,data:entry},
     outboxWrite({eventType:'journal.posted',aggregateId:id,scope:{entityId:ent.id},payload:{period,totalCentavos:bal.totalDebitCentavos},createdAt:now}),
     auditWrite('finance.journal.posted',user.id,now,{journalId:id,entityId:ent.id,period,totalCentavos:bal.totalDebitCentavos})
    ];
   });
   return send(201,entry);
  }

  m=match(/^\/api\/finance\/journals\/([a-zA-Z0-9_-]+)\/reverse$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);assertReason(input);
   const origPre=await store.get('glJournals',m[1]);
   if(!origPre)return send(404,{error:'Journal entry not found'});
   const {period,date}=resolvePeriodAndDate(input.period||origPre.period,input.date);
   const revId='rev__'+origPre.id;
   let revEntry=null;
   await store.commit([['glJournals',origPre.id],['glJournals',revId],['accountingPeriods',periodId(origPre.entityId,period)]],([orig,existingRev,pLock])=>{
    if(!orig)throw fail(404,'Journal entry not found');
    if(orig.reversesId)throw fail(409,'Reversing entries cannot be reversed again');
    if(existingRev)throw fail(409,'Journal entry has already been reversed');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${orig.entityId}`);
    const swapped=orig.lines.map(l=>({accountCode:l.accountCode,accountName:l.accountName,debitCentavos:l.creditCentavos,creditCentavos:l.debitCentavos,memo:`Reversal: ${orig.id}`}));
    revEntry={
     id:revId,entityId:orig.entityId,period,date,
     description:`REVERSAL (${orig.id}): ${input.reason.trim()}`,
     sourceType:'reversal',sourceId:orig.id,reversesId:orig.id,reason:input.reason.trim(),
     intercompany:orig.intercompany,counterpartyEntityId:orig.counterpartyEntityId,
     taxStatus:'not-configured',lines:swapped,
     totalDebitCentavos:orig.totalCreditCentavos,totalCreditCentavos:orig.totalDebitCentavos,
     status:'posted',createdBy:user.id,createdAt:now
    };
    return [
     {c:'glJournals',id:revId,create:true,data:revEntry},
     auditWrite('finance.journal.reversed',user.id,now,{originalJournalId:orig.id,reversalJournalId:revId,entityId:orig.entityId,period,reason:input.reason.trim()})
    ];
   });
   return send(201,revEntry);
  }

  if(path==='/api/finance/periods'&&method==='GET'){
   if(!isFin(user))return deny();
   return send(200,(await store.list('accountingPeriods')).sort((a,b)=>b.period.localeCompare(a.period)));
  }

  m=match(/^\/api\/finance\/periods\/([a-z0-9-]+)\/(\d{4}-\d{2})\/close$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const entityId=m[1],period=m[2];
   assertMonth(period);
   const ent=await store.get('entities',entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const input=await body(req);assertReason(input);
   const pid=periodId(ent.id,period);
   await store.commit([['accountingPeriods',pid]],([existing])=>{
    if(existing?.status==='closed')throw fail(409,`Accounting period ${period} is already closed for ${ent.id}`);
    return [
     {c:'accountingPeriods',id:pid,upsert:true,data:{id:pid,entityId:ent.id,period,status:'closed',closedBy:user.id,closedAt:now,reason:input.reason.trim()}},
     auditWrite('finance.period.closed',user.id,now,{entityId:ent.id,period,reason:input.reason.trim()})
    ];
   });
   return send(200,{id:pid,entityId:ent.id,period,status:'closed'});
  }

  if(path==='/api/finance/trial-balance'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),period=url.searchParams.get('period');
   if(!entityId||!period)throw Error('entityId and period are required');
   assertMonth(period);
   const ent=await store.get('entities',entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const [journals,chart]=await Promise.all([store.list('glJournals'),store.list('accountsChart')]);
   const filtered=journals.filter(j=>j.entityId===entityId&&j.period===period);
   return send(200,{entityId,period,...computeTrialBalance(filtered,chart)});
  }

  if(path==='/api/finance/export/trial-balance'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),period=url.searchParams.get('period');
   if(!entityId||!period)throw Error('entityId and period are required');
   assertMonth(period);
   const ent=await store.get('entities',entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const [journals,chart]=await Promise.all([store.list('glJournals'),store.list('accountsChart')]);
   const filtered=journals.filter(j=>j.entityId===entityId&&j.period===period);
   const tb=computeTrialBalance(filtered,chart);
   const rows=tb.rows.map(r=>[r.code,r.name,r.type,(r.debitCentavos/100).toFixed(2),(r.creditCentavos/100).toFixed(2),(r.netCentavos/100).toFixed(2)]);
   await store.append([auditTuple('report.finance.exported',user.id,now,{entityId,period,rowCount:rows.length})]);
   return sendCsv(res,`rdv-tb-${entityId}-${period}.csv`,['Code','Account','Type','Debit PHP','Credit PHP','Net PHP'],rows);
  }

  if(path==='/api/finance/statements'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),period=url.searchParams.get('period');
   if(!entityId||!period)throw Error('entityId and period are required');
   assertMonth(period);
   const ent=await store.get('entities',entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const [journals,chart,pol,pLock]=await Promise.all([
    store.list('glJournals'),store.list('accountsChart'),store.get('financePolicies',entityId),store.get('accountingPeriods',periodId(entityId,period))
   ]);
   const filtered=journals.filter(j=>j.entityId===entityId&&j.period===period);
   return send(200,{
    entity:{...ent,controlled:isControlledEntity(ent)},
    period,
    periodStatus:pLock?.status||'open',
    policy:pol,
    ...computeEntityStatements(filtered,chart)
   });
  }

  if(path==='/api/finance/consolidation'&&method==='GET'){
   if(!isFin(user))return deny();
   const period=url.searchParams.get('period');
   if(!period)throw Error('period is required');
   assertMonth(period);
   const [entityList,journals,chart]=await Promise.all([store.list('entities'),store.list('glJournals'),store.list('accountsChart')]);
   return send(200,computeConsolidation(entityList,journals,chart,period));
  }

  if(path==='/api/finance/budgets'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),period=url.searchParams.get('period')||manilaDate().slice(0,7);
   if(!entityId)throw Error('entityId is required');
   assertMonth(period);
   const ent=await store.get('entities',entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const [budgets,journals]=await Promise.all([store.list('financeBudgets'),store.list('glJournals')]);
   return send(200,computeBudgetVariance(budgets,journals,ent.id,period));
  }

  if(path==='/api/finance/budgets'&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   const ent=await store.get('entities',input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   assertMonth(input.period);
   const chart=await store.list('accountsChart');
   const acct=chart.find(a=>a.code===input.accountCode);
   if(!acct)throw Error('Unknown accountCode');
   if(!Number.isInteger(input.budgetCentavos)||input.budgetCentavos<0||input.budgetCentavos>10000000000)throw Error('budgetCentavos must be non-negative integer centavos');
   assertReason(input);
   const bid=`${ent.id}__${input.period}__${acct.code}`;
   const doc={id:bid,entityId:ent.id,period:input.period,accountCode:acct.code,accountName:acct.name,budgetCentavos:input.budgetCentavos,reason:input.reason.trim(),updatedBy:user.id,updatedAt:now};
   await store.commit([['financeBudgets',bid]],()=>[
    {c:'financeBudgets',id:bid,upsert:true,data:doc},
    auditWrite('finance.budget.saved',user.id,now,{budgetId:bid,entityId:ent.id,period:input.period,accountCode:acct.code,budgetCentavos:doc.budgetCentavos})
   ]);
   return send(200,doc);
  }

  if(path==='/api/finance/bank-reconciliation'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId'),period=url.searchParams.get('period')||manilaDate().slice(0,7);
   if(!entityId)throw Error('entityId is required');
   assertMonth(period);
   const ent=await store.get('entities',entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const [allLines,journals]=await Promise.all([store.list('bankStatements'),store.list('glJournals')]);
   const statementLines=allLines.filter(l=>l.entityId===ent.id&&l.period===period).sort((a,b)=>b.statementDate.localeCompare(a.statementDate));
   const matchedJournalMap=new Map(allLines.filter(l=>l.status==='matched'&&l.matchedJournalId).map(l=>[l.matchedJournalId,l.id]));
   const cashCodes=new Set(['1000','1010','1020','1030']);
   const bookEntries=[];
   for(const j of journals){
    if(j.entityId!==ent.id||j.period!==period)continue;
    let delta=0;
    for(const l of j.lines||[]){if(cashCodes.has(l.accountCode))delta+=l.debitCentavos-l.creditCentavos;}
    if(delta===0)continue;
    bookEntries.push({
     journalId:j.id,postingDate:j.date||j.postingDate||'',description:j.description||j.sourceType||j.id,
     direction:delta>0?'inflow':'outflow',amountCentavos:Math.abs(delta),matchedLineId:matchedJournalMap.get(j.id)||null
    });
   }
   const matchedCount=statementLines.filter(l=>l.status==='matched').length;
   const unmatchedStatementCentavos=statementLines.filter(l=>l.status!=='matched').reduce((s,l)=>s+(l.direction==='inflow'?l.amountCentavos:-l.amountCentavos),0);
   const unmatchedBookCentavos=bookEntries.filter(b=>!b.matchedLineId).reduce((s,b)=>s+(b.direction==='inflow'?b.amountCentavos:-b.amountCentavos),0);
   return send(200,{
    entityId:ent.id,period,statementLines,bookEntries,matchedCount,
    unmatchedStatementCentavos,unmatchedBookCentavos,reconciledDiffCentavos:unmatchedStatementCentavos-unmatchedBookCentavos
   });
  }

  if(path==='/api/finance/bank-reconciliation/lines'&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   const ent=await store.get('entities',input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   assertIsoDate(input.statementDate,'Statement date');
   const reference=assertText(input.reference,2,80,'Statement reference');
   if(!['inflow','outflow'].includes(input.direction))throw Error('direction must be inflow or outflow');
   assertPositiveCentavos(input.amountCentavos,'Statement amount');
   const description=assertText(input.description,3,160,'Description');
   const doc={
    id:randomUUID(),entityId:ent.id,period:input.statementDate.slice(0,7),statementDate:input.statementDate,
    reference,direction:input.direction,amountCentavos:input.amountCentavos,description,
    status:'unmatched',matchedJournalId:null,createdBy:user.id,createdAt:now
   };
   await store.append([
    ['bankStatements',doc],
    auditTuple('finance.bank.line.added',user.id,now,{lineId:doc.id,entityId:doc.entityId,period:doc.period,amountCentavos:doc.amountCentavos,direction:doc.direction})
   ]);
   return send(201,doc);
  }

  m=match(/^\/api\/finance\/bank-reconciliation\/lines\/([0-9a-f-]{36})\/match$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   if(typeof input.journalId!=='string'||!input.journalId.trim())throw Error('journalId is required');
   const [pre,journal,allLines]=await Promise.all([store.get('bankStatements',m[1]),store.get('glJournals',input.journalId.trim()),store.list('bankStatements')]);
   if(!pre)return send(404,{error:'Bank statement line not found'});
   if(!journal)return send(404,{error:'GL journal not found'});
   if(journal.entityId!==pre.entityId)throw Error('GL journal belongs to a different entity');
   const cashCodes=new Set(['1000','1010','1020','1030']);
   let delta=0;
   for(const l of journal.lines||[]){if(cashCodes.has(l.accountCode))delta+=l.debitCentavos-l.creditCentavos;}
   if(delta===0)throw Error('GL journal has no cash or bank leg');
   const jDir=delta>0?'inflow':'outflow';
   if(jDir!==pre.direction||Math.abs(delta)!==pre.amountCentavos){
    throw Error(`Cash leg mismatch (${jDir} ${Math.abs(delta)} vs statement ${pre.direction} ${pre.amountCentavos})`);
   }
   if(allLines.some(l=>l.id!==pre.id&&l.matchedJournalId===journal.id))throw fail(409,'GL journal is already matched to another bank statement line');
   let updated=null;
   await store.commit([['bankStatements',pre.id]],([line])=>{
    if(!line)throw fail(404,'Bank statement line not found');
    if(line.status==='matched')throw fail(409,'Bank statement line is already matched');
    updated={...line,status:'matched',matchedJournalId:journal.id,matchedBy:user.id,matchedAt:now};
    return [
     {c:'bankStatements',id:line.id,data:updated},
     auditWrite('finance.bank.matched',user.id,now,{lineId:line.id,journalId:journal.id,entityId:line.entityId,amountCentavos:line.amountCentavos})
    ];
   });
   return send(200,updated);
  }

  if(path==='/api/finance/forecast'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId');
   if(!entityId)throw Error('entityId is required');
   const ent=await store.get('entities',entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const asOfDate=url.searchParams.get('asOfDate')||manilaDate();
   assertIsoDate(asOfDate,'asOfDate');
   const [journals,apArLedger,rentInvoices,payrollRuns]=await Promise.all([
    store.list('glJournals'),store.list('apArLedger'),store.list('rentInvoices'),store.list('payrollRuns')
   ]);
   return send(200,computeCashForecast(journals,apArLedger,rentInvoices,payrollRuns,ent.id,asOfDate));
  }

  if(path==='/api/finance/assets'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId');
   const list=(await store.list('fixedAssets')).filter(a=>!entityId||a.entityId===entityId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(a=>({
    ...a,
    netBookValueCentavos:Math.max(0,a.costCentavos-(a.accumulatedDepCentavos||0)),
    nextMonthlyDepCentavos:computeMonthlyDepreciation(a)
   }));
   return send(200,list);
  }

  if(path==='/api/finance/assets'&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   const ent=await store.get('entities',input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const assetCode=assertText(input.assetCode,2,40,'Asset code').toUpperCase();
   const name=assertText(input.name,2,100,'Asset name');
   assertIsoDate(input.acquiredDate,'Acquired date');
   assertPositiveCentavos(input.costCentavos,'Asset cost');
   if(!Number.isInteger(input.salvageCentavos)||input.salvageCentavos<0||input.salvageCentavos>=input.costCentavos)throw Error('salvageCentavos must be integer >= 0 and < costCentavos');
   if(!Number.isInteger(input.usefulLifeMonths)||input.usefulLifeMonths<1||input.usefulLifeMonths>600)throw Error('usefulLifeMonths must be integer 1–600');
   assertReason(input);
   const doc={
    id:'fa-'+randomUUID().slice(0,8),entityId:ent.id,assetCode,name,acquiredDate:input.acquiredDate,
    costCentavos:input.costCentavos,salvageCentavos:input.salvageCentavos,usefulLifeMonths:input.usefulLifeMonths,
    accumulatedDepCentavos:0,lastDepreciatedPeriod:null,status:'active',reason:input.reason.trim(),createdBy:user.id,createdAt:now
   };
   await store.append([['fixedAssets',doc],auditTuple('finance.asset.registered',user.id,now,{assetId:doc.id,entityId:ent.id,assetCode,costCentavos:doc.costCentavos})]);
   return send(201,{...doc,netBookValueCentavos:doc.costCentavos,nextMonthlyDepCentavos:computeMonthlyDepreciation(doc)});
  }

  m=match(/^\/api\/finance\/assets\/([a-zA-Z0-9_-]+)\/depreciate$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   const period=input.period||manilaDate().slice(0,7);
   assertMonth(period);
   const pre=await store.get('fixedAssets',m[1]);
   if(!pre)return send(404,{error:'Fixed asset not found'});
   const jid=`gl:dep:${pre.id}:${period}`;
   const chart=await store.list('accountsChart');
   const postingDate=period===manilaDate().slice(0,7)?manilaDate():monthEnd(period);
   let updated=null,depAmount=0;
   await store.commit([['fixedAssets',pre.id],['accountingPeriods',periodId(pre.entityId,period)],['glJournals',jid]],([asset,pLock,existingGl])=>{
    if(!asset)throw fail(404,'Fixed asset not found');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${asset.entityId}`);
    if(existingGl)throw fail(409,`Depreciation for ${asset.assetCode} already posted in ${period}`);
    depAmount=computeMonthlyDepreciation(asset);
    if(depAmount<=0)throw fail(400,'Asset is already fully depreciated');
    const bal=assertBalancedLines([
     {accountCode:'6100',debitCentavos:depAmount,creditCentavos:0,memo:`Monthly depreciation ${asset.assetCode} (${period})`},
     {accountCode:'1500',debitCentavos:0,creditCentavos:depAmount,memo:`Accumulated depreciation ${asset.assetCode}`}
    ],chart);
    const nextAcc=(asset.accumulatedDepCentavos||0)+depAmount;
    const base=asset.costCentavos-asset.salvageCentavos;
    updated={...asset,accumulatedDepCentavos:nextAcc,lastDepreciatedPeriod:period,status:nextAcc>=base?'fully-depreciated':'active',updatedAt:now};
    return [
     {c:'glJournals',id:jid,create:true,data:{id:jid,entityId:asset.entityId,period,date:postingDate,description:`Monthly depreciation ${asset.assetCode} — ${asset.name} (${period})`,sourceType:'asset-depreciation',sourceId:asset.id,intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:user.id,createdAt:now}},
     {c:'fixedAssets',id:asset.id,data:updated},
     auditWrite('finance.asset.depreciated',user.id,now,{assetId:asset.id,entityId:asset.entityId,period,depreciationCentavos:depAmount,journalId:jid})
    ];
   });
   return send(200,{...updated,depreciationCentavos:depAmount,journalId:jid,netBookValueCentavos:updated.costCentavos-updated.accumulatedDepCentavos});
  }

  if(path==='/api/finance/recurring'&&method==='GET'){
   if(!isFin(user))return deny();
   const entityId=url.searchParams.get('entityId');
   return send(200,(await store.list('recurringExpenses')).filter(r=>!entityId||r.entityId===entityId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  if(path==='/api/finance/recurring'&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   const ent=await store.get('entities',input.entityId);
   if(!ent)return send(404,{error:'Entity not found'});
   const title=assertText(input.title,3,100,'Recurring title');
   if(!expenseAccounts.includes(input.categoryAccountCode))throw Error('categoryAccountCode must be 5100, 6100 or 6200');
   if(!paymentSources.includes(input.paymentSource))throw Error('paymentSource must be cash, petty-cash or ap');
   assertPositiveCentavos(input.amountCentavos,'Recurring amount');
   if(!Number.isInteger(input.dayOfMonth)||input.dayOfMonth<1||input.dayOfMonth>28)throw Error('dayOfMonth must be integer 1–28');
   assertReason(input);
   const doc={
    id:'rec-'+randomUUID().slice(0,8),entityId:ent.id,title,categoryAccountCode:input.categoryAccountCode,
    paymentSource:input.paymentSource,amountCentavos:input.amountCentavos,dayOfMonth:input.dayOfMonth,
    status:'active',lastRunPeriod:null,reason:input.reason.trim(),createdBy:user.id,createdAt:now
   };
   await store.append([['recurringExpenses',doc],auditTuple('finance.recurring.created',user.id,now,{recurringId:doc.id,entityId:ent.id,amountCentavos:doc.amountCentavos})]);
   return send(201,doc);
  }

  m=match(/^\/api\/finance\/recurring\/([a-zA-Z0-9_-]+)\/run$/);
  if(m&&method==='POST'){
   if(!isFin(user))return deny();
   const input=await body(req);
   const period=input.period||manilaDate().slice(0,7);
   assertMonth(period);
   const pre=await store.get('recurringExpenses',m[1]);
   if(!pre)return send(404,{error:'Recurring expense template not found'});
   const expId=`rec-exp__${pre.id}__${period}`;
   const expDate=`${period}-${String(pre.dayOfMonth).padStart(2,'0')}`;
   let expDoc=null;
   await store.commit([['recurringExpenses',pre.id],['financeExpenses',expId],['accountingPeriods',periodId(pre.entityId,period)]],([sched,existingExp,pLock])=>{
    if(!sched)throw fail(404,'Recurring expense template not found');
    if(sched.status!=='active')throw fail(409,'Recurring template is not active');
    if(pLock?.status==='closed')throw fail(409,`Accounting period ${period} is closed for ${sched.entityId}`);
    if(existingExp)throw fail(409,`Recurring expense "${sched.title}" already generated for ${period}`);
    expDoc={
     id:expId,expenseNumber:'EXP-REC-'+period.replace('-','')+'-'+sched.id.slice(-4).toUpperCase(),
     entityId:sched.entityId,period,date:expDate,amountCentavos:sched.amountCentavos,
     categoryAccountCode:sched.categoryAccountCode,paymentSource:sched.paymentSource,
     intercompany:false,counterpartyEntityId:null,hasReceipt:true,receiptRef:'REC-'+period,
     missingReceiptReason:null,missingReceiptReview:false,taxTreatment:'tax-not-configured-pending-review',
     description:`${sched.title} (Recurring ${period})`,status:'submitted',
     submittedBy:user.id,submittedAt:now,recurringTemplateId:sched.id
    };
    return [
     {c:'financeExpenses',id:expId,create:true,data:expDoc},
     {c:'recurringExpenses',id:sched.id,data:{...sched,lastRunPeriod:period,updatedAt:now}},
     auditWrite('finance.recurring.generated',user.id,now,{recurringId:sched.id,expenseId:expId,entityId:sched.entityId,period,amountCentavos:sched.amountCentavos})
    ];
   });
   return send(201,expDoc);
  }

  return false;
 };
}
