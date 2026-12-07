import {randomUUID} from 'node:crypto';
import {branches,manilaDate,assertReason,branchScope,grantRoles,hasRole} from './domain.mjs';
import {signCatalogSnapshot,verifyCatalogSnapshot,verifyCatalogSnapshotSignature,sortOfflineEvents} from './offline.mjs';
import {sendCsv} from './export-utils.mjs';
import {outboxWrite} from './outbox.mjs';

export const units=['g','pc'];
export const itemTypes=['ingredient','packaging','finished'];
export const productionModes=['made-to-order','preproduced'];
const stockTypes=['ingredient','packaging'];
const idPattern=/^[a-z0-9][a-z0-9-]{1,39}$/;
const saleIdPattern=/^[A-Za-z0-9_-]{8,64}$/;

export const balanceDocId=(branchId,itemId)=>`${branchId}__${itemId}`;
export const closingId=(branchId,date)=>`${branchId}_${date}`;
export const chart={
 cash:'1000 Cash',
 ewallet:'1020 E-Wallet / GCash Clearing',
 card:'1030 Card Settlement Clearing',
 sales:'4000 Sales',
 discounts:'4150 Discounts and allowances',
 refunds:'4100 Refunds and returns'
};

export function computeDiscount(subtotalCentavos,discountInput){
 if(!discountInput)return {discountCentavos:0,discount:null};
 if(typeof discountInput!=='object')throw Error('Invalid discount payload');
 const validTypes=['promo-pct','fixed','senior-pwd-preview'];
 if(!validTypes.includes(discountInput.type))throw Error('Discount type must be promo-pct, fixed, or senior-pwd-preview');
 assertReason({reason:discountInput.reason});
 const ref=typeof discountInput.referenceCode==='string'&&discountInput.referenceCode.trim()?discountInput.referenceCode.trim().slice(0,40):'';
 const maxDiscount=Math.floor(subtotalCentavos/2);
 let discountCentavos=0;
 if(discountInput.type==='fixed'){
  if(!Number.isInteger(discountInput.amountCentavos)||discountInput.amountCentavos<=0||discountInput.amountCentavos>maxDiscount)throw Error(`Fixed discount must be integer 1–${maxDiscount} centavos (max 50%)`);
  discountCentavos=discountInput.amountCentavos;
 }else{
  if(!Number.isInteger(discountInput.bps)||discountInput.bps<1||discountInput.bps>5000)throw Error('Percentage discount bps must be integer 1–5000 (0.01%–50%)');
  discountCentavos=Math.floor((subtotalCentavos*discountInput.bps+5000)/10000);
  if(discountCentavos<=0||discountCentavos>maxDiscount)throw Error('Computed discount out of 1–50% range');
 }
 return {
  discountCentavos,
  discount:{
   type:discountInput.type,
   ...(discountInput.type==='fixed'?{}:{bps:discountInput.bps}),
   amountCentavos:discountCentavos,
   ...(ref?{referenceCode:ref}:{}),
   reason:discountInput.reason.trim(),
   taxTreatment:discountInput.type==='senior-pwd-preview'?'not-configured-preview-only':'standard-discount-preview'
  }
 };
}

export function balancesFrom(movements){
 const map=new Map();
 for(const m of movements){const id=balanceDocId(m.branchId,m.itemId);const cur=map.get(id)||{id,branchId:m.branchId,itemId:m.itemId,balance:0};cur.balance+=m.qtyDelta;map.set(id,cur);}
 return [...map.values()];
}

export function catalogSeed(){
 const stockMovements=branches.flatMap(b=>[['espresso-beans',5000],['paper-cup-12oz',500],['lid',500],['ice-cup',500]].map(([itemId,qty])=>({id:`opening:${b.id}:${itemId}`,branchId:b.id,itemId,qtyDelta:qty,reason:'opening',sourceId:'opening',createdAt:'2026-11-01T00:00:00.000Z'})));
 return {
  items:[
   {id:'espresso-beans',name:'Espresso beans',unit:'g',type:'ingredient',status:'active'},
   {id:'paper-cup-12oz',name:'Paper cup (12 oz)',unit:'pc',type:'packaging',status:'active'},
   {id:'lid',name:'Lid',unit:'pc',type:'packaging',status:'active'},
   {id:'ice-cup',name:'Ice-serving cup (sample)',unit:'pc',type:'packaging',status:'active'},
   {id:'hot-americano',name:'Hot Americano',unit:'pc',type:'finished',status:'active',station:'bar'},
   {id:'iced-americano',name:'Iced Americano',unit:'pc',type:'finished',status:'active',station:'bar'}
  ],
  boms:[
   {id:'bom:hot-americano:1',itemId:'hot-americano',version:1,effectiveDate:'2026-11-01',status:'published',components:[{itemId:'espresso-beans',qty:20},{itemId:'paper-cup-12oz',qty:1},{itemId:'lid',qty:1}]},
   {id:'bom:iced-americano:1',itemId:'iced-americano',version:1,effectiveDate:'2026-11-01',status:'published',components:[{itemId:'espresso-beans',qty:20},{itemId:'paper-cup-12oz',qty:1},{itemId:'lid',qty:1},{itemId:'ice-cup',qty:1}]}
  ],
  prices:[
   {id:'price:hot-americano:1',itemId:'hot-americano',version:1,effectiveDate:'2026-11-01',priceCentavos:12000,status:'published'},
   {id:'price:iced-americano:1',itemId:'iced-americano',version:1,effectiveDate:'2026-11-01',priceCentavos:13000,status:'published'}
  ],
  stockMovements,
  stockBalances:balancesFrom(stockMovements),
  terminals:[
   {id:'ozamiz-counter-1',branchId:'ozamiz-main',name:'Counter 1',status:'active'},
   {id:'ozamiz-counter-2',branchId:'ozamiz-main',name:'Counter 2',status:'active'}
  ]
 };
}

export function assertItem(i){
 if(!i||typeof i.id!=='string'||!idPattern.test(i.id))throw Error('Item id must be lowercase letters, digits and dashes');
 if(typeof i.name!=='string'||i.name.trim().length<2||i.name.length>80)throw Error('Item name must be 2–80 characters');
 if(!units.includes(i.unit))throw Error('Unit must be g or pc');
 if(!itemTypes.includes(i.type))throw Error('Type must be ingredient, packaging or finished');
 if(i.productionMode!==undefined&&!productionModes.includes(i.productionMode))throw Error('productionMode must be made-to-order or preproduced');
}
export function assertWhole(q,max){if(!Number.isInteger(q)||q<=0||q>max)throw Error(`Quantity must be a whole number from 1 to ${max}`)}
export function assertEffective(d){
 if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)throw Error('Invalid effective date');
 if(d<manilaDate())throw Error('Backdating is disabled');
}
export function assertDate(d){
 if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)throw Error('Date must be a real date, YYYY-MM-DD');
}
export function assertComponents(list){
 if(!Array.isArray(list)||!list.length||list.length>10)throw Error('Provide 1–10 components');
 const seen=new Set();
 for(const c of list){if(!c||typeof c.itemId!=='string'||seen.has(c.itemId))throw Error('Components must be unique items');seen.add(c.itemId);assertWhole(c.qty,100000);}
}

export function versionAt(list,itemId,date){
 return list.filter(v=>v.itemId===itemId&&v.status==='published'&&v.effectiveDate<=date).sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||b.version-a.version)[0]||null;
}

export function resolveSale(lines,items,boms,prices,date){
 const priced=[],consumption=new Map();
 for(const line of lines){
  const item=items.find(i=>i.id===line.itemId);
  if(!item||item.type!=='finished')throw Error(`Unknown finished item: ${line.itemId}`);
  const bom=versionAt(boms,item.id,date),price=versionAt(prices,item.id,date);
  if(!bom)throw Error(`No published recipe for ${item.name} on ${date}`);
  if(!price)throw Error(`No published price for ${item.name} on ${date}`);
  priced.push({itemId:item.id,itemName:item.name,station:item.station||'bar',qty:line.qty,...(line.modifiers?{modifiers:line.modifiers}:{}),unitPriceCentavos:price.priceCentavos,lineTotalCentavos:price.priceCentavos*line.qty,priceVersion:price.id,recipeVersion:bom.id});
  if(item.productionMode==='preproduced'){
   consumption.set(item.id,(consumption.get(item.id)||0)+line.qty);
  }else{
   for(const c of bom.components)consumption.set(c.itemId,(consumption.get(c.itemId)||0)+c.qty*line.qty);
  }
 }
 return {lines:priced,consumption:[...consumption].map(([itemId,qty])=>({itemId,qty})),totalCentavos:priced.reduce((t,l)=>t+l.lineTotalCentavos,0)};
}

export function balanceOf(movements,branchId,itemId){return movements.filter(m=>m.branchId===branchId&&m.itemId===itemId).reduce((t,m)=>t+m.qtyDelta,0)}

function tenderBuckets(payment,totalCentavos){
 if(!payment||payment.method==='cash')return [[chart.cash,totalCentavos]];
 if(payment.method==='ewallet')return [[chart.ewallet,totalCentavos]];
 if(payment.method==='card')return [[chart.card,totalCentavos]];
 if(payment.method==='split'&&Array.isArray(payment.tenders)){
  const map=new Map();
  for(const t of payment.tenders){
   const acct=t.method==='cash'?chart.cash:t.method==='ewallet'?chart.ewallet:chart.card;
   map.set(acct,(map.get(acct)||0)+t.amountCentavos);
  }
  return [...map.entries()];
 }
 return [[chart.cash,totalCentavos]];
}

export function journalEntry(id,branchId,date,kind,sourceId,totalCentavos,createdAt,payment=null,discountCentavos=0){
 const buckets=tenderBuckets(payment,totalCentavos);
 const grossCentavos=totalCentavos+(discountCentavos||0);
 let lines;
 if(kind==='sale'){
  lines=[...buckets.map(([account,amt])=>({account,debitCentavos:amt,creditCentavos:0})),...(discountCentavos>0?[{account:chart.discounts,debitCentavos:discountCentavos,creditCentavos:0}]:[]),{account:chart.sales,debitCentavos:0,creditCentavos:grossCentavos}];
 }else{
  lines=[{account:chart.refunds,debitCentavos:grossCentavos,creditCentavos:0},...(discountCentavos>0?[{account:chart.discounts,debitCentavos:0,creditCentavos:discountCentavos}]:[]),...buckets.map(([account,amt])=>({account,debitCentavos:0,creditCentavos:amt}))];
 }
 const debit=lines.reduce((t,l)=>t+l.debitCentavos,0),credit=lines.reduce((t,l)=>t+l.creditCentavos,0);
 if(debit!==credit||debit!==grossCentavos)throw Error('Journal entry does not balance');
 return {id,branchId,businessDate:date,kind,sourceId,lines,taxStatus:'not configured',createdAt};
}

function methodAmountsOf(payment,totalCentavos){
 if(!payment)return {cash:0,ewallet:0,card:0};
 if(payment.method==='cash')return {cash:totalCentavos,ewallet:0,card:0};
 if(payment.method==='ewallet')return {cash:0,ewallet:totalCentavos,card:0};
 if(payment.method==='card')return {cash:0,ewallet:0,card:totalCentavos};
 if(payment.method==='split'&&Array.isArray(payment.tenders)){
  let cash=0,ewallet=0,card=0;
  for(const t of payment.tenders){
   if(t.method==='cash')cash+=t.amountCentavos;
   else if(t.method==='ewallet')ewallet+=t.amountCentavos;
   else if(t.method==='card')card+=t.amountCentavos;
  }
  return {cash,ewallet,card};
 }
 return {cash:0,ewallet:0,card:0};
}

export function computeShiftCashSummary(shift,sales){
 let cashSalesCentavos=0,cashRefundsCentavos=0,ewalletSalesCentavos=0,cardSalesCentavos=0,ewalletRefundsCentavos=0,cardRefundsCentavos=0,saleCount=0;
 for(const s of sales){
  if(s.branchId!==shift.branchId)continue;
  if(shift.terminalId&&s.response?.terminalId!==shift.terminalId)continue;
  const amts=methodAmountsOf(s.response?.payment,s.response?.totalCentavos||0);
  const soldAt=s.response?.soldAt||'';
  if(soldAt>=shift.openedAt&&(!shift.closedAt||soldAt<=shift.closedAt)){
   saleCount+=1;
   cashSalesCentavos+=amts.cash;
   ewalletSalesCentavos+=amts.ewallet;
   cardSalesCentavos+=amts.card;
  }
  const refAt=s.refund?.at||'';
  if(s.status==='refunded'&&refAt>=shift.openedAt&&(!shift.closedAt||refAt<=shift.closedAt)){
   cashRefundsCentavos+=amts.cash;
   ewalletRefundsCentavos+=amts.ewallet;
   cardRefundsCentavos+=amts.card;
  }
 }
 const netCashCentavos=cashSalesCentavos-cashRefundsCentavos;
 const expectedCashCentavos=shift.openingFloatCentavos+netCashCentavos;
 return {cashSalesCentavos,cashRefundsCentavos,netCashCentavos,ewalletSalesCentavos,ewalletRefundsCentavos,cardSalesCentavos,cardRefundsCentavos,expectedCashCentavos,saleCount};
}

export function computeSalesBreakdown(sales,orders,shifts,branchId,date){
 const summary=dayTotals(sales,branchId,date,orders);
 const mine=sales.filter(s=>s.branchId===branchId&&s.response?.businessDate===date);
 const byMethod={
  cash:{method:'cash',salesCount:0,grossCentavos:0,refundsCentavos:0,netCentavos:0},
  ewallet:{method:'ewallet',salesCount:0,grossCentavos:0,refundsCentavos:0,netCentavos:0},
  card:{method:'card',salesCount:0,grossCentavos:0,refundsCentavos:0,netCentavos:0}
 };
 const itemMap=new Map(),termMap=new Map(),cashierMap=new Map(),discountMap=new Map();
 for(const s of mine){
  const r=s.response;
  const disc=r.discountCentavos||0;
  const sub=r.subtotalCentavos??(r.totalCentavos+disc);
  const amts=methodAmountsOf(r.payment,r.totalCentavos);
  for(const k of ['cash','ewallet','card']){
   if(amts[k]>0){
    byMethod[k].salesCount+=1;
    byMethod[k].grossCentavos+=amts[k];
    if(s.status==='refunded')byMethod[k].refundsCentavos+=amts[k];
    byMethod[k].netCentavos=byMethod[k].grossCentavos-byMethod[k].refundsCentavos;
   }
  }
  for(const l of r.lines||[]){
   const cur=itemMap.get(l.itemId)||{itemId:l.itemId,itemName:l.itemName,grossQty:0,grossCentavos:0,refundedQty:0,refundedCentavos:0,netQty:0,netCentavos:0};
   cur.grossQty+=l.qty;cur.grossCentavos+=l.lineTotalCentavos;
   if(s.status==='refunded'){cur.refundedQty+=l.qty;cur.refundedCentavos+=l.lineTotalCentavos;}
   cur.netQty=cur.grossQty-cur.refundedQty;cur.netCentavos=cur.grossCentavos-cur.refundedCentavos;
   itemMap.set(l.itemId,cur);
  }
  const tid=r.terminalId||'unassigned';
  const tc=termMap.get(tid)||{terminalId:tid,orders:0,grossCentavos:0,refundsCentavos:0,netCentavos:0};
  tc.orders+=1;tc.grossCentavos+=r.totalCentavos;
  if(s.status==='refunded')tc.refundsCentavos+=r.totalCentavos;
  tc.netCentavos=tc.grossCentavos-tc.refundsCentavos;
  termMap.set(tid,tc);
  const cid=r.cashierId||'terminal-staff';
  const cc=cashierMap.get(cid)||{cashierId:cid,orders:0,grossCentavos:0,discountsCentavos:0,refundsCentavos:0,netCentavos:0};
  cc.orders+=1;cc.grossCentavos+=sub;cc.discountsCentavos+=disc;
  if(s.status==='refunded')cc.refundsCentavos+=r.totalCentavos;
  cc.netCentavos=cc.grossCentavos-cc.discountsCentavos-cc.refundsCentavos;
  cashierMap.set(cid,cc);
  if(r.discount&&disc>0){
   const dc=discountMap.get(r.discount.type)||{type:r.discount.type,count:0,discountCentavos:0};
   dc.count+=1;dc.discountCentavos+=disc;
   discountMap.set(r.discount.type,dc);
  }
 }
 const dayShifts=shifts.filter(sh=>sh.branchId===branchId&&manilaDate(new Date(sh.openedAt))===date);
 return {
  branchId,date,summary,
  byPaymentMethod:[byMethod.cash,byMethod.ewallet,byMethod.card],
  byItem:[...itemMap.values()].sort((a,b)=>b.grossCentavos-a.grossCentavos),
  byTerminal:[...termMap.values()].sort((a,b)=>a.terminalId.localeCompare(b.terminalId)),
  byCashier:[...cashierMap.values()].sort((a,b)=>b.netCentavos-a.netCentavos),
  byDiscount:[...discountMap.values()].sort((a,b)=>b.discountCentavos-a.discountCentavos),
  shifts:dayShifts
 };
}

export function dayTotals(sales,branchId,date,orders=[]){
 const mine=sales.filter(s=>s.branchId===branchId&&s.response.businessDate===date);
 const gross=mine.reduce((t,s)=>t+s.response.totalCentavos,0);
 const refunded=mine.filter(s=>s.status==='refunded');
 const refunds=refunded.reduce((t,s)=>t+s.response.totalCentavos,0);
 const voidedOrders=orders.filter(o=>o.branchId===branchId&&o.status==='voided'&&o.voidedAt&&manilaDate(new Date(o.voidedAt))===date).length;
 return {branchId,date,orders:mine.length,refundedOrders:refunded.length,voidedOrders,grossCentavos:gross,refundsCentavos:refunds,netCentavos:gross-refunds};
}

export function computeMenuEngineering({items,boms,prices,sourcingPolicies,sales,branchId,asOfDate,days=30}){
 const cutoffMs=Date.parse(asOfDate+'T00:00:00Z')-(days-1)*86400000;
 const cutoffDate=new Date(cutoffMs).toISOString().slice(0,10);
 const windowSales=(sales||[]).filter(s=>s.branchId===branchId&&s.status!=='refunded'&&s.response?.businessDate>=cutoffDate&&s.response?.businessDate<=asOfDate);
 const policyMap=new Map((sourcingPolicies||[]).map(p=>[p.itemId,p]));
 const itemMap=new Map((items||[]).map(i=>[i.id,i]));
 const soldMap=new Map(),revMap=new Map(),ingConsumed=new Map();
 for(const s of windowSales){
  for(const l of s.response?.lines||[]){
   soldMap.set(l.itemId,(soldMap.get(l.itemId)||0)+l.qty);
   revMap.set(l.itemId,(revMap.get(l.itemId)||0)+l.lineTotalCentavos);
  }
  for(const c of s.response?.consumption||[]){
   ingConsumed.set(c.itemId,(ingConsumed.get(c.itemId)||0)+c.qty);
  }
 }
 const rawItems=(items||[]).filter(i=>i.type==='finished'&&i.status==='active').map(item=>{
  const price=versionAt(prices||[],item.id,asOfDate);
  const bom=versionAt(boms||[],item.id,asOfDate);
  if(!price||!bom)return null;
  let recipeCostCentavos=0;
  for(const c of bom.components||[]){
   const pol=policyMap.get(c.itemId);
   if(pol&&pol.packQty>0){
    recipeCostCentavos+=Math.floor((c.qty*pol.supplyPriceCentavos+Math.floor(pol.packQty/2))/pol.packQty);
   }
  }
  const marginCentavos=price.priceCentavos-recipeCostCentavos;
  const marginBps=price.priceCentavos>0?Math.floor((marginCentavos*10000+Math.floor(price.priceCentavos/2))/price.priceCentavos):0;
  const unitsSold=soldMap.get(item.id)||0;
  const revenueCentavos=revMap.get(item.id)||0;
  return {
   itemId:item.id,itemName:item.name,station:item.station||'bar',
   priceCentavos:price.priceCentavos,recipeCostCentavos,marginCentavos,marginBps,
   unitsSold,revenueCentavos,totalContributionCentavos:marginCentavos*unitsSold
  };
 }).filter(Boolean);
 const avgUnits=rawItems.length?rawItems.reduce((s,x)=>s+x.unitsSold,0)/rawItems.length:0;
 const avgMargin=rawItems.length?rawItems.reduce((s,x)=>s+x.marginCentavos,0)/rawItems.length:0;
 const menuItems=rawItems.map(x=>{
  const highPop=x.unitsSold>=avgUnits&&x.unitsSold>0;
  const highMargin=x.marginCentavos>=avgMargin;
  const quadrant=highPop&&highMargin?'Star':(highPop&&!highMargin?'Plowhorse':(!highPop&&highMargin?'Puzzle':'Dog'));
  return {...x,quadrant};
 }).sort((a,b)=>b.totalContributionCentavos-a.totalContributionCentavos||a.itemName.localeCompare(b.itemName));
 const ingredientDemand7d=[...ingConsumed.entries()].map(([itemId,consumedQty])=>{
  const it=itemMap.get(itemId);
  return {itemId,itemName:it?.name||itemId,unit:it?.unit||'pc',consumedWindowQty:consumedQty,projected7dQty:Math.ceil((consumedQty*7)/days)};
 }).sort((a,b)=>b.projected7dQty-a.projected7dQty);
 const totalUnits=menuItems.reduce((s,x)=>s+x.unitsSold,0);
 const avgDailyOrders=Math.ceil(totalUnits/days);
 const suggestedDailyStaffHours=Math.max(8,Math.ceil((avgDailyOrders*6)/60)+8);
 return {branchId,asOfDate,days,totalUnitsSold:totalUnits,menuItems,ingredientDemand7d,suggestedDailyStaffHours,indicativeOnly:true};
}

export function reconciliation(movements,counts,balanceDoc,branchId,itemId){
 const mine=movements.filter(m=>m.branchId===branchId&&m.itemId===itemId);
 const sumOf=reason=>mine.filter(m=>m.reason===reason).reduce((t,m)=>t+m.qtyDelta,0);
 const posted=counts.filter(c=>c.branchId===branchId&&c.itemId===itemId&&c.status==='posted').sort((a,b)=>b.postedAt.localeCompare(a.postedAt))[0]||null;
 const ledger=mine.reduce((t,m)=>t+m.qtyDelta,0);
 return {
  branchId,itemId,
  opening:sumOf('opening'),receipts:sumOf('receipt'),localPurchases:sumOf('local-purchase'),consumption:-sumOf('sale'),waste:-sumOf('waste'),refunds:sumOf('refund-restore'),adjustments:sumOf('count-adjustment'),
  balance:balanceDoc?balanceDoc.balance:0,ledgerBalance:ledger,balanceMatchesLedger:(balanceDoc?balanceDoc.balance:0)===ledger,
  latestCount:posted?{countId:posted.id,countedQty:posted.countedQty,theoreticalQty:posted.theoreticalQty,varianceQty:posted.varianceQty,postedAt:posted.postedAt}:null,
  gapFlag:!!posted&&posted.varianceQty!==0
 };
}

export function catalogRoutes({store,json,body,fail,denied}){
 const central=user=>grantRoles(user).some(r=>['superadmin','commissary'].includes(r));
 const sells=user=>grantRoles(user).some(r=>['manager','cashier'].includes(r));
 const kitchen=user=>grantRoles(user).some(r=>['kitchen'].includes(r));
 const finance=user=>grantRoles(user).some(r=>['finance'].includes(r));
 const auditDoc=(action,actor,details)=>({id:randomUUID(),action,actor,createdAt:new Date().toISOString(),details});
 const auditTuple=(action,actor,details)=>['audit',auditDoc(action,actor,details)];
 const auditWrite=(action,actor,details)=>{const d=auditDoc(action,actor,details);return {c:'audit',id:d.id,create:true,data:d};};
 const canSeeBranchStock=(user,branchId)=>central(user)||(grantRoles(user).some(r=>['gm','manager','cashier'].includes(r))&&branchScope(user).includes(branchId));
 const canSeeBranchFinance=(user,branchId)=>hasRole(user,'superadmin')||finance(user)||(grantRoles(user).some(r=>['gm','manager','cashier'].includes(r))&&branchScope(user).includes(branchId));
 const canSeeBranchLedger=(user,branchId)=>hasRole(user,'superadmin')||finance(user)||(grantRoles(user).some(r=>['gm','manager'].includes(r))&&branchScope(user).includes(branchId));
 const canSeeBranchOrders=(user,branchId)=>hasRole(user,'superadmin')||(grantRoles(user).some(r=>['gm','manager','cashier'].includes(r))&&branchScope(user).includes(branchId));
 const canSeeBranchTickets=(user,branchId)=>hasRole(user,'superadmin')||(grantRoles(user).some(r=>['kitchen','gm','manager','cashier'].includes(r))&&branchScope(user).includes(branchId));
 const balanceWrite=(branchId,itemId,balance)=>{const id=balanceDocId(branchId,itemId);return {c:'stockBalances',id,upsert:true,data:{id,branchId,itemId,balance}};};
 const validateLines=lines=>{
  if(!Array.isArray(lines)||!lines.length||lines.length>20)throw Error('Provide 1–20 sale lines');
  return lines.map(l=>{
   if(!l||typeof l.itemId!=='string')throw Error('Each line needs an item');
   assertWhole(l.qty,100);
   if(l.modifiers!==undefined&&(typeof l.modifiers!=='string'||l.modifiers.length>120))throw Error('Modifiers must be 120 characters or less');
   const mod=typeof l.modifiers==='string'?l.modifiers.trim():'';
   return {itemId:l.itemId,qty:l.qty,...(mod?{modifiers:mod}:{})};
  });
 };
 const validatePayment=(paymentInput,totalCentavos)=>{
  if(!paymentInput||typeof paymentInput!=='object')throw Error('Payment must be provided');
  if(paymentInput.method==='cash'){
   if(!Number.isInteger(paymentInput.tenderedCentavos)||paymentInput.tenderedCentavos<0)throw Error('Payment must be cash with a whole-centavo tendered amount');
   if(paymentInput.tenderedCentavos<totalCentavos)throw Error('Tendered amount is less than the total');
   return {method:'cash',tenderedCentavos:paymentInput.tenderedCentavos,changeCentavos:paymentInput.tenderedCentavos-totalCentavos};
  }
  if(paymentInput.method==='ewallet'||paymentInput.method==='card'){
   const amt=paymentInput.amountCentavos??paymentInput.tenderedCentavos??totalCentavos;
   if(!Number.isInteger(amt)||amt!==totalCentavos)throw Error(`${paymentInput.method} amount must match the exact sale total`);
   const ref=typeof paymentInput.referenceNo==='string'?paymentInput.referenceNo.trim():'';
   if(ref.length<4||ref.length>40)throw Error(`${paymentInput.method} referenceNo must be 4–40 characters`);
   return {method:paymentInput.method,amountCentavos:totalCentavos,tenderedCentavos:totalCentavos,changeCentavos:0,referenceNo:ref};
  }
  if(paymentInput.method==='split'){
   if(!Array.isArray(paymentInput.tenders)||paymentInput.tenders.length<2||paymentInput.tenders.length>4)throw Error('Split payment requires 2–4 tender legs');
   let sumAmount=0,sumTendered=0,sumChange=0;
   const normalized=[];
   for(const leg of paymentInput.tenders){
    if(!leg||!['cash','ewallet','card'].includes(leg.method)||!Number.isInteger(leg.amountCentavos)||leg.amountCentavos<=0)throw Error('Each split tender leg needs a valid method and positive whole-centavo amountCentavos');
    sumAmount+=leg.amountCentavos;
    if(leg.method==='cash'){
     const tend=leg.tenderedCentavos??leg.amountCentavos;
     if(!Number.isInteger(tend)||tend<leg.amountCentavos)throw Error('Cash split leg tenderedCentavos cannot be less than amountCentavos');
     const chg=tend-leg.amountCentavos;
     sumTendered+=tend;sumChange+=chg;
     normalized.push({method:'cash',amountCentavos:leg.amountCentavos,tenderedCentavos:tend,changeCentavos:chg});
    }else{
     const ref=typeof leg.referenceNo==='string'?leg.referenceNo.trim():'';
     if(ref.length<4||ref.length>40)throw Error(`${leg.method} split leg requires referenceNo (4–40 characters)`);
     if(leg.tenderedCentavos!==undefined&&leg.tenderedCentavos!==leg.amountCentavos)throw Error(`${leg.method} split leg cannot over-tender`);
     sumTendered+=leg.amountCentavos;
     normalized.push({method:leg.method,amountCentavos:leg.amountCentavos,referenceNo:ref});
    }
   }
   if(sumAmount!==totalCentavos)throw Error('Split tender amounts must equal the exact sale total');
   return {method:'split',tenderedCentavos:sumTendered,changeCentavos:sumChange,tenders:normalized};
  }
  throw Error('Payment method must be cash, ewallet, card, or split');
 };
 const validateTerminal=async(terminalId,branchId)=>{
  if(terminalId===undefined||terminalId===null)return null;
  if(typeof terminalId!=='string'||!idPattern.test(terminalId))throw Error('Invalid terminal id');
  const terminal=await store.get('terminals',terminalId);
  if(!terminal)throw Error('Unknown terminal');
  if(terminal.branchId!==branchId)return 'DENY';
  if(terminal.status!=='active')throw Error('Terminal is not active');
  return terminal;
 };
 const buildSaleWrites=({saleId,branchId,terminalId,orderId,orderType,sale,payment,discountInfo=null,now,date,userId,bals,extraSaleFields={}})=>{
  const shortStock=[],writes=[];
  const subtotalCentavos=sale.totalCentavos;
  const discountCentavos=discountInfo?.discountCentavos||0;
  const netTotalCentavos=subtotalCentavos-discountCentavos;
  sale.consumption.forEach((c,i)=>{
   const after=(bals[i]?bals[i].balance:0)-c.qty;
   if(after<0)shortStock.push({itemId:c.itemId,balanceAfter:after});
   writes.push(balanceWrite(branchId,c.itemId,after));
   writes.push({c:'stockMovements',id:`${saleId}:${i}`,create:true,data:{id:`${saleId}:${i}`,branchId,itemId:c.itemId,qtyDelta:-c.qty,reason:'sale',sourceId:saleId,createdAt:now}});
  });
  const response={saleId,...(orderId?{orderId}:{}),branchId,cashierId:userId,terminalId:terminalId||null,soldAt:now,businessDate:date,lines:sale.lines,consumption:sale.consumption,subtotalCentavos,discountCentavos,...(discountInfo?.discount?{discount:discountInfo.discount}:{}),totalCentavos:netTotalCentavos,shortStock,status:'posted',payment,...extraSaleFields};
  writes.unshift({c:'sales',id:saleId,create:true,data:{id:saleId,branchId,status:'posted',...extraSaleFields,response}});
  shortStock.forEach(x=>writes.push({c:'exceptions',id:`${saleId}:short:${x.itemId}`,create:true,data:{id:`${saleId}:short:${x.itemId}`,type:'short-stock',saleId,branchId,itemId:x.itemId,balanceAfter:x.balanceAfter,status:'open',createdAt:now}}));
  writes.push({c:'tickets',id:`ticket:${saleId}`,create:true,data:{id:`ticket:${saleId}`,saleId,orderId:orderId||null,branchId,terminalId:terminalId||null,orderType:orderType||'takeaway',station:sale.lines[0]?.station||'bar',status:'open',lines:sale.lines.map(l=>({itemId:l.itemId,itemName:l.itemName,qty:l.qty,...(l.modifiers?{modifiers:l.modifiers}:{})})),createdAt:now}});
  if(payment){const jid=`je:sale:${saleId}`;writes.push({c:'journalEntries',id:jid,create:true,data:journalEntry(jid,branchId,date,'sale',saleId,netTotalCentavos,now,payment,discountCentavos)});}
  writes.push(outboxWrite({eventType:'order.completed',aggregateId:saleId,scope:{branchId},payload:{totalCentavos:netTotalCentavos,discountCentavos,...(orderId?{orderId}:{})},createdAt:now}));
  if(sale.consumption.length>0)writes.push(outboxWrite({eventType:'inventory.consumed',aggregateId:saleId,scope:{branchId},payload:{lineCount:sale.consumption.length},createdAt:now}));
  writes.push(auditWrite('sale.posted',userId,{saleId,...(orderId?{orderId}:{}),branchId,...(terminalId?{terminalId}:{}),subtotalCentavos,discountCentavos,totalCentavos:netTotalCentavos}));
  return writes;
 };

 return async function handle(req,res,path,user){
  const method=req.method,now=new Date().toISOString();
  const send=(status,data)=>{json(res,status,data);return true;};
  const deny=async()=>{await denied(user,req,path);return send(403,{error:'Not authorized for this action'});};
  const url=new URL(req.url,'http://localhost');
  const match=re=>path.match(re);

  if(path==='/api/catalog'&&method==='GET'){
   if(!(central(user)||sells(user)||hasRole(user,'gm')))return deny();
   const isCentral=central(user);
   const [items,boms,prices,allBranches]=await Promise.all([store.list('items'),store.list('boms'),store.list('prices'),store.list('branches')]);
   return send(200,{items,boms:isCentral?boms:boms.filter(b=>b.status==='published'),prices:isCentral?prices:prices.filter(p=>p.status==='published'),branches:allBranches.filter(b=>isCentral||branchScope(user).includes(b.id)).map(b=>({id:b.id,name:b.name}))});
  }

  if(path==='/api/items'&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);assertItem(input);
   const item={id:input.id,name:input.name.trim(),unit:input.unit,type:input.type,status:'active',...(input.productionMode==='preproduced'?{productionMode:'preproduced'}:{})};
   await store.append([['items',item],auditTuple('item.created',user.id,{itemId:item.id,unit:item.unit,type:item.type})]);
   return send(201,{id:item.id});
  }

  let m=match(/^\/api\/items\/([a-z0-9-]+)\/change-requests$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);
   if(typeof input.name!=='string'||input.name.trim().length<2||input.name.length>80)throw Error('Item name must be 2–80 characters');
   assertReason(input);
   const item=await store.get('items',m[1]);
   if(!item)return send(404,{error:'Item not found'});
   const pending=(await store.list('approvalRequests')).some(r=>r.targetCollection==='items'&&r.targetId===item.id&&r.status==='pending');
   if(pending)return send(409,{error:'A change request for this item is already pending'});
   const request={id:randomUUID(),type:'item.update',targetCollection:'items',targetId:item.id,before:{name:item.name},after:{name:input.name.trim()},status:'pending',requestedBy:user.id,requestedAt:now,reason:input.reason.trim()};
   await store.append([['approvalRequests',request],auditTuple('item.change.requested',user.id,{requestId:request.id,itemId:item.id})]);
   return send(201,{id:request.id});
  }

  m=match(/^\/api\/items\/([a-z0-9-]+)\/boms$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);assertEffective(input.effectiveDate);assertReason(input);assertComponents(input.components);
   const items=await store.list('items'),item=items.find(i=>i.id===m[1]);
   if(!item||item.type!=='finished')throw Error('Recipes belong to finished items');
   for(const c of input.components){const comp=items.find(i=>i.id===c.itemId);if(!comp||!stockTypes.includes(comp.type))throw Error(`Component must be a stock item: ${c.itemId}`);}
   const version=(await store.list('boms')).filter(b=>b.itemId===item.id).length+1;
   const draft={id:`bom:${item.id}:${version}`,itemId:item.id,version,effectiveDate:input.effectiveDate,status:'draft',components:input.components.map(c=>({itemId:c.itemId,qty:c.qty})),reason:input.reason.trim(),createdBy:user.id,createdAt:now};
   await store.append([['boms',draft],auditTuple('recipe.draft.created',user.id,{id:draft.id,effectiveDate:draft.effectiveDate})]);
   return send(201,{id:draft.id});
  }

  m=match(/^\/api\/items\/([a-z0-9-]+)\/prices$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const input=await body(req);assertEffective(input.effectiveDate);assertReason(input);assertWhole(input.priceCentavos,10000000);
   const items=await store.list('items'),item=items.find(i=>i.id===m[1]);
   if(!item||item.type!=='finished')throw Error('Prices belong to finished items');
   const version=(await store.list('prices')).filter(p=>p.itemId===item.id).length+1;
   const draft={id:`price:${item.id}:${version}`,itemId:item.id,version,effectiveDate:input.effectiveDate,priceCentavos:input.priceCentavos,status:'draft',reason:input.reason.trim(),createdBy:user.id,createdAt:now};
   await store.append([['prices',draft],auditTuple('price.draft.created',user.id,{id:draft.id,priceCentavos:draft.priceCentavos,effectiveDate:draft.effectiveDate})]);
   return send(201,{id:draft.id});
  }

  m=match(/^\/api\/catalog\/(boms|prices)\/([^/]+)\/publish-requests$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const targetId=decodeURIComponent(m[2]);
   const input=await body(req);assertReason(input);
   const doc=await store.get(m[1],targetId);
   if(!doc)return send(404,{error:'Draft not found'});
   if(doc.status!=='draft')return send(409,{error:'Only drafts can be published'});
   const pending=(await store.list('approvalRequests')).some(r=>r.type==='catalog.publish'&&r.targetId===targetId&&r.status==='pending');
   if(pending)return send(409,{error:'A publish request is already pending'});
   const request={id:randomUUID(),type:'catalog.publish',targetCollection:m[1],targetId,status:'pending',requestedBy:user.id,requestedAt:now,reason:input.reason.trim()};
   await store.append([['approvalRequests',request],auditTuple('catalog.publish.requested',user.id,{requestId:request.id,targetId})]);
   return send(201,{id:request.id});
  }

  if(path==='/api/terminals'&&method==='GET'){
   if(!(hasRole(user,'superadmin')||sells(user)||hasRole(user,'gm')||kitchen(user)))return deny();
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||branchScope(user).includes(branchId)))return deny();
   return send(200,(await store.list('terminals')).filter(t=>t.branchId===branchId));
  }

  if(path==='/api/terminals'&&method==='POST'){
   if(!hasRole(user,'superadmin'))return deny();
   const input=await body(req);
   if(typeof input.id!=='string'||!idPattern.test(input.id))throw Error('Terminal id must be lowercase letters, digits and dashes');
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(typeof input.name!=='string'||input.name.trim().length<2||input.name.length>60)throw Error('Terminal name must be 2–60 characters');
   const terminal={id:input.id,branchId:input.branchId,name:input.name.trim(),status:'active'};
   await store.append([['terminals',terminal],auditTuple('terminal.created',user.id,{terminalId:terminal.id,branchId:terminal.branchId})]);
   return send(201,{id:terminal.id});
  }

  m=match(/^\/api\/terminals\/([a-z0-9-]+)\/status$/);
  if(m&&method==='POST'){
   if(!hasRole(user,'superadmin'))return deny();
   const input=await body(req);
   if(typeof input.active!=='boolean')throw Error('Active must be true or false');
   assertReason(input);
   await store.commit([['terminals',m[1]]],([t])=>{
    if(!t)throw fail(404,'Terminal not found');
    return [{c:'terminals',id:t.id,data:{...t,status:input.active?'active':'disabled'}},auditWrite('terminal.status.changed',user.id,{terminalId:t.id,before:t.status,after:input.active?'active':'disabled',reason:input.reason.trim()})];
   });
   return send(200,{ok:true});
  }

  if(path==='/api/counts'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!canSeeBranchStock(user,branchId))return deny();
    return send(200,(await store.list('counts')).filter(c=>c.branchId===branchId).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)));
   }
   if(!central(user))return deny();
   return send(200,(await store.list('counts')).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)));
  }

  if(path==='/api/exceptions'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(branchId){
    if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
    if(!canSeeBranchStock(user,branchId))return deny();
    return send(200,(await store.list('exceptions')).filter(e=>e.branchId===branchId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
   }
   if(!central(user))return deny();
   return send(200,(await store.list('exceptions')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  if(path==='/api/counts'&&method==='POST'){
   if(!sells(user))return deny();
   const input=await body(req);
   if(!branchScope(user).includes(input.branchId))return deny();
   if(!Number.isInteger(input.countedQty)||input.countedQty<0||input.countedQty>1000000)throw Error('Counted quantity must be a whole number, 0 or more');
   const items=await store.list('items'),item=items.find(i=>i.id===input.itemId);
   if(!item||!stockTypes.includes(item.type))throw Error('Count a stock item');
   const count={id:randomUUID(),branchId:input.branchId,itemId:item.id,countedQty:input.countedQty,status:'submitted',submittedBy:user.id,submittedAt:now};
   await store.append([['counts',count],auditTuple('count.submitted',user.id,{countId:count.id,branchId:count.branchId,itemId:count.itemId})]);
   return send(201,{id:count.id});
  }

  m=match(/^\/api\/counts\/([0-9a-f-]{36})\/post$/);
  if(m&&method==='POST'){
   if(!central(user))return deny();
   const pre=await store.get('counts',m[1]);
   if(!pre)return send(404,{error:'Count not found'});
   if(pre.status!=='submitted')return send(409,{error:'Count already posted'});
   let result=null;
   await store.commit([['counts',pre.id],['stockBalances',balanceDocId(pre.branchId,pre.itemId)]],([c,bal])=>{
    if(!c)throw fail(404,'Count not found');
    if(c.status!=='submitted')throw fail(409,'Count already posted');
    const theoretical=bal?bal.balance:0;
    const variance=c.countedQty-theoretical;
    result={id:c.id,theoreticalQty:theoretical,varianceQty:variance};
    const writes=[{c:'counts',id:c.id,data:{...c,status:'posted',theoreticalQty:theoretical,varianceQty:variance,postedBy:user.id,postedAt:now}},balanceWrite(c.branchId,c.itemId,c.countedQty)];
    if(variance!==0)writes.push({c:'stockMovements',id:`count:${c.id}`,create:true,data:{id:`count:${c.id}`,branchId:c.branchId,itemId:c.itemId,qtyDelta:variance,reason:'count-adjustment',sourceId:c.id,createdAt:now}});
    writes.push(auditWrite('count.posted',user.id,{countId:c.id,theoreticalQty:theoretical,countedQty:c.countedQty,varianceQty:variance}));
    return writes;
   });
   return send(200,result);
  }

  if(path==='/api/orders'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),status=url.searchParams.get('status');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!canSeeBranchOrders(user,branchId))return deny();
   if(status&&!['open','paid','voided','all'].includes(status))throw Error('Invalid order status filter');
   return send(200,(await store.list('orders')).filter(o=>o.branchId===branchId&&(!status||status==='all'||o.status===status)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  if(path==='/api/orders'&&method==='POST'){
   if(!sells(user))return deny();
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!branchScope(user).includes(input.branchId))return deny();
   const orderId=input.orderId===undefined?randomUUID():input.orderId;
   if(typeof orderId!=='string'||!saleIdPattern.test(orderId))throw Error('orderId must be 8–64 letters, digits, dash or underscore');
   const termCheck=await validateTerminal(input.terminalId,input.branchId);
   if(termCheck==='DENY')return deny();
   const orderType=input.orderType===undefined?'takeaway':input.orderType;
   if(!['dine-in','takeaway'].includes(orderType))throw Error('orderType must be dine-in or takeaway');
   if(input.note!==undefined&&(typeof input.note!=='string'||input.note.length>120))throw Error('Note must be 120 characters or less');
   const lines=validateLines(input.lines);
   const [items,boms,prices]=await Promise.all([store.list('items'),store.list('boms'),store.list('prices')]);
   const preview=resolveSale(lines,items,boms,prices,manilaDate());
   const order={id:orderId,branchId:input.branchId,terminalId:input.terminalId||null,cashierId:user.id,orderType,note:typeof input.note==='string'?input.note.trim():'',status:'open',lines,previewTotalCentavos:preview.totalCentavos,createdAt:now};
   await store.append([['orders',order],auditTuple('order.opened',user.id,{orderId:order.id,branchId:order.branchId,terminalId:order.terminalId,orderType:order.orderType})]);
   return send(201,order);
  }

  m=match(/^\/api\/orders\/([A-Za-z0-9_-]{8,64})\/void$/);
  if(m&&method==='POST'){
   if(!sells(user))return deny();
   const input=await body(req);assertReason(input);
   const pre=await store.get('orders',m[1]);
   if(!pre)return send(404,{error:'Order not found'});
   if(!branchScope(user).includes(pre.branchId))return deny();
   await store.commit([['orders',pre.id]],([o])=>{
    if(!o)throw fail(404,'Order not found');
    if(o.status!=='open')throw fail(409,'Only open orders can be voided; refund paid orders instead');
    return [{c:'orders',id:o.id,data:{...o,status:'voided',voidedBy:user.id,voidedAt:now,voidReason:input.reason.trim()}},auditWrite('order.voided',user.id,{orderId:o.id,branchId:o.branchId,reason:input.reason.trim()})];
   });
   return send(200,{orderId:pre.id,status:'voided'});
  }

  m=match(/^\/api\/orders\/([A-Za-z0-9_-]{8,64})\/pay$/);
  if(m&&method==='POST'){
   if(!sells(user))return deny();
   const input=await body(req);
   const pre=await store.get('orders',m[1]);
   if(!pre)return send(404,{error:'Order not found'});
   if(!branchScope(user).includes(pre.branchId))return deny();
   if(pre.status==='voided')return send(409,{error:'Voided order cannot be paid'});
   if(pre.status==='paid'){
    const existingSale=await store.get('sales',pre.id);
    if(existingSale)return send(200,{...existingSale.response,orderId:pre.id,replayed:true});
   }
   const [items,boms,prices]=await Promise.all([store.list('items'),store.list('boms'),store.list('prices')]);
   const date=manilaDate();
   const sale=resolveSale(pre.lines,items,boms,prices,date);
   const discountInfo=computeDiscount(sale.totalCentavos,input.discount);
   const netTotal=sale.totalCentavos-discountInfo.discountCentavos;
   const payment=validatePayment(input.payment,netTotal);
   const balanceIds=sale.consumption.map(c=>balanceDocId(pre.branchId,c.itemId));
   const closing=closingId(pre.branchId,date);
   let created=false;
   await store.commit([['orders',pre.id],['sales',pre.id],...balanceIds.map(id=>['stockBalances',id]),['dailyClosings',closing]],([o,s,...rest])=>{
    const dayClosing=rest.pop();
    const bals=rest;
    if(!o)throw fail(404,'Order not found');
    if(o.status==='paid'||s)return [];
    if(o.status!=='open')throw fail(409,'Order cannot be paid');
    if(dayClosing)throw fail(409,'Business day is closed');
    created=true;
    return [
     {c:'orders',id:o.id,data:{...o,status:'paid',paidAt:now,paidBy:user.id,saleId:o.id,subtotalCentavos:sale.totalCentavos,discountCentavos:discountInfo.discountCentavos,totalCentavos:netTotal}},
     ...buildSaleWrites({saleId:o.id,branchId:o.branchId,terminalId:o.terminalId,orderId:o.id,orderType:o.orderType,sale,payment,discountInfo,now,date,userId:user.id,bals})
    ];
   });
   const stored=await store.get('sales',pre.id);
   return send(created?201:200,{...stored.response,orderId:pre.id,replayed:!created});
  }

  if(path==='/api/sales'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),date=url.searchParams.get('date');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   assertDate(date);
   if(!canSeeBranchFinance(user,branchId))return deny();
   return send(200,(await store.list('sales')).filter(s=>s.branchId===branchId&&s.response.businessDate===date).sort((a,b)=>b.response.soldAt.localeCompare(a.response.soldAt)));
  }

  if(path==='/api/sales'&&method==='POST'){
   if(!sells(user))return deny();
   const input=await body(req);
   if(typeof input.saleId!=='string'||!saleIdPattern.test(input.saleId))throw Error('saleId must be 8–64 letters, digits, dash or underscore');
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!branchScope(user).includes(input.branchId))return deny();
   const lines=validateLines(input.lines);
   const existing=await store.get('sales',input.saleId);
   if(existing)return send(200,{...existing.response,replayed:true});
   const termCheck=await validateTerminal(input.terminalId,input.branchId);
   if(termCheck==='DENY')return deny();
   const [items,boms,prices]=await Promise.all([store.list('items'),store.list('boms'),store.list('prices')]);
   const date=manilaDate();
   const sale=resolveSale(lines,items,boms,prices,date);
   const discountInfo=computeDiscount(sale.totalCentavos,input.discount);
   const netTotal=sale.totalCentavos-discountInfo.discountCentavos;
   const payment=input.payment!==undefined?validatePayment(input.payment,netTotal):null;
   const balanceIds=sale.consumption.map(c=>balanceDocId(input.branchId,c.itemId));
   const closing=closingId(input.branchId,date);
   let created=false;
   await store.commit([['sales',input.saleId],...balanceIds.map(id=>['stockBalances',id]),['dailyClosings',closing]],([s,...rest])=>{
    const dayClosing=rest.pop();
    const bals=rest;
    if(s)return [];
    if(dayClosing)throw fail(409,'Business day is closed');
    created=true;
    return buildSaleWrites({saleId:input.saleId,branchId:input.branchId,terminalId:input.terminalId,orderType:input.orderType,sale,payment,discountInfo,now,date,userId:user.id,bals});
   });
   const stored=await store.get('sales',input.saleId);
   return send(created?201:200,{...stored.response,replayed:!created});
  }

  m=match(/^\/api\/sales\/([A-Za-z0-9_-]{8,64})\/refund$/);
  if(m&&method==='POST'){
   const input=await body(req);assertReason(input);
   if(typeof input.recoverable!=='boolean')throw Error('recoverable must be true or false');
   const pre=await store.get('sales',m[1]);
   if(!pre)return send(404,{error:'Sale not found'});
   const isCentral=central(user);
   if(!isCentral&&!(sells(user)&&branchScope(user).includes(pre.branchId)))return deny();
   if(input.recoverable&&!isCentral)return deny();
   const restored=input.recoverable;
   const consumption=pre.response.consumption;
   const closing=closingId(pre.branchId,pre.response.businessDate);
   await store.commit([['sales',pre.id],...consumption.map(c=>['stockBalances',balanceDocId(pre.branchId,c.itemId)]),['dailyClosings',closing]],([s,...rest])=>{
    const dayClosing=rest.pop();
    const bals=rest;
    if(!s)throw fail(404,'Sale not found');
    if(s.status!=='posted')throw fail(409,'Sale already refunded');
    if(dayClosing)throw fail(409,'Business day is closed');
    const writes=[{c:'sales',id:s.id,data:{...s,status:'refunded',refund:{by:user.id,at:now,reason:input.reason.trim(),recoverable:input.recoverable,restored}}}];
    if(restored)consumption.forEach((c,i)=>{
     writes.push(balanceWrite(s.branchId,c.itemId,(bals[i]?bals[i].balance:0)+c.qty));
     writes.push({c:'stockMovements',id:`${s.id}:refund:${i}`,create:true,data:{id:`${s.id}:refund:${i}`,branchId:s.branchId,itemId:c.itemId,qtyDelta:c.qty,reason:'refund-restore',sourceId:s.id,createdAt:now}});
    });
    if(s.response.payment){const jid=`je:refund:${s.id}`;writes.push({c:'journalEntries',id:jid,create:true,data:journalEntry(jid,s.branchId,s.response.businessDate,'refund',s.id,s.response.totalCentavos,now,s.response.payment,s.response.discountCentavos||0)});}
    writes.push(auditWrite('sale.refunded',user.id,{saleId:s.id,restored,reason:input.reason.trim()}));
    return writes;
   });
   return send(200,{saleId:pre.id,status:'refunded',restored});
  }

  if(path==='/api/tickets'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),station=url.searchParams.get('station'),status=url.searchParams.get('status')||'open';
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!canSeeBranchTickets(user,branchId))return deny();
   return send(200,(await store.list('tickets')).filter(t=>{
    if(t.branchId!==branchId)return false;
    if(station&&t.station!==station)return false;
    if(status==='all')return true;
    if(status==='open')return t.status==='open'||t.status==='in-progress';
    if(status==='ready')return t.status==='prepared';
    return t.status===status;
   }).sort((a,b)=>a.createdAt.localeCompare(b.createdAt)));
  }

  if(path==='/api/tickets/metrics'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!canSeeBranchTickets(user,branchId))return deny();
   const all=(await store.list('tickets')).filter(t=>t.branchId===branchId);
   const openList=all.filter(t=>t.status==='open');
   const inProg=all.filter(t=>t.status==='in-progress');
   const readyList=all.filter(t=>t.status==='prepared');
   const servedList=all.filter(t=>t.status==='served');
   const timed=all.filter(t=>Number.isFinite(t.prepSeconds));
   const avgPrepSeconds=timed.length?Math.round(timed.reduce((s,t)=>s+t.prepSeconds,0)/timed.length):0;
   const shortBoard=t=>({ticketNo:'#'+t.saleId.slice(0,8).toUpperCase(),orderType:t.orderType||'takeaway',station:t.station||'bar',status:t.status});
   return send(200,{
    branchId,
    openCount:openList.length,
    inProgressCount:inProg.length,
    readyCount:readyList.length,
    servedCount:servedList.length,
    avgPrepSeconds,
    displayBoard:{
     preparing:[...openList,...inProg].slice(-12).map(shortBoard),
     ready:readyList.slice(-12).map(shortBoard)
    }
   });
  }

  m=match(/^\/api\/tickets\/([^/]+)\/start$/);
  if(m&&method==='POST'){
   const ticketId=decodeURIComponent(m[1]);
   const pre=await store.get('tickets',ticketId);
   if(!pre)return send(404,{error:'Ticket not found'});
   if(!(kitchen(user)||sells(user))||!branchScope(user).includes(pre.branchId))return deny();
   let updated=null;
   await store.commit([['tickets',pre.id]],([t])=>{
    if(!t)throw fail(404,'Ticket not found');
    if(t.status!=='open')throw fail(409,`Ticket cannot start from status ${t.status}`);
    updated={...t,status:'in-progress',startedBy:user.id,startedAt:now};
    return [{c:'tickets',id:t.id,data:updated},auditWrite('ticket.started',user.id,{ticketId:t.id,branchId:t.branchId})];
   });
   return send(200,updated);
  }

  m=match(/^\/api\/tickets\/([^/]+)\/prepared$/);
  if(m&&method==='POST'){
   const ticketId=decodeURIComponent(m[1]);
   const pre=await store.get('tickets',ticketId);
   if(!pre)return send(404,{error:'Ticket not found'});
   if(!(kitchen(user)||sells(user))||!branchScope(user).includes(pre.branchId))return deny();
   await store.commit([['tickets',pre.id]],([t])=>{
    if(!t)throw fail(404,'Ticket not found');
    if(!['open','in-progress'].includes(t.status))throw fail(409,'Ticket already prepared');
    const startMs=Date.parse(t.startedAt||t.createdAt);
    const prepSeconds=Number.isFinite(startMs)?Math.max(0,Math.round((Date.parse(now)-startMs)/1000)):0;
    return [{c:'tickets',id:t.id,data:{...t,status:'prepared',preparedBy:user.id,preparedAt:now,prepSeconds}},auditWrite('ticket.prepared',user.id,{ticketId:t.id,branchId:t.branchId,prepSeconds})];
   });
   return send(200,{ok:true});
  }

  m=match(/^\/api\/tickets\/([^/]+)\/served$/);
  if(m&&method==='POST'){
   const ticketId=decodeURIComponent(m[1]);
   const pre=await store.get('tickets',ticketId);
   if(!pre)return send(404,{error:'Ticket not found'});
   if(!(kitchen(user)||sells(user))||!branchScope(user).includes(pre.branchId))return deny();
   let updated=null;
   await store.commit([['tickets',pre.id]],([t])=>{
    if(!t)throw fail(404,'Ticket not found');
    if(t.status!=='prepared')throw fail(409,'Ticket must be prepared before serving');
    updated={...t,status:'served',servedBy:user.id,servedAt:now};
    return [{c:'tickets',id:t.id,data:updated},auditWrite('ticket.served',user.id,{ticketId:t.id,branchId:t.branchId})];
   });
   return send(200,updated);
  }

  if(path==='/api/closings'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!canSeeBranchLedger(user,branchId))return deny();
   return send(200,(await store.list('dailyClosings')).filter(c=>c.branchId===branchId).sort((a,b)=>b.date.localeCompare(a.date)));
  }

  if(path==='/api/closings'&&method==='POST'){
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||(hasRole(user,'manager')&&branchScope(user).includes(input.branchId))))return deny();
   assertDate(input.date);
   assertReason(input);
   if(input.date>manilaDate())throw Error('A future business day cannot be closed');
   const [sales,orders]=await Promise.all([store.list('sales'),store.list('orders')]);
   const totals=dayTotals(sales,input.branchId,input.date,orders);
   const id=closingId(input.branchId,input.date);
   await store.commit([['dailyClosings',id]],([c])=>{
    if(c)throw fail(409,'Business day already closed');
    const closing={id,...totals,closedBy:user.id,closedAt:now,reason:input.reason.trim()};
    return [{c:'dailyClosings',id,create:true,data:closing},auditWrite('day.closed',user.id,{closingId:id,netCentavos:totals.netCentavos})];
   });
   return send(201,{id});
  }

  if(path==='/api/journal'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),date=url.searchParams.get('date');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   assertDate(date);
   if(!canSeeBranchLedger(user,branchId))return deny();
   return send(200,(await store.list('journalEntries')).filter(e=>e.branchId===branchId&&e.businessDate===date));
  }

  if(path==='/api/stock/balances'&&method==='GET'){
   if(!(central(user)||sells(user)||hasRole(user,'gm')))return deny();
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!canSeeBranchStock(user,branchId))return deny();
   const [items,balances]=await Promise.all([store.list('items'),store.list('stockBalances')]);
   return send(200,{branchId,rows:items.filter(i=>stockTypes.includes(i.type)).map(i=>({itemId:i.id,name:i.name,unit:i.unit,balance:balances.find(b=>b.id===balanceDocId(branchId,i.id))?.balance??0}))});
  }

  if(path==='/api/stock/reconciliation'&&method==='GET'){
   if(!(central(user)||sells(user)||hasRole(user,'gm')))return deny();
   const branchId=url.searchParams.get('branchId'),itemId=url.searchParams.get('itemId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!canSeeBranchStock(user,branchId))return deny();
   const [movements,counts,balance]=await Promise.all([store.list('stockMovements'),store.list('counts'),store.get('stockBalances',balanceDocId(branchId,itemId))]);
   return send(200,reconciliation(movements,counts,balance,branchId,itemId));
  }

  if(path==='/api/pos/offline-snapshot'&&method==='GET'){
   if(!(sells(user)||hasRole(user,'superadmin')))return deny();
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||branchScope(user).includes(branchId)))return deny();
   const [items,prices,boms,terminals]=await Promise.all([store.list('items'),store.list('prices'),store.list('boms'),store.list('terminals')]);
   const payload={
    snapshotId:'snap-'+randomUUID().slice(0,8),
    branchId,
    businessDate:manilaDate(),
    generatedAt:now,
    expiresAt:new Date(Date.now()+30*24*3600000).toISOString(),
    items:items.filter(i=>i.status==='active'&&(i.type==='finished'||stockTypes.includes(i.type))).sort((a,b)=>a.id.localeCompare(b.id)),
    prices:prices.filter(p=>p.status==='published').sort((a,b)=>a.id.localeCompare(b.id)),
    boms:boms.filter(b=>b.status==='published').sort((a,b)=>a.id.localeCompare(b.id)),
    terminals:terminals.filter(t=>t.branchId===branchId&&t.status==='active').sort((a,b)=>a.id.localeCompare(b.id))
   };
   return send(200,signCatalogSnapshot(payload));
  }

  if(path==='/api/pos/offline-sync'&&method==='POST'){
   if(!(sells(user)||hasRole(user,'superadmin')))return deny();
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||branchScope(user).includes(input.branchId)))return deny();
   const batchTerm=await validateTerminal(input.terminalId,input.branchId);
   if(batchTerm==='DENY')return deny();
   if(input.snapshot!==undefined&&input.snapshot!==null){
    if(input.snapshot.branchId!==input.branchId||!verifyCatalogSnapshotSignature(input.snapshot)){
     return send(400,{error:'Invalid or tampered offline catalog snapshot signature'});
    }
   }
   const staleSnapshot=Boolean(input.snapshot&&!verifyCatalogSnapshot(input.snapshot,now));
   if(!Array.isArray(input.events)||!input.events.length||input.events.length>50)throw Error('Provide 1–50 offline events');
   const today=manilaDate();
   for(const ev of input.events){
    if(!ev||typeof ev!=='object')throw Error('Invalid offline event');
    if(ev.qrToken||ev.redeemRewardId||ev.offlineLoyaltyRedeem)return send(400,{error:'Offline loyalty redemption is prohibited; complete rewards redemption online only'});
    if(typeof ev.saleId!=='string'||!saleIdPattern.test(ev.saleId))throw Error('saleId must be 8–64 letters, digits, dash or underscore');
    validateLines(ev.lines);
    assertDate(ev.businessDate);
    if(ev.businessDate>today)throw Error('Offline sale businessDate cannot be in the future');
    if(typeof ev.clientCapturedAt!=='string'||!Number.isFinite(Date.parse(ev.clientCapturedAt)))throw Error('clientCapturedAt must be an ISO timestamp');
    if(ev.localReceiptNo!==undefined&&(typeof ev.localReceiptNo!=='string'||ev.localReceiptNo.length>40))throw Error('localReceiptNo must be 40 characters or less');
    if(!ev.payment||ev.payment.method!=='cash'||!Number.isInteger(ev.payment.tenderedCentavos)||ev.payment.tenderedCentavos<0)throw Error('Offline payment must be cash with whole-centavo tendered amount');
    const evTerm=await validateTerminal(ev.terminalId??input.terminalId,input.branchId);
    if(evTerm==='DENY')return deny();
   }

   const [items,boms,prices]=await Promise.all([store.list('items'),store.list('boms'),store.list('prices')]);
   const sorted=sortOfflineEvents(input.events);
   const results=[];
   let syncedCount=0,replayedCount=0,heldCount=0;

   for(const ev of sorted){
    const lines=validateLines(ev.lines);
    const localReceiptNo=typeof ev.localReceiptNo==='string'?ev.localReceiptNo.trim():null;
    const termId=ev.terminalId??input.terminalId??null;
    const existing=await store.get('sales',ev.saleId);
    if(existing){
     replayedCount+=1;
     results.push({saleId:ev.saleId,localReceiptNo,status:'replayed',replayed:true,response:existing.response});
     continue;
    }

    const sale=resolveSale(lines,items,boms,prices,ev.businessDate);
    const discInfo=computeDiscount(sale.totalCentavos,ev.discount);
    const netTotal=sale.totalCentavos-discInfo.discountCentavos;
    const clientTotal=Number.isInteger(ev.clientTotalCentavos)?ev.clientTotalCentavos:null;
    const minRequired=clientTotal!==null?clientTotal:netTotal;
    if(ev.payment.tenderedCentavos<minRequired)throw Error(`Tendered amount is less than total for ${ev.saleId}`);
    const payment={method:'cash',tenderedCentavos:ev.payment.tenderedCentavos,changeCentavos:Math.max(0,ev.payment.tenderedCentavos-netTotal)};
    const balanceIds=sale.consumption.map(c=>balanceDocId(input.branchId,c.itemId));
    const origClosing=closingId(input.branchId,ev.businessDate);
    const todayClosing=closingId(input.branchId,today);
    const holdExcId=`${ev.saleId}:offline-closed-day-hold`;
    const staleExcId=`${ev.saleId}:offline-stale-snapshot`;
    const refs=[['sales',ev.saleId],...balanceIds.map(id=>['stockBalances',id]),['dailyClosings',origClosing],...(ev.businessDate!==today?[['dailyClosings',todayClosing]]:[]),['exceptions',holdExcId],...(staleSnapshot?[['exceptions',staleExcId]]:[])];

    let outcome='replayed';
    await store.commit(refs,([s,...rest])=>{
     const staleExc=staleSnapshot?rest.pop():null;
     const holdExc=rest.pop();
     const curClosing=ev.businessDate!==today?rest.pop():null;
     const oldClosing=rest.pop();
     const bals=rest;
     if(s||holdExc){
      outcome='replayed';
      return [];
     }
     if(oldClosing&&(ev.businessDate===today||curClosing)){
      outcome='held-closed-day';
      return [
       {c:'exceptions',id:holdExcId,create:true,data:{id:holdExcId,type:'offline-closed-day-hold',saleId:ev.saleId,branchId:input.branchId,originalDate:ev.businessDate,totalCentavos:netTotal,localReceiptNo,payment,lines,status:'open',createdAt:now}},
       auditWrite('pos.offline.held',user.id,{saleId:ev.saleId,branchId:input.branchId,originalDate:ev.businessDate,localReceiptNo})
      ];
     }
     const postingDate=oldClosing?today:ev.businessDate;
     const offlineLatePost=Boolean(oldClosing);
     const extraSaleFields={offline:true,localReceiptNo,clientCapturedAt:ev.clientCapturedAt,capturedBusinessDate:ev.businessDate,offlineLatePost,staleSnapshot};
     const writes=buildSaleWrites({saleId:ev.saleId,branchId:input.branchId,terminalId:termId,orderType:ev.orderType,sale,payment,discountInfo:discInfo,now,date:postingDate,userId:user.id,bals,extraSaleFields});
     if(offlineLatePost){
      writes.push({c:'exceptions',id:`${ev.saleId}:offline-closed-day`,create:true,data:{id:`${ev.saleId}:offline-closed-day`,type:'offline-closed-day',saleId:ev.saleId,branchId:input.branchId,originalDate:ev.businessDate,postedDate:postingDate,localReceiptNo,status:'open',createdAt:now}});
     }
     if(staleSnapshot&&!staleExc){
      writes.push({c:'exceptions',id:staleExcId,create:true,data:{id:staleExcId,type:'offline-stale-snapshot',saleId:ev.saleId,branchId:input.branchId,snapshotId:input.snapshot?.snapshotId||null,snapshotExpiresAt:input.snapshot?.expiresAt||null,localReceiptNo,status:'open',createdAt:now}});
     }
     if(clientTotal!==null&&clientTotal!==netTotal){
      writes.push({c:'exceptions',id:`${ev.saleId}:offline-price-variance`,create:true,data:{id:`${ev.saleId}:offline-price-variance`,type:'offline-price-variance',saleId:ev.saleId,branchId:input.branchId,clientTotalCentavos:clientTotal,serverTotalCentavos:netTotal,localReceiptNo,status:'open',createdAt:now}});
     }
     writes.push(auditWrite('pos.offline.synced',user.id,{saleId:ev.saleId,branchId:input.branchId,localReceiptNo,capturedBusinessDate:ev.businessDate,postingDate,offlineLatePost,staleSnapshot}));
     outcome='posted';
     return writes;
    });

    if(outcome==='posted'){
     syncedCount+=1;
     const stored=await store.get('sales',ev.saleId);
     results.push({saleId:ev.saleId,localReceiptNo,status:'posted',replayed:false,response:stored.response});
    }else if(outcome==='held-closed-day'){
     heldCount+=1;
     results.push({saleId:ev.saleId,localReceiptNo,status:'held-closed-day',exceptionId:holdExcId});
    }else{
     replayedCount+=1;
     const stored=await store.get('sales',ev.saleId);
     results.push({saleId:ev.saleId,localReceiptNo,status:'replayed',replayed:true,...(stored?{response:stored.response}:{exceptionId:holdExcId})});
    }
   }

   await store.append([auditTuple('pos.offline.batch',user.id,{branchId:input.branchId,totalEvents:sorted.length,syncedCount,replayedCount,heldCount,staleSnapshot})]);
   return send(200,{branchId:input.branchId,syncedCount,replayedCount,heldCount,staleSnapshot,results});
  }

  if(path==='/api/pos/offline-logs'&&method==='POST'){
   if(!(sells(user)||hasRole(user,'superadmin')))return deny();
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||branchScope(user).includes(input.branchId)))return deny();
   const batchTerm=await validateTerminal(input.terminalId,input.branchId);
   if(batchTerm==='DENY')return deny();
   if(!Array.isArray(input.logs)||!input.logs.length||input.logs.length>100)throw Error('Provide 1–100 offline logs');
   const validTypes=['shift.open','shift.close','drawer.open','receipt.print','receipt.reprint','printer.error','network.offline','network.online','void.local','note'];
   const logIdPattern=/^[A-Za-z0-9_:-]{6,64}$/;
   const today=manilaDate(),cleaned=[],seen=new Set();
   for(const l of input.logs){
    if(!l||typeof l!=='object')throw Error('Invalid offline log entry');
    if(typeof l.clientEventId!=='string'||!logIdPattern.test(l.clientEventId))throw Error('clientEventId must be 6–64 letters, digits, _, :, or -');
    if(seen.has(l.clientEventId))continue;
    seen.add(l.clientEventId);
    if(!validTypes.includes(l.eventType))throw Error(`Invalid offline log eventType: ${l.eventType}`);
    if(typeof l.clientCapturedAt!=='string'||!Number.isFinite(Date.parse(l.clientCapturedAt)))throw Error('clientCapturedAt must be an ISO timestamp');
    assertDate(l.businessDate);
    if(l.businessDate>today)throw Error('Offline log businessDate cannot be in the future');
    if(typeof l.summary!=='string'||l.summary.trim().length<2||l.summary.length>240)throw Error('Offline log summary must be 2–240 characters');
    cleaned.push({
     id:l.clientEventId,clientEventId:l.clientEventId,branchId:input.branchId,
     terminalId:l.terminalId??input.terminalId??null,eventType:l.eventType,
     clientCapturedAt:l.clientCapturedAt,businessDate:l.businessDate,
     summary:l.summary.trim(),actorId:user.id,syncedAt:now,
     ...(l.payload&&typeof l.payload==='object'&&!Array.isArray(l.payload)?{payload:l.payload}:{})
    });
   }
   let syncedCount=0,replayedCount=0;const results=[];
   await store.commit(cleaned.map(l=>['offlineLogs',l.id]),existingDocs=>{
    const writes=[];
    cleaned.forEach((doc,idx)=>{
     if(existingDocs[idx]){
      replayedCount+=1;
      results.push({clientEventId:doc.clientEventId,status:'replayed'});
     }else{
      syncedCount+=1;
      writes.push({c:'offlineLogs',id:doc.id,create:true,data:doc});
      results.push({clientEventId:doc.clientEventId,status:'synced'});
     }
    });
    if(writes.length){
     writes.push(auditWrite('pos.offline.logs.synced',user.id,{branchId:input.branchId,syncedCount,replayedCount,total:cleaned.length}));
    }
    return writes;
   });
   return send(200,{branchId:input.branchId,syncedCount,replayedCount,results});
  }

  if(path==='/api/pos/offline-logs'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),date=url.searchParams.get('date');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(date)assertDate(date);
   if(!canSeeBranchFinance(user,branchId))return deny();
   const rows=(await store.list('offlineLogs'))
    .filter(x=>x.branchId===branchId&&(!date||x.businessDate===date))
    .sort((a,b)=>String(b.clientCapturedAt).localeCompare(String(a.clientCapturedAt)));
   return send(200,rows);
  }

  if(path==='/api/reports/daily'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),date=url.searchParams.get('date');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   assertDate(date);
   if(!canSeeBranchFinance(user,branchId))return deny();
   const [sales,orders,closed]=await Promise.all([store.list('sales'),store.list('orders'),store.get('dailyClosings',closingId(branchId,date))]);
   return send(200,{...dayTotals(sales,branchId,date,orders),closed:!!closed});
  }

  if(path==='/api/reports/breakdown'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),date=url.searchParams.get('date');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   assertDate(date);
   if(!canSeeBranchFinance(user,branchId))return deny();
   const [sales,orders,shifts]=await Promise.all([store.list('sales'),store.list('orders'),store.list('shifts')]);
   return send(200,computeSalesBreakdown(sales,orders,shifts,branchId,date));
  }

  if(path==='/api/reports/export'&&method==='GET'){
   const branchId=url.searchParams.get('branchId'),date=url.searchParams.get('date');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   assertDate(date);
   if(!canSeeBranchFinance(user,branchId))return deny();
   const sales=(await store.list('sales')).filter(s=>s.branchId===branchId&&s.response?.businessDate===date).sort((a,b)=>a.response.soldAt.localeCompare(b.response.soldAt));
   const rows=sales.map(s=>{
    const r=s.response;
    const itemsText=(r.lines||[]).map(l=>`${l.qty}x ${l.itemName||l.itemId}${l.modifiers?` (${l.modifiers})`:''}`).join('; ');
    return [r.saleId,r.soldAt,r.terminalId||'',s.status,r.payment?.method||'none',(r.totalCentavos/100).toFixed(2),itemsText];
   });
   await store.append([auditTuple('report.pos.exported',user.id,{branchId,date,rowCount:rows.length})]);
   return sendCsv(res,`rdv-pos-${branchId}-${date}.csv`,['Sale ID','Sold At','Terminal','Status','Payment Method','Total PHP','Items'],rows);
  }

  if(path==='/api/shifts'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!canSeeBranchFinance(user,branchId))return deny();
   const [shifts,sales]=await Promise.all([store.list('shifts'),store.list('sales')]);
   const rows=shifts.filter(s=>s.branchId===branchId).sort((a,b)=>b.openedAt.localeCompare(a.openedAt)).map(s=>s.status==='open'?{...s,liveSummary:computeShiftCashSummary(s,sales)}:s);
   return send(200,rows);
  }

  if(path==='/api/shifts/open'&&method==='POST'){
   if(!sells(user))return deny();
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!branchScope(user).includes(input.branchId))return deny();
   const term=await validateTerminal(input.terminalId,input.branchId);
   if(term==='DENY')return deny();
   if(!Number.isInteger(input.openingFloatCentavos)||input.openingFloatCentavos<0||input.openingFloatCentavos>50000000)throw Error('openingFloatCentavos must be a whole number (0–50000000)');
   const note=typeof input.note==='string'?input.note.trim().slice(0,120):'';
   const termId=term?term.id:null;
   const existingOpen=(await store.list('shifts')).some(s=>s.branchId===input.branchId&&(s.terminalId||null)===termId&&s.status==='open');
   if(existingOpen)return send(409,{error:'An open shift already exists for this terminal'});
   const id='shf-'+randomUUID().slice(0,8);
   const shift={id,branchId:input.branchId,terminalId:termId,openedBy:user.id,openedAt:now,openingFloatCentavos:input.openingFloatCentavos,note,status:'open'};
   await store.append([['shifts',shift],auditTuple('shift.opened',user.id,{shiftId:id,branchId:input.branchId,terminalId:termId,openingFloatCentavos:input.openingFloatCentavos})]);
   return send(201,shift);
  }

  m=match(/^\/api\/shifts\/([a-zA-Z0-9_-]+)\/close$/);
  if(m&&method==='POST'){
   const pre=await store.get('shifts',m[1]);
   if(!pre)return send(404,{error:'Shift not found'});
   if(!(hasRole(user,'superadmin')||(sells(user)&&branchScope(user).includes(pre.branchId))))return deny();
   const input=await body(req);
   if(!Number.isInteger(input.countedCashCentavos)||input.countedCashCentavos<0||input.countedCashCentavos>100000000)throw Error('countedCashCentavos must be a whole number');
   assertReason(input);
   const sales=await store.list('sales');
   let closedDoc=null;
   await store.commit([['shifts',pre.id]],([sh])=>{
    if(!sh)throw fail(404,'Shift not found');
    if(sh.status!=='open')throw fail(409,'Shift already closed');
    const summary=computeShiftCashSummary({...sh,closedAt:now},sales);
    const varianceCentavos=input.countedCashCentavos-summary.expectedCashCentavos;
    closedDoc={...sh,status:'closed',closedBy:user.id,closedAt:now,countedCashCentavos:input.countedCashCentavos,expectedCashCentavos:summary.expectedCashCentavos,varianceCentavos,summary,closeReason:input.reason.trim()};
    return [
     {c:'shifts',id:sh.id,data:closedDoc},
     auditWrite('shift.closed',user.id,{shiftId:sh.id,branchId:sh.branchId,expectedCashCentavos:summary.expectedCashCentavos,countedCashCentavos:input.countedCashCentavos,varianceCentavos})
    ];
   });
   return send(200,closedDoc);
  }

  m=match(/^\/api\/exceptions\/([^/]+)\/resolve$/);
  if(m&&method==='POST'){
   if(!(central(user)||finance(user)))return deny();
   const excId=decodeURIComponent(m[1]);
   const pre=await store.get('exceptions',excId);
   if(!pre)return send(404,{error:'Exception not found'});
   const input=await body(req);
   assertReason(input);
   const validActions=['investigated','stock-counted','finance-adjusted','accepted'];
   const resolutionAction=input.resolutionAction||'investigated';
   if(!validActions.includes(resolutionAction))throw Error('Invalid resolutionAction');
   let resolvedDoc=null;
   await store.commit([['exceptions',pre.id]],([ex])=>{
    if(!ex)throw fail(404,'Exception not found');
    if(ex.status!=='open')throw fail(409,'Exception already resolved');
    resolvedDoc={...ex,status:'resolved',resolutionAction,resolutionNote:input.reason.trim(),resolvedBy:user.id,resolvedAt:now};
    return [
     {c:'exceptions',id:ex.id,data:resolvedDoc},
     auditWrite('exception.resolved',user.id,{exceptionId:ex.id,type:ex.type,branchId:ex.branchId,resolutionAction,reason:input.reason.trim()})
    ];
   });
   return send(200,resolvedDoc);
  }

  if(path==='/api/cafe/gm-comparison'&&method==='GET'){
   if(!(hasRole(user,'superadmin')||hasRole(user,'gm')))return deny();
   const date=url.searchParams.get('date')||manilaDate();
   assertDate(date);
   const scopeIds=branchScope(user);
   const [allBranches,sales,orders,tickets,shifts,checklists]=await Promise.all([
    store.list('branches'),store.list('sales'),store.list('orders'),store.list('tickets'),store.list('shifts'),store.list('cafeChecklists')
   ]);
   const rows=allBranches.filter(b=>scopeIds.includes(b.id)).map(b=>{
    const t=dayTotals(sales,b.id,date,orders);
    const activeOrders=t.orders-t.refundedOrders;
    const avgTicketCentavos=t.orders>0?Math.floor((t.netCentavos+Math.floor(t.orders/2))/t.orders):0;
    const openKdsCount=tickets.filter(tk=>tk.branchId===b.id&&tk.status!=='served').length;
    const openShiftCount=shifts.filter(sh=>sh.branchId===b.id&&sh.status==='open').length;
    const checklistsCompletedToday=checklists.filter(cl=>cl.branchId===b.id&&cl.date===date).length;
    return {
     branchId:b.id,branchName:b.name,orders:t.orders,refundedOrders:t.refundedOrders,activeOrders,
     grossCentavos:t.grossCentavos,refundsCentavos:t.refundsCentavos,netSalesCentavos:t.netCentavos,
     avgTicketCentavos,openKdsCount,openShiftCount,checklistsCompletedToday
    };
   }).sort((a,b)=>b.netSalesCentavos-a.netSalesCentavos||a.branchName.localeCompare(b.branchName));
   return send(200,{date,branches:rows});
  }

  if(path==='/api/cafe/tables'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||((hasRole(user,'gm')||sells(user))&&branchScope(user).includes(branchId))))return deny();
   return send(200,(await store.list('cafeTables')).filter(t=>t.branchId===branchId).sort((a,b)=>a.tableCode.localeCompare(b.tableCode)));
  }

  if(path==='/api/cafe/tables'&&method==='POST'){
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||((hasRole(user,'gm')||sells(user))&&branchScope(user).includes(input.branchId))))return deny();
   if(typeof input.tableCode!=='string'||!/^[A-Za-z0-9-]{1,20}$/.test(input.tableCode.trim()))throw Error('tableCode must be 1–20 alphanumeric/dash characters');
   const tableCode=input.tableCode.trim().toUpperCase();
   if(!Number.isInteger(input.seats)||input.seats<1||input.seats>50)throw Error('seats must be integer 1–50');
   if(!['available','occupied','reserved','cleaning'].includes(input.status))throw Error('Invalid table status');
   if(input.guestCount!==undefined&&(!Number.isInteger(input.guestCount)||input.guestCount<0||input.guestCount>50))throw Error('guestCount must be integer 0–50');
   const orderId=typeof input.orderId==='string'&&input.orderId.trim()?input.orderId.trim().slice(0,64):null;
   const tid=`${input.branchId}__${tableCode}`;
   const doc={id:tid,branchId:input.branchId,tableCode,seats:input.seats,status:input.status,...(orderId?{orderId}:{}),...(Number.isInteger(input.guestCount)?{guestCount:input.guestCount}:{}),updatedBy:user.id,updatedAt:now};
   await store.commit([['cafeTables',tid]],()=>[
    {c:'cafeTables',id:tid,upsert:true,data:doc},
    auditWrite('cafe.table.updated',user.id,{tableId:tid,branchId:doc.branchId,status:doc.status})
   ]);
   return send(200,doc);
  }

  if(path==='/api/cafe/waitlist'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||((hasRole(user,'gm')||sells(user))&&branchScope(user).includes(branchId))))return deny();
   return send(200,(await store.list('cafeWaitlist')).filter(w=>w.branchId===branchId).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
  }

  if(path==='/api/cafe/waitlist'&&method==='POST'){
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||((hasRole(user,'gm')||sells(user))&&branchScope(user).includes(input.branchId))))return deny();
   if(typeof input.guestFirstName!=='string'||input.guestFirstName.trim().length<2||input.guestFirstName.length>40)throw Error('guestFirstName must be 2–40 characters');
   if(!Number.isInteger(input.partySize)||input.partySize<1||input.partySize>30)throw Error('partySize must be integer 1–30');
   if(!Number.isInteger(input.quotedMinutes)||input.quotedMinutes<1||input.quotedMinutes>240)throw Error('quotedMinutes must be integer 1–240');
   const note=typeof input.note==='string'&&input.note.trim()?input.note.trim().slice(0,120):'';
   const doc={id:randomUUID(),branchId:input.branchId,guestFirstName:input.guestFirstName.trim(),partySize:input.partySize,quotedMinutes:input.quotedMinutes,...(note?{note}:{}),status:'waiting',createdBy:user.id,createdAt:now};
   await store.append([['cafeWaitlist',doc],auditTuple('cafe.waitlist.added',user.id,{waitlistId:doc.id,branchId:doc.branchId,partySize:doc.partySize})]);
   return send(201,doc);
  }

  m=match(/^\/api\/cafe\/waitlist\/([0-9a-f-]{36})\/status$/);
  if(m&&method==='POST'){
   const pre=await store.get('cafeWaitlist',m[1]);
   if(!pre)return send(404,{error:'Waitlist entry not found'});
   if(!(hasRole(user,'superadmin')||((hasRole(user,'gm')||sells(user))&&branchScope(user).includes(pre.branchId))))return deny();
   const input=await body(req);
   if(!['waiting','seated','cancelled'].includes(input.status))throw Error('Invalid waitlist status');
   let updated=null;
   await store.commit([['cafeWaitlist',pre.id]],([w])=>{
    if(!w)throw fail(404,'Waitlist entry not found');
    updated={...w,status:input.status,updatedBy:user.id,updatedAt:now};
    return [{c:'cafeWaitlist',id:w.id,data:updated},auditWrite('cafe.waitlist.updated',user.id,{waitlistId:w.id,branchId:w.branchId,status:input.status})];
   });
   return send(200,updated);
  }

  if(path==='/api/cafe/checklists'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||((hasRole(user,'gm')||sells(user)||kitchen(user))&&branchScope(user).includes(branchId))))return deny();
   const date=url.searchParams.get('date');
   if(date)assertDate(date);
   return send(200,(await store.list('cafeChecklists')).filter(c=>c.branchId===branchId&&(!date||c.date===date)).sort((a,b)=>b.completedAt.localeCompare(a.completedAt)));
  }

  if(path==='/api/cafe/checklists'&&method==='POST'){
   const input=await body(req);
   if(!branches.some(b=>b.id===input.branchId))throw Error('Unknown branch');
   if(!(hasRole(user,'superadmin')||((hasRole(user,'gm')||sells(user)||kitchen(user))&&branchScope(user).includes(input.branchId))))return deny();
   const date=input.date||manilaDate();
   assertDate(date);
   if(!['opening','food-safety','closing'].includes(input.checklistType))throw Error('checklistType must be opening, food-safety, or closing');
   if(!Array.isArray(input.items)||!input.items.length||input.items.length>20)throw Error('Provide 1–20 checklist items');
   const normalizedItems=input.items.map((it,idx)=>{
    if(!it||typeof it.label!=='string'||it.label.trim().length<2||it.label.length>120)throw Error(`Checklist item ${idx+1} label must be 2–120 characters`);
    if(typeof it.passed!=='boolean')throw Error(`Checklist item ${idx+1} passed must be true or false`);
    const itemNote=typeof it.note==='string'&&it.note.trim()?it.note.trim().slice(0,120):'';
    return {label:it.label.trim(),passed:it.passed,...(itemNote?{note:itemNote}:{})};
   });
   const note=typeof input.note==='string'&&input.note.trim()?input.note.trim().slice(0,200):'';
   const passedCount=normalizedItems.filter(x=>x.passed).length;
   const doc={id:randomUUID(),branchId:input.branchId,date,checklistType:input.checklistType,items:normalizedItems,passedCount,totalCount:normalizedItems.length,...(note?{note}:{}),completedBy:user.id,completedAt:now};
   await store.append([['cafeChecklists',doc],auditTuple('cafe.checklist.submitted',user.id,{checklistId:doc.id,branchId:doc.branchId,checklistType:doc.checklistType,date:doc.date,passedCount,totalCount:doc.totalCount})]);
   return send(201,doc);
  }

  if(path==='/api/cafe/menu-engineering'&&method==='GET'){
   const branchId=url.searchParams.get('branchId');
   if(!branches.some(b=>b.id===branchId))throw Error('Unknown branch');
   const allowed=central(user)||((hasRole(user,'gm')||hasRole(user,'manager'))&&branchScope(user).includes(branchId));
   if(!allowed)return deny();
   const rawDays=url.searchParams.get('days');
   const days=rawDays===null?30:Number(rawDays);
   if(!Number.isInteger(days)||days<7||days>90)throw Error('days must be integer 7–90');
   const [items,boms,prices,sourcingPolicies,sales]=await Promise.all([
    store.list('items'),store.list('boms'),store.list('prices'),store.list('sourcingPolicies'),store.list('sales')
   ]);
   return send(200,computeMenuEngineering({items,boms,prices,sourcingPolicies,sales,branchId,asOfDate:manilaDate(),days}));
  }

  return false;
 };
}
