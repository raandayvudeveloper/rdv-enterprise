import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {branches,entities,accounts,sampleSales} from './domain.mjs';
import {catalogSeed,balancesFrom} from './catalog.mjs';
import {commissarySeed} from './commissary.mjs';
import {logisticsSeed} from './logistics.mjs';
import {financeSeed} from './finance.mjs';
import {hrSeed} from './hr.mjs';
import {realestateSeed} from './realestate.mjs';
import {holdingsSeed} from './holdings.mjs';
import {capitalSeed} from './capital.mjs';
import {loyaltySeed} from './loyalty.mjs';
import {complianceSeed} from './compliance.mjs';
const initial=()=>{
 const cat=structuredClone(catalogSeed()),comm=structuredClone(commissarySeed()),log=structuredClone(logisticsSeed()),fin=structuredClone(financeSeed()),hr=structuredClone(hrSeed()),re=structuredClone(realestateSeed()),hld=structuredClone(holdingsSeed()),cap=structuredClone(capitalSeed()),loy=structuredClone(loyaltySeed()),cmp=structuredClone(complianceSeed());
 cat.items=[...cat.items,...comm.extraItems];
 return {branches:structuredClone(branches),entities:structuredClone(entities),accounts:structuredClone(accounts),royaltyVersions:[],approvalRequests:[],sessions:[],salesSummaries:structuredClone(sampleSales),...cat,suppliers:comm.suppliers,sourcingPolicies:comm.sourcingPolicies,replenishmentRules:comm.replenishmentRules,centralStock:comm.centralStock,vehicles:log.vehicles,routeRates:log.routeRates,accountsChart:fin.accountsChart,financePolicies:fin.financePolicies,pettyCashFunds:fin.pettyCashFunds,hrPolicies:hr.hrPolicies,employees:hr.employees,schedules:hr.schedules,kpiTemplates:hr.kpiTemplates,properties:re.properties,acquisitions:re.acquisitions,constructionProjects:re.constructionProjects,leases:re.leases,propertyPermits:re.propertyPermits,maintenanceOrders:re.maintenanceOrders,branchOperators:hld.branchOperators,shareholders:hld.shareholders,capitalRequests:hld.capitalRequests,intercompanyLoans:hld.intercompanyLoans,entityValuations:hld.entityValuations,investors:cap.investors,investments:cap.investments,investorDistributions:cap.investorDistributions,publishedReports:cap.publishedReports,capitalBulletins:cap.capitalBulletins,loyaltyPolicies:loy.loyaltyPolicies,customers:loy.customers,pointsBalances:loy.pointsBalances,loyaltyRewards:loy.loyaltyRewards,campaigns:loy.campaigns,taxProfiles:cmp.taxProfiles,statutoryTables:cmp.statutoryTables,royaltySettlements:[],royaltyRequests:[],branchBeneficiaries:[],productionBatches:[],cafeTables:[],cafeWaitlist:[],cafeChecklists:[],financeBudgets:[],bankStatements:[],mfaChallenges:[],customerSupportTickets:[],jobPostings:[],applicants:[],fixedAssets:[],recurringExpenses:[],outbox:[],outboxDeliveries:[],attachments:[],readinessSignoffs:[],offlineLogs:[],pointsEvents:[],redeemTokens:[],otpChallenges:[],loyaltySettlements:[],fraudSignals:[],bulletinInterests:[],capitalMessages:[],contractorClaims:[],rentInvoices:[],branchOperatorRequests:[],dividends:[],punches:[],attendanceCorrections:[],leaveOvertimeRequests:[],timesheets:[],payrollRuns:[],externalPayrollReports:[],kpiEvaluations:[],glJournals:[],financeExpenses:[],financeIncome:[],cashAdvances:[],apArLedger:[],accountingPeriods:[],sales:[],counts:[],exceptions:[],orders:[],tickets:[],journalEntries:[],dailyClosings:[],wasteReports:[],purchaseRequests:[],supplyOrders:[],complianceCases:[],notifications:[],dispatches:[],gpsSamples:[],deliveryDisputes:[],billingDocuments:[],shifts:[],audit:[]};
};
export async function openStore(mode){
  if(mode==='demo'){
   const dir=resolve(process.env.RDV_DATA_DIR||'.local'),file=resolve(dir,'state.json');await mkdir(dir,{recursive:true});let state;
   try{state=JSON.parse(await readFile(file,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;state=initial();await writeFile(file,JSON.stringify(state,null,2));}
   const persist=async next=>{await writeFile(file+'.tmp',JSON.stringify(next,null,2));await rename(file+'.tmp',file);};
   let migrated=false;
   if(!state.approvalRequests){state.approvalRequests=[];migrated=true;}
   if(!state.sessions){state.sessions=[];migrated=true;}
   if(!state.salesSummaries){state.salesSummaries=structuredClone(sampleSales);migrated=true;}
   if(!state.stockBalances){state.stockBalances=balancesFrom(state.stockMovements||[]);migrated=true;}
   for(const [k,v] of Object.entries(catalogSeed()))if(!state[k]){state[k]=v;migrated=true;}
   const comm=structuredClone(commissarySeed()),log=structuredClone(logisticsSeed()),fin=structuredClone(financeSeed()),hr=structuredClone(hrSeed()),re=structuredClone(realestateSeed()),hld=structuredClone(holdingsSeed()),cap=structuredClone(capitalSeed()),loy=structuredClone(loyaltySeed()),cmp=structuredClone(complianceSeed());
   for(const item of comm.extraItems)if(!state.items.some(x=>x.id===item.id)){state.items.push(item);migrated=true;}
   for(const k of ['suppliers','sourcingPolicies','replenishmentRules','centralStock'])if(!state[k]){state[k]=comm[k];migrated=true;}
   for(const k of ['vehicles','routeRates'])if(!state[k]){state[k]=log[k];migrated=true;}
   for(const k of ['accountsChart','financePolicies','pettyCashFunds'])if(!state[k]){state[k]=fin[k];migrated=true;}
   for(const acct of fin.accountsChart)if(!state.accountsChart.some(x=>x.id===acct.id)){state.accountsChart.push(acct);migrated=true;}
   for(const k of ['hrPolicies','employees','schedules','kpiTemplates'])if(!state[k]){state[k]=hr[k];migrated=true;}
   for(const k of ['properties','acquisitions','constructionProjects','leases','propertyPermits','maintenanceOrders'])if(!state[k]){state[k]=re[k];migrated=true;}
   for(const k of ['branchOperators','shareholders','capitalRequests','intercompanyLoans','entityValuations'])if(!state[k]){state[k]=hld[k];migrated=true;}
   for(const k of ['investors','investments','investorDistributions','publishedReports','capitalBulletins'])if(!state[k]){state[k]=cap[k];migrated=true;}
   for(const k of ['loyaltyPolicies','customers','pointsBalances','loyaltyRewards','campaigns'])if(!state[k]){state[k]=loy[k];migrated=true;}
   for(const k of ['taxProfiles','statutoryTables'])if(!state[k]){state[k]=cmp[k];migrated=true;}
   for(const k of ['pointsEvents','redeemTokens','otpChallenges','loyaltySettlements','fraudSignals','bulletinInterests','capitalMessages','contractorClaims','rentInvoices','branchOperatorRequests','dividends','royaltyRequests','royaltySettlements','branchBeneficiaries','productionBatches','cafeTables','cafeWaitlist','cafeChecklists','financeBudgets','bankStatements','mfaChallenges','customerSupportTickets','jobPostings','applicants','fixedAssets','recurringExpenses','outbox','outboxDeliveries','attachments','readinessSignoffs','offlineLogs','punches','attendanceCorrections','leaveOvertimeRequests','timesheets','payrollRuns','externalPayrollReports','kpiEvaluations','glJournals','financeExpenses','financeIncome','cashAdvances','apArLedger','accountingPeriods','sales','counts','exceptions','orders','tickets','journalEntries','dailyClosings','wasteReports','purchaseRequests','supplyOrders','complianceCases','notifications','dispatches','gpsSamples','deliveryDisputes','billingDocuments','shifts'])if(!state[k]){state[k]=[];migrated=true;}
   for(const a of state.accounts)if(!a.grants){a.grants=[{role:a.role,branchIds:a.branchIds||[]}];delete a.role;delete a.branchIds;migrated=true;}
   for(const a of accounts)if(!state.accounts.some(x=>x.id===a.id)){state.accounts.push(structuredClone(a));migrated=true;}
   if(migrated)await persist(state);
   let queue=Promise.resolve();
   const run=fn=>{const task=queue.then(async()=>{const next=structuredClone(state);const result=await fn(next);await persist(next);state=next;return result;});queue=task.catch(()=>{});return task;};
   return {
    list:async c=>structuredClone(state[c]||[]),
    get:async(c,id)=>structuredClone((state[c]||[]).find(x=>x.id===id)||null),
    login:async(id,password)=>password==='RDV-demo-only'?structuredClone(state.accounts.find(x=>x.id===id&&x.active)||null):null,
    append:rows=>run(next=>{for(const [c,x] of rows){if(!next[c])next[c]=[];if(next[c].some(y=>y.id===x.id))throw Error('Duplicate record');next[c].push(x);}}),
    commit:(refs,decide)=>run(next=>{const docs=refs.map(([c,id])=>structuredClone((next[c]||[]).find(x=>x.id===id)||null));for(const w of decide(docs)){if(!next[w.c])next[w.c]=[];const list=next[w.c];const i=list.findIndex(x=>x.id===w.id);if(w.delete){if(i>=0)list.splice(i,1);}else if(w.create){if(i>=0)throw Error('Duplicate record');list.push(w.data);}else if(w.upsert){if(i>=0)list[i]=w.data;else list.push(w.data);}else{if(i<0)throw Error('Missing record');list[i]=w.data;}}})
   };
  }
  if(mode!=='firebase-emulator'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080'||process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099')throw Error('Only local demo and fixed loopback emulator supported.');
  const {initializeApp}=await import('firebase-admin/app');const {getFirestore}=await import('firebase-admin/firestore');const {getAuth}=await import('firebase-admin/auth');
  const app=initializeApp({projectId:'demo-rdv-enterprise'}),db=getFirestore(app),auth=getAuth(app);
  for(const [c,docs] of Object.entries(initial()))for(const x of docs){const ref=db.collection(c).doc(x.id);await db.runTransaction(async t=>{if(!(await t.get(ref)).exists)t.create(ref,x);});}
  for(const a of accounts){try{await auth.getUser(a.id)}catch(e){if(e.code!=='auth/user-not-found')throw e;await auth.createUser({uid:a.id,email:a.email,password:'RDV-demo-only',displayName:a.name});}}
  return {
   list:async c=>(await db.collection(c).get()).docs.map(d=>d.data()),
   get:async(c,id)=>{let s=await db.collection(c).doc(id).get();return s.exists?s.data():null;},
   login:async(id,password)=>{let a=accounts.find(x=>x.id===id);if(!a)return null;let r=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:a.email,password,returnSecureToken:true})});if(!r.ok)return null;let {idToken}=await r.json();let decoded=await auth.verifyIdToken(idToken);let s=await db.collection('accounts').doc(decoded.uid).get();return s.exists&&s.data().active?s.data():null;},
   append:async rows=>{const batch=db.batch();for(const [c,x] of rows)batch.create(db.collection(c).doc(x.id),x);await batch.commit();},
   commit:(refs,decide)=>db.runTransaction(async t=>{const snaps=await Promise.all(refs.map(([c,id])=>t.get(db.collection(c).doc(id))));const writes=decide(snaps.map(s=>s.exists?s.data():null));for(const w of writes){const ref=db.collection(w.c).doc(w.id);if(w.delete)t.delete(ref);else if(w.create)t.create(ref,w.data);else t.set(ref,w.data);}})
  };
}
