import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {branches,entities,sampleSales} from '../src/domain.mjs';
import {balancesFrom,balanceDocId,chart} from '../src/catalog.mjs';
import {commissarySeed,estimateLineCharge} from '../src/commissary.mjs';
import {logisticsSeed} from '../src/logistics.mjs';
import {assertBalancedLines} from '../src/finance.mjs';
import {computePayrollLine,hashPin} from '../src/hr.mjs';
import {evaluateReadinessSnapshot} from '../src/readiness.mjs';
import {openStore} from '../src/store.mjs';

const MONTHS=['2026-07','2026-08','2026-09','2026-10','2026-11','2026-12'];

const BRANCH_HEADCOUNT={
 'ozamiz-main':14,
 'sm-cdo':13,
 'danao':12,
 'iligan':12,
 'city-court':11,
 'airport':11,
 'pagadian':11,
 'tangub-hall':10,
 'maranding':10,
 'panguil-bay':10
};

const FIRST_NAMES=['Marco','Angela','Paolo','Clarisse','Rafael','Bea','Jerome','Camille','Kenneth','Patricia','Nico','Katrina','Gabriel','Mikaela','Joshua','Danica','Christian','Sophia','Miguel','Trisha','Adrian','Jasmine','Carlo','Hannah','Bryan','Bianca','Jayson','Tessa','Dominic','Alyssa','Francis','Rina'];
const LAST_INITIALS=['A','B','C','D','G','L','M','N','O','P','R','S','T','V'];
const BRANCH_ROLES=[
 ['Store Lead',14500],
 ['Shift Supervisor',12500],
 ['Senior Barista',11000],
 ['Barista',9800],
 ['Barista',9500],
 ['Cashier',9600],
 ['Cashier',9400],
 ['Kitchen Crew',9200],
 ['Kitchen Crew',9000],
 ['Barista',9500],
 ['Cashier',9500],
 ['Kitchen Crew',9200],
 ['Senior Barista',10800],
 ['Barista',9600]
];

function arg(name,fallback){
 const i=process.argv.indexOf(name);
 return i>=0&&i+1<process.argv.length?process.argv[i+1]:fallback;
}

function makeName(idx){
 const f=FIRST_NAMES[idx%FIRST_NAMES.length];
 const l=LAST_INITIALS[Math.floor(idx/FIRST_NAMES.length)%LAST_INITIALS.length];
 return `${f} ${l}.`;
}

function defaultWeekSchedule(emp){
 const baseDays={
  mon:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  tue:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  wed:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  thu:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  fri:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  sat:{startTime:'07:00',endTime:'16:00',unpaidBreakMinutes:60,restDay:false,scheduledMinutes:480},
  sun:{startTime:'00:00',endTime:'00:00',unpaidBreakMinutes:0,restDay:true,scheduledMinutes:0}
 };
 return {
  id:`sched-${emp.id}`,
  employeeId:emp.id,
  employerEntityId:emp.employerEntityId,
  workplaceId:emp.workplaceId,
  weekStart:'2026-12-07',
  days:baseDays,
  status:'published',
  updatedAt:'2026-07-01T00:00:00.000Z',
  updatedBy:'seed-6m'
 };
}

export async function seedSixMonths({mode='demo',dataDir='.local'}={}){
 const prevDir=process.env.RDV_DATA_DIR;
 process.env.RDV_DATA_DIR=dataDir;
 const store=await openStore(mode);
 try{
  const [existingEmps,existingChart,existingItems]=await Promise.all([
   store.list('employees'),
   store.list('accountsChart'),
   store.list('items')
  ]);
  const comm=commissarySeed();
  const logi=logisticsSeed();

  // 1. Employees (130 total: 114 branch across 10 stores [10-14 each] + 16 central)
  const employeesToUpsert=[];
  const schedulesToUpsert=[];
  let seq=101;
  const pinHashDefault=hashPin('1234');
  const nextPinHash=n=>hashPin(String(1000+(n%9000)));

  for(const b of branches){
   const target=BRANCH_HEADCOUNT[b.id]||10;
   const already=existingEmps.filter(e=>e.workplaceType==='branch'&&e.workplaceId===b.id&&!e.id.startsWith('emp-6m-')).length;
   const toCreate=Math.max(0,target-already);
   for(let j=0;j<toCreate;j+=1){
    const num=seq++;
    const id=`emp-6m-${b.id}-${String(j+1).padStart(2,'0')}`;
    const [roleTitle,hourlyRateCentavos]=BRANCH_ROLES[(already+j)%BRANCH_ROLES.length];
    const emp={
     id,code:`EMP-${num}`,name:makeName(num),accountId:null,
     employerEntityId:'principal',workplaceType:'branch',workplaceId:b.id,
     roleTitle,hourlyRateCentavos,pinHash:nextPinHash(num),status:'active',
     createdAt:'2026-07-01T00:00:00.000Z',createdBy:'seed-6m'
    };
    employeesToUpsert.push(emp);
    schedulesToUpsert.push(defaultWeekSchedule(emp));
   }
  }

  const centralSpecs=[
   ['commissary','Commissary Roaster',12000,4],
   ['logistics','Delivery Driver',11500,4],
   ['holdings','Finance & Admin Staff',15500,2],
   ['realestate','Site Technician',13000,2]
  ];
  for(const [entId,roleTitle,rate,addCount] of centralSpecs){
   for(let j=0;j<addCount;j+=1){
    const num=seq++;
    const id=`emp-6m-ent-${entId}-${String(j+1).padStart(2,'0')}`;
    const emp={
     id,code:`EMP-${num}`,name:makeName(num),accountId:null,
     employerEntityId:entId,workplaceType:'entity',workplaceId:entId,
     roleTitle:entId==='logistics'&&j%2===1?'Delivery Helper':roleTitle,
     hourlyRateCentavos:entId==='logistics'&&j%2===1?9800:rate,
     pinHash:pinHashDefault,status:'active',
     createdAt:'2026-07-01T00:00:00.000Z',createdBy:'seed-6m'
    };
    employeesToUpsert.push(emp);
    schedulesToUpsert.push(defaultWeekSchedule(emp));
   }
  }

  // Combine current seed employees + new 6m employees (avoiding duplicates)
  const empById=new Map(existingEmps.map(e=>[e.id,e]));
  for(const e of employeesToUpsert)empById.set(e.id,e);
  const allEmployees=[...empById.values()];

  // 2. 6 Months Timesheets + Payroll Runs + Central GL Payroll Accruals
  const timesheets=[];
  const payrollRuns=[];
  const glJournals=[];

  // Balanced opening equity journals for all 5 entities (2026-07-01)
  const openingByEnt={
   holdings:{cash:350000000,prop:150000000},
   principal:{cash:220000000,prop:80000000},
   commissary:{cash:150000000,prop:90000000},
   logistics:{cash:90000000,prop:120000000},
   realestate:{cash:110000000,prop:340000000}
  };
  for(const ent of entities){
   const op=openingByEnt[ent.id]||{cash:100000000,prop:0};
   const total=op.cash+op.prop;
   const lines=[
    {accountCode:'1000',debitCentavos:op.cash,creditCentavos:0,memo:`Opening bank balance (${ent.id})`},
    ...(op.prop>0?[{accountCode:'1500',debitCentavos:op.prop,creditCentavos:0,memo:`Opening property & fleet (${ent.id})`}]:[]),
    {accountCode:'3000',debitCentavos:0,creditCentavos:total,memo:`Opening equity (${ent.id})`}
   ];
   const bal=assertBalancedLines(lines,existingChart);
   glJournals.push({
    id:`gl-6m-open__${ent.id}`,entityId:ent.id,period:'2026-07',date:'2026-07-01',
    description:`6M Seed Opening Balance (${ent.name})`,sourceType:'opening',sourceId:'seed-6m',
    intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',
    lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,
    status:'posted',createdBy:'seed-6m',createdAt:'2026-07-01T00:00:00.000Z'
   });
  }

  for(let mi=0;mi<MONTHS.length;mi+=1){
   const month=MONTHS[mi];
   const periodStart=`${month}-01`;
   const periodEnd=`${month}-28`;
   const payDate=`${month}-25`;
   const payCreatedAt=`${month}-25T16:00:00.000Z`;

   for(const ent of entities){
    const entEmps=allEmployees.filter(e=>e.employerEntityId===ent.id);
    if(!entEmps.length)continue;
    const isCentral=ent.id!=='principal';
    const lines=[];
    for(let ei=0;ei<entEmps.length;ei+=1){
     const e=entEmps[ei];
     const regMin=9600+((ei+mi)%4)*480;
     const otMin=((ei+mi)%5===0)?360:120;
     const tsId=`ts-6m__${e.id}__${month}`;
     timesheets.push({
      id:tsId,employeeId:e.id,employeeCode:e.code,employeeName:e.name,
      employerEntityId:ent.id,workplaceId:e.workplaceId,period:month,periodStart,periodEnd,
      scheduledMinutes:regMin,renderedMinutes:regMin,approvedLeaveMinutes:0,suggestedOtMinutes:otMin,
      regularMinutes:regMin,otMinutes:otMin,approvedRegularMinutes:regMin,approvedOtMinutes:otMin,
      status:'approved',approvedBy:'hr',approvedAt:`${month}-24T17:00:00.000Z`,updatedAt:`${month}-24T17:00:00.000Z`,updatedBy:'hr'
     });
     lines.push(computePayrollLine(e,regMin,otMin));
    }
    const runId=`pay-6m__${ent.id}__${month}`;
    const totalGrossCentavos=lines.reduce((s,l)=>s+l.grossCentavos,0);
    const totalDeductionsCentavos=lines.reduce((s,l)=>s+l.deductionsCentavos,0);
    const totalNetPayCentavos=lines.reduce((s,l)=>s+l.netPayCentavos,0);
    const totalEmployerContribCentavos=lines.reduce((s,l)=>s+l.employerContribCentavos,0);
    const totalApprovedMinutes=lines.reduce((s,l)=>s+l.approvedRegularMin+l.approvedOtMin,0);
    const glId=`gl-pay__${runId}`;

    if(isCentral){
     const totalCost=totalGrossCentavos+totalEmployerContribCentavos;
     const bal=assertBalancedLines([
      {accountCode:'6100',debitCentavos:totalCost,creditCentavos:0,memo:`Payroll gross + employer share (${month})`},
      {accountCode:'2100',debitCentavos:0,creditCentavos:totalCost,memo:`Payroll liability (${month})`}
     ],existingChart);
     glJournals.push({
      id:glId,entityId:ent.id,period:month,date:payDate,
      description:`Payroll accrual ${ent.id} (${month} 6M)`,sourceType:'payroll-accrual',sourceId:runId,
      intercompany:false,counterpartyEntityId:null,taxStatus:'not-configured',
      lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,totalCreditCentavos:bal.totalCreditCentavos,
      status:'posted',createdBy:'finance',createdAt:payCreatedAt
     });
    }

    payrollRuns.push({
     id:runId,employerEntityId:ent.id,payrollMode:isCentral?'central':'franchise-managed',
     period:month,cutoffLabel:'6M-Monthly',employeeCount:lines.length,totalApprovedMinutes,
     totalGrossCentavos,totalDeductionsCentavos,totalNetPayCentavos,totalEmployerContribCentavos,
     lines,status:'released',payslipsReleased:true,
     financePosted:isCentral,
     ...(isCentral?{financeJournalId:glId,financePostedBy:'finance',financePostedAt:payCreatedAt}:{}),
     statutoryStatus:'illustrative-not-configured',preparedBy:'hr',approvedBy:'admin',releasedBy:'hr',
     reason:`6-month historical sample payroll (${month})`,createdAt:payCreatedAt,approvedAt:payCreatedAt,releasedAt:payCreatedAt
    });
   }
  }

  // 3. 6 Months Sales Summaries (10 branches x 6 months) + Sample POS Sales / Closings
  const salesSummaries=[];
  const salesDocs=[];
  const journalEntries=[];
  const dailyClosings=[];
  const extraMovements=[];
  const baseNov=new Map(sampleSales.map(s=>[s.branchId,s.grossCentavos]));
  const monthScale=[86,90,94,97,100,105];

  for(let mi=0;mi<MONTHS.length;mi+=1){
   const month=MONTHS[mi];
   const scale=monthScale[mi];
   for(let bi=0;bi<branches.length;bi+=1){
    const b=branches[bi];
    const novGross=baseNov.get(b.id)||65000000;
    const grossCentavos=month==='2026-11'?novGross:Math.floor((novGross*scale)/100);
    salesSummaries.push({
     id:`sample-${month}-${b.id}`,branchId:b.id,month,grossCentavos,sample:true
    });
   }

   // Detailed POS receipts & balanced daily close for Ozamiz Main + SM CDO across the 6 months
   const sampleBranches=[['ozamiz-main',4],['sm-cdo',3]];
   for(const [bId,txCount] of sampleBranches){
    const bizDate=`${month}-15`;
    let dayGross=0,dayOrders=0;
    for(let k=1;k<=txCount;k+=1){
     const saleId=`sale-6m-${bId}-${month}-${k}`;
     const qty=2+(k%3);
     const iced=k%2===0;
     const itemId=iced?'iced-americano':'hot-americano';
     const unitPrice=iced?13000:12000;
     const totalCentavos=qty*unitPrice;
     const method=k%3===0?'ewallet':(k%4===0?'card':'cash');
     const tendered=method==='cash'?Math.ceil(totalCentavos/10000)*10000:totalCentavos;
     const payment=method==='cash'
      ?{method:'cash',tenderedCentavos:tendered,changeCentavos:tendered-totalCentavos}
      :{method,amountCentavos:totalCentavos,referenceNo:`${method.toUpperCase()}-${month.replace('-','')}-${k}0${mi}`};
     const soldAt=`${bizDate}T${String(9+k).padStart(2,'0')}:15:00.000Z`;
     const consumption=[
      {itemId:'espresso-beans',qty:qty*20},
      {itemId:iced?'ice-cup':'paper-cup-12oz',qty},
      {itemId:'lid',qty}
     ];
     consumption.forEach((c,ci)=>{
      extraMovements.push({id:`${saleId}:${ci}`,branchId:bId,itemId:c.itemId,qtyDelta:-c.qty,reason:'sale',sourceId:saleId,createdAt:soldAt});
     });
     const resp={saleId,branchId:bId,terminalId:`${bId}-c1`,orderType:iced?'takeaway':'dine-in',lines:[{itemId,qty,unitPriceCentavos:unitPrice,lineTotalCentavos:totalCentavos}],subtotalCentavos:totalCentavos,discountCentavos:0,totalCentavos,payment,consumption,soldAt};
     salesDocs.push({id:saleId,branchId:bId,businessDate:bizDate,terminalId:resp.terminalId,actor:'cashier',response:resp,status:'paid',refund:null});
     const debitAcct=method==='cash'?chart.cash:(method==='ewallet'?chart.ewallet:chart.card);
     journalEntries.push({
      id:`je:sale:${saleId}`,branchId:bId,businessDate:bizDate,kind:'sale',sourceId:saleId,taxStatus:'not configured',
      lines:[{account:debitAcct,debitCentavos:totalCentavos,creditCentavos:0},{account:chart.sales,debitCentavos:0,creditCentavos:totalCentavos}],
      createdAt:soldAt
     });
     dayGross+=totalCentavos;
     dayOrders+=1;
    }
    dailyClosings.push({
     id:`${bId}_${bizDate}`,branchId:bId,date:bizDate,orders:dayOrders,refundedOrders:0,
     grossCentavos:dayGross,refundsCentavos:0,netCentavos:dayGross,closed:true,closedBy:'manager',
     reason:`6M sample day close (${bizDate})`,closedAt:`${bizDate}T22:00:00.000Z`
    });
   }
  }

  // 4. 6 Months Commissary Production Batches & Supply Orders + Logistics Dispatches & Billing
  const productionBatches=[];
  const supplyOrders=[];
  const dispatches=[];
  const billingDocuments=[];
  const policyByItem=new Map(comm.sourcingPolicies.map(p=>[p.itemId,p]));
  const itemMeta=new Map([...existingItems,...comm.extraItems].map(i=>[i.id,i]));
  const rateByBranch=new Map(logi.routeRates.map(r=>[r.branchId,r.serviceRateCentavos]));

  for(let mi=0;mi<MONTHS.length;mi+=1){
   const month=MONTHS[mi];
   // 4 Commissary preproduction batches per month (24 total) on ozamiz-main only when preproduced item exists
   for(let bi=1;bi<=4;bi+=1){
    const batchId=`batch-6m-${month}-${bi}`;
    const qty=20+bi*5;
    const beansUsed=qty*20;
    const cupUsed=qty;
    const lidUsed=qty;
    const prodAt=`${month}-${String(bi*6).padStart(2,'0')}T06:30:00.000Z`;
    productionBatches.push({
     id:batchId,batchId,branchId:'ozamiz-main',finishedItemId:'cold-brew-bottle',finishedItemName:'Bottled Cold Brew (sample)',
     bomId:'bom-cold-brew-v1',qtyProduced:qty,
     consumedComponents:[{itemId:'espresso-beans',qty:beansUsed},{itemId:'paper-cup-12oz',qty:cupUsed},{itemId:'lid',qty:lidUsed}],
     reason:`6M commissary preproduction batch ${month} #${bi}`,status:'completed',producedBy:'commissary',producedAt:prodAt
    });
   }

   for(let bi=0;bi<branches.length;bi+=1){
    const b=branches[bi];
    const orderId=`so-6m-${month}-${b.id}`;
    const dispId=`dsp-6m-${month}-${b.id}`;
    const billId=`bill-6m-${month}-${b.id}`;
    const dayStr=String(Math.min(26,5+bi*2)).padStart(2,'0');
    const relAt=`${month}-${dayStr}T08:00:00.000Z`;
    const confAt=`${month}-${dayStr}T15:30:00.000Z`;
    const beansQty=4000+((bi+mi)%3)*1000;
    const cupQty=300+((bi+mi)%3)*100;
    const rawLines=[{itemId:'espresso-beans',qty:beansQty},{itemId:'paper-cup-12oz',qty:cupQty},{itemId:'lid',qty:cupQty}];
    const pricedLines=rawLines.map(l=>{
     const im=itemMeta.get(l.itemId);
     const pol=policyByItem.get(l.itemId);
     return {itemId:l.itemId,itemName:im?.name||l.itemId,unit:im?.unit||'pc',qty:l.qty,chargeCentavos:pol?estimateLineCharge(l.qty,pol):0};
    });
    const goodsTotal=pricedLines.reduce((t,l)=>t+l.chargeCentavos,0);
    const fee=rateByBranch.get(b.id)||50000;
    const billingMode=['danao','sm-cdo','iligan','pagadian'].includes(b.id)?'invoice':'internal-transfer';
    const veh=logi.vehicles[bi%4];
    const ordNum=`SO-6M-${month.replace('-','')}-${String(bi+1).padStart(2,'0')}`;
    const dspNum=`DSP-6M-${month.replace('-','')}-${String(bi+1).padStart(2,'0')}`;

    supplyOrders.push({
     id:orderId,orderNumber:ordNum,branchId:b.id,etaLabel:'Same-day',billingMode,
     lines:pricedLines,totalCentavos:goodsTotal,status:'completed',
     reason:`6M scheduled branch replenishment (${month})`,releasedBy:'commissary',releasedAt:relAt,
     dispatchId:dispId,dispatchNumber:dspNum,completedAt:confAt,billingDocId:billId
    });

    const confirmedManifest=pricedLines.map(l=>({...l,loadedQty:l.qty,receivedQty:l.qty,varianceQty:0,billedChargeCentavos:l.chargeCentavos}));
    confirmedManifest.forEach((l,li)=>{
     extraMovements.push({id:`receipt:${dispId}:${li}`,branchId:b.id,itemId:l.itemId,qtyDelta:l.receivedQty,reason:'receipt',sourceId:dispId,createdAt:confAt});
    });

    const billingDoc={
     id:billId,docType:billingMode==='invoice'?'invoice':'internal-transfer',
     docNumber:(billingMode==='invoice'?'INV-LOG-':'TRF-LOG-')+`${month.replace('-','')}${String(bi+1).padStart(2,'0')}`,
     dispatchId:dispId,dispatchNumber:dspNum,supplyOrderId:orderId,branchId:b.id,
     lines:confirmedManifest.map(l=>({itemId:l.itemId,itemName:l.itemName,sentQty:l.qty,receivedQty:l.qty,billedChargeCentavos:l.chargeCentavos})),
     goodsTotalCentavos:goodsTotal,deliveryFeeCentavos:fee,grandTotalCentavos:goodsTotal+fee,
     status:'matched',confirmedBy:'manager',createdAt:confAt
    };
    billingDocuments.push(billingDoc);

    dispatches.push({
     id:dispId,dispatchNumber:dspNum,supplyOrderId:orderId,orderNumber:ordNum,branchId:b.id,billingMode,
     vehicleId:veh.id,vehicleCode:veh.code,driverName:veh.defaultDriver,helperName:'Helper 01',
     etaWindow:'2:00 PM',deliveryFeeCentavos:fee,status:'confirmed',manifest:confirmedManifest,
     latestGps:{lat:8.1489,lng:123.8408,speedKmh:44,checkpointLabel:`${b.name} Receiving Bay`,recordedAt:confAt},
     pod:{podId:`POD-6M-${month.replace('-','')}-${String(bi+1).padStart(2,'0')}`,receiverName:`${b.name} Manager`,evidenceNote:'Signed manifest & delivery photo verified',lines:confirmedManifest.map(l=>({itemId:l.itemId,deliveredQty:l.qty})),submittedBy:'logistics',submittedAt:confAt},
     assignedBy:'logistics',assignedAt:relAt,confirmedBy:'manager',confirmedAt:confAt,billingDocId:billId,
     reason:`6M replenishment run (${month})`,
     timeline:[{status:'assigned',at:relAt,by:'logistics'},{status:'confirmed',at:confAt,by:'manager'}]
    });
   }
  }

  // Plus 2 open released Supply Orders in 2026-12 ready to dispatch live in UI
  for(const [idx,bId] of ['ozamiz-main','sm-cdo'].entries()){
   const soId=`so-6m-open-2026-12-${bId}`;
   const im=itemMeta.get('espresso-beans'),pol=policyByItem.get('espresso-beans');
   const line={itemId:'espresso-beans',itemName:im?.name||'Espresso beans',unit:'g',qty:3000,chargeCentavos:pol?estimateLineCharge(3000,pol):216000};
   supplyOrders.push({
    id:soId,orderNumber:`SO-OPEN-120${idx+1}`,branchId:bId,etaLabel:'Tomorrow',billingMode:'internal-transfer',
    lines:[line],totalCentavos:line.chargeCentavos,status:'released',
    reason:'Open December dispatch demo order',releasedBy:'commissary',releasedAt:'2026-12-07T09:00:00.000Z'
   });
  }

  // 5. 6 Months Finance Expenses, Income & Balanced GL Journals (all 5 entities)
  const financeExpenses=[];
  const financeIncome=[];
  const expTemplates={
   logistics:[['Fuel, tolls & fleet upkeep','6100',4200000],['Chilled van servicing & tires','6100',1850000]],
   commissary:[['Raw coffee & packaging procurement','5100',9800000],['Roastery utilities & cold storage','6100',2100000]],
   realestate:[['Property preventive maintenance','6100',2600000],['Real property tax & insurance accrual','6100',1450000]],
   holdings:[['Shared legal, audit & governance','6100',2400000],['Group software & cloud ops','6100',1150000]],
   principal:[['Branch lease, power & water','6100',6400000],['Commissary supply & cafe COGS','5100',14200000]]
  };
  const incTemplates={
   logistics:[['Monthly logistics fleet delivery fees','4100',9600000]],
   commissary:[['Commissary branch supply billings','4100',18800000]],
   realestate:[['External tenant commercial lease income','4100',7800000]],
   holdings:[['Group shared services & management fee','4100',6500000]],
   principal:[['Consolidated branch cafe sales revenue','4100',42500000]]
  };

  for(let mi=0;mi<MONTHS.length;mi+=1){
   const month=MONTHS[mi];
   const date=`${month}-20`;
   const ts=`${date}T14:00:00.000Z`;
   const mult=100+mi*3;

   for(const ent of entities){
    const exps=expTemplates[ent.id]||[];
    exps.forEach(([desc,acct,baseAmt],ei)=>{
     const amt=Math.floor((baseAmt*mult)/100);
     const expId=`exp-6m-${ent.id}-${month}-${ei+1}`;
     const expNum=`EXP-${month.replace('-','')}-${ent.id.slice(0,3).toUpperCase()}${ei+1}`;
     const glId=`gl-exp__${expId}`;
     const bal=assertBalancedLines([
      {accountCode:acct,debitCentavos:amt,creditCentavos:0,memo:desc},
      {accountCode:'1000',debitCentavos:0,creditCentavos:amt,memo:expNum}
     ],existingChart);
     financeExpenses.push({
      id:expId,expenseNumber:expNum,entityId:ent.id,period:month,date,
      amountCentavos:amt,description:`${desc} (${month})`,paymentSource:'cash',
      categoryAccountCode:acct,intercompany:false,counterpartyEntityId:null,
      hasReceipt:true,receiptRef:`OR-${month.replace('-','')}-${ei+10}`,missingReceiptReason:null,
      missingReceiptReview:false,taxTreatment:'tax-not-configured-pending-review',taxStatus:'not-configured',
      status:'posted',submittedBy:'finance',submittedAt:ts,approvedBy:'admin',approvedAt:ts,
      postedBy:'finance',postedAt:ts,journalId:glId
     });
     glJournals.push({
      id:glId,entityId:ent.id,period:month,date,description:`${expNum}: ${desc} (${month})`,
      sourceType:'expense',sourceId:expId,intercompany:false,counterpartyEntityId:null,
      taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,
      totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:'finance',createdAt:ts
     });
    });

    const incs=incTemplates[ent.id]||[];
    incs.forEach(([desc,acct,baseAmt],ii)=>{
     const amt=Math.floor((baseAmt*mult)/100);
     const incId=`inc-6m-${ent.id}-${month}-${ii+1}`;
     const incNum=`INC-${month.replace('-','')}-${ent.id.slice(0,3).toUpperCase()}${ii+1}`;
     const glId=`gl-inc__${incId}`;
     const bal=assertBalancedLines([
      {accountCode:'1000',debitCentavos:amt,creditCentavos:0,memo:incNum},
      {accountCode:acct,debitCentavos:0,creditCentavos:amt,memo:desc}
     ],existingChart);
     financeIncome.push({
      id:incId,incomeNumber:incNum,entityId:ent.id,period:month,date,
      amountCentavos:amt,description:`${desc} (${month})`,settlementType:'cash',
      revenueAccountCode:acct,intercompany:false,counterpartyEntityId:null,
      taxStatus:'not-configured',status:'posted',createdBy:'finance',createdAt:ts,
      postedBy:'finance',postedAt:ts,journalId:glId
     });
     glJournals.push({
      id:glId,entityId:ent.id,period:month,date,description:`${incNum}: ${desc} (${month})`,
      sourceType:'income',sourceId:incId,intercompany:false,counterpartyEntityId:null,
      taxStatus:'not-configured',lines:bal.lines,totalDebitCentavos:bal.totalDebitCentavos,
      totalCreditCentavos:bal.totalCreditCentavos,status:'posted',createdBy:'finance',createdAt:ts
     });
    });
   }

   // Matched intercompany office lease between Real Estate (4200) and Holdings (6200) for clean elimination demo
   const icRentAmt=2500000;
   const icIncId=`inc-6m-ic-re-${month}`;
   const icExpId=`exp-6m-ic-hld-${month}`;
   const icIncBal=assertBalancedLines([
    {accountCode:'1200',debitCentavos:icRentAmt,creditCentavos:0,memo:`IC Rent AR (${month})`},
    {accountCode:'4200',debitCentavos:0,creditCentavos:icRentAmt,memo:`Intercompany HQ rent (${month})`}
   ],existingChart);
   financeIncome.push({
    id:icIncId,incomeNumber:`INC-IC-${month.replace('-','')}`,entityId:'realestate',period:month,date,
    amountCentavos:icRentAmt,description:`Intercompany HQ lease to Holdings (${month})`,settlementType:'ar',
    revenueAccountCode:'4200',intercompany:true,counterpartyEntityId:'holdings',taxStatus:'not-configured',
    status:'posted',createdBy:'finance',createdAt:ts,postedBy:'finance',postedAt:ts,journalId:`gl-inc__${icIncId}`
   });
   glJournals.push({
    id:`gl-inc__${icIncId}`,entityId:'realestate',period:month,date,description:`Intercompany HQ lease (${month})`,
    sourceType:'income',sourceId:icIncId,intercompany:true,counterpartyEntityId:'holdings',taxStatus:'not-configured',
    lines:icIncBal.lines,totalDebitCentavos:icIncBal.totalDebitCentavos,totalCreditCentavos:icIncBal.totalCreditCentavos,
    status:'posted',createdBy:'finance',createdAt:ts
   });

   const icExpBal=assertBalancedLines([
    {accountCode:'6200',debitCentavos:icRentAmt,creditCentavos:0,memo:`Intercompany HQ rent (${month})`},
    {accountCode:'2200',debitCentavos:0,creditCentavos:icRentAmt,memo:`IC Rent AP (${month})`}
   ],existingChart);
   financeExpenses.push({
    id:icExpId,expenseNumber:`EXP-IC-${month.replace('-','')}`,entityId:'holdings',period:month,date,
    amountCentavos:icRentAmt,description:`Intercompany HQ rent from Real Estate (${month})`,paymentSource:'ap',
    categoryAccountCode:'6200',intercompany:true,counterpartyEntityId:'realestate',hasReceipt:true,
    receiptRef:`IC-BILL-${month.replace('-','')}`,missingReceiptReason:null,missingReceiptReview:false,
    taxTreatment:'tax-not-configured-pending-review',taxStatus:'not-configured',status:'posted',
    submittedBy:'finance',submittedAt:ts,approvedBy:'admin',approvedAt:ts,postedBy:'finance',postedAt:ts,
    journalId:`gl-exp__${icExpId}`
   });
   glJournals.push({
    id:`gl-exp__${icExpId}`,entityId:'holdings',period:month,date,description:`Intercompany HQ rent (${month})`,
    sourceType:'expense',sourceId:icExpId,intercompany:true,counterpartyEntityId:'realestate',taxStatus:'not-configured',
    lines:icExpBal.lines,totalDebitCentavos:icExpBal.totalDebitCentavos,totalCreditCentavos:icExpBal.totalCreditCentavos,
    status:'posted',createdBy:'finance',createdAt:ts
   });
  }

  // Upsert all collections idempotently
  const upsertCollection=async(col,docs)=>{
   if(!docs.length)return;
   const chunkSize=40;
   for(let i=0;i<docs.length;i+=chunkSize){
    const slice=docs.slice(i,i+chunkSize);
    await store.commit(slice.map(d=>[col,d.id]),()=>slice.map(d=>({c:col,id:d.id,upsert:true,data:d})));
   }
  };

  await upsertCollection('employees',employeesToUpsert);
  await upsertCollection('schedules',schedulesToUpsert);
  await upsertCollection('timesheets',timesheets);
  await upsertCollection('payrollRuns',payrollRuns);
  await upsertCollection('salesSummaries',salesSummaries);
  await upsertCollection('sales',salesDocs);
  await upsertCollection('journalEntries',journalEntries);
  await upsertCollection('dailyClosings',dailyClosings);
  await upsertCollection('productionBatches',productionBatches);
  await upsertCollection('supplyOrders',supplyOrders);
  await upsertCollection('dispatches',dispatches);
  await upsertCollection('billingDocuments',billingDocuments);
  await upsertCollection('stockMovements',extraMovements);
  await upsertCollection('financeExpenses',financeExpenses);
  await upsertCollection('financeIncome',financeIncome);
  await upsertCollection('glJournals',glJournals);

  // Recompute exact stockBalances from full stockMovements ledger for 100% reconciliation parity
  const allMovements=await store.list('stockMovements');
  const nextBalances=balancesFrom(allMovements);
  await upsertCollection('stockBalances',nextBalances);

  // Verify readiness diagnostics cleanly pass
  const [finalEntities,finalJournals,finalChart,finalBalances,finalMovements,finalOutbox,finalTax,finalStat,finalSignoffs,finalEmps]=await Promise.all([
   store.list('entities'),store.list('glJournals'),store.list('accountsChart'),
   store.list('stockBalances'),store.list('stockMovements'),store.list('outbox'),
   store.list('taxProfiles'),store.list('statutoryTables'),store.list('readinessSignoffs'),
   store.list('employees')
  ]);
  const readiness=evaluateReadinessSnapshot({
   entities:finalEntities,glJournals:finalJournals,accountsChart:finalChart,
   stockBalances:finalBalances,stockMovements:finalMovements,outbox:finalOutbox,
   taxProfiles:finalTax,statutoryTables:finalStat,readinessSignoffs:finalSignoffs
  });
  if(!readiness.allAutomatedPassed){
   throw Error(`Seed failed automated integrity check: ${JSON.stringify(readiness.automatedChecks)}`);
  }

  const branchHeadcounts={};
  for(const b of branches){
   branchHeadcounts[b.id]=finalEmps.filter(e=>e.workplaceType==='branch'&&e.workplaceId===b.id).length;
  }

  return {
   ok:true,
   mode,
   dataDir:resolve(dataDir),
   months:MONTHS,
   counts:{
    employees:finalEmps.length,
    branchHeadcounts,
    timesheets:timesheets.length,
    payrollRuns:payrollRuns.length,
    salesSummaries:salesSummaries.length,
    sales:salesDocs.length,
    productionBatches:productionBatches.length,
    supplyOrders:supplyOrders.length,
    dispatches:dispatches.length,
    billingDocuments:billingDocuments.length,
    financeExpenses:financeExpenses.length,
    financeIncome:financeIncome.length,
    glJournals:finalJournals.length
   },
   readiness:readiness.automatedChecks
  };
 }finally{
  if(prevDir===undefined)delete process.env.RDV_DATA_DIR;
  else process.env.RDV_DATA_DIR=prevDir;
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const mode=arg('--mode',process.env.RDV_MODE||'demo');
 const dataDir=arg('--data-dir',process.env.RDV_DATA_DIR||'.local');
 seedSixMonths({mode,dataDir}).then(res=>console.log(JSON.stringify(res,null,2))).catch(err=>{
  console.error(err);
  process.exit(1);
 });
}
