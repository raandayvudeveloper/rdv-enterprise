import {getApiBase,setApiBase,apiUrl,getLanToken,setLanToken} from './api-config.js';
import {btPrinter} from './bt-printer.js';
import {offlineDb} from './offline-db.js';

const app=document.querySelector('#app');
let me,view='home';
let cafeState={tab:'pos',ovTab:'overview',branchId:'',date:'',cart:[],activeOrder:null,lastReceipt:null,terminalId:'',orderType:'takeaway',orderNote:'',refundSaleId:'',kdsStatus:'open',banner:'',memberLookup:null,loyMsg:'',offlineMode:false,syncMsg:'',payMethod:'cash',payRef:'',splitCash:'',splitSecondMethod:'ewallet',splitRef:'',discountKey:'none',btStatus:'',offlineOnlyBoot:false};
let finState={tab:'overview',entityId:'logistics',period:'',liqId:'',branchId:'',date:'',taxPreview:null};
let hrState={tab:'overview',employerId:'commissary',period:'',photoPunchId:''};
let peopleState={tab:'dashboard'};
let reState={tab:'portfolio',period:''};
let holdState={tab:'overview',period:''};
let capState={tab:'overview',inboxInvId:''};
let invState={tab:'portfolio',reportId:''};
let custState={tab:'overview',exportPreview:null};
let rewState={tab:'card',otpChallengeId:'',demoOtp:'',lastQr:null,msg:'',orderBranchId:'ozamiz-main',bag:[],pickupNote:''};
let commState={tab:'overview',branchId:''};
let logState={tab:'dispatch',dispatchId:''};
let brandState={tab:'overview',month:'2026-11',msg:''};
let govState={challengeId:'',code:'',msg:''};
let opsState={tab:'outbox',statusFilter:'all',inspectAtt:null,msg:''};
let uiState={collapsed:(()=>{try{return localStorage.getItem('rdv_sidebar_collapsed')==='1';}catch{return false;}})(),drawerOpen:false,openMenus:new Set()};
const saveCollapsed=v=>{uiState.collapsed=Boolean(v);try{localStorage.setItem('rdv_sidebar_collapsed',uiState.collapsed?'1':'0');}catch{}};

const esc=v=>String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const peso=c=>'₱'+(c/100).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const pct=n=>(n/100).toFixed(2).replace(/\.00$/,'')+'%';
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const manilaTime=iso=>iso?new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date(iso)):'—';
const elapsedMin=iso=>iso?Math.max(0,Math.floor((Date.now()-Date.parse(iso))/60000)):0;
const getReceiptTagline=()=>{try{return localStorage.getItem('rdv_receipt_tagline')||'';}catch{return '';}};
const setReceiptTagline=v=>{const s=String(v||'').trim().slice(0,32);try{if(!s)localStorage.removeItem('rdv_receipt_tagline');else localStorage.setItem('rdv_receipt_tagline',s);}catch{}return s;};

async function api(path,data){
  const headers={};
  if(data!==undefined)headers['content-type']='application/json';
  const lanTok=getApiBase()&&getLanToken();
  if(lanTok)headers['authorization']='Bearer '+lanTok;
  let r;
  try{
    r=await fetch(apiUrl(path),{method:data===undefined?'GET':'POST',credentials:'include',...(Object.keys(headers).length?{headers}:{}),...(data===undefined?{}:{body:JSON.stringify(data)})});
  }catch(err){
    if(getApiBase())throw Object.assign(Error(`Cannot reach ${getApiBase()} — verify both devices are on the same Wi-Fi and the PC LAN server is running.`),{isNetworkError:true});
    throw err;
  }
  const raw=await r.text();
  let j=null;
  try{j=raw?JSON.parse(raw):{};}catch{
    throw Error(getApiBase()
      ?'Server returned non-JSON response. Verify your Server URL is running RDV Enterprise.'
      :'No backend API at same origin. Enter your RDV Server URL (e.g. http://192.168.1.10:3000) under "Tablet / Staging Server URL" and tap Save & Test Connection.');
  }
  if(!r.ok)throw Error(j.error||'Request failed');
  return j;
}

const groups=['Strategic management','Shared enterprise services','Business operations','Private applications'];
const names={superadmin:'Superadmin',gm:'General manager',manager:'Branch manager',cashier:'Cashier',kitchen:'Kitchen / Bar',marketing:'Marketing',commissary:'Commissary',logistics:'Logistics',finance:'Finance',hr:'HR',realestate:'Real Estate',capital:'Capital staff',employee:'Employee',investor:'Investor',customer:'Customer'};
const symbols={brand:'◇',holdings:'▥',capital:'◈',customer:'◎',finance:'▤',hr:'♙',commissary:'▦',logistics:'⇄',realestate:'▧',cafe:'☕',catalog:'◫',people:'◉',investor:'◈',rewards:'☆'};
const viewTitles={home:'Overview',governance:'Governance',ops:'Operations',audit:'Audit trail'};
const roleNames=['superadmin','gm','manager','cashier','kitchen','marketing','commissary','logistics','finance','hr','realestate','capital','employee','investor','customer'];
const branchRoles=['gm','manager','cashier','kitchen'];
const bpsLabel=v=>v===null||v===undefined?'Not confirmed':pct(v);
const grantText=a=>a.grants.map(g=>g.role+(g.branchIds.length?` (${g.branchIds.length} branch${g.branchIds.length>1?'es':''})`:'')+(g.expiresAt?` until ${g.expiresAt}`:'')).join(', ');
const badge=(label,cls='')=>`<span class="badge ${cls}">${esc(label)}</span>`;

function openPrintPreview({title,kind='doc',bodyHtml,onBtPrint}){
  document.querySelector('#print-overlay')?.remove();
  let widthCls=kind==='thermal'?'w-80':'';
  const ov=document.createElement('div');
  ov.id='print-overlay';
  ov.className='print-overlay';
  ov.innerHTML=`<div class="print-modal">
    <div class="print-toolbar">
      <b>${esc(title)}</b>
      ${kind==='thermal'?'<button type="button" id="pr-w58">58mm</button><button type="button" id="pr-w80" class="primary">80mm</button>':''}
      ${kind==='thermal'&&onBtPrint?'<button type="button" id="pr-bt58" class="primary">Print 58mm BT</button>':''}
      <button type="button" class="primary right" id="pr-now">Print / Save PDF</button>
      <button type="button" id="pr-close">Close</button>
    </div>
    ${kind==='thermal'?'<p id="pr-bt-msg" class="muted my-6"></p>':''}
    <div id="print-sheet" class="print-sheet ${kind==='thermal'?`print-thermal ${widthCls}`:'print-doc'}">${bodyHtml}</div>
  </div>`;
  document.body.appendChild(ov);
  const sheet=ov.querySelector('#print-sheet');
  ov.querySelector('#pr-w58')?.addEventListener('click',()=>{sheet.className='print-sheet print-thermal w-58';ov.querySelector('#pr-w58').className='primary';ov.querySelector('#pr-w80').className='';});
  ov.querySelector('#pr-w80')?.addEventListener('click',()=>{sheet.className='print-sheet print-thermal w-80';ov.querySelector('#pr-w80').className='primary';ov.querySelector('#pr-w58').className='';});
  ov.querySelector('#pr-bt58')?.addEventListener('click',async()=>{
    const p=ov.querySelector('#pr-bt-msg');
    try{const msg=await onBtPrint();if(p){p.className='success my-6';p.textContent=msg;}}
    catch(err){if(p){p.className='error my-6';p.textContent=err.message;}}
  });
  ov.querySelector('#pr-now')?.addEventListener('click',()=>window.print());
  ov.querySelector('#pr-close')?.addEventListener('click',()=>ov.remove());
  ov.addEventListener('click',e=>{if(e.target===ov)ov.remove();});
}

const table=(headers,rows,opts={})=>`<div class="tablewrap"><table><thead><tr>${headers.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((x,idx)=>opts.rawCols?.includes(idx)?`<td>${x}</td>`:`<td class="${opts.wrapCols?.includes(idx)?'wrap':''}">${esc(x)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${headers.length}">No records yet.</td></tr>`}</tbody></table></div>`;
const metric=(label,value,detail)=>`<div class="panel"><small>${esc(label)}</small><div class="metric">${esc(value)}</div><small>${esc(detail)}</small></div>`;

function login(){
  const cachedTerm=offlineDb.getAnyCachedTerminal();
  const offlineBtn=cachedTerm?`<div class="panel my-8"><b>Offline POS Available</b><p class="muted my-6">Cached catalog: ${esc(cachedTerm.branchName)} (${esc(cachedTerm.snapshotId||'')}) · Queued sales: ${getOffQueue(cachedTerm.branchId).length} · Queued logs: ${getOffLogs(cachedTerm.branchId).length}</p><button type="button" id="boot-offline-pos">Continue in Offline POS Mode</button></div>`:'';
  const isNative=Boolean(window.Capacitor?.isNativePlatform?.());
  const serverCfgBox=`<details class="my-8"${isNative&&!getApiBase()?' open':''}><summary id="api-base-summary">Tablet / Staging Server URL (${esc(getApiBase()||'Same-origin')})</summary><form id="api-base-form" class="my-6"><label>Server Base URL (blank = same origin)<input id="api-base-input" type="text" inputmode="url" value="${esc(getApiBase())}" placeholder="https://staging.example.com or http://192.168.1.50:3000"></label><div class="row"><button type="submit" id="api-base-test">Save & Test Connection</button><button type="button" id="api-base-reset">Reset to Same-Origin</button></div><p id="api-base-msg" class="muted my-6"></p></form></details>`;
  app.innerHTML=`<div class="login panel"><div class="brand"><div class="logo">rdv.</div><div><b>raan·day·vu</b><br><small>Enterprise System · 1.0 Local RC · b6</small></div></div><h1>Sign in</h1><p class="muted">Local development accounts. No production data.</p><form id="login"><label>Demo account<select name="account">${['admin','admin2','marketing','gm','manager','cashier','kitchen','commissary','logistics','finance','hr','realestate','capital','employee','investor','customer'].map(x=>`<option>${x}</option>`).join('')}</select></label><label>Password<input name="password" type="password" required value="RDV-demo-only"></label><button class="primary" type="submit">Sign in to workspace</button><p id="error" class="error"></p></form><div id="lan-apk-slot"></div>${offlineBtn}${serverCfgBox}<div class="note">Use different accounts to test module access. Branch manager, cashier and kitchen are assigned to Ozamiz Main only.</div></div>`;
  api('config').then(cfg=>{
    const slot=document.querySelector('#lan-apk-slot');
    if(slot&&cfg?.lanDev&&cfg?.apkAvailable){
      const originTxt=getApiBase()||window.location.origin;
      const apkHref=(getApiBase()||'')+'/rdv-cafe-pos.apk'+(cfg.apkUpdatedAt?`?v=${encodeURIComponent(cfg.apkUpdatedAt)}`:'');
      slot.innerHTML=`<div class="panel my-8"><b>Android Tablet APK Ready (LAN Dev)</b><p class="muted my-6">Open <code>${esc(originTxt)}</code> in Chrome on your Android tablet to download & install, then configure Server URL to <code>${esc(originTxt)}</code>.</p><a class="badge purple" href="${esc(apkHref)}" download="rdv-cafe-pos.apk">Download rdv-cafe-pos.apk</a></div>`;
    }
  }).catch(()=>{});
  document.querySelector('#login').onsubmit=async e=>{
    e.preventDefault();
    try{
      const typedBase=(document.querySelector('#api-base-input')?.value||'').trim();
      if(typedBase&&typedBase!==getApiBase()){
        const saved=setApiBase(typedBase);
        const sum=document.querySelector('#api-base-summary');
        if(sum)sum.textContent=`Tablet / Staging Server URL (${saved||'Same-origin'})`;
      }
      const res=await api('login',Object.fromEntries(new FormData(e.target)));
      if(res?.lanToken)setLanToken(res.lanToken);
      await start();
    }catch(err){document.querySelector('#error').textContent=err.message;}
  };
  document.querySelector('#boot-offline-pos')?.addEventListener('click',()=>{
    if(!cachedTerm)return;
    offlineColdStartPosView(cachedTerm);
  });
  document.querySelector('#api-base-form')?.addEventListener('submit',async e=>{
    e.preventDefault();
    const p=document.querySelector('#api-base-msg');
    const prev=getApiBase();
    try{
      const saved=setApiBase(document.querySelector('#api-base-input').value);
      const cfg=await api('config');
      const sum=document.querySelector('#api-base-summary');
      if(sum)sum.textContent=`Tablet / Staging Server URL (${saved||'Same-origin'})`;
      p.className='success my-6';
      p.textContent=`Connected (${saved||'Same-origin'}) · mode: ${cfg.mode}`;
    }catch(err){
      setApiBase(prev);
      p.className='error my-6';
      p.textContent=err.message;
    }
  });
  document.querySelector('#api-base-reset')?.addEventListener('click',()=>{
    setApiBase('');
    document.querySelector('#api-base-input').value='';
    const sum=document.querySelector('#api-base-summary');
    if(sum)sum.textContent='Tablet / Staging Server URL (Same-origin)';
    const p=document.querySelector('#api-base-msg');
    p.className='muted my-6';
    p.textContent='Reset to same-origin (/api/*).';
  });
}

function getModuleMenu(modId){
  const roles=me?.user?.roles||[];
  const central=roles.some(r=>['superadmin','commissary'].includes(r));
  const sells=roles.some(r=>['manager','cashier'].includes(r));
  const isManager=roles.includes('manager');
  const isKitchenOnly=roles.includes('kitchen')&&!sells&&!roles.includes('gm')&&!roles.includes('superadmin');
  const isAdminOrGm=!sells&&roles.some(r=>['gm','superadmin'].includes(r));
  const canCompare=roles.includes('gm')||roles.includes('superadmin');
  const canMenuEng=isManager||canCompare;
  const isHrAdmin=roles.includes('superadmin')||roles.includes('hr');
  if(modId==='brand')return [
    {tab:'overview',label:'Network overview'},
    {tab:'branches',label:'Branch directory'},
    {tab:'royalty',label:'Royalty matrix & changes'},
    {tab:'statements',label:'Royalty calculations'},
    {tab:'settlements',label:'Billing & settlements'},
    {tab:'history',label:'Rate history'}
  ];
  if(modId==='holdings')return [
    {tab:'overview',label:'Overview & Group Performance'},
    {tab:'entities',label:'Entities & Branch Equity'},
    {tab:'capital',label:'Capital & Intercompany'},
    {tab:'dividends',label:'Dividends & Valuations'},
    {tab:'gov',label:'Shareholders & Capital Link'}
  ];
  if(modId==='capital')return [
    {tab:'overview',label:'Overview & Analytics'},
    {tab:'registry',label:'Investors & Import'},
    {tab:'investments',label:'Investments & Verification'},
    {tab:'reports',label:'Reports & Bulletins'},
    {tab:'inbox',label:'Private Inbox'}
  ];
  if(modId==='customer')return [
    {tab:'overview',label:'Intelligence & Segments'},
    {tab:'members',label:'Directory & Audited Export'},
    {tab:'policies',label:'Versioned Loyalty Rules'},
    {tab:'campaigns',label:'Opt-Out Campaigns'},
    {tab:'fraud',label:'Fraud, Support & Settlements'}
  ];
  if(modId==='finance')return [
    {tab:'overview',label:'Overview & Consolidation'},
    {tab:'entries',label:'Income & Expenses'},
    {tab:'petty',label:'Petty Cash & Advances'},
    {tab:'apar',label:'AP / AR & Billing'},
    {tab:'gl',label:'GL, Trial Balance & Close'},
    {tab:'budgets',label:'Budgets, Bank Rec & Forecast'},
    {tab:'assets',label:'Assets & Recurring'},
    {tab:'compliance',label:'Cutover & Compliance'}
  ];
  if(modId==='hr')return [
    {tab:'overview',label:'Overview & Policies'},
    {tab:'directory',label:'Directory & Schedules'},
    {tab:'kiosk',label:'Attendance & Kiosk'},
    {tab:'timesheets',label:'Timesheets & Requests'},
    {tab:'payroll',label:'Payroll & Finance Link'},
    {tab:'kpi',label:'KPI Templates & Reviews'},
    ...(isHrAdmin?[{tab:'recruit',label:'Recruitment & Analytics'}]:[])
  ];
  if(modId==='commissary')return [
    {tab:'overview',label:'Overview & Stock Health'},
    {tab:'replenish',label:'Replenishment & Orders'},
    {tab:'policies',label:'SKU Policies & Suppliers'},
    {tab:'batches',label:'Production Batches'},
    {tab:'evidence',label:'Waste & Local Procurement'},
    {tab:'compliance',label:'Compliance & Cases'}
  ];
  if(modId==='logistics')return [
    {tab:'dispatch',label:'Overview & Dispatch Board'},
    {tab:'deliveries',label:'Active Deliveries & POD'},
    {tab:'fleet',label:'Fleet & Route Rates'},
    {tab:'gps',label:'GPS Tracking'},
    {tab:'billing',label:'Disputes & Billing'}
  ];
  if(modId==='realestate')return [
    {tab:'portfolio',label:'Portfolio & Acquisitions'},
    {tab:'construction',label:'Construction & CAPEX'},
    {tab:'leases',label:'Leases & Rent Billing'},
    {tab:'maint',label:'Maintenance & Permits'},
    {tab:'links',label:'Finance & HR Links'}
  ];
  if(modId==='cafe'){
    if(isKitchenOnly)return [{tab:'kds',label:'Kitchen / Bar Display'}];
    if(isAdminOrGm)return [
      {tab:'overview',label:'Branch Oversight'},
      {tab:'compare',label:'Multi-Store Comparison'},
      {tab:'tables',label:'Tables & Waitlist'},
      {tab:'checklists',label:'Checklists'},
      {tab:'menueng',label:'Menu & Forecast'}
    ];
    return [
      {tab:'pos',label:'POS Terminal'},
      {tab:'tickets',label:'Open Tickets'},
      {tab:'receipts',label:'Receipts & Refunds'},
      {tab:'kds',label:'Kitchen / Bar Display'},
      {tab:'tables',label:'Tables & Waitlist'},
      {tab:'checklists',label:'Checklists'},
      ...(canMenuEng?[{tab:'menueng',label:'Menu & Forecast'}]:[]),
      ...(canCompare?[{tab:'compare',label:'Multi-Store Comparison'}]:[]),
      {tab:'close',label:'Daily Close & Journal'},
      {tab:'att',label:'Attendance Kiosk'}
    ];
  }
  if(modId==='catalog'){
    const canExceptions=central||roles.some(r=>['gm','manager','finance'].includes(r));
    return [
      {tab:'#cat-items',label:'Items & Recipes'},
      {tab:'#cat-balances',label:'Stock Balances & Recon'},
      ...(canExceptions?[{tab:'#cat-exceptions',label:'Operational Exceptions'}]:[]),
      ...(central?[{tab:'#cat-central',label:'Counts & Drafts'}]:[]),
      ...(sells?[{tab:'#cat-branch',label:'Branch Submissions'}]:[])
    ];
  }
  if(modId==='people')return [
    {tab:'dashboard',label:'My Dashboard'},
    {tab:'kpis',label:'My KPIs'},
    {tab:'attendance',label:'My Attendance & Schedule'},
    {tab:'requests',label:'My Hours & Requests'},
    {tab:'payslips',label:'My Payslips'}
  ];
  if(modId==='investor')return [
    {tab:'portfolio',label:'My Portfolio'},
    {tab:'dist',label:'Distributions'},
    {tab:'reports',label:'Published Reports'},
    {tab:'opp',label:'Opportunities'},
    {tab:'msgs',label:'Private Messages'}
  ];
  if(modId==='rewards')return [
    {tab:'card',label:'Membership Card'},
    {tab:'order',label:'Order & Pickup'},
    {tab:'redeem',label:'Redeem Rewards'},
    {tab:'activity',label:'Points Activity'},
    {tab:'offers',label:'Promotions'},
    {tab:'support',label:'Support & Alerts'},
    {tab:'privacy',label:'Preferences & Privacy'}
  ];
  if(modId==='ops')return [
    {tab:'outbox',label:'Outbox & Reconciliation'},
    {tab:'attachments',label:'Private Attachments Vault'},
    {tab:'openapi',label:'OpenAPI 3.1 Contract'},
    {tab:'readiness',label:'Readiness & Signoffs'}
  ];
  return [];
}

function getActiveSubTab(modId){
  const roles=me?.user?.roles||[];
  const sells=roles.some(r=>['manager','cashier'].includes(r));
  const isKitchenOnly=roles.includes('kitchen')&&!sells&&!roles.includes('gm')&&!roles.includes('superadmin');
  const isAdminOrGm=!sells&&roles.some(r=>['gm','superadmin'].includes(r));
  if(modId==='brand')return brandState.tab;
  if(modId==='holdings')return holdState.tab;
  if(modId==='capital')return capState.tab;
  if(modId==='customer')return custState.tab;
  if(modId==='finance')return finState.tab;
  if(modId==='hr')return hrState.tab;
  if(modId==='commissary')return commState.tab;
  if(modId==='logistics')return logState.tab;
  if(modId==='realestate')return reState.tab;
  if(modId==='cafe')return isKitchenOnly?'kds':(isAdminOrGm?cafeState.ovTab:cafeState.tab);
  if(modId==='people')return peopleState.tab;
  if(modId==='investor')return invState.tab;
  if(modId==='rewards')return rewState.tab;
  if(modId==='ops')return opsState.tab;
  return '';
}

async function applyModuleSubTab(modId,tabKey){
  const roles=me?.user?.roles||[];
  const sells=roles.some(r=>['manager','cashier'].includes(r));
  const isAdminOrGm=!sells&&roles.some(r=>['gm','superadmin'].includes(r));
  uiState.openMenus.add(modId);
  uiState.drawerOpen=false;
  if(modId==='catalog'&&String(tabKey).startsWith('#')){
    if(view!=='catalog')await navigate('catalog');
    else{
      const sh=document.querySelector('.shell');
      if(sh)sh.classList.remove('drawer-open');
    }
    document.querySelector(tabKey)?.scrollIntoView({behavior:'smooth',block:'start'});
    return;
  }
  if(modId==='brand')brandState.tab=tabKey;
  else if(modId==='holdings')holdState.tab=tabKey;
  else if(modId==='capital')capState.tab=tabKey;
  else if(modId==='customer')custState.tab=tabKey;
  else if(modId==='finance')finState.tab=tabKey;
  else if(modId==='hr')hrState.tab=tabKey;
  else if(modId==='commissary')commState.tab=tabKey;
  else if(modId==='logistics')logState.tab=tabKey;
  else if(modId==='realestate')reState.tab=tabKey;
  else if(modId==='cafe'){if(isAdminOrGm)cafeState.ovTab=tabKey;else cafeState.tab=tabKey;}
  else if(modId==='people')peopleState.tab=tabKey;
  else if(modId==='investor')invState.tab=tabKey;
  else if(modId==='rewards')rewState.tab=tabKey;
  else if(modId==='ops')opsState.tab=tabKey;
  await navigate(modId);
}

function renderNavItem(id,icon,label){
  const items=getModuleMenu(id);
  const isActiveMod=view===id;
  const isOpen=uiState.openMenus.has(id);
  const activeSub=isActiveMod?getActiveSubTab(id):'';
  const caret=items.length?`<button type="button" class="nav-caret" data-menu-toggle="${esc(id)}" aria-expanded="${isOpen?'true':'false'}" aria-label="Toggle ${esc(label)} menu">${isOpen?'▾':'▸'}</button>`:'';
  const subHtml=items.length?`<div class="subnav${isOpen?'':' hidden'}" data-subnav-for="${esc(id)}">${items.map(s=>`<button type="button" class="subnav-btn${isActiveMod&&activeSub===s.tab?' active':''}" data-sub-module="${esc(id)}" data-sub-tab="${esc(s.tab)}">${esc(s.label)}</button>`).join('')}</div>`:'';
  return `<div class="nav-item"><button type="button" class="nav${isActiveMod?' active':''}" data-view="${esc(id)}" title="${esc(label)}"><span class="nav-ico">${icon}</span><span class="nav-label">${esc(label)}</span></button>${caret}</div>${subHtml}`;
}

function shell(html){
  if(getModuleMenu(view).length)uiState.openMenus.add(view);
  const modObj=me.modules.find(m=>m.id===view);
  const modLabel=viewTitles[view]||modObj?.name||view;
  const subObj=getModuleMenu(view).find(s=>s.tab===getActiveSubTab(view));
  const crumb=subObj?`${modLabel} / ${subObj.label}`:`Enterprise / ${modLabel}`;
  const sideSub=modObj?modObj.name:'Enterprise System';
  const roleLabel=me.user.roles.map(r=>names[r]||r).join(' + ');
  const roleWords=roleLabel.split(/\s+/).filter(Boolean);
  const initials=roleLabel==='Superadmin'?'SA':(roleWords.length>=2?roleWords.slice(0,2).map(w=>w[0]).join(''):(roleWords[0]||'RD').slice(0,2)).toUpperCase();
  const scopeTxt=me.user.roles.includes('superadmin')?'Restricted workspace':(me.user.branchIds.length===1?me.user.branchIds[0]:`${me.user.branchIds.length} branches`);
  app.innerHTML=`<div class="shell${uiState.collapsed?' collapsed':''}${uiState.drawerOpen?' drawer-open':''}">
    <div class="side-backdrop" id="side-backdrop"></div>
    <aside class="side">
      <div class="side-head">
        <div class="brand"><div class="logo">rdv.</div><div class="brand-text"><b>raan·day·vu</b><br><small>${esc(sideSub)}</small></div></div>
        <button type="button" class="side-toggle" id="sidebar-toggle" title="${uiState.collapsed?'Expand sidebar':'Minimize sidebar'}" aria-label="${uiState.collapsed?'Expand sidebar':'Minimize sidebar'}">${uiState.collapsed?'»':'«'}</button>
      </div>
      <div class="side-nav">
        ${renderNavItem('home','⌂','Overview')}
        ${groups.map(g=>{
          const ms=me.modules.filter(m=>m.group===g);
          return ms.length?`<div class="group">${esc(g)}</div>${ms.map(m=>renderNavItem(m.id,symbols[m.id]||'•',m.name)).join('')}`:'';
        }).join('')}
        ${me.user.roles.includes('superadmin')?`<div class="group">Administration</div>${renderNavItem('governance','§','Governance')}${renderNavItem('ops','⚙','Operations')}${renderNavItem('audit','≡','Audit trail')}`:''}
      </div>
      <div class="side-user"><div class="avatar">${esc(initials)}</div><div class="side-user-text"><b>${esc(roleLabel)}</b><small>${esc(scopeTxt)}</small></div></div>
    </aside>
    <main class="main">
      <div class="top">
        <div class="top-left"><button type="button" id="top-sidebar-toggle" title="Toggle sidebar" aria-label="Toggle sidebar">☰</button><span class="muted">${esc(crumb)}</span></div>
        <div class="row"><span class="pill">${esc(me.mode)} · local</span><span class="role-pill">${esc(roleLabel)}</span><button id="logout">Sign out</button><button id="revoke-all">Sign out everywhere</button></div>
      </div>
      ${html}
      <div class="footer">RDV Enterprise · 1.0 Local RC · Local development records only · No live integrations</div>
    </main>
  </div>`;
  const toggleSidebar=()=>{
    if(window.innerWidth<=900){
      uiState.drawerOpen=!uiState.drawerOpen;
      document.querySelector('.shell')?.classList.toggle('drawer-open',uiState.drawerOpen);
      return;
    }
    saveCollapsed(!uiState.collapsed);
    const sh=document.querySelector('.shell');
    if(sh)sh.classList.toggle('collapsed',uiState.collapsed);
    const btn=document.querySelector('#sidebar-toggle');
    if(btn){
      btn.textContent=uiState.collapsed?'»':'«';
      const lbl=uiState.collapsed?'Expand sidebar':'Minimize sidebar';
      btn.title=lbl;btn.setAttribute('aria-label',lbl);
    }
  };
  document.querySelector('#sidebar-toggle')?.addEventListener('click',toggleSidebar);
  document.querySelector('#top-sidebar-toggle')?.addEventListener('click',toggleSidebar);
  document.querySelector('#side-backdrop')?.addEventListener('click',()=>{
    uiState.drawerOpen=false;
    document.querySelector('.shell')?.classList.remove('drawer-open');
  });
  document.querySelectorAll('[data-menu-toggle]').forEach(b=>b.onclick=()=>{
    const id=b.dataset.menuToggle;
    const sub=document.querySelector(`[data-subnav-for="${id}"]`);
    if(uiState.openMenus.has(id)){
      uiState.openMenus.delete(id);
      b.textContent='▸';
      b.setAttribute('aria-expanded','false');
      sub?.classList.add('hidden');
    }else{
      uiState.openMenus.add(id);
      b.textContent='▾';
      b.setAttribute('aria-expanded','true');
      sub?.classList.remove('hidden');
    }
  });
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
    uiState.drawerOpen=false;
    if(getModuleMenu(b.dataset.view).length)uiState.openMenus.add(b.dataset.view);
    navigate(b.dataset.view);
  });
  document.querySelectorAll('[data-sub-module]').forEach(b=>b.onclick=()=>applyModuleSubTab(b.dataset.subModule,b.dataset.subTab));
  document.querySelector('#logout').onclick=async()=>{try{await api('logout',{});}finally{setLanToken('');me=null;login();}};
  document.querySelector('#revoke-all').onclick=async()=>{try{await api('sessions/revoke-all',{});}finally{setLanToken('');me=null;login();}};
}

async function navigate(v){
  view=v;
  try{
    if(v==='home'){
      let body=`<h1>Welcome, ${esc(me.user.roles.map(r=>names[r]||r).join(' + ')||me.user.name)}</h1><p class="muted">Your authorized enterprise workspaces</p><div class="grid">${metric('Available modules',me.modules.length,'Role-scoped access')}${metric('Assigned branches',me.user.branchIds.length,'Current account scope')}${metric('Release','1.0 Local RC','All 14 modules · Local demo & Firebase emulator · No live integrations')}</div>`;
      for(const g of groups){
        const ms=me.modules.filter(m=>m.group===g);
        if(ms.length)body+=`<h2 class="section">${esc(g)}</h2><div class="grid">${ms.map(m=>`<button class="tile" data-view="${esc(m.id)}"><div class="symbol">${symbols[m.id]||'•'}</div><h3>${esc(m.name)} ↗</h3><p>${esc(m.description)}</p></button>`).join('')}</div>`;
      }
      shell(body);return;
    }
    if(v==='audit'){
      const logs=await api('audit');
      shell(`<p class="mb-10"><a class="badge purple" href="/api/audit/export" download="rdv-audit-redacted.csv">Export Redacted Audit CSV</a></p><div class="panel">${table(['Timestamp','Actor','Action','Scope / details'],logs.map(x=>[x.createdAt,x.actor,x.action,x.branchIds?.join(', ')||JSON.stringify(x.details??{})]),{wrapCols:[3]})}</div>`);
      return;
    }
    if(v==='governance'){await governance();return;}
    if(v==='ops'){await opsView();return;}
    if(v==='catalog'){await catalogView();return;}
    if(v==='commissary'){await commissaryView();return;}
    if(v==='logistics'){await logisticsView();return;}
    if(v==='cafe'){await cafeView();return;}
    if(v==='finance'){await financeView();return;}
    if(v==='hr'){await hrView();return;}
    if(v==='people'){await peopleView();return;}
    if(v==='realestate'){await realestateView();return;}
    if(v==='holdings'){await holdingsView();return;}
    if(v==='capital'){await capitalView();return;}
    if(v==='investor'){await investorView();return;}
    if(v==='customer'){await customerView();return;}
    if(v==='rewards'){await rewardsView();return;}

    const m=await api('modules/'+v);
    if(v==='brand'){
      const month=brandState.month||'2026-11';
      const [bs,versions,statement,reqs,beneficiaries,settlements,entities]=await Promise.all([
        api('branches'),api('royalties'),api(`royalty-statements?month=${encodeURIComponent(month)}`),
        api('brand/royalty-requests'),api('brand/beneficiaries'),api(`brand/settlements?month=${encodeURIComponent(month)}`),api('entities')
      ]);
      const benOf=id=>beneficiaries.find(x=>x.branchId===id);
      const reqRows=reqs.map(r=>{
        const act=r.status!=='pending'
          ?(r.status==='rejected'?`Rejected: ${esc(r.decisionReason)}`:`Approved by ${esc(r.decidedBy)}`)
          :(r.requestedBy===me.user.id?'Waiting for 2nd superadmin':`<button class="primary" data-br-app="${esc(r.id)}">Approve</button> <input data-br-rej-reason="${esc(r.id)}" placeholder="Rejection reason" class="inline"> <button data-br-rej="${esc(r.id)}">Reject</button>`);
        return [r.branchIds.map(id=>bs.find(b=>b.id===id)?.name||id).join(', '),pct(r.principalBps),pct(r.holdingsBps),r.effectiveDate,r.includeExempt?'Yes':'No',r.reason,r.requestedBy,act];
      });
      const setRows=settlements.map(s=>{
        let act='—';
        if(s.status==='due'&&s.recipientConfirmed&&s.totalCentavos>0)act=`<button class="primary" data-rset-bill="${esc(s.id)}">Bill (Post GL)</button>`;
        else if(s.status==='due'&&!s.recipientConfirmed)act=badge('Confirm beneficiary first','warn');
        else if(s.status==='billed')act=`<button class="primary" data-rset-pay="${esc(s.id)}">Record Payment</button>`;
        else if(s.status==='paid'&&s.collectionMode==='central-agent'&&s.principalCentavos>0)act=`<button class="primary" data-rset-settle="${esc(s.id)}">Settle Remittance</button>`;
        else if(s.status==='paid')act=`<button class="primary" data-rset-settle="${esc(s.id)}">Mark Settled</button>`;
        else if(s.status==='settled')act=badge('Settled','ok');
        return [s.branchName,peso(s.grossCentavos),peso(s.principalCentavos),peso(s.holdingsCentavos),peso(s.totalCentavos),s.collectionMode,s.recipientConfirmed?badge('Confirmed','ok'):badge('Unconfirmed','warn'),s.status,act];
      });
      const tab=brandState.tab||'overview';
      const totalGross=statement.rows.reduce((t,r)=>t+r.grossCentavos,0);
      const totalPrin=statement.rows.reduce((t,r)=>t+r.principalCentavos,0);
      const totalHold=statement.rows.reduce((t,r)=>t+r.holdingsCentavos,0);
      const totalRoy=statement.rows.reduce((t,r)=>t+r.totalCentavos,0);
      const zeroRoyCount=bs.filter(x=>!x.principalBps&&!x.holdingsBps).length;
      const splitCount=bs.filter(x=>x.principalBps>0&&x.holdingsBps>0).length;
      const unconfCount=bs.filter(b=>!benOf(b.id)?.recipientConfirmed).length;
      const pendingReqs=reqs.filter(r=>r.status==='pending').length;
      const reportingCount=statement.rows.filter(r=>r.grossCentavos>0).length;
      const maxRateBps=bs.reduce((m,b)=>Math.max(m,b.principalBps+b.holdingsBps),0);
      const tabBar=`<div class="tabs">
        <button type="button" class="${tab==='overview'?'active':''}" data-brandtab="overview">Network overview</button>
        <button type="button" class="${tab==='branches'?'active':''}" data-brandtab="branches">Branch directory (${bs.length})</button>
        <button type="button" class="${tab==='royalty'?'active':''}" data-brandtab="royalty">Royalty matrix (${pendingReqs})</button>
        <button type="button" class="${tab==='statements'?'active':''}" data-brandtab="statements">Royalty calculations</button>
        <button type="button" class="${tab==='settlements'?'active':''}" data-brandtab="settlements">Billing & settlements (${settlements.length})</button>
        <button type="button" class="${tab==='history'?'active':''}" data-brandtab="history">Rate history (${versions.length})</button>
      </div>`;
      const monthPicker=`<label class="field-compact right">Month<input id="brand-month" type="month" value="${esc(month)}"></label>`;
      let bBody='';
      if(tab==='overview'){
        bBody=`<div class="grid">${metric('Gross branch sales ('+month+')',peso(totalGross),`${reportingCount} reporting locations`)}${metric('Calculated royalties',peso(totalRoy),'Entitlement for '+month)}${metric('Registered branches',bs.length,`${bs.length-zeroRoyCount} royalty-bearing · ${zeroRoyCount} exempt`)}${metric('Pending approvals',pendingReqs,'Needs 2nd superadmin')}</div>
        <div class="split">
          <div class="panel"><h2>Branch performance · ${esc(month)}</h2><p class="muted">Sample gross sales and effective combined royalty rates.</p>${table(['Branch','Gross sales','Royalty','Rate','Beneficiary'],statement.rows.map(r=>{const b=bs.find(x=>x.id===r.branchId||x.name===r.name);const ben=b?benOf(b.id):null;return [r.name,r.grossCentavos?peso(r.grossCentavos):'—',r.grossCentavos?peso(r.totalCentavos):'—',pct(r.principalBps+r.holdingsBps),ben?.recipientConfirmed?badge('Confirmed','ok'):badge('Unconfirmed','warn')];}),{rawCols:[4]})}</div>
          <div>
            <div class="panel mb-14"><h2>Royalty entitlement · ${esc(month)}</h2><p class="muted">Beneficiary allocation across ${reportingCount} reporting locations.</p><div class="kv-list"><div class="kv-row"><span>Principal / Cafe Corp.</span><b>${esc(peso(totalPrin))}</b></div><div class="kv-row"><span>Holdings</span><b>${esc(peso(totalHold))}</b></div><div class="kv-row"><b>Total calculated</b><b>${esc(peso(totalRoy))}</b></div></div></div>
            <div class="panel"><h2>Action center</h2><p class="muted">Policy and beneficiary verification summary.</p><div class="kv-list"><div class="kv-row"><span>Unconfirmed beneficiaries</span><b>${unconfCount}</b></div><div class="kv-row"><span>Zero-royalty branches</span><b>${zeroRoyCount}</b></div><div class="kv-row"><span>Split royalty policies</span><b>${splitCount}</b></div><div class="kv-row"><span>Pending royalty approvals</span><b>${pendingReqs}</b></div></div></div>
          </div>
        </div>`;
      }else if(tab==='branches'){
        bBody=`<div class="grid">${metric('Registered locations',bs.length,'All configured branches')}${metric('Royalty-bearing',bs.length-zeroRoyCount,'Active non-zero rates')}${metric('Zero royalty',zeroRoyCount,'Explicit exemptions')}${metric('Split policies',splitCount,'Multiple beneficiaries')}</div>
        <div class="panel mb-14"><h2>All branches & beneficiary mapping</h2>${table(['Branch','Principal','Holdings','Total','Effective date','Beneficiary'],bs.map(b=>{const ben=benOf(b.id);return [b.name+(b.beneficiaryAssumption?' *':''),pct(b.principalBps),pct(b.holdingsBps),pct(b.principalBps+b.holdingsBps),b.effectiveDate,ben?.recipientConfirmed?badge(`${ben.collectionMode} (Confirmed)`,'ok'):badge('Unconfirmed *','warn')];}),{rawCols:[5]})}<small>* Assumed beneficiaries must be confirmed before royalty settlement GL billing.</small></div>
        <div class="panel"><h2>Confirm branch beneficiary</h2><form id="brand-ben-form">
          <div class="split"><label>Branch<select name="branchId">${bs.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><label>Collection mode<select name="collectionMode"><option value="central-agent">Central Agent (Holdings remits Principal)</option><option value="direct">Direct Separate Entity Billing</option></select></label></div>
          <div class="split"><label>Principal entity<select name="principalEntityId">${entities.map(e=>`<option value="${esc(e.id)}" ${e.id==='principal'?'selected':''}>${esc(e.name)}</option>`).join('')}</label><label>Holdings entity<select name="holdingsEntityId">${entities.map(e=>`<option value="${esc(e.id)}" ${e.id==='holdings'?'selected':''}>${esc(e.name)}</option>`).join('')}</label></div>
          <label>Confirmation reason<textarea name="reason" required minlength="5" maxlength="500" placeholder="Signed franchise agreement beneficiary schedule"></textarea></label>
          <button class="primary" type="submit">Confirm beneficiary</button><p id="brand-ben-msg"></p>
        </form></div>`;
      }else if(tab==='royalty'){
        bBody=`<div class="grid">${metric('Royalty-bearing',bs.length-zeroRoyCount,'Non-zero rate')}${metric('Split beneficiaries',splitCount,'Principal + Holdings')}${metric('Maximum rate',pct(maxRateBps),'Highest branch rate')}${metric('Pending queue',pendingReqs,'2nd superadmin required')}</div>
        <div class="panel mb-14"><h2>Royalty allocation matrix</h2>${table(['Branch','Principal','Holdings','Combined','Policy','Effective date'],bs.map(b=>[b.name,pct(b.principalBps),pct(b.holdingsBps),pct(b.principalBps+b.holdingsBps),(!b.principalBps&&!b.holdingsBps)?'Exempt':(b.principalBps&&b.holdingsBps?'Split':'Principal only'),b.effectiveDate]))}</div>
        <div class="panel mb-14"><h2>Request maker-checker royalty change</h2><p class="muted">Requires a second superadmin to approve before effective date activation. Earlier settlements remain unchanged.</p><form id="royalty">
          <div class="checklist">${bs.map(b=>`<label><input type="checkbox" name="branches" value="${esc(b.id)}">${esc(b.name)}</label>`).join('')}</div>
          <div class="split"><label>Principal rate (%)<input type="number" name="principal" min="0" max="100" step="0.01" value="2" required></label><label>Holdings rate (%)<input type="number" name="holdings" min="0" max="100" step="0.01" value="1" required></label></div>
          <div class="split"><label>Effective date (Asia/Manila)<input type="date" name="date" min="${today()}" required value="${today()}"></label><label class="checkline"><input type="checkbox" name="includeExempt"> Explicitly include exempt (0/0) branches</label></div>
          <label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
          <button type="submit" class="primary">Submit royalty change request</button><p id="result"></p>
        </form></div>
        <div class="panel"><h2>Royalty change approval queue</h2>${table(['Branches','Principal','Holdings','Effective','Exempt OK','Reason','Requested by','Decision'],reqRows,{rawCols:[7],wrapCols:[0,5]})}<p id="br-req-msg"></p></div>`;
      }else if(tab==='statements'){
        bBody=`<div class="grid">${metric('Eligible gross sales',peso(totalGross),'Month '+month)}${metric('Principal entitlement',peso(totalPrin),'Cafe Corp. share')}${metric('Holdings entitlement',peso(totalHold),'RDV Holdings share')}${metric('Total royalty',peso(totalRoy),'Combined allocation')}</div>
        <div class="panel"><div class="row mb-10"><h2>Royalty calculations & statement · ${esc(statement.month)}</h2>${monthPicker}<button type="button" id="print-royalty">Print Statement</button></div>${table(['Branch','Gross sales','Principal','Holdings','Principal ₱','Holdings ₱','Total ₱'],statement.rows.map(r=>[r.name,peso(r.grossCentavos),pct(r.principalBps),pct(r.holdingsBps),peso(r.principalCentavos),peso(r.holdingsCentavos),peso(r.totalCentavos)]))}<small>Totals (₱): ${esc(peso(totalRoy))}.</small></div>`;
      }else if(tab==='settlements'){
        bBody=`<div class="panel"><div class="row mb-10"><h2>Billing & intercompany settlements · ${esc(month)}</h2>${monthPicker}</div>
          <p class="muted">SAMPLE DATA. Whole centavos; central-agent billing separates Holdings revenue (4000) from Principal agent liability (2200).</p>
          <div class="row mb-10"><button id="gen-settlements" class="primary">Generate Month Settlements</button></div>
          ${table(['Branch','Gross sales','Principal ₱','Holdings ₱','Total ₱','Mode','Beneficiary','Status','Action'],setRows,{rawCols:[6,8]})}<p id="rset-msg"></p>
        </div>`;
      }else{
        bBody=`<div class="panel mb-14"><h2>Approved version history</h2>${table(['Branch','Principal','Holdings','Effective','Reason'],versions.map(x=>[bs.find(b=>b.id===x.branchId)?.name,pct(x.principalBps),pct(x.holdingsBps),x.effectiveDate,x.reason]))}</div>
        <div class="split"><div class="panel"><h3>Validation rules</h3><p class="muted">No overlapping effective periods. Combined rates must remain within contract limits and backdating is blocked.</p></div><div class="panel"><h3>Historical reporting</h3><p class="muted">Effective rates apply to the sales date, preserving closed statements and historical settlement entries.</p></div></div>`;
      }
      shell(`${tabBar}${bBody}`);
      document.querySelectorAll('[data-brandtab]').forEach(b=>b.onclick=()=>{brandState.tab=b.dataset.brandtab;navigate('brand');});
      document.querySelector('#brand-month')?.addEventListener('change',e=>{if(e.target.value){brandState.month=e.target.value;navigate('brand');}});
      document.querySelector('#brand-ben-form')?.addEventListener('submit',async e=>{
        e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#brand-ben-msg');
        try{await api(`brand/branches/${encodeURIComponent(f.get('branchId'))}/beneficiary`,{principalEntityId:f.get('principalEntityId'),holdingsEntityId:f.get('holdingsEntityId'),collectionMode:f.get('collectionMode'),recipientConfirmed:true,reason:f.get('reason')});await navigate('brand');}
        catch(err){p.className='error';p.textContent=err.message;}
      });
      document.querySelector('#royalty')?.addEventListener('submit',async e=>{
        e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#result');
        try{await api('brand/royalty-requests',{branchIds:f.getAll('branches'),principalBps:Math.round(Number(f.get('principal'))*100),holdingsBps:Math.round(Number(f.get('holdings'))*100),effectiveDate:f.get('date'),includeExempt:!!f.get('includeExempt'),previewMonth:month,reason:f.get('reason')});await navigate('brand');}
        catch(err){p.className='error';p.textContent=err.message;}
      });
      document.querySelectorAll('[data-br-app]').forEach(b=>b.onclick=async()=>{
        try{await api(`brand/royalty-requests/${encodeURIComponent(b.dataset.brApp)}/approve`,{});await navigate('brand');}
        catch(err){const p=document.querySelector('#br-req-msg');p.className='error';p.textContent=err.message;}
      });
      document.querySelectorAll('[data-br-rej]').forEach(b=>b.onclick=async()=>{
        const reason=document.querySelector(`[data-br-rej-reason="${b.dataset.brRej}"]`).value;
        try{await api(`brand/royalty-requests/${encodeURIComponent(b.dataset.brRej)}/reject`,{reason});await navigate('brand');}
        catch(err){const p=document.querySelector('#br-req-msg');p.className='error';p.textContent=err.message;}
      });
      document.querySelector('#gen-settlements')?.addEventListener('click',async()=>{
        try{await api('brand/settlements/generate',{month});await navigate('brand');}
        catch(err){const p=document.querySelector('#rset-msg');p.className='error';p.textContent=err.message;}
      });
      document.querySelectorAll('[data-rset-bill]').forEach(b=>b.onclick=async()=>{
        try{await api(`brand/settlements/${encodeURIComponent(b.dataset.rsetBill)}/bill`,{});await navigate('brand');}
        catch(err){const p=document.querySelector('#rset-msg');p.className='error';p.textContent=err.message;}
      });
      document.querySelectorAll('[data-rset-pay]').forEach(b=>b.onclick=async()=>{
        const paymentRef=prompt('Payment / bank credit reference','PAY-RSET-'+month);if(!paymentRef)return;
        try{await api(`brand/settlements/${encodeURIComponent(b.dataset.rsetPay)}/pay`,{paymentRef});await navigate('brand');}
        catch(err){const p=document.querySelector('#rset-msg');p.className='error';p.textContent=err.message;}
      });
      document.querySelectorAll('[data-rset-settle]').forEach(b=>b.onclick=async()=>{
        const settlementRef=prompt('Settlement / remittance reference','REMIT-RSET-'+month)||'SETTLED';
        try{await api(`brand/settlements/${encodeURIComponent(b.dataset.rsetSettle)}/settle`,{settlementRef});await navigate('brand');}
        catch(err){const p=document.querySelector('#rset-msg');p.className='error';p.textContent=err.message;}
      });
      document.querySelector('#print-royalty')?.addEventListener('click',()=>{
        const tot=statement.rows.reduce((t,r)=>t+r.totalCentavos,0);
        openPrintPreview({title:`Royalty Statement · ${statement.month}`,bodyHtml:`<div class="p-doc-head"><div><h2>RAAN DAY VU · Royalty Statement</h2><small>Billing month: ${esc(statement.month)}</small></div><div class="p-center"><b>SAMPLE / LOCAL RC</b></div></div>${table(['Branch','Gross sales','Principal','Holdings','Principal ₱','Holdings ₱','Total ₱'],statement.rows.map(r=>[r.name,peso(r.grossCentavos),pct(r.principalBps),pct(r.holdingsBps),peso(r.principalCentavos),peso(r.holdingsCentavos),peso(r.totalCentavos)]))}<p class="section"><b>Combined Royalty Total: ${esc(peso(tot))}</b></p><p class="muted">Generated ${esc(manilaTime(new Date().toISOString()))} Manila · Pre-production sample schedule.</p>`});
      });
      return;
    }
    shell(`<h1>${esc(m.name)}</h1><p class="muted">${esc(m.description)}</p><div class="panel section"><h2>Workspace foundation</h2><p>This route is permission-protected. Functional screens and domain operations are scheduled for later releases.</p><div class="note">No live business records are displayed. See the module specification and synchronized UI references in the development kit.</div></div>`);
  }catch(err){
    shell(`<h1>Workspace unavailable</h1><p class="error">${esc(err.message)}</p><button data-view="home">Return to overview</button>`);
  }
}

const flash=(msg,ok)=>{const p=document.querySelector('#gov-result');if(p){p.className=ok?'success':'error';p.textContent=msg;}};

async function governance(){
  const [entities,approvals,accounts,bs]=await Promise.all([api('entities'),api('approvals'),api('accounts'),api('branches')]);
  const pending=approvals.filter(x=>x.status==='pending').length;
  const entityName=id=>entities.find(e=>e.id===id)?.name||id;
  const queueRows=approvals.map(x=>{
    const act=x.status!=='pending'
      ?(x.status==='rejected'?`Rejected: ${esc(x.decisionReason)}`:`Approved by ${esc(x.decidedBy)}`)
      :(x.requestedBy===me.user.id?'Waiting for another superadmin':`<button class="primary" data-approve="${esc(x.id)}">Approve</button> <input data-reason-for="${esc(x.id)}" placeholder="Rejection reason" class="inline"> <button data-reject="${esc(x.id)}">Reject</button>`);
    if(x.targetCollection){
      return `<tr><td>${x.type==='item.update'?`Item ${esc(x.targetId)}: ${esc(x.before.name)} → ${esc(x.after.name)}`:`Publish ${esc(x.targetCollection)} ${esc(x.targetId)}`}</td><td>—</td><td>—</td><td>${esc(x.reason)}</td><td>${esc(x.requestedBy)}</td><td>${act}</td></tr>`;
    }
    return `<tr><td>${esc(entityName(x.entityId))}</td><td>${esc(x.before.name)} · ${esc(bpsLabel(x.before.ownershipBps))}</td><td>${esc(x.after.name)} · ${esc(bpsLabel(x.after.ownershipBps))}</td><td>${esc(x.reason)}</td><td>${esc(x.requestedBy)}</td><td>${act}</td></tr>`;
  }).join('');
  const queue=`<div class="tablewrap"><table><thead><tr><th>Target</th><th>Current</th><th>Requested</th><th>Reason</th><th>Requested by</th><th>Decision</th></tr></thead><tbody>${queueRows||'<tr><td colspan="6">No requests yet.</td></tr>'}</tbody></table></div>`;
  const entityOptions=entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('');
  const accountOptions=accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.id)} (${esc(grantText(a))}${a.active?'':', disabled'})</option>`).join('');
  const roleBoxes=roleNames.map(r=>`<label><input type="checkbox" name="roles" value="${r}">${r}</label>`).join('');
  const branchBoxes=bs.map(b=>`<label><input type="checkbox" name="branches" value="${esc(b.id)}">${esc(b.name)}</label>`).join('');
  const mfaBar=`<div class="panel mb-14"><div class="row">
    ${me.user.mfaVerifiedAt?badge('Step-up MFA Verified · '+manilaTime(me.user.mfaVerifiedAt),'ok'):badge('Step-up MFA: Not Verified','warn')}
    <button type="button" id="mfa-req-btn">Request 6-digit Step-Up Code</button>
    ${govState.challengeId?`<input id="mfa-code-in" class="inline" maxlength="6" placeholder="6-digit code" value="${esc(govState.code)}"><button type="button" id="mfa-ver-btn" class="primary">Verify Code</button><small class="muted">Local demo code: <code>${esc(govState.code)}</code></small>`:''}
  </div>${govState.msg?`<p class="my-6 muted" id="mfa-msg">${esc(govState.msg)}</p>`:'<p id="mfa-msg"></p>'}</div>`;
  shell(`${mfaBar}
  <div class="grid">${metric('Pending approvals',pending,'Need a second superadmin')}${metric('Accounts',accounts.length,'Local demo accounts')}</div>
  <div class="panel section"><h2>Request entity change</h2><form id="entity-request"><label>Entity<select name="entity">${entityOptions}</select></label><label>Legal name<input name="name" required minlength="3" maxlength="120"></label><label>Holdings equity (%)<input type="number" name="ownership" min="0" max="100" step="0.01" required></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Submit for approval</button></form></div>
  <div class="panel section"><h2>Approval queue</h2>${queue}<p id="gov-result"></p></div>
  <div class="panel section"><h2>Accounts</h2>${table(['Account','Access','Status'],accounts.map(a=>[a.id,grantText(a),a.active?'Active':'Disabled']))}</div>
  <div class="split section"><div class="panel"><h2>Set access</h2><p class="muted">Replaces the account's full access. Branch roles (gm, manager, cashier, kitchen) use the branches you tick.</p><form id="grant-change"><label>Account<select name="account">${accountOptions}</select></label><div class="checklist">${roleBoxes}</div><label>Branches</label><div class="checklist">${branchBoxes}</div><label>Expires (optional)<input type="date" name="expires"></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Save access</button></form></div>
  <div class="panel"><h2>Enable or disable account</h2><form id="status-change"><label>Account<select name="account">${accountOptions}</select></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button type="submit" data-active="false">Disable account</button> <button type="submit" class="primary" data-active="true">Enable account</button></form></div></div>`);
  document.querySelector('#mfa-req-btn')?.addEventListener('click',async()=>{
    try{const r=await api('auth/step-up/request',{});govState={challengeId:r.challengeId,code:r.localDemoCode,msg:'Local demo step-up challenge generated (expires in 5 minutes).'};await navigate('governance');}
    catch(err){const p=document.querySelector('#mfa-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#mfa-ver-btn')?.addEventListener('click',async()=>{
    const code=document.querySelector('#mfa-code-in').value;
    try{const r=await api('auth/step-up/verify',{challengeId:govState.challengeId,code});me=await api('me');govState={challengeId:'',code:'',msg:`Privileged step-up MFA verified at ${manilaTime(r.mfaVerifiedAt)}.`};await navigate('governance');}
    catch(err){const p=document.querySelector('#mfa-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#entity-request').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api(`entities/${f.get('entity')}/change-requests`,{name:f.get('name'),ownershipBps:Math.round(Number(f.get('ownership'))*100),reason:f.get('reason')});await navigate('governance');}catch(err){flash(err.message,false);}};
  const grantForm=document.querySelector('#grant-change'),accountSelect=grantForm.querySelector('select[name=account]');
  const showAccountAccess=()=>{const a=accounts.find(x=>x.id===accountSelect.value);grantForm.querySelectorAll('input[name=roles]').forEach(i=>i.checked=!!a&&a.grants.some(g=>g.role===i.value));const picked=new Set(a?a.grants.flatMap(g=>g.branchIds):[]);grantForm.querySelectorAll('input[name=branches]').forEach(i=>i.checked=picked.has(i.value));grantForm.querySelector('input[name=expires]').value=a?.grants.find(g=>g.expiresAt)?.expiresAt||'';};
  accountSelect.onchange=showAccountAccess;showAccountAccess();
  grantForm.onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),branchIds=f.getAll('branches'),expires=f.get('expires');const grants=f.getAll('roles').map(role=>({role,branchIds:branchRoles.includes(role)?branchIds:[],...(expires?{expiresAt:expires}:{})}));try{await api(`accounts/${f.get('account')}/grants`,{grants,reason:f.get('reason')});await navigate('governance');}catch(err){flash(err.message,false);}};
  document.querySelector('#status-change').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target),active=e.submitter.dataset.active==='true';try{await api(`accounts/${f.get('account')}/status`,{active,reason:f.get('reason')});await navigate('governance');}catch(err){flash(err.message,false);}};
  document.querySelectorAll('[data-approve]').forEach(b=>b.onclick=async()=>{try{await api(`approvals/${b.dataset.approve}/approve`,{});await navigate('governance');}catch(err){flash(err.message,false);}});
  document.querySelectorAll('[data-reject]').forEach(b=>b.onclick=async()=>{const reason=document.querySelector(`[data-reason-for="${b.dataset.reject}"]`).value;try{await api(`approvals/${b.dataset.reject}/reject`,{reason});await navigate('governance');}catch(err){flash(err.message,false);}});
}

async function catalogView(){
  const cat=await api('catalog');
  const central=me.user.roles.some(r=>['superadmin','commissary'].includes(r));
  const sells=me.user.roles.some(r=>['manager','cashier'].includes(r));
  const isManager=me.user.roles.includes('manager');
  const isGmOnly=!central&&!isManager&&me.user.roles.includes('gm');
  const canExceptions=central||me.user.roles.some(r=>['gm','manager','finance'].includes(r));
  const canResolveExc=central||me.user.roles.includes('finance');
  const itemName=id=>cat.items.find(i=>i.id===id)?.name||id;
  const branchName=id=>cat.branches.find(b=>b.id===id)?.name||id;
  const unitOf=id=>cat.items.find(i=>i.id===id)?.unit||'';
  const latest=(list,itemId)=>list.filter(x=>x.itemId===itemId&&x.status==='published').sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||b.version-a.version)[0];
  const priceOf=id=>{const p=latest(cat.prices,id);return p?`${peso(p.priceCentavos)} (from ${p.effectiveDate})`:'—';};
  const recipeOf=id=>{const b=latest(cat.boms,id);return b?b.components.map(c=>`${c.qty}${unitOf(c.itemId)==='g'?' g':' pc'} ${itemName(c.itemId)}`).join(', '):'—';};
  const stockItems=cat.items.filter(i=>['ingredient','packaging'].includes(i.type));
  const finished=cat.items.filter(i=>i.type==='finished');
  const branchOpts=cat.branches.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('');
  const itemOpts=list=>list.map(i=>`<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('');
  const drafts=[...cat.boms.filter(b=>b.status==='draft').map(b=>({kind:'boms',id:b.id,label:`Recipe ${b.id} · effective ${b.effectiveDate}`})),...cat.prices.filter(p=>p.status==='draft').map(p=>({kind:'prices',id:p.id,label:`Price ${p.id} · ${peso(p.priceCentavos)} · effective ${p.effectiveDate}`}))];
  const draftRows=drafts.map(d=>`<tr><td>${esc(d.label)}</td><td><button data-publish-kind="${esc(d.kind)}" data-publish-id="${esc(d.id)}">Request publish</button></td></tr>`).join('');
  const [counts,policies]=await Promise.all([
    central?api('counts'):Promise.resolve([]),
    (isManager||isGmOnly||central)?api('commissary/policies'):Promise.resolve({suppliers:[],sourcingPolicies:[]})
  ]);
  const policyOf=id=>policies.sourcingPolicies?.find(p=>p.itemId===id)?.policy||'—';
  const countRows=counts.map(c=>[branchName(c.branchId),itemName(c.itemId),String(c.countedQty),c.submittedBy,manilaTime(c.submittedAt),c.status==='posted'?`Posted (var ${c.varianceQty})`:'Submitted',c.status==='submitted'?`<button class="primary" data-post-count="${esc(c.id)}">Post adjustment</button>`:'—']);
  const centralPanels=central?`<div id="cat-central">
    <div class="panel section"><h2>Submitted stock counts</h2><p class="muted">Branch counts are evidence only until central review posts the ledger adjustment.</p>${table(['Branch','Item','Counted','Submitted by','Time','Status','Action'],countRows,{rawCols:[6]})}<p id="count-post-result"></p></div>
    <div class="panel section"><h2>Drafts</h2><div class="tablewrap"><table><thead><tr><th>Draft</th><th>Action</th></tr></thead><tbody>${draftRows||'<tr><td colspan="2">No drafts.</td></tr>'}</tbody></table></div><p class="muted">Publishing needs a second superadmin in Governance.</p></div>
    <div class="split section">
      <div class="panel"><h2>New price draft</h2><form id="price-draft"><label>Finished item<select name="item">${itemOpts(finished)}</select></label><label>Price (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label><label>Effective date (Asia/Manila)<input name="date" type="date" min="${today()}" required value="${today()}"></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Save price draft</button><p id="price-result"></p></form></div>
      <div class="panel"><h2>New recipe draft</h2><form id="recipe-draft"><label>Finished item<select name="item">${itemOpts(finished)}</select></label><label>Components (item-id:qty, comma separated)<input name="components" required placeholder="espresso-beans:20, paper-cup-12oz:1, lid:1"></label><label>Effective date (Asia/Manila)<input name="date" min="${today()}" type="date" required value="${today()}"></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Save recipe draft</button><p id="recipe-result"></p></form></div>
    </div>
    <div class="panel section"><h2>Rename item</h2><p class="muted">Changes need a second superadmin approval in Governance.</p><form id="rename-item"><label>Item<select name="item">${itemOpts(cat.items)}</select></label><label>New name<input name="name" required minlength="2" maxlength="80"></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button type="submit">Request rename</button><p id="rename-result"></p></form></div></div>`:'';
  const branchPanels=sells?`<div id="cat-branch"><div class="split section"><div class="panel"><h2>Record sample sale</h2><p class="muted">Stand-in for POS. Labeled sample data; no payments or receipts.</p><form id="sale-form"><label>Branch<select name="branch">${branchOpts}</select></label><label>Item<select name="item">${itemOpts(finished)}</select></label><label>Quantity<input type="number" name="qty" min="1" max="100" step="1" value="1" required></label><button class="primary" type="submit">Post sale</button><p id="sale-result"></p></form></div><div class="panel"><h2>Submit stock count</h2><p class="muted">Evidence only. Central staff post the adjustment.</p><form id="count-form"><label>Branch<select name="branch">${branchOpts}</select></label><label>Item<select name="item">${itemOpts(stockItems)}</select></label><label>Counted quantity<input name="counted" min="0" max="1000000" step="1" type="number" required></label><button type="submit">Submit count</button><p id="count-result"></p></form></div></div>
  <div class="panel section"><h2>Submit waste report</h2><p class="muted">Evidence only. Commissary reviews and posts approved deductions.</p><form id="waste-form"><div class="split"><label>Branch<select name="branch">${branchOpts}</select></label><label>Stock item<select name="item">${itemOpts(stockItems)}</select></label></div><div class="split"><label>Quantity (${stockItems.map(i=>`${i.id}: ${i.unit}`).join(', ')})<input name="qty" type="number" min="1" max="100000" step="1" required></label><label>Category<select name="category"><option value="spoilage">Spoilage</option><option value="prep-waste">Prep waste</option><option value="damaged">Damaged</option><option value="expired">Expired</option></select></label></div><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button type="submit">Submit waste evidence</button><p id="waste-result"></p></form><div id="branch-waste" class="section"></div></div></div>`:'';
  const supplierOpts=(policies.suppliers||[]).map(s=>`<option value="${esc(s.id)}">${esc(s.name)} (${esc(s.type)})</option>`).join('');
  const localProcPanels=isManager?`<div class="panel section"><h2>Local purchase requests & receipts</h2><p class="muted">Approved-local SKUs (e.g. Fresh lettuce) use approved suppliers within spending caps. Commissary-exclusive SKUs require formal exception justification and central approval.</p>
  <form id="pr-form"><div class="split"><label>Branch<select name="branch">${branchOpts}</select></label><label>Stock item<select name="item">${stockItems.map(i=>`<option value="${esc(i.id)}">${esc(i.name)} (${esc(policyOf(i.id))})</option>`).join('')}</select></label></div><div class="split"><label>Supplier<select name="supplier">${supplierOpts}</select></label><label>Quantity<input name="qty" type="number" min="1" max="100000" step="1" required></label></div><div class="split"><label>Estimated cost (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label><label>Exception justification (required for exclusive / over-cap)<input name="exceptionJustification" maxlength="300" placeholder="Optional unless exclusive SKU or over cap"></label></div><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Submit purchase request</button><p id="pr-result"></p></form>
  <div id="branch-prs" class="section"></div></div>`:'';
  const branchSupplyPanels=(isManager||isGmOnly)?`<div class="panel section"><h2>Inbound supply orders & branch delivery receipt</h2><p class="muted">Released centrally by Commissary, dispatched by Logistics. Branch manager confirms receipt after POD submission.</p><div id="branch-supply-orders"></div><h3 class="section">Dispatches awaiting or completed receipt</h3><div id="branch-dispatches"></div><p id="branch-rec-msg"></p><h3 class="section">Matched delivery invoices / transfers</h3><div id="branch-billing"></div><h3 class="section">Delivery disputes</h3><div id="branch-disputes"></div></div>
  <div class="panel section"><h2>Supply compliance cases</h2><p class="muted">Investigative signals only — never automatic accusation. Branch managers may submit explanations.</p><div id="branch-cases"></div><p id="case-note-result"></p></div>`:'';

  shell(`<div id="cat-items" class="panel"><h2>Items</h2>${table(['Item','Type','Unit','Sourcing policy','Current price','Current recipe'],cat.items.map(i=>[i.name,i.type,i.unit,i.type==='finished'?'—':policyOf(i.id),i.type==='finished'?priceOf(i.id):'—',i.type==='finished'?recipeOf(i.id):'—']))}</div>
  <div id="cat-balances" class="panel section"><h2>Stock balances</h2><label>Branch<select id="balance-branch">${branchOpts}</select></label><div id="balances"></div></div>
  <div class="panel section"><h2>Reconciliation</h2><div class="split"><label>Branch<select id="rec-branch">${branchOpts}</select></label><label>Item<select id="rec-item">${itemOpts(stockItems)}</select></label></div><div id="rec"></div></div>
  ${canExceptions?'<div id="cat-exceptions" class="panel section"><h2>Operational & POS exceptions</h2><p class="muted">Short-stock, offline price variance, and closed-day offline receipts are flagged for review and central resolution.</p><div id="exceptions"></div><p id="exc-msg"></p></div>':''}
  ${branchPanels}${localProcPanels}${branchSupplyPanels}${centralPanels}`);

  const loadBalances=async()=>{
    const branchId=document.querySelector('#balance-branch').value;
    const s=await api(`stock/balances?branchId=${encodeURIComponent(branchId)}`);
    document.querySelector('#balances').innerHTML=table(['Item','Unit','Balance'],s.rows.map(r=>[r.name,r.unit,String(r.balance)]));
    if(canExceptions){
      const ex=await api((central||me.user.roles.includes('finance'))?'exceptions':`exceptions?branchId=${encodeURIComponent(branchId)}`);
      const fmtExcDetail=x=>{
        if(x.type==='offline-price-variance')return `Client ${peso(x.clientTotalCentavos)} vs Server ${peso(x.serverTotalCentavos)}`;
        if(x.type==='offline-closed-day')return `Captured ${x.originalDate} -> posted ${x.postedDate}`;
        if(x.type==='offline-closed-day-hold')return `Closed-day hold ${peso(x.totalCentavos)} (${x.localReceiptNo||x.originalDate})`;
        return `${itemName(x.itemId)} (bal ${x.balanceAfter})`;
      };
      const exRows=ex.map(x=>[
        branchName(x.branchId),x.type||'short-stock',x.saleId,fmtExcDetail(x),
        x.status==='open'?badge('Open','warn'):badge('Resolved','ok'),
        manilaTime(x.createdAt),
        x.status==='open'&&canResolveExc?`<button class="primary" data-exc-resolve="${esc(x.id)}">Resolve</button>`:(x.resolutionNote?`${x.resolutionAction}: ${x.resolutionNote}`:'—')
      ]);
      document.querySelector('#exceptions').innerHTML=table(['Branch','Type','Sale ID','Detail','Status','Created','Action'],exRows,{rawCols:[4,6],wrapCols:[3,6]});
      document.querySelectorAll('[data-exc-resolve]').forEach(b=>b.onclick=async()=>{
        const reason=prompt('Resolution note (5+ characters)','Reviewed stock/ledger variance and reconciled');
        if(!reason)return;
        const p=document.querySelector('#exc-msg');
        try{await api(`exceptions/${encodeURIComponent(b.dataset.excResolve)}/resolve`,{resolutionAction:'investigated',reason});await loadBalances();}
        catch(err){if(p){p.className='error';p.textContent=err.message;}}
      });
    }
    if(sells){
      const ws=await api(`waste?branchId=${encodeURIComponent(branchId)}`);
      document.querySelector('#branch-waste').innerHTML=table(['Item','Qty','Category','Status','Submitted'],ws.map(w=>[itemName(w.itemId),`${w.qty} ${unitOf(w.itemId)}`,w.category,w.status,manilaTime(w.submittedAt)]));
    }
    if(isManager){
      const prs=await api(`purchase-requests?branchId=${encodeURIComponent(branchId)}`);
      const prRows=prs.map(r=>[itemName(r.itemId),r.kind,`${r.qty} ${unitOf(r.itemId)}`,peso(r.estimatedCostCentavos),r.status,r.status==='approved'?`<button class="primary" data-receive-pr="${esc(r.id)}" data-max-qty="${r.qty}" data-max-cent="${r.approvedCostCapCentavos}">Submit receipt</button>`:(r.receiptRef||'—')]);
      document.querySelector('#branch-prs').innerHTML=table(['Item','Kind','Qty','Est. cost','Status','Receipt / Action'],prRows,{rawCols:[5]});
      document.querySelectorAll('[data-receive-pr]').forEach(b=>b.onclick=async()=>{
        const qty=Number(prompt(`Received quantity (1–${b.dataset.maxQty})`,b.dataset.maxQty));if(!qty)return;
        const pesos=Number(prompt(`Actual cost ₱ (max ${(Number(b.dataset.maxCent)/100).toFixed(2)})`,(Number(b.dataset.maxCent)/100).toFixed(2)));if(!pesos)return;
        const receiptRef=prompt('Receipt / invoice reference (3+ characters)');if(!receiptRef)return;
        const p=document.querySelector('#pr-result');
        try{await api(`purchase-requests/${encodeURIComponent(b.dataset.receivePr)}/receive`,{receivedQty:qty,actualCostCentavos:Math.round(pesos*100),receiptRef});p.className='success';p.textContent='Receipt evidence submitted for central verification.';await loadBalances();}
        catch(err){p.className='error';p.textContent=err.message;}
      });
    }
    if(isManager||isGmOnly){
      const [sos,disps,bills,disputes,cases]=await Promise.all([
        api(`supply-orders?branchId=${encodeURIComponent(branchId)}`),
        api(`dispatches?branchId=${encodeURIComponent(branchId)}`),
        api(`logistics/billing?branchId=${encodeURIComponent(branchId)}`),
        api(`delivery-disputes?branchId=${encodeURIComponent(branchId)}`),
        api(`compliance/cases?branchId=${encodeURIComponent(branchId)}`)
      ]);
      document.querySelector('#branch-supply-orders').innerHTML=table(['Order #','Items','Total ₱','Billing','ETA','Status','Released'],sos.map(o=>[o.orderNumber,o.lines.map(l=>`${l.qty} ${l.unit} ${l.itemName}`).join(', '),peso(o.totalCentavos),o.billingMode,o.etaLabel,o.status,manilaTime(o.releasedAt)]),{wrapCols:[1]});
      const dispRows=disps.map(d=>[
        d.dispatchNumber,d.orderNumber,`${d.vehicleCode} · ${d.driverName}`,d.etaWindow,
        d.manifest.map(l=>`${l.qty} ${l.unit} ${l.itemName}${l.receivedQty!==null?` (rcvd ${l.receivedQty})`:''}`).join(', '),
        d.status,
        isManager&&d.status==='pod-submitted'
          ?`<button class="primary" data-confirm-full="${esc(d.id)}">Confirm full receipt</button> <button data-confirm-partial="${esc(d.id)}">Partial / exception</button>`
          :(d.confirmedAt?manilaTime(d.confirmedAt):'—')
      ]);
      document.querySelector('#branch-dispatches').innerHTML=table(['Dispatch #','Order #','Truck / Driver','ETA','Manifest','Status','Action'],dispRows,{rawCols:[6],wrapCols:[4]});
      document.querySelectorAll('[data-confirm-full]').forEach(b=>b.onclick=async()=>{
        const d=disps.find(x=>x.id===b.dataset.confirmFull);if(!d)return;
        const p=document.querySelector('#branch-rec-msg');
        try{
          const res=await api(`dispatches/${encodeURIComponent(d.id)}/confirm-receipt`,{lines:d.manifest.map(l=>({itemId:l.itemId,receivedQty:l.qty}))});
          p.className='success';p.textContent=`Confirmed (${res.status}). Billing ${res.billingDocument.docNumber} (${peso(res.billingDocument.grandTotalCentavos)}).`;
          await loadBalances();
        }catch(err){p.className='error';p.textContent=err.message;}
      });
      document.querySelectorAll('[data-confirm-partial]').forEach(b=>b.onclick=async()=>{
        const d=disps.find(x=>x.id===b.dataset.confirmPartial);if(!d)return;
        const p=document.querySelector('#branch-rec-msg');
        try{
          const lines=[];
          for(const l of d.manifest){
            const raw=prompt(`Received quantity for ${l.itemName} (sent ${l.qty} ${l.unit})`,String(l.qty));
            if(raw===null)return;
            lines.push({itemId:l.itemId,receivedQty:Number(raw)});
          }
          const note=prompt('Discrepancy reason / receiving note (5+ characters)','Damaged or short in transit');
          if(!note)return;
          const res=await api(`dispatches/${encodeURIComponent(d.id)}/confirm-receipt`,{lines,note});
          p.className='success';p.textContent=`Confirmed (${res.status}).${res.dispute?` Dispute ${res.dispute.disputeNumber} opened.`:''}`;
          await loadBalances();
        }catch(err){p.className='error';p.textContent=err.message;}
      });
      document.querySelector('#branch-billing').innerHTML=table(['Doc #','Type','Dispatch #','Goods ₱','Delivery Fee ₱','Grand Total ₱','Status'],bills.map(b=>[b.docNumber,b.docType,b.dispatchNumber,peso(b.goodsTotalCentavos),peso(b.deliveryFeeCentavos),peso(b.grandTotalCentavos),b.status]));
      document.querySelector('#branch-disputes').innerHTML=table(['Dispute #','Dispatch #','Variance Items','Status','Resolution'],disputes.map(x=>[x.disputeNumber,x.dispatchNumber,x.items.map(i=>`${i.itemName}: ${i.varianceQty} ${i.unit}`).join(', '),x.status,x.resolution?`${x.resolutionType}: ${x.resolution}`:'Open']),{wrapCols:[2,4]});
      const caseRows=cases.map(c=>[c.caseNumber,itemName(c.itemId),String(c.expectedQty),String(c.observedQty),String(c.gapQty),c.status,(c.notes||[]).map(n=>`${n.kind}: ${n.text}`).join(' | ')||'—',c.status==='open'&&isManager?`<button data-explain-case="${esc(c.id)}">Add explanation</button>`:(c.outcome||'—')]);
      document.querySelector('#branch-cases').innerHTML=table(['Case #','Item','Expected','Observed','Gap','Status','Notes','Action'],caseRows,{rawCols:[7],wrapCols:[6]});
      document.querySelectorAll('[data-explain-case]').forEach(b=>b.onclick=async()=>{
        const text=prompt('Branch explanation (5+ characters)');if(!text)return;
        const p=document.querySelector('#case-note-result');
        try{await api(`compliance/cases/${encodeURIComponent(b.dataset.explainCase)}/note`,{kind:'branch-explanation',text});p.className='success';p.textContent='Explanation recorded.';await loadBalances();}
        catch(err){p.className='error';p.textContent=err.message;}
      });
    }
  };
  document.querySelector('#balance-branch').onchange=loadBalances;await loadBalances();

  const loadRec=async()=>{
    const b=document.querySelector('#rec-branch').value,i=document.querySelector('#rec-item').value;
    const r=await api(`stock/reconciliation?branchId=${encodeURIComponent(b)}&itemId=${encodeURIComponent(i)}`);
    document.querySelector('#rec').innerHTML=table(['Measure','Value'],[['Opening',String(r.opening)],['Receipts',String(r.receipts)],['Local purchases (posted)',String(r.localPurchases??0)],['Consumption (sales)',String(r.consumption)],['Waste (posted)',String(r.waste??0)],['Refunds restored',String(r.refunds)],['Count adjustments',String(r.adjustments)],['Balance',String(r.balance)],['Ledger check',r.balanceMatchesLedger?'Matches ledger':'Does not match ledger'],['Latest count',r.latestCount?`${r.latestCount.countedQty} counted, variance ${r.latestCount.varianceQty}`:'None posted'],['Gap flag',r.gapFlag?'Investigate: count variance (a signal, not proof)':'None']]);
  };
  document.querySelector('#rec-branch').onchange=loadRec;document.querySelector('#rec-item').onchange=loadRec;await loadRec();

  document.querySelectorAll('[data-post-count]').forEach(b=>b.onclick=async()=>{
    const p=document.querySelector('#count-post-result');
    try{const res=await api(`counts/${encodeURIComponent(b.dataset.postCount)}/post`,{});p.className='success';p.textContent=`Posted adjustment (variance ${res.varianceQty}).`;await navigate('catalog');}
    catch(err){if(p){p.className='error';p.textContent=err.message;}}
  });
  document.querySelector('#waste-form')?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#waste-result');try{await api('waste',{branchId:f.get('branch'),itemId:f.get('item'),qty:Number(f.get('qty')),category:f.get('category'),reason:f.get('reason')});p.className='success';p.textContent='Waste report submitted for Commissary review.';e.target.reset();await loadBalances();}catch(err){p.className='error';p.textContent=err.message;}});
  document.querySelector('#pr-form')?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#pr-result');try{const res=await api('purchase-requests',{branchId:f.get('branch'),itemId:f.get('item'),supplierId:f.get('supplier'),qty:Number(f.get('qty')),estimatedCostCentavos:Math.round(Number(f.get('pesos'))*100),reason:f.get('reason'),exceptionJustification:f.get('exceptionJustification')});p.className='success';p.textContent=`Purchase request submitted (${res.kind}).`;e.target.reset();await loadBalances();}catch(err){p.className='error';p.textContent=err.message;}});
  document.querySelector('#recipe-draft')?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#recipe-result');try{const components=f.get('components').split(',').map(s=>{const [itemId,qty]=s.trim().split(':');return {itemId,qty:Number(qty)};});await api(`items/${f.get('item')}/boms`,{effectiveDate:f.get('date'),components,reason:f.get('reason')});await navigate('catalog');}catch(err){p.className='error';p.textContent=err.message;}});
  document.querySelector('#rename-item')?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#rename-result');try{await api(`items/${f.get('item')}/change-requests`,{name:f.get('name'),reason:f.get('reason')});await navigate('governance');}catch(err){p.className='error';p.textContent=err.message;}});
  document.querySelectorAll('[data-publish-kind]').forEach(b=>b.onclick=async()=>{const reason=prompt('Reason for publish request (5+ characters)');if(!reason)return;try{await api(`catalog/${b.dataset.publishKind}/${encodeURIComponent(b.dataset.publishId)}/publish-requests`,{reason});await navigate('catalog');}catch(err){alert(err.message);}});
  document.querySelector('#price-draft')?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#price-result');try{await api(`items/${f.get('item')}/prices`,{effectiveDate:f.get('date'),priceCentavos:Math.round(Number(f.get('pesos'))*100),reason:f.get('reason')});await navigate('catalog');}catch(err){p.className='error';p.textContent=err.message;}});
  document.querySelector('#sale-form')?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#sale-result');try{const r=await api('sales',{saleId:crypto.randomUUID(),branchId:f.get('branch'),lines:[{itemId:f.get('item'),qty:Number(f.get('qty'))}]});p.className='success';p.textContent=`Posted. Total ${peso(r.totalCentavos)}${r.shortStock.length?'. Short stock flagged for review.':'.'}`;await loadBalances();}catch(err){p.className='error';p.textContent=err.message;}});
  document.querySelector('#count-form')?.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#count-result');try{await api('counts',{branchId:f.get('branch'),itemId:f.get('item'),countedQty:Number(f.get('counted'))});p.className='success';p.textContent='Count submitted for central review.';}catch(err){p.className='error';p.textContent=err.message;}});
}

async function commissaryView(){
  const [cat,bs,pol,preview,supplyOrders,wasteList,prList,compDash,cases,deliveryDisputes,commExpenses,batches]=await Promise.all([
    api('catalog'),
    api('branches'),
    api('commissary/policies'),
    api(`commissary/replenishment-preview${commState.branchId?`?branchId=${encodeURIComponent(commState.branchId)}`:''}`),
    api('supply-orders'),
    api('waste'),
    api('purchase-requests'),
    api('compliance/dashboard'),
    api('compliance/cases'),
    api('delivery-disputes'),
    api('finance/expenses?entityId=commissary').catch(()=>[]),
    api('commissary/batches').catch(()=>[])
  ]);
  const stockItems=cat.items.filter(i=>['ingredient','packaging'].includes(i.type));
  const itemName=id=>cat.items.find(i=>i.id===id)?.name||id;
  const unitOf=id=>cat.items.find(i=>i.id===id)?.unit||'';
  const branchName=id=>bs.find(b=>b.id===id)?.name||id;
  const supplierName=id=>pol.suppliers.find(s=>s.id===id)?.name||id;
  const policyOf=id=>pol.sourcingPolicies.find(p=>p.itemId===id);

  const urgentCount=preview.filter(r=>r.status==='Critical'||r.status==='Negative / Review').length;
  const pendingEvidence=wasteList.filter(w=>w.status==='submitted').length+prList.filter(p=>p.status==='pending'||p.status==='receipt-submitted').length;
  const tabBar=`<div class="tabs">
    <button class="${commState.tab==='overview'?'active':''}" data-ctab="overview">Overview & Stock Health</button>
    <button class="${commState.tab==='replenish'?'active':''}" data-ctab="replenish">Replenishment & Supply Orders (${supplyOrders.length})</button>
    <button class="${commState.tab==='policies'?'active':''}" data-ctab="policies">SKU Policies & Suppliers</button>
    <button class="${commState.tab==='batches'?'active':''}" data-ctab="batches">Production Batches (${batches.length})</button>
    <button class="${commState.tab==='evidence'?'active':''}" data-ctab="evidence">Waste & Local Procurement (${pendingEvidence})</button>
    <button class="${commState.tab==='compliance'?'active':''}" data-ctab="compliance">Compliance & Cases (${compDash.openCasesCount})</button>
  </div>`;

  let body='';
  if(commState.tab==='overview'){
    const healthRows=bs.map(b=>{
      const mine=preview.filter(r=>r.branchId===b.id);
      const crit=mine.filter(r=>r.status==='Critical'||r.status==='Negative / Review').length;
      const low=mine.filter(r=>r.status==='Low stock').length;
      const st=crit>0?'Critical':(low>0?'Low stock':'Healthy');
      return [b.name,String(mine.length),String(crit),String(low),st];
    });
    const centralRows=stockItems.map(i=>{
      const c=pol.centralStock.find(x=>x.itemId===i.id)?.balance??0;
      const p=policyOf(i.id);
      return [i.name,i.unit,String(c),p?p.policy:'—'];
    });
    const recentOrders=supplyOrders.slice(0,6);
    body=`<div class="grid">${metric('Central stock SKUs',stockItems.length,'Warehouse balance')}${metric('Supply orders',supplyOrders.length,'Released & completed')}${metric('Production batches',batches.length,'Preproduction ledger')}${metric('Open compliance cases',compDash.openCasesCount,`Urgent SKUs: ${urgentCount}`)}</div>
    <div class="split mb-14">
      <div class="panel"><h2>Central warehouse stock</h2>${table(['Stock item','Unit','Central on hand','Sourcing policy'],centralRows)}</div>
      <div class="panel"><h2>Recent supply orders</h2><p class="muted">Latest branch replenishment releases (${supplyOrders.length} total).</p><div class="kv-list">${recentOrders.map(o=>`<div class="kv-row"><span>${esc(o.orderNumber)} · ${esc(branchName(o.branchId))}</span><b>${esc(peso(o.totalCentavos))} (${esc(o.status)})</b></div>`).join('')||'<p class="muted">No supply orders yet.</p>'}</div></div>
    </div>
    <div class="panel section"><h2>Branch stock health</h2>${table(['Branch','Tracked SKUs','Critical / Negative','Low stock','Status'],healthRows)}</div>
    ${deptExpensePanel('commissary','Commissary',commExpenses,'dept-exp-form','dept-exp-msg')}`;
  }else if(commState.tab==='replenish'){
    const prevRows=preview.map(r=>[r.branchName,r.itemName,`${r.balance} ${r.unit}`,`${r.dailyDemandQty} ${r.unit}/d`,`${r.inboundQty} ${r.unit}`,`${r.suggestedQty} ${r.unit}`,peso(r.estimatedChargeCentavos),r.etaLabel,r.safeguardPause?'Negative / Review (safeguard)':r.status]);
    const soRows=supplyOrders.map(o=>[o.orderNumber,branchName(o.branchId),o.lines.map(l=>`${l.qty} ${l.unit} ${l.itemName}`).join(', '),peso(o.totalCentavos),o.billingMode,o.etaLabel,o.status,manilaTime(o.releasedAt)]);
    body=`<div class="panel"><label class="field-branch">Filter branch<select id="comm-branch"><option value="">All branches</option>${bs.map(b=>`<option value="${esc(b.id)}" ${b.id===commState.branchId?'selected':''}>${esc(b.name)}</option>`).join('')}</select></label>
    <h2>Automatic replenishment preview</h2><p class="muted">Target days + lead time + safety stock minus usable & inbound, rounded up by pack size. Negative stock flags review safeguard.</p>${table(['Branch','SKU','Usable','Daily use','Inbound','Suggested','Est. charge','ETA','Status'],prevRows)}</div>
    <div class="panel section"><h2>Release supply order</h2><p class="muted">Reserves central stock and notifies the branch with ETA and charges.</p><form id="so-form"><div class="split"><label>Destination branch<select name="branch">${bs.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><label>Stock item<select name="item">${stockItems.filter(i=>policyOf(i.id)).map(i=>`<option value="${esc(i.id)}">${esc(i.name)} (${esc(i.unit)})</option>`).join('')}</select></label></div><div class="split"><label>Quantity<input name="qty" type="number" min="1" max="100000" step="1" required></label><label>ETA notice<select name="etaLabel"><option value="Today">Today</option><option value="Tomorrow" selected>Tomorrow</option><option value="2–3 days">2–3 days</option></select></label></div><label>Billing mode<select name="billingMode"><option value="internal-transfer">Internal transfer</option><option value="invoice">Invoice</option></select></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Release supply order</button><p id="so-result"></p></form></div>
    <div class="panel section"><h2>Released supply orders</h2>${table(['Order #','Branch','Items','Total ₱','Billing','ETA','Status','Released'],soRows,{wrapCols:[2]})}</div>`;
  }else if(commState.tab==='policies'){
    const polRows=pol.sourcingPolicies.map(p=>[itemName(p.itemId),p.policy,p.approvedSupplierIds.map(supplierName).join(', '),`${p.packQty} ${unitOf(p.itemId)}`,peso(p.supplyPriceCentavos),peso(p.maxLocalSpendCentavos)]);
    const ruleRows=pol.replenishmentRules.map(r=>[itemName(r.itemId),`${r.minDays}d`,`${r.targetDays}d`,`${r.leadTimeDays}d`,String(r.safetyStockQty),String(r.packSizeQty),String(r.defaultDailyDemandQty)]);
    const supRows=pol.suppliers.map(s=>[s.id,s.name,s.type,`${s.branchIds.length} branch(es)`,s.status]);
    body=`<div class="panel"><h2>SKU sourcing policies</h2>${table(['SKU','Policy','Approved suppliers','Pack','Supply price','Local spend cap'],polRows,{wrapCols:[2]})}</div>
    <div class="split section">
      <div class="panel"><h2>Update sourcing policy</h2><form id="pol-form"><label>Stock item<select name="item">${stockItems.map(i=>`<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('')}</select></label><label>Policy<select name="policy"><option value="commissary-exclusive">Commissary-exclusive</option><option value="approved-local">Approved local</option><option value="exception-only">Exception only</option></select></label><label>Approved suppliers</label><div class="checklist">${pol.suppliers.map(s=>`<label><input type="checkbox" name="suppliers" value="${esc(s.id)}">${esc(s.name)}</label>`).join('')}</div><div class="split"><label>Pack qty<input name="packQty" type="number" min="1" step="1" value="1000" required></label><label>Supply price (₱)<input name="pricePesos" type="number" min="0" step="0.01" value="100" required></label></div><label>Local spend cap (₱)<input name="capPesos" type="number" min="0" step="0.01" value="0" required></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Save policy</button><p id="pol-result"></p></form></div>
      <div class="panel"><h2>Add supplier</h2><form id="sup-form"><label>Supplier ID<input name="id" required pattern="[a-z0-9][a-z0-9\\-]{1,39}" placeholder="local-dairy-oz"></label><label>Supplier name<input name="name" required minlength="2" maxlength="80"></label><label>Type<select name="type"><option value="approved-local">Approved local</option><option value="central">Central</option></select></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button type="submit">Add supplier (all branches)</button><p id="sup-result"></p></form></div>
    </div>
    <div class="panel section"><h2>Replenishment rules</h2>${table(['SKU','Min','Target','Lead time','Safety stock','Pack size','Default daily demand'],ruleRows)}</div>
    <div class="panel section"><h2>Suppliers</h2>${table(['ID','Name','Type','Coverage','Status'],supRows)}</div>`;
  }else if(commState.tab==='batches'){
    const preItems=cat.items.filter(i=>i.type==='finished'&&i.productionMode==='preproduced');
    const batchRows=batches.map(b=>[b.batchId,branchName(b.branchId),b.finishedItemName||itemName(b.finishedItemId),String(b.qtyProduced),(b.consumedComponents||[]).map(c=>`${c.qty} ${unitOf(c.itemId)} ${itemName(c.itemId)}`).join(', '),b.expiryDate||'—',b.status,manilaTime(b.producedAt)]);
    body=`<div class="note">Preproduction batches deduct BOM ingredients once during batch completion and add finished units to branch stock. Subsequent POS sales deduct finished units only with zero double deduction.</div>
    <div class="panel section"><h2>Record preproduction batch</h2>
      <form id="batch-form">
        <div class="split"><label>Batch ID<input name="batchId" required pattern="[A-Za-z0-9_\\-]{4,64}" value="BATCH-${esc(today().replace(/-/g,''))}-1"></label><label>Branch<select name="branchId">${bs.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label></div>
        <div class="split"><label>Preproduced finished item<select name="finishedItemId">${preItems.length?preItems.map(i=>`<option value="${esc(i.id)}">${esc(i.name)} (${esc(i.id)})</option>`).join(''):'<option value="">No preproduced items registered yet</option>'}</select></label><label>Quantity produced<input name="qtyProduced" type="number" min="1" max="100000" step="1" value="12" required></label></div>
        <div class="split"><label>Expiry date (optional)<input name="expiryDate" type="date" min="${today()}"></label><label>Production reason / note<input name="reason" required minlength="5" maxlength="500" value="Daily commissary preproduction batch"></label></div>
        <button class="primary" type="submit" ${preItems.length?'':'disabled'}>Complete preproduction batch</button><p id="batch-msg"></p>
      </form>
    </div>
    <div class="panel section"><h2>Completed preproduction batches (${batches.length})</h2>${table(['Batch ID','Branch','Finished item','Qty produced','Consumed BOM components','Expiry','Status','Produced'],batchRows,{wrapCols:[4]})}</div>`;
  }else if(commState.tab==='evidence'){
    const wRows=wasteList.map(w=>[branchName(w.branchId),itemName(w.itemId),`${w.qty} ${unitOf(w.itemId)}`,w.category,w.reason,w.status,w.status==='submitted'?`<button class="primary" data-waste-approve="${esc(w.id)}">Approve & Post</button> <button class="danger" data-waste-reject="${esc(w.id)}">Reject</button>`:(w.decisionReason||w.decidedBy||'—')]);
    const pRows=prList.map(r=>[branchName(r.branchId),itemName(r.itemId),supplierName(r.supplierId),r.kind,`${r.qty} ${unitOf(r.itemId)}`,peso(r.estimatedCostCentavos),r.status,r.status==='pending'?`<button class="primary" data-pr-approve="${esc(r.id)}">Approve</button> <button class="danger" data-pr-reject="${esc(r.id)}">Reject</button>`:(r.status==='receipt-submitted'?`<button class="primary" data-pr-verify="${esc(r.id)}">Verify & Post (${esc(r.receiptRef)})</button>`:(r.expenseLinkRef||r.decisionReason||'—'))]);
    body=`<div class="panel"><h2>Submitted waste reports</h2><p class="muted">Approving posts an immutable waste deduction in the branch stock ledger.</p>${table(['Branch','Item','Qty','Category','Reason','Status','Action'],wRows,{rawCols:[6],wrapCols:[4]})}<p id="ev-waste-msg"></p></div>
    <div class="panel section"><h2>Local purchase requests & receipts</h2>${table(['Branch','Item','Supplier','Kind','Qty','Est. cost','Status','Action'],pRows,{rawCols:[7]})}<p id="ev-pr-msg"></p></div>`;
  }else if(commState.tab==='compliance'){
    const sigRows=compDash.signals.map(s=>[s.branchName,s.itemName,s.signalType,String(s.expectedQty),String(s.observedQty),String(s.varianceQty),`<button class="primary" data-open-sig-branch="${esc(s.branchId)}" data-open-sig-item="${esc(s.itemId)}" data-open-sig-type="${esc(s.signalType)}" data-open-sig-exp="${s.expectedQty}" data-open-sig-obs="${s.observedQty}">Open case</button>`]);
    const cRows=cases.map(c=>[c.caseNumber,branchName(c.branchId),itemName(c.itemId),String(c.expectedQty),String(c.observedQty),String(c.gapQty),c.status,(c.notes||[]).map(n=>`${n.kind}: ${n.text}`).join(' | ')||'—',c.status==='open'?`<button data-case-note="${esc(c.id)}">Add finding</button> <button class="primary" data-case-resolve="${esc(c.id)}">Resolve</button>`:`${c.outcome}: ${c.resolution}`]);
    const ddRows=deliveryDisputes.map(d=>[d.disputeNumber,branchName(d.branchId),d.dispatchNumber,d.items.map(i=>`${i.itemName}: ${i.varianceQty} ${i.unit}`).join(', '),d.status,d.status==='open'?`<button class="primary" data-dd-resolve="${esc(d.id)}">Resolve dispute</button>`:`${d.resolutionType}: ${d.resolution}`]);
    body=`<div class="note">Unexplained stock gaps or negative balances are investigative signals, not proof of unauthorized purchases. Require recount, match POS and delivery records, and review branch explanations before resolving.</div>
    <div class="panel"><h2>Active variance & short-stock signals (${compDash.signals.length})</h2>${table(['Branch','Item','Signal','Expected','Observed','Gap','Action'],sigRows,{rawCols:[6]})}<p id="sig-msg"></p></div>
    <div class="panel section"><h2>Delivery disputes (${deliveryDisputes.filter(d=>d.status==='open').length} open)</h2>${table(['Dispute #','Branch','Dispatch #','Variance items','Status','Action'],ddRows,{rawCols:[5],wrapCols:[3]})}<p id="dd-msg"></p></div>
    <div class="panel section"><h2>Investigation cases</h2>${table(['Case #','Branch','Item','Expected','Observed','Gap','Status','Notes','Action'],cRows,{rawCols:[8],wrapCols:[7]})}<p id="case-msg"></p></div>
    <div class="panel section"><h2>Open manual compliance case</h2><form id="case-form"><div class="split"><label>Branch<select name="branch">${bs.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><label>Stock item<select name="item">${stockItems.map(i=>`<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('')}</select></label></div><div class="split"><label>Signal type<select name="signalType"><option value="count-variance">Count variance</option><option value="negative-stock">Negative stock</option><option value="unexplained-excess">Unexplained excess</option></select></label><label>Expected qty<input name="expectedQty" type="number" step="1" required></label></div><label>Observed / counted qty<input name="observedQty" type="number" step="1" required></label><label>Summary<textarea name="summary" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Open investigation case</button><p id="case-form-msg"></p></form></div>`;
  }

  shell(`${tabBar}${body}`);
  document.querySelectorAll('[data-ctab]').forEach(b=>b.onclick=()=>{commState.tab=b.dataset.ctab;navigate('commissary');});
  document.querySelector('#comm-branch')?.addEventListener('change',e=>{commState.branchId=e.target.value;navigate('commissary');});
  document.querySelector('#so-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#so-result');
    try{const res=await api('supply-orders',{branchId:f.get('branch'),etaLabel:f.get('etaLabel'),billingMode:f.get('billingMode'),lines:[{itemId:f.get('item'),qty:Number(f.get('qty'))}],reason:f.get('reason')});p.className='success';p.textContent=`Released ${res.orderNumber} (${peso(res.totalCentavos)}).`;await navigate('commissary');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#pol-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#pol-result');
    try{await api(`commissary/sourcing-policies/${encodeURIComponent(f.get('item'))}`,{policy:f.get('policy'),approvedSupplierIds:f.getAll('suppliers'),packQty:Number(f.get('packQty')),supplyPriceCentavos:Math.round(Number(f.get('pricePesos'))*100),maxLocalSpendCentavos:Math.round(Number(f.get('capPesos'))*100),reason:f.get('reason')});await navigate('commissary');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#sup-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#sup-result');
    try{await api('commissary/suppliers',{id:f.get('id'),name:f.get('name'),type:f.get('type'),branchIds:bs.map(b=>b.id),reason:f.get('reason')});await navigate('commissary');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-waste-approve]').forEach(b=>b.onclick=async()=>{
    try{await api(`waste/${encodeURIComponent(b.dataset.wasteApprove)}/approve`,{});await navigate('commissary');}
    catch(err){document.querySelector('#ev-waste-msg').className='error';document.querySelector('#ev-waste-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-waste-reject]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Rejection reason (5+ characters)');if(!reason)return;
    try{await api(`waste/${encodeURIComponent(b.dataset.wasteReject)}/reject`,{reason});await navigate('commissary');}
    catch(err){document.querySelector('#ev-waste-msg').className='error';document.querySelector('#ev-waste-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-pr-approve]').forEach(b=>b.onclick=async()=>{
    try{await api(`purchase-requests/${encodeURIComponent(b.dataset.prApprove)}/approve`,{});await navigate('commissary');}
    catch(err){document.querySelector('#ev-pr-msg').className='error';document.querySelector('#ev-pr-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-pr-reject]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Rejection reason (5+ characters)');if(!reason)return;
    try{await api(`purchase-requests/${encodeURIComponent(b.dataset.prReject)}/reject`,{reason});await navigate('commissary');}
    catch(err){document.querySelector('#ev-pr-msg').className='error';document.querySelector('#ev-pr-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-pr-verify]').forEach(b=>b.onclick=async()=>{
    try{await api(`purchase-requests/${encodeURIComponent(b.dataset.prVerify)}/verify-receipt`,{});await navigate('commissary');}
    catch(err){document.querySelector('#ev-pr-msg').className='error';document.querySelector('#ev-pr-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-open-sig-branch]').forEach(b=>b.onclick=async()=>{
    const summary=prompt('Case summary (5+ characters)','Flagged variance for recount and record review');if(!summary)return;
    try{await api('compliance/cases',{branchId:b.dataset.openSigBranch,itemId:b.dataset.openSigItem,signalType:b.dataset.openSigType,expectedQty:Number(b.dataset.openSigExp),observedQty:Number(b.dataset.openSigObs),summary});await navigate('commissary');}
    catch(err){document.querySelector('#sig-msg').className='error';document.querySelector('#sig-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-case-note]').forEach(b=>b.onclick=async()=>{
    const text=prompt('Investigation finding or recount request (5+ characters)');if(!text)return;
    try{await api(`compliance/cases/${encodeURIComponent(b.dataset.caseNote)}/note`,{kind:'central-finding',text});await navigate('commissary');}
    catch(err){document.querySelector('#case-msg').className='error';document.querySelector('#case-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-case-resolve]').forEach(b=>b.onclick=async()=>{
    const outcome=prompt('Outcome (count-error, late-posting, recipe-drift, waste-unrecorded, approved-exception, corrective-action)','count-error');if(!outcome)return;
    const resolution=prompt('Resolution details (5+ characters)');if(!resolution)return;
    try{await api(`compliance/cases/${encodeURIComponent(b.dataset.caseResolve)}/resolve`,{outcome,resolution});await navigate('commissary');}
    catch(err){document.querySelector('#case-msg').className='error';document.querySelector('#case-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-dd-resolve]').forEach(b=>b.onclick=async()=>{
    const resolutionType=prompt('Resolution type (return-to-central, in-transit-damage-writeoff, redelivery-scheduled, credit-issued)','return-to-central');if(!resolutionType)return;
    const resolution=prompt('Resolution notes (5+ characters)');if(!resolution)return;
    try{await api(`delivery-disputes/${encodeURIComponent(b.dataset.ddResolve)}/resolve`,{resolutionType,resolution});await navigate('commissary');}
    catch(err){document.querySelector('#dd-msg').className='error';document.querySelector('#dd-msg').textContent=err.message;}
  });
  document.querySelector('#case-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#case-form-msg');
    try{await api('compliance/cases',{branchId:f.get('branch'),itemId:f.get('item'),signalType:f.get('signalType'),expectedQty:Number(f.get('expectedQty')),observedQty:Number(f.get('observedQty')),summary:f.get('summary')});await navigate('commissary');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  bindDeptExpenseForm('#dept-exp-form','#dept-exp-msg','commissary','commissary');
  document.querySelector('#batch-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#batch-msg');
    try{const res=await api('commissary/batches',{batchId:f.get('batchId'),branchId:f.get('branchId'),finishedItemId:f.get('finishedItemId'),qtyProduced:Number(f.get('qtyProduced')),expiryDate:f.get('expiryDate')||'',reason:f.get('reason')});p.className='success';p.textContent=`Recorded batch ${res.batchId} (+${res.qtyProduced} units).`;await navigate('commissary');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
}

function deptExpensePanel(entityId,label,list,formId,msgId){
  const rows=list.map(x=>[x.expenseNumber,x.date,x.description,peso(x.amountCentavos),x.paymentSource,x.hasReceipt?`Receipt: ${x.receiptRef}`:`No receipt: ${x.missingReceiptReason}`,x.status]);
  return `<div class="split section">
    <div class="panel"><h2>Submit ${esc(label)} expense draft</h2><p class="muted">Routes to Main Financials for approval and GL posting.</p>
      <form id="${esc(formId)}">
        <div class="split"><label>Date<input name="date" type="date" value="${esc(today())}" required></label><label>Amount (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label></div>
        <div class="split"><label>Payment source<select name="paymentSource"><option value="petty-cash">Petty cash</option><option value="cash">Cash / bank</option><option value="ap">Accounts payable (AP)</option></select></label><label>Account<select name="categoryAccountCode"><option value="6100">6100 · Operating expenses</option><option value="5100">5100 · Direct costs</option></select></label></div>
        <label class="checkline"><input type="checkbox" name="hasReceipt" checked> Official receipt attached</label>
        <div data-rec-ref><label>Receipt / OR number<input name="receiptRef" minlength="2" maxlength="120" placeholder="OR-10245"></label></div>
        <div data-rec-miss class="hidden"><label>Missing receipt reason (10+ chars)<input name="missingReceiptReason" minlength="10" maxlength="300" placeholder="Emergency road toll without printed receipt"></label></div>
        <label>Description<textarea name="description" required minlength="5" maxlength="200" placeholder="Expense details"></textarea></label>
        <button class="primary" type="submit">Submit expense to Finance</button><p id="${esc(msgId)}"></p>
      </form>
    </div>
    <div class="panel"><h2>Submitted ${esc(label)} expenses (${list.length})</h2>${table(['Exp #','Date','Description','Amount','Source','Receipt / Tax review','Status'],rows,{wrapCols:[2,5]})}</div>
  </div>`;
}

function bindDeptExpenseForm(formSel,msgSel,entityId,returnView){
  const form=document.querySelector(formSel);
  if(!form)return;
  const chk=form.querySelector('input[name="hasReceipt"]');
  const refWrap=form.querySelector('[data-rec-ref]');
  const missWrap=form.querySelector('[data-rec-miss]');
  const sync=()=>{
    if(chk.checked){refWrap?.classList.remove('hidden');missWrap?.classList.add('hidden');}
    else{refWrap?.classList.add('hidden');missWrap?.classList.remove('hidden');}
  };
  chk?.addEventListener('change',sync);sync();
  form.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector(msgSel);
    const hasReceipt=chk.checked;
    const date=String(f.get('date')||today());
    try{
      await api('finance/expenses',{
        entityId,period:date.slice(0,7),date,
        amountCentavos:Math.round(Number(f.get('pesos'))*100),
        categoryAccountCode:f.get('categoryAccountCode'),
        paymentSource:f.get('paymentSource'),
        hasReceipt,
        ...(hasReceipt?{receiptRef:f.get('receiptRef')}:{missingReceiptReason:f.get('missingReceiptReason')}),
        description:f.get('description')
      });
      await navigate(returnView);
    }catch(err){p.className='error';p.textContent=err.message;}
  });
}

function renderJournalPanel(entries){
  let debitTotal=0,creditTotal=0;
  const rows=[];
  for(const e of entries){
    for(const l of e.lines){
      debitTotal+=l.debitCentavos;creditTotal+=l.creditCentavos;
      rows.push([e.id,e.kind,e.sourceId,l.account,peso(l.debitCentavos),peso(l.creditCentavos),e.taxStatus||'not configured',manilaTime(e.createdAt)]);
    }
  }
  const balanced=debitTotal===creditTotal;
  return `<div class="row mb-10">${badge('Tax: not configured','warn')}${badge(balanced?`Balanced (${peso(debitTotal)})`:'Imbalance detected',balanced?'ok':'bad')}</div>`+table(['Entry ID','Kind','Source','Account','Debit','Credit','Tax','Time'],rows);
}

async function logisticsView(){
  const [bs,orders,dispatches,vehicles,rates,disputes,bills,logExpenses]=await Promise.all([
    api('branches'),
    api('supply-orders'),
    api('dispatches'),
    api('logistics/vehicles'),
    api('logistics/route-rates'),
    api('delivery-disputes'),
    api('logistics/billing'),
    api('finance/expenses?entityId=logistics').catch(()=>[])
  ]);
  const branchName=id=>bs.find(b=>b.id===id)?.name||id;
  const releasedOrders=orders.filter(o=>o.status==='released');
  const availableVehicles=vehicles.filter(v=>v.status==='available');
  const activeDispatches=dispatches.filter(d=>!['confirmed','confirmed-with-exception'].includes(d.status));
  const openDisputes=disputes.filter(d=>d.status==='open').length;

  const tabBar=`<div class="tabs">
    <button class="${logState.tab==='dispatch'?'active':''}" data-ltab="dispatch">Overview & Dispatch Board (${releasedOrders.length})</button>
    <button class="${logState.tab==='deliveries'?'active':''}" data-ltab="deliveries">Active Deliveries & POD (${activeDispatches.length})</button>
    <button class="${logState.tab==='fleet'?'active':''}" data-ltab="fleet">Fleet & Route Rates</button>
    <button class="${logState.tab==='gps'?'active':''}" data-ltab="gps">GPS Tracking</button>
    <button class="${logState.tab==='billing'?'active':''}" data-ltab="billing">Disputes & Billing (${bills.length})</button>
  </div>`;

  let body='';
  if(logState.tab==='dispatch'){
    const soRows=releasedOrders.map(o=>[o.orderNumber,branchName(o.branchId),o.lines.map(l=>`${l.qty} ${l.unit} ${l.itemName}`).join(', '),peso(o.totalCentavos),o.billingMode,o.etaLabel,manilaTime(o.releasedAt)]);
    const assignForm=releasedOrders.length&&availableVehicles.length
      ?`<form id="dsp-form"><div class="split"><label>Supply order<select name="supplyOrderId">${releasedOrders.map(o=>`<option value="${esc(o.id)}">${esc(o.orderNumber)} · ${esc(branchName(o.branchId))} (${esc(o.etaLabel)})</option>`).join('')}</select></label><label>Vehicle<select name="vehicleId">${availableVehicles.map(v=>`<option value="${esc(v.id)}">${esc(v.code)} · ${esc(v.type)} (${v.capacityKg} kg)</option>`).join('')}</select></label></div><div class="split"><label>Driver name<input name="driverName" required minlength="2" maxlength="60" value="${esc(availableVehicles[0].defaultDriver)}"></label><label>Helper name (optional)<input name="helperName" maxlength="60" placeholder="Helper 01"></label></div><label>ETA window<input name="etaWindow" required minlength="2" maxlength="40" value="Today 2:00 PM"></label><label>Dispatch notes / reason<textarea name="reason" required minlength="5" maxlength="500">Scheduled outbound delivery</textarea></label><button class="primary" type="submit">Assign vehicle & dispatch</button><p id="dsp-msg"></p></form>`
      :`<p class="muted">${releasedOrders.length?'No available trucks right now.':'No unassigned released supply orders waiting for dispatch.'}</p>`;
    const branchDelivCounts=bs.map(b=>[b.name,dispatches.filter(d=>d.branchId===b.id).length]);
    body=`<div class="grid">${metric('Fleet vehicles',`${availableVehicles.length} / ${vehicles.length}`,'Available vs total fleet')}${metric('Completed deliveries',dispatches.length-activeDispatches.length,'Branch receipt confirmed')}${metric('Active dispatches',activeDispatches.length,`Awaiting dispatch: ${releasedOrders.length}`)}${metric('Matched billing docs',bills.length,`Open disputes: ${openDisputes}`)}</div>
    <div class="split mb-14">
      <div class="panel"><h2>Assign vehicle & create dispatch</h2>${assignForm}</div>
      <div class="panel"><h2>Deliveries by branch</h2><p class="muted">Cumulative replenishment trips (${dispatches.length} total).</p><div class="kv-list">${branchDelivCounts.map(([nm,cnt])=>`<div class="kv-row"><span>${esc(nm)}</span><b>${cnt} trips</b></div>`).join('')}</div></div>
    </div>
    <div class="panel section"><h2>Incoming released supply orders</h2>${table(['Order #','Destination','Manifest','Goods ₱','Billing','Requested ETA','Released'],soRows,{wrapCols:[2]})}</div>`;
  }else if(logState.tab==='deliveries'){
    const rows=dispatches.map(d=>{
      let act='—';
      if(d.status==='assigned')act=`<button class="primary" data-dstep="${esc(d.id)}" data-next="loaded">Mark loaded</button>`;
      else if(d.status==='loaded')act=`<button class="primary" data-dstep="${esc(d.id)}" data-next="in-transit">Start transit</button> <button data-dgps="${esc(d.id)}">Record GPS</button>`;
      else if(d.status==='in-transit')act=`<button class="primary" data-dstep="${esc(d.id)}" data-next="arrived">Mark arrived</button> <button data-dgps="${esc(d.id)}">Record GPS</button>`;
      else if(d.status==='arrived')act=`<button class="primary" data-dpod="${esc(d.id)}">Submit POD</button> <button data-dgps="${esc(d.id)}">Record GPS</button>`;
      else if(d.status==='pod-submitted')act='Awaiting branch confirmation';
      else act=d.confirmedAt?`Confirmed ${manilaTime(d.confirmedAt)}`:d.status;
      return [d.dispatchNumber,branchName(d.branchId),`${d.vehicleCode} · ${d.driverName}`,d.etaWindow,d.manifest.map(l=>`${l.qty} ${l.unit} ${l.itemName}`).join(', '),d.latestGps?`${d.latestGps.checkpointLabel} (${d.latestGps.speedKmh} km/h)`:'None',d.status,act];
    });
    body=`<div class="panel"><h2>Dispatches & POD</h2><p class="muted">Logistics advances transit status, records GPS checkpoints, and submits POD evidence. Stock posts only when the branch confirms receipt.</p>${table(['Dispatch #','Destination','Truck / Driver','ETA','Manifest','Latest GPS','Status','Action'],rows,{rawCols:[7],wrapCols:[4]})}<p id="deliv-msg"></p></div>`;
  }else if(logState.tab==='fleet'){
    const vRows=vehicles.map(v=>[v.code,v.type,`${v.capacityKg} kg`,v.defaultDriver,v.status,v.status==='on-delivery'?(v.currentDispatchId?.slice(0,8)||'On delivery'):`<button data-vtoggle="${esc(v.id)}" data-next="${v.status==='available'?'maintenance':'available'}">${v.status==='available'?'Set maintenance':'Set available'}</button>`]);
    const rRows=rates.map(r=>[branchName(r.branchId),peso(r.estCostCentavos),peso(r.serviceRateCentavos),peso(r.serviceRateCentavos-r.estCostCentavos),r.serviceRateCentavos>0?((r.serviceRateCentavos-r.estCostCentavos)*100/r.serviceRateCentavos).toFixed(1)+'%':'0%',r.status]);
    body=`<div class="panel"><h2>Vehicle register</h2>${table(['Code','Type','Capacity','Driver','Status','Action'],vRows,{rawCols:[5]})}</div>
    <div class="split section">
      <div class="panel"><h2>Add vehicle</h2><form id="veh-form"><div class="split"><label>Vehicle ID<input name="id" required pattern="[a-z0-9][a-z0-9\\-]{1,39}" placeholder="trk-06"></label><label>Code<input name="code" required minlength="2" maxlength="20" placeholder="TRK-06"></label></div><div class="split"><label>Type<input name="type" required minlength="2" maxlength="40" placeholder="Chilled van"></label><label>Capacity (kg)<input name="capacityKg" type="number" min="100" max="20000" step="1" value="500" required></label></div><label>Default driver<input name="defaultDriver" required minlength="2" maxlength="60" placeholder="Driver 06"></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Add vehicle</button><p id="veh-msg"></p></form></div>
      <div class="panel"><h2>Update route rate</h2><form id="rate-form"><label>Branch<select name="branchId">${bs.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></label><div class="split"><label>Est. trip cost (₱)<input name="estPesos" type="number" min="0" step="0.01" value="450" required></label><label>Service rate (₱)<input name="ratePesos" type="number" min="0" step="0.01" value="600" required></label></div><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Save route rate</button><p id="rate-msg"></p></form></div>
    </div>
    <div class="panel section"><h2>Route rate card</h2>${table(['Destination','Est. cost','Service rate','Margin ₱','Margin %','Status'],rRows)}</div>`;
  }else if(logState.tab==='gps'){
    if(!logState.dispatchId||!dispatches.some(d=>d.id===logState.dispatchId))logState.dispatchId=dispatches[0]?.id||'';
    const samples=logState.dispatchId?await api(`dispatches/${encodeURIComponent(logState.dispatchId)}/gps`):[];
    body=`<div class="panel"><h2>GPS checkpoint history</h2><label class="field-branch">Select dispatch<select id="gps-dispatch">${dispatches.map(d=>`<option value="${esc(d.id)}" ${d.id===logState.dispatchId?'selected':''}>${esc(d.dispatchNumber)} · ${esc(branchName(d.branchId))} (${esc(d.status)})</option>`).join('')||'<option value="">No dispatches</option>'}</select></label>
    ${table(['Checkpoint','Lat','Lng','Speed','Recorded','By'],samples.map(s=>[s.checkpointLabel,String(s.lat),String(s.lng),`${s.speedKmh} km/h`,manilaTime(s.recordedAt),s.recordedBy]))}</div>`;
  }else if(logState.tab==='billing'){
    body=`<div class="panel"><h2>Delivery disputes (${openDisputes} open)</h2><p class="muted">Opened automatically on branch partial receipt. Central Commissary resolves disputes.</p>${table(['Dispute #','Branch','Dispatch #','Variance items','Status','Resolution'],disputes.map(d=>[d.disputeNumber,branchName(d.branchId),d.dispatchNumber,d.items.map(i=>`${i.itemName}: ${i.varianceQty} ${i.unit}`).join(', '),d.status,d.resolution?`${d.resolutionType}: ${d.resolution}`:'Open']),{wrapCols:[3,5]})}</div>
    <div class="panel section"><h2>Matched delivery billing documents</h2>${table(['Doc #','Type','Branch','Dispatch #','Goods ₱','Delivery Fee ₱','Grand Total ₱','Status'],bills.map(b=>[b.docNumber,b.docType,branchName(b.branchId),b.dispatchNumber,peso(b.goodsTotalCentavos),peso(b.deliveryFeeCentavos),peso(b.grandTotalCentavos),b.status]))}</div>
    ${deptExpensePanel('logistics','Logistics',logExpenses,'log-exp-form','log-exp-msg')}`;
  }

  shell(`${tabBar}${body}`);
  document.querySelectorAll('[data-ltab]').forEach(b=>b.onclick=()=>{logState.tab=b.dataset.ltab;navigate('logistics');});
  document.querySelector('#gps-dispatch')?.addEventListener('change',e=>{logState.dispatchId=e.target.value;navigate('logistics');});
  document.querySelector('#dsp-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#dsp-msg');
    try{await api('dispatches',{supplyOrderId:f.get('supplyOrderId'),vehicleId:f.get('vehicleId'),driverName:f.get('driverName'),helperName:f.get('helperName'),etaWindow:f.get('etaWindow'),reason:f.get('reason')});await navigate('logistics');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-dstep]').forEach(b=>b.onclick=async()=>{
    try{await api(`dispatches/${encodeURIComponent(b.dataset.dstep)}/status`,{status:b.dataset.next});await navigate('logistics');}
    catch(err){document.querySelector('#deliv-msg').className='error';document.querySelector('#deliv-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-dgps]').forEach(b=>b.onclick=async()=>{
    const label=prompt('Checkpoint label (2+ characters)','National Highway · Ozamiz Approach');if(!label)return;
    const speed=Number(prompt('Speed (km/h)','42'));if(!Number.isFinite(speed))return;
    try{await api(`dispatches/${encodeURIComponent(b.dataset.dgps)}/gps`,{lat:8.1489,lng:123.8408,speedKmh:Math.round(speed),checkpointLabel:label});await navigate('logistics');}
    catch(err){document.querySelector('#deliv-msg').className='error';document.querySelector('#deliv-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-dpod]').forEach(b=>b.onclick=async()=>{
    const d=dispatches.find(x=>x.id===b.dataset.dpod);if(!d)return;
    const receiverName=prompt('Branch receiver name','Branch Manager');if(!receiverName)return;
    const evidenceNote=prompt('POD evidence note (5+ characters)','Signed manifest and photo captured');if(!evidenceNote)return;
    try{await api(`dispatches/${encodeURIComponent(d.id)}/pod`,{receiverName,evidenceNote,lines:d.manifest.map(l=>({itemId:l.itemId,deliveredQty:l.qty}))});await navigate('logistics');}
    catch(err){document.querySelector('#deliv-msg').className='error';document.querySelector('#deliv-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-vtoggle]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Reason for vehicle status change (5+ characters)');if(!reason)return;
    try{await api(`logistics/vehicles/${encodeURIComponent(b.dataset.vtoggle)}/status`,{status:b.dataset.next,reason});await navigate('logistics');}
    catch(err){alert(err.message);}
  });
  document.querySelector('#veh-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#veh-msg');
    try{await api('logistics/vehicles',{id:f.get('id'),code:f.get('code'),type:f.get('type'),capacityKg:Number(f.get('capacityKg')),defaultDriver:f.get('defaultDriver'),reason:f.get('reason')});await navigate('logistics');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#rate-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#rate-msg');
    try{await api(`logistics/route-rates/${encodeURIComponent(f.get('branchId'))}`,{estCostCentavos:Math.round(Number(f.get('estPesos'))*100),serviceRateCentavos:Math.round(Number(f.get('ratePesos'))*100),reason:f.get('reason')});await navigate('logistics');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  bindDeptExpenseForm('#log-exp-form','#log-exp-msg','logistics','logistics');
}

async function financeView(){
  if(!finState.period)finState.period=today().slice(0,7);
  if(!finState.date)finState.date=today();
  const [bs,cfg]=await Promise.all([api('branches'),api('finance/config')]);
  if(!finState.entityId||!cfg.entities.some(e=>e.id===finState.entityId))finState.entityId='logistics';
  if(!finState.branchId||!bs.some(b=>b.id===finState.branchId))finState.branchId=bs[0]?.id||'';
  const entityId=finState.entityId,period=finState.period,branchId=finState.branchId,date=finState.date;
  const entName=id=>cfg.entities.find(e=>e.id===id)?.name||id;
  const isSuper=me.user.roles.includes('superadmin');

  const [consol,statements,tb,expenses,incomeList,advances,apar,journals,bills,report,posJournal,closings,loySetResp,cutover,budgetsData,bankRecData,forecastData,assetsList,recurringList]=await Promise.all([
    api(`finance/consolidation?period=${encodeURIComponent(period)}`),
    api(`finance/statements?entityId=${encodeURIComponent(entityId)}&period=${encodeURIComponent(period)}`),
    api(`finance/trial-balance?entityId=${encodeURIComponent(entityId)}&period=${encodeURIComponent(period)}`),
    api(`finance/expenses?period=${encodeURIComponent(period)}`),
    api(`finance/income?period=${encodeURIComponent(period)}`),
    api(`finance/advances?entityId=${encodeURIComponent(entityId)}`),
    api(`finance/ap-ar?entityId=${encodeURIComponent(entityId)}`),
    api(`finance/journals?entityId=${encodeURIComponent(entityId)}&period=${encodeURIComponent(period)}`),
    api('logistics/billing'),
    api(`reports/daily?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`),
    api(`journal?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`),
    api(`closings?branchId=${encodeURIComponent(branchId)}`),
    api('loyalty/settlements').catch(()=>({settlements:[]})),
    api('compliance/cutover-config').catch(()=>({taxProfiles:[],statutoryTables:[]})),
    api(`finance/budgets?entityId=${encodeURIComponent(entityId)}&period=${encodeURIComponent(period)}`).catch(()=>({rows:[],totalBudgetCentavos:0,totalActualCentavos:0,totalVarianceCentavos:0})),
    api(`finance/bank-reconciliation?entityId=${encodeURIComponent(entityId)}&period=${encodeURIComponent(period)}`).catch(()=>({statementLines:[],bookEntries:[],matchedCount:0,unmatchedStatementCentavos:0,unmatchedBookCentavos:0,reconciledDiffCentavos:0})),
    api(`finance/forecast?entityId=${encodeURIComponent(entityId)}`).catch(()=>({currentCashCentavos:0,horizons:[]})),
    api(`finance/assets?entityId=${encodeURIComponent(entityId)}`).catch(()=>[]),
    api(`finance/recurring?entityId=${encodeURIComponent(entityId)}`).catch(()=>[])
  ]);
  const loySettlements=loySetResp?.settlements||[];

  const tabBar=`<div class="tabs">
    <button class="${finState.tab==='overview'?'active':''}" data-ftab="overview">Overview & Consolidation</button>
    <button class="${finState.tab==='entries'?'active':''}" data-ftab="entries">Income & Expenses (${expenses.length + incomeList.length})</button>
    <button class="${finState.tab==='petty'?'active':''}" data-ftab="petty">Petty Cash & Advances (${advances.length})</button>
    <button class="${finState.tab==='apar'?'active':''}" data-ftab="apar">AP / AR & Billing (${apar.length})</button>
    <button class="${finState.tab==='gl'?'active':''}" data-ftab="gl">GL, Trial Balance & Close (${journals.length})</button>
    <button class="${finState.tab==='budgets'?'active':''}" data-ftab="budgets">Budgets, Bank Rec & Forecast</button>
    <button class="${finState.tab==='assets'?'active':''}" data-ftab="assets">Assets & Recurring (${(assetsList||[]).length + (recurringList||[]).length})</button>
    <button class="${finState.tab==='compliance'?'active':''}" data-ftab="compliance">Cutover & Compliance</button>
  </div>`;

  const scopeControls=`<div class="panel mb-14"><div class="split">
    <label>Active legal entity ledger<select id="fin-entity">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id===entityId?'selected':''}>${esc(e.name)} (${e.controlled?'Controlled':'Excluded'})</option>`).join('')}</select></label>
    <label>Accounting period (YYYY-MM)<input id="fin-period" type="month" value="${esc(period)}"></label>
  </div>
  <div class="row my-6">${badge(`Entity: ${statements.entity.name}`,statements.entity.controlled?'purple':'warn')}${badge(`Period ${period}: ${statements.periodStatus}`,statements.periodStatus==='closed'?'bad':'ok')}${badge(`Mode: ${statements.policy?.mode||'central'}`)}${badge('Tax: not configured','warn')}</div></div>`;

  let body='';
  if(finState.tab==='overview'){
    const cRows=consol.controlledEntities.map(e=>[e.name,bpsLabel(e.ownershipBps),peso(e.revenueCentavos),peso(e.directCostsCentavos+e.operatingExpensesCentavos),peso(e.netIncomeCentavos),e.trialBalanceBalanced?'Balanced':'Check']);
    cRows.push(['Standalone sum (controlled only)','—',peso(consol.standaloneSum.revenueCentavos),peso(consol.standaloneSum.directCostsCentavos+consol.standaloneSum.operatingExpensesCentavos),peso(consol.standaloneSum.netIncomeCentavos),'Sum']);
    cRows.push(['Less: reciprocal intercompany eliminations','—',`-${peso(consol.eliminations.eliminatedCentavos)}`,`-${peso(consol.eliminations.eliminatedCentavos)}`,peso(0),consol.eliminations.unmatchedIntercompanyCentavos>0?`Unmatched ${peso(consol.eliminations.unmatchedIntercompanyCentavos)}`:'Matched']);
    cRows.push(['Consolidated RDV Group (before tax)','100% controlled',peso(consol.consolidated.revenueCentavos),peso(consol.consolidated.directCostsCentavos+consol.consolidated.operatingExpensesCentavos),peso(consol.consolidated.netIncomeCentavos),'Consolidated']);

    const polRows=cfg.entities.map(e=>{
      const p=cfg.financePolicies.find(x=>x.entityId===e.id);
      return [e.name,e.controlled?'Controlled (100%)':'Excluded / Unconfirmed',p?.mode||'central',p?.taxStatus||'not-configured',p?.updatedBy||'seed'];
    });
    const modeForm=isSuper?`<div class="panel section"><h2>Set entity finance administration mode</h2><form id="fin-mode-form"><div class="split"><label>Entity<select name="entityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id===entityId?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><label>Finance mode<select name="mode"><option value="central">central</option><option value="franchise-managed">franchise-managed</option><option value="external">external</option></select></label></div><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Update finance mode</button><p id="fin-mode-msg"></p></form></div>`:'';

    body=`<div class="grid">
      ${metric('Consolidated revenue',peso(consol.consolidated.revenueCentavos),`Group (${period})`)}
      ${metric('Consolidated expenses',peso(consol.consolidated.directCostsCentavos+consol.consolidated.operatingExpensesCentavos),'Direct + operating')}
      ${metric('Consolidated net profit',peso(consol.consolidated.netIncomeCentavos),'Before tax (tax not configured)')}
      ${metric('Intercompany eliminated',peso(consol.eliminations.eliminatedCentavos),consol.eliminations.unmatchedIntercompanyCentavos?`Unmatched: ${peso(consol.eliminations.unmatchedIntercompanyCentavos)}`:'Reciprocal matched')}
    </div>
    <div class="panel section"><h2>Controlled-entity consolidation (${esc(period)})</h2><p class="muted">Includes Holdings and 100%-owned controlled subsidiaries (Logistics, Real Estate) with reciprocal intercompany eliminations.</p>${table(['Entity / Line','Control / Ownership','Revenue','Expenses','Net income','Status'],cRows,{wrapCols:[0]})}</div>
    <div class="panel section"><h2>Excluded unconfirmed & franchise entities</h2><p class="muted">Never automatically consolidated with Holdings books.</p>${table(['Entity','Ownership','Reason excluded'],consol.excludedEntities.map(e=>[e.name,bpsLabel(e.ownershipBps),e.reason]),{wrapCols:[0,2]})}</div>
    <div class="panel section"><h2>Entity finance administration modes</h2>${table(['Entity','Consolidation scope','Finance mode','Tax status','Updated by'],polRows)}</div>${modeForm}`;
  }else if(finState.tab==='entries'){
    const expRows=expenses.map(x=>{
      let act='—';
      if(x.status==='submitted'){
        const canApprove=x.submittedBy!==me.user.id;
        act=(canApprove?`<button class="primary" data-exp-approve="${esc(x.id)}">Approve</button> `:`<span class="badge warn">Maker-checker</span> `)+`<button class="danger" data-exp-reject="${esc(x.id)}">Reject</button>`;
      }else if(x.status==='approved'){
        act=`<button class="primary" data-exp-post="${esc(x.id)}">Post to GL</button>`;
      }else if(x.status==='posted'){
        act=`Posted (${x.journalId.slice(0,12)})`;
      }else{
        act=x.rejectionReason||'Rejected';
      }
      return [x.expenseNumber,entName(x.entityId),x.date,x.description+(x.intercompany?` (IC -> ${x.counterpartyEntityId})`:''),peso(x.amountCentavos),x.paymentSource,x.hasReceipt?`Receipt: ${x.receiptRef}`:`No receipt · Tax review (${x.missingReceiptReason})`,x.status,act];
    });
    const incRows=incomeList.map(i=>[i.incomeNumber,entName(i.entityId),i.date,i.description+(i.intercompany?` (IC <- ${i.counterpartyEntityId})`:''),peso(i.amountCentavos),i.settlementType,i.revenueAccountCode,i.status,i.status==='draft'?`<button class="primary" data-inc-post="${esc(i.id)}">Post to GL</button>`:`Posted (${i.journalId.slice(0,12)})`]);

    body=`<div class="split">
      <div class="panel"><h2>Submit manual expense</h2><form id="fin-exp-form">
        <div class="split"><label>Entity<select name="entityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id===entityId?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><label>Date (${esc(period)})<input name="date" type="date" value="${esc(period===today().slice(0,7)?today():period+'-01')}" required></label></div>
        <div class="split"><label>Amount (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label><label>Account<select name="categoryAccountCode"><option value="6100">6100 · Operating expenses</option><option value="5100">5100 · Direct costs</option><option value="6200">6200 · Intercompany expense</option></select></label></div>
        <div class="split"><label>Payment source<select name="paymentSource"><option value="cash">Cash / bank</option><option value="petty-cash">Petty cash</option><option value="ap">Accounts payable (AP)</option></select></label><label class="checkline"><input type="checkbox" name="intercompany"> Intercompany charge</label></div>
        <div data-exp-ic class="hidden"><label>Counterparty entity<select name="counterpartyEntityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label></div>
        <label class="checkline"><input type="checkbox" name="hasReceipt" checked> Official receipt attached</label>
        <div data-rec-ref><label>Receipt reference<input name="receiptRef" minlength="2" maxlength="120" placeholder="OR-2026-001"></label></div>
        <div data-rec-miss class="hidden"><label>Missing receipt reason (10+ chars)<input name="missingReceiptReason" minlength="10" maxlength="300" placeholder="Reason why OR/invoice is unavailable"></label></div>
        <label>Description<textarea name="description" required minlength="5" maxlength="200"></textarea></label>
        <button class="primary" type="submit">Submit expense</button><p id="fin-exp-msg"></p>
      </form></div>

      <div class="panel"><h2>Record manual income</h2><form id="fin-inc-form">
        <div class="split"><label>Entity<select name="entityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id===entityId?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><label>Date (${esc(period)})<input name="date" type="date" value="${esc(period===today().slice(0,7)?today():period+'-01')}" required></label></div>
        <div class="split"><label>Amount (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label><label>Revenue account<select name="revenueAccountCode"><option value="4100">4100 · Service / sales revenue</option><option value="4000">4000 · Royalty revenue</option><option value="4200">4200 · Intercompany revenue</option></select></label></div>
        <div class="split"><label>Settlement<select name="settlementType"><option value="cash">Cash / bank</option><option value="ar">Accounts receivable (AR)</option></select></label><label class="checkline"><input type="checkbox" name="intercompany"> Intercompany revenue</label></div>
        <div data-inc-ic class="hidden"><label>Counterparty entity<select name="counterpartyEntityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label></div>
        <label>Description<textarea name="description" required minlength="5" maxlength="200"></textarea></label>
        <button class="primary" type="submit">Save income draft</button><p id="fin-inc-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>Expense approval & GL posting queue (${esc(period)})</h2><p class="muted">Approval is separated from GL posting and requires a different reviewer from the submitter. Expenses without receipts remain flagged for tax review.</p>${table(['Exp #','Entity','Date','Description','Amount','Source','Receipt / Tax review','Status','Action'],expRows,{rawCols:[8],wrapCols:[3,6]})}<p id="exp-q-msg"></p></div>
    <div class="panel section"><h2>Manual income register (${esc(period)})</h2>${table(['Inc #','Entity','Date','Description','Amount','Settlement','Account','Status','Action'],incRows,{rawCols:[8],wrapCols:[3]})}<p id="inc-q-msg"></p></div>`;
  }else if(finState.tab==='petty'){
    const pcRows=cfg.pettyCashFunds.map(f=>[entName(f.entityId),f.custodian,peso(f.openingFloatCentavos),peso(f.balanceCentavos),manilaTime(f.updatedAt)]);
    const advRows=advances.map(a=>{
      let act='—';
      if(a.status==='requested')act=`<button class="primary" data-adv-rel="${esc(a.id)}">Release petty cash</button>`;
      else if(a.status==='released')act=`<button class="primary" data-adv-liq="${esc(a.id)}">Liquidate</button>`;
      else act=`Expenses ${peso(a.totalExpenseCentavos)} · Returned ${peso(a.cashReturnCentavos)} · Reimb ${peso(a.reimbursementDueCentavos)}`;
      return [a.advanceNumber,a.date,a.employeeName,a.purpose,peso(a.amountCentavos),a.status,act];
    });
    const liqTarget=finState.liqId?advances.find(a=>a.id===finState.liqId&&a.status==='released'):null;
    const liqPanel=liqTarget?`<div class="panel section"><h2>Liquidate ${esc(liqTarget.advanceNumber)} · ${esc(liqTarget.employeeName)} (Advance: ${peso(liqTarget.amountCentavos)})</h2>
      <p class="muted">Expense recognizes once upon liquidation only (no double counting). Unused cash returns to petty cash; overspend creates Employee Reimbursement AP.</p>
      <form id="fin-liq-form">
        <div class="split"><label>Expense line description<input name="description" required minlength="3" maxlength="200" placeholder="Transport & supplies"></label><label>Actual expense spent (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label></div>
        <label class="checkline"><input type="checkbox" name="hasReceipt" checked> Receipt attached</label>
        <div data-rec-ref><label>Receipt reference<input name="receiptRef" minlength="2" maxlength="120" placeholder="OR-5512"></label></div>
        <div data-rec-miss class="hidden"><label>Missing receipt reason (10+ chars)<input name="missingReceiptReason" minlength="10" maxlength="300"></label></div>
        <div class="row"><button class="primary" type="submit">Post liquidation</button><button type="button" id="liq-cancel">Cancel</button></div><p id="fin-liq-msg"></p>
      </form></div>`:'';

    body=`<div class="panel"><h2>Petty cash funds by entity</h2>${table(['Entity','Custodian','Opening float','Current balance','Updated'],pcRows)}</div>
    <div class="panel section"><h2>Request employee cash advance · ${esc(entName(entityId))}</h2><form id="fin-adv-form">
      <div class="split"><label>Employee name<input name="employeeName" required minlength="2" maxlength="80" placeholder="Maria Santos"></label><label>Amount (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label></div>
      <label>Purpose<textarea name="purpose" required minlength="5" maxlength="200" placeholder="Branch petty travel or urgent operating errands"></textarea></label>
      <button class="primary" type="submit">Request advance</button><p id="fin-adv-msg"></p>
    </form></div>
    ${liqPanel}
    <div class="panel section"><h2>Cash advances · ${esc(entName(entityId))}</h2>${table(['Adv #','Date','Employee','Purpose','Amount','Status','Action'],advRows,{rawCols:[6],wrapCols:[3,6]})}<p id="adv-q-msg"></p></div>`;
  }else if(finState.tab==='apar'){
    const billRows=bills.map(b=>[b.docNumber,b.docType,bs.find(x=>x.id===b.branchId)?.name||b.branchId,b.dispatchNumber,peso(b.goodsTotalCentavos),peso(b.deliveryFeeCentavos),peso(b.grandTotalCentavos),b.financePosted?`Posted (${b.financePeriod})`:`<button class="primary" data-bill-post="${esc(b.id)}">Post to AR/GL</button>`]);
    const aparRows=apar.map(r=>[r.docNumber,r.type,r.period,r.accountCode,r.counterpartyName,peso(r.amountCentavos),r.sourceType,r.status,r.status==='open'?`<button class="primary" data-apar-settle="${esc(r.id)}">Settle</button>`:`Settled (${r.settlementReason})`]);
    const loySetRows=loySettlements.map(s=>[s.period,s.memberCode,s.rewardCode,s.homeBranchId,s.redeemBranchId,s.crossBranch?'Cross-branch':'Same branch',`${s.pointsRedeemed} pts`,peso(s.settlementCentavos),s.status,s.status==='open'?`<button class="primary" data-lset-settle="${esc(s.id)}">Settle</button>`:`Settled (${s.settledBy||'finance'})`]);
    body=`<div class="panel"><h2>Matched Release 0.5 delivery billing documents</h2><p class="muted">Posts Logistics delivery fee AR/Revenue and Commissary goods AR/Revenue into their separate entity ledgers idempotently.</p>${table(['Doc #','Type','Branch','Dispatch #','Goods ₱','Delivery Fee ₱','Grand Total ₱','Finance posting'],billRows,{rawCols:[7]})}<p id="bill-post-msg"></p></div>
    <div class="panel section"><h2>AP / AR register · ${esc(entName(entityId))}</h2>${table(['Doc #','Type','Period','Account','Counterparty','Amount','Source','Status','Action'],aparRows,{rawCols:[8],wrapCols:[4,8]})}<p id="apar-msg"></p></div>
    <div class="panel section"><h2>Cross-branch RDV Rewards settlements (Zero PII)</h2><p class="muted">Finance views settlement amounts and branch codes only — no customer phone, email, demographic, or campaign data.</p>${table(['Period','Member','Reward','Home branch','Redeem branch','Scope','Points','Value ₱','Status','Action'],loySetRows,{rawCols:[9]})}<p id="lset-msg"></p></div>`;
  }else if(finState.tab==='gl'){
    const jRows=[];
    for(const j of journals){
      for(let idx=0;idx<j.lines.length;idx++){
        const l=j.lines[idx];
        const act=idx===0?(j.reversesId?'Reversal':`<button data-gl-rev="${esc(j.id)}">Reverse</button>`):'';
        jRows.push([j.id.slice(0,12),j.date,j.sourceType,j.description+(j.missingReceiptReview?' [No-receipt tax review]':''),`${l.accountCode} ${l.accountName}`,peso(l.debitCentavos),peso(l.creditCentavos),act]);
      }
    }
    const tbRows=tb.rows.filter(r=>r.debitCentavos>0||r.creditCentavos>0).map(r=>[r.code,r.name,r.type,peso(r.debitCentavos),peso(r.creditCentavos),peso(r.netCentavos)]);
    const coaOpts=cfg.accountsChart.map(a=>`<option value="${esc(a.code)}">${esc(a.code)} · ${esc(a.name)}</option>`).join('');

    body=`<div class="grid">
      ${metric('Entity revenue',peso(statements.revenueCentavos),`${entName(entityId)} (${period})`)}
      ${metric('Entity expenses',peso(statements.directCostsCentavos+statements.operatingExpensesCentavos),'Direct + operating')}
      ${metric('Entity net profit',peso(statements.netIncomeCentavos),'Before tax (tax not configured)')}
      ${metric('Trial balance',tb.balanced?`Balanced (${peso(tb.totalDebitCentavos)})`:'Imbalanced',`${tb.journalCount} posted journal(s)`)}
    </div>
    <div class="split section">
      <div class="panel"><h2>Post balanced manual journal · ${esc(entName(entityId))}</h2><form id="fin-gl-form">
        <div class="split"><label>Debit account<select name="debitCode">${coaOpts}</select></label><label>Credit account<select name="creditCode">${coaOpts}</select></label></div>
        <div class="split"><label>Amount (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label><label>Date (${esc(period)})<input name="date" type="date" value="${esc(period===today().slice(0,7)?today():period+'-01')}" required></label></div>
        <label class="checkline"><input type="checkbox" name="intercompany"> Intercompany journal</label>
        <div data-gl-ic class="hidden"><label>Counterparty entity<select name="counterpartyEntityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label></div>
        <label>Description<textarea name="description" required minlength="5" maxlength="200"></textarea></label>
        <button class="primary" type="submit">Post balanced journal</button><p id="fin-gl-msg"></p>
      </form></div>
      <div class="panel"><h2>Period lock · ${esc(entName(entityId))} (${esc(period)})</h2>
        <p class="muted">Current status: <b>${esc(statements.periodStatus)}</b>. Closing a period prevents any new journals, expenses, income, liquidations, or reversals in ${esc(period)}.</p>
        ${statements.periodStatus==='closed'?'<p class="note">This accounting period is locked.</p>':`<form id="fin-close-form"><label>Closing reason / reconciliation note<textarea name="reason" required minlength="5" maxlength="500" placeholder="Month-end accounts reconciled and approved"></textarea></label><button class="danger" type="submit">Close period ${esc(period)}</button><p id="fin-close-msg"></p></form>`}
      </div>
    </div>
    <div class="panel section"><div class="row mb-10"><h2>Trial balance · ${esc(entName(entityId))} (${esc(period)})</h2><a class="badge purple right" href="/api/finance/export/trial-balance?entityId=${encodeURIComponent(entityId)}&period=${encodeURIComponent(period)}" download="rdv-tb-${esc(entityId)}-${esc(period)}.csv">Export Trial Balance CSV</a></div>${table(['Code','Account','Type','Debit','Credit','Net'],tbRows)}</div>
    <div class="panel section"><h2>Posted general ledger entries (${journals.length})</h2>${table(['Entry','Date','Source','Description','Account','Debit','Credit','Action'],jRows,{rawCols:[7],wrapCols:[3]})}<p id="gl-rev-msg"></p></div>
    <div class="panel section"><h2>Pilot POS sales journal & branch daily closings</h2>
      <div class="split mb-14"><label>Branch<select id="fin-branch">${bs.map(b=>`<option value="${esc(b.id)}" ${b.id===branchId?'selected':''}>${esc(b.name)}</option>`).join('')}</select></label><label>Business date (Asia/Manila)<input id="fin-date" type="date" value="${esc(date)}"></label></div>
      <div class="grid">${metric('POS gross sales',peso(report.grossCentavos),`${report.orders} paid order(s)`)}${metric('POS refunds',peso(report.refundsCentavos),`${report.refundedOrders} refunded · ${report.voidedOrders} voided`)}${metric('POS net cash',peso(report.netCentavos),report.closed?'Branch day closed':'Branch day open')}</div>
      ${renderJournalPanel(posJournal)}
      <h3 class="section">Branch daily closings</h3>
      ${table(['Date','Orders','Refunded','Voided','Gross','Refunds','Net','Closed by','Reason'],closings.map(c=>[c.date,String(c.orders),String(c.refundedOrders),String(c.voidedOrders??0),peso(c.grossCentavos),peso(c.refundsCentavos),peso(c.netCentavos),c.closedBy,c.reason]))}
    </div>`;
  }else if(finState.tab==='budgets'){
    const bRows=(budgetsData.rows||[]).map(r=>[r.accountCode,r.accountName,peso(r.budgetCentavos),peso(r.actualCentavos),peso(r.varianceCentavos),pct(r.utilizationBps),r.overBudget?badge('Over Budget','bad'):badge('Within Budget','ok'),r.reason]);
    const unmatchedBooks=(bankRecData.bookEntries||[]).filter(b=>!b.matchedLineId);
    const bankRows=(bankRecData.statementLines||[]).map(l=>{
      const matchOpts=unmatchedBooks.filter(b=>b.direction===l.direction&&b.amountCentavos===l.amountCentavos);
      const act=l.status==='matched'
        ?badge(`Matched GL ${l.matchedJournalId.slice(0,12)}`,'ok')
        :(matchOpts.length?`<select data-bank-sel="${esc(l.id)}">${matchOpts.map(b=>`<option value="${esc(b.journalId)}">${esc(b.postingDate)} · ${esc(b.description.slice(0,24))} (${esc(peso(b.amountCentavos))})</option>`).join('')}</select> <button class="primary" data-bank-match="${esc(l.id)}">Match 1:1</button>`:badge('No matching GL entry yet','warn'));
      return [l.statementDate,l.reference,l.direction,peso(l.amountCentavos),l.description,l.status,act];
    });
    const fcRows=(forecastData.horizons||[]).map(h=>[`+${h.days} days (${h.cutoffDate})`,peso(h.projectedInflowsCentavos),peso(h.projectedOutflowsCentavos),peso(h.projectedNetChangeCentavos),peso(h.projectedEndingCashCentavos)]);
    body=`<div class="grid">
      ${metric('Entity budget total',peso(budgetsData.totalBudgetCentavos||0),`${entName(entityId)} (${period})`)}
      ${metric('Actual posted GL',peso(budgetsData.totalActualCentavos||0),'Variance: '+peso(budgetsData.totalVarianceCentavos||0))}
      ${metric('Bank matched lines',bankRecData.matchedCount||0,`Reconciled diff: ${peso(bankRecData.reconciledDiffCentavos||0)}`)}
      ${metric('Current GL cash & petty',peso(forecastData.currentCashCentavos||0),'30/60/90d forecast (indicative only)')}
    </div>
    <div class="split section">
      <div class="panel"><h2>Set entity account budget (${esc(period)})</h2><form id="fin-budget-form">
        <div class="split"><label>Account<select name="accountCode">${cfg.accountsChart.map(a=>`<option value="${esc(a.code)}">${esc(a.code)} · ${esc(a.name)}</option>`).join('')}</select></label><label>Monthly budget (₱)<input name="pesos" type="number" min="0" step="0.01" required value="50000.00"></label></div>
        <label>Budget note / approval reason<input name="reason" required minlength="5" maxlength="500" value="Approved monthly operating budget"></label>
        <button class="primary" type="submit">Save budget</button><p id="fin-budget-msg"></p>
      </form></div>
      <div class="panel"><h2>Budget vs Actual variance (${esc(period)})</h2>${table(['Code','Account','Budget','Actual','Variance','Util %','Status','Note'],bRows,{rawCols:[6],wrapCols:[7]})}</div>
    </div>
    <div class="split section">
      <div class="panel"><h2>Add bank statement line</h2><form id="fin-bank-form">
        <div class="split"><label>Date<input name="statementDate" type="date" value="${esc(period===today().slice(0,7)?today():period+'-01')}" required></label><label>Reference<input name="reference" required minlength="2" maxlength="80" placeholder="BDO-TXN-8812"></label></div>
        <div class="split"><label>Direction<select name="direction"><option value="inflow">Inflow (Deposit)</option><option value="outflow">Outflow (Withdrawal)</option></select></label><label>Amount (₱)<input name="pesos" type="number" min="0.01" step="0.01" required></label></div>
        <label>Bank description<input name="description" required minlength="3" maxlength="160" placeholder="Cash deposit / supplier settlement"></label>
        <button class="primary" type="submit">Add bank line</button><p id="fin-bank-msg"></p>
      </form></div>
      <div class="panel"><h2>Bank reconciliation (${esc(period)})</h2>${table(['Date','Ref','Dir','Amount','Description','Status','Match to GL'],bankRows,{rawCols:[6],wrapCols:[4]})}<p id="fin-bank-match-msg"></p></div>
    </div>
    <div class="panel section"><h2>30 / 60 / 90-day Cash Flow Forecast (Indicative · Not posted to GL)</h2>${table(['Horizon','Projected inflows (AR / Rent)','Projected outflows (AP / Payroll)','Net change','Projected ending cash'],fcRows)}</div>`;
  }else if(finState.tab==='assets'){
    const aRows=(assetsList||[]).map(a=>[a.assetCode,a.name,a.acquiredDate,peso(a.costCentavos),peso(a.salvageCentavos),`${a.usefulLifeMonths} mo`,peso(a.accumulatedDepCentavos||0),peso(a.netBookValueCentavos),peso(a.nextMonthlyDepCentavos),a.lastDepreciatedPeriod||'Never',a.status==='active'&&a.lastDepreciatedPeriod!==period?`<button class="primary" data-fa-dep="${esc(a.id)}">Depreciate (${esc(period)})</button>`:badge(a.status==='fully-depreciated'?'Fully Depreciated':`Depreciated ${a.lastDepreciatedPeriod}`,'ok')]);
    const rRows=(recurringList||[]).map(r=>[r.title,r.categoryAccountCode,r.paymentSource,peso(r.amountCentavos),`Day ${r.dayOfMonth}`,r.lastRunPeriod||'Never',r.lastRunPeriod===period?badge(`Generated ${period}`,'ok'):`<button class="primary" data-rec-run="${esc(r.id)}">Generate (${esc(period)})</button>`]);
    body=`<div class="split">
      <div class="panel"><h2>Register fixed asset (${esc(entName(entityId))})</h2><form id="fin-asset-form">
        <div class="split"><label>Asset code<input name="assetCode" required minlength="2" maxlength="40" placeholder="EQ-ESP-01"></label><label>Name<input name="name" required minlength="2" maxlength="100" placeholder="La Marzocco Espresso Machine"></label></div>
        <div class="split"><label>Acquired date<input name="acquiredDate" type="date" value="${esc(today())}" required></label><label>Useful life (months)<input name="usefulLifeMonths" type="number" min="1" max="600" value="36" required></label></div>
        <div class="split"><label>Acquisition cost (₱)<input name="costPesos" type="number" min="1" step="0.01" value="120000.00" required></label><label>Salvage value (₱)<input name="salvagePesos" type="number" min="0" step="0.01" value="12000.00" required></label></div>
        <label>Reason / capitalization ref<input name="reason" required minlength="5" maxlength="500" value="Capitalized equipment acquisition"></label>
        <button class="primary" type="submit">Register fixed asset</button><p id="fin-asset-msg"></p>
      </form></div>
      <div class="panel"><h2>Create recurring expense template</h2><form id="fin-rec-form">
        <label>Expense title<input name="title" required minlength="3" maxlength="100" placeholder="Monthly Fiber Internet"></label>
        <div class="split"><label>Expense account<select name="categoryAccountCode"><option value="6100">6100 · Operating expenses</option><option value="5100">5100 · Direct costs</option><option value="6200">6200 · Intercompany expense</option></select></label><label>Payment source<select name="paymentSource"><option value="ap">Accounts payable (AP)</option><option value="cash">Cash / bank</option><option value="petty-cash">Petty cash</option></select></label></div>
        <div class="split"><label>Monthly amount (₱)<input name="pesos" type="number" min="1" step="0.01" value="3500.00" required></label><label>Billing day (1–28)<input name="dayOfMonth" type="number" min="1" max="28" value="5" required></label></div>
        <label>Template note<input name="reason" required minlength="5" maxlength="500" value="Standard monthly vendor contract"></label>
        <button class="primary" type="submit">Save recurring template</button><p id="fin-rec-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>Fixed assets & straight-line depreciation (${esc(entName(entityId))})</h2><p class="muted">Depreciating posts a balanced monthly GL entry (Dr 6100 Operating Expenses / Cr 1500 Property and Fleet) with period-duplicate protection.</p>${table(['Code','Name','Acquired','Cost','Salvage','Life','Accum. Dep','Net Book Value','Next Monthly','Last Period','Action'],aRows,{rawCols:[10]})}<p id="fin-fa-act-msg"></p></div>
    <div class="panel section"><h2>Recurring expense templates (${esc(entName(entityId))})</h2><p class="muted">Generating produces an idempotent expense draft ready for standard maker-checker approval and GL posting.</p>${table(['Title','Account','Source','Amount','Billing Day','Last Run','Action'],rRows,{rawCols:[6]})}<p id="fin-rec-act-msg"></p></div>`;
  }else if(finState.tab==='compliance'){
    const taxRows=(cutover.taxProfiles||[]).map(p=>[
      entName(p.entityId),`v${p.version}`,p.mode,pct(p.rateBps),p.effectiveDate,p.birSignoffRef||'—',
      p.status==='active'?badge('Active','ok'):p.status==='draft'?badge('Draft','warn'):badge('Not Configured','bad'),
      p.status==='draft'&&p.createdBy!==me.user.id?`<button class="primary" data-tax-app="${esc(p.id)}">Approve & Activate</button>`:(p.status==='draft'?'Awaiting 2nd approver':(p.approvedBy||'Baseline'))
    ]);
    const statRows=(cutover.statutoryTables||[]).map(t=>[
      `v${t.version}`,t.label,`${pct(t.sssEmployeeBps)}/${pct(t.sssEmployerBps)}`,`${pct(t.philhealthEmployeeBps)}/${pct(t.philhealthEmployerBps)}`,peso(t.pagibigFixedCentavos),pct(t.withholdingBps),t.legalSignoffRef||'—',
      t.status==='active'?badge('Active','ok'):t.status==='draft'?badge('Draft','warn'):badge('Not Configured','bad'),
      t.status==='draft'&&isSuper&&t.createdBy!==me.user.id?`<button class="primary" data-stat-app="${esc(t.id)}">Approve & Activate</button>`:(t.approvedBy||'Baseline')
    ]);
    const tp=finState.taxPreview;
    const tpBox=tp?`<div class="note my-8">Preview (${esc(tp.taxStatus)} · ${esc(tp.mode)} ${pct(tp.rateBps)}): Gross <b>${esc(peso(tp.grossCentavos))}</b> = Net Sales <b>${esc(peso(tp.netSalesCentavos))}</b> + Tax <b>${esc(peso(tp.taxCentavos))}</b></div>`:'';
    body=`<div class="note">DEFAULT: TAX & STATUTORY TABLES NOT CONFIGURED. Activation requires a BIR / Legal signoff reference and two-person maker-checker approval. Local preview only — not a live BIR filing.</div>
    <div class="panel section"><h2>Entity tax profiles (versioned · maker-checker)</h2>${table(['Entity','Ver','Mode','Rate','Effective','BIR signoff ref','Status','Action'],taxRows,{rawCols:[6,7]})}<p id="tax-app-msg"></p></div>
    <div class="split section">
      <div class="panel"><h2>Draft entity tax profile</h2><form id="tax-draft-form">
        <div class="split"><label>Entity<select name="entityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id===entityId?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><label>Tax mode<select name="mode"><option value="vat-inclusive">VAT Inclusive (12% = 1200 bps)</option><option value="non-vat-percentage">Non-VAT Percentage (3% = 300 bps)</option><option value="not-configured">Not Configured (0 bps)</option></select></label></div>
        <div class="split"><label>Rate (bps)<input name="rateBps" type="number" min="0" max="2500" step="1" value="1200" required></label><label>Effective date<input name="effectiveDate" type="date" min="${today()}" value="${today()}" required></label></div>
        <div class="split"><label>BIR / Legal signoff reference<input name="birSignoffRef" maxlength="80" placeholder="BIR-COR-2026-001"></label><label>Draft reason (5+ chars)<input name="reason" required minlength="5" maxlength="200" value="Configured for local cutover preview"></label></div>
        <button class="primary" type="submit">Save tax profile draft</button><p id="tax-draft-msg"></p>
      </form></div>
      <div class="panel"><h2>Local tax preview calculator</h2><form id="tax-prev-form">
        <div class="split"><label>Entity<select name="entityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id===entityId?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><label>Gross sale (₱)<input name="grossPesos" type="number" min="1" step="0.01" value="112.00" required></label></div>
        <button class="primary" type="submit">Preview tax split</button>${tpBox}<p id="tax-prev-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>Employer statutory payroll tables</h2>${table(['Ver','Label','SSS (Emp/Er)','PhilHealth (Emp/Er)','Pag-IBIG','Withholding','Legal ref','Status','Action'],statRows,{rawCols:[7,8]})}<p id="stat-app-msg"></p></div>
    ${isSuper?`<div class="panel section"><h2>Draft statutory payroll table (Superadmin / HR)</h2><form id="stat-draft-form">
      <div class="split"><label>Label<input name="label" required minlength="3" maxlength="100" value="PH Statutory Cutover Draft"></label><label>Legal / HR signoff ref<input name="legalSignoffRef" required minlength="4" maxlength="80" placeholder="DOLE-HR-SIGNOFF-2026"></label></div>
      <div class="split"><label>SSS Emp bps<input name="sssEmployeeBps" type="number" min="0" max="3000" value="450" required></label><label>SSS Er bps<input name="sssEmployerBps" type="number" min="0" max="3000" value="950" required></label><label>PhilHealth Emp bps<input name="philhealthEmployeeBps" type="number" min="0" max="3000" value="250" required></label><label>PhilHealth Er bps<input name="philhealthEmployerBps" type="number" min="0" max="3000" value="250" required></label></div>
      <div class="split"><label>Pag-IBIG fixed (₱)<input name="pagibigPesos" type="number" min="0" max="1000" step="0.01" value="200.00" required></label><label>Withholding bps<input name="withholdingBps" type="number" min="0" max="3000" value="0" required></label><label>Effective date<input name="effectiveDate" type="date" min="${today()}" value="${today()}" required></label></div>
      <label>Reason<input name="reason" required minlength="5" maxlength="200" value="Prepared local cutover statutory table"></label>
      <button class="primary" type="submit">Save statutory table draft</button><p id="stat-draft-msg"></p>
    </form></div>`:''}`;
  }

  shell(`${scopeControls}${tabBar}${body}`);

  document.querySelectorAll('[data-ftab]').forEach(b=>b.onclick=()=>{finState.tab=b.dataset.ftab;navigate('finance');});
  document.querySelector('#fin-entity').onchange=e=>{finState.entityId=e.target.value;finState.liqId='';navigate('finance');};
  document.querySelector('#fin-period').onchange=e=>{if(e.target.value){finState.period=e.target.value;navigate('finance');}};
  document.querySelector('#fin-branch')?.addEventListener('change',e=>{finState.branchId=e.target.value;navigate('finance');});
  document.querySelector('#fin-date')?.addEventListener('change',e=>{finState.date=e.target.value;navigate('finance');});

  document.querySelector('#fin-mode-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-mode-msg');
    try{await api(`finance/policies/${encodeURIComponent(f.get('entityId'))}`,{mode:f.get('mode'),reason:f.get('reason')});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });

  const wireToggle=(form,chkName,boxSel)=>{
    const c=form?.querySelector(`input[name="${chkName}"]`),b=form?.querySelector(boxSel);
    if(!c||!b)return;
    const sync=()=>b.classList.toggle('hidden',!c.checked);
    c.addEventListener('change',sync);sync();
  };
  const expForm=document.querySelector('#fin-exp-form');
  if(expForm){
    wireToggle(expForm,'intercompany','[data-exp-ic]');
    const chkRec=expForm.querySelector('input[name="hasReceipt"]'),refB=expForm.querySelector('[data-rec-ref]'),missB=expForm.querySelector('[data-rec-miss]');
    const syncR=()=>{refB.classList.toggle('hidden',!chkRec.checked);missB.classList.toggle('hidden',chkRec.checked);};
    chkRec.addEventListener('change',syncR);syncR();
    expForm.addEventListener('submit',async e=>{
      e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-exp-msg');
      const hasReceipt=chkRec.checked,intercompany=expForm.querySelector('input[name="intercompany"]').checked;
      try{
        await api('finance/expenses',{
          entityId:f.get('entityId'),period,date:f.get('date'),
          amountCentavos:Math.round(Number(f.get('pesos'))*100),
          categoryAccountCode:intercompany?'6200':f.get('categoryAccountCode'),
          paymentSource:f.get('paymentSource'),
          intercompany,...(intercompany?{counterpartyEntityId:f.get('counterpartyEntityId')}:{}),
          hasReceipt,...(hasReceipt?{receiptRef:f.get('receiptRef')}:{missingReceiptReason:f.get('missingReceiptReason')}),
          description:f.get('description')
        });
        await navigate('finance');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
  }

  const incForm=document.querySelector('#fin-inc-form');
  if(incForm){
    wireToggle(incForm,'intercompany','[data-inc-ic]');
    incForm.addEventListener('submit',async e=>{
      e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-inc-msg');
      const intercompany=incForm.querySelector('input[name="intercompany"]').checked;
      try{
        await api('finance/income',{
          entityId:f.get('entityId'),period,date:f.get('date'),
          amountCentavos:Math.round(Number(f.get('pesos'))*100),
          revenueAccountCode:intercompany?'4200':f.get('revenueAccountCode'),
          settlementType:f.get('settlementType'),
          intercompany,...(intercompany?{counterpartyEntityId:f.get('counterpartyEntityId')}:{}),
          description:f.get('description')
        });
        await navigate('finance');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
  }

  document.querySelectorAll('[data-exp-approve]').forEach(b=>b.onclick=async()=>{
    try{await api(`finance/expenses/${encodeURIComponent(b.dataset.expApprove)}/approve`,{});await navigate('finance');}
    catch(err){document.querySelector('#exp-q-msg').className='error';document.querySelector('#exp-q-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-exp-reject]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Rejection reason (5+ characters)');if(!reason)return;
    try{await api(`finance/expenses/${encodeURIComponent(b.dataset.expReject)}/reject`,{reason});await navigate('finance');}
    catch(err){document.querySelector('#exp-q-msg').className='error';document.querySelector('#exp-q-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-exp-post]').forEach(b=>b.onclick=async()=>{
    try{await api(`finance/expenses/${encodeURIComponent(b.dataset.expPost)}/post`,{});await navigate('finance');}
    catch(err){document.querySelector('#exp-q-msg').className='error';document.querySelector('#exp-q-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-inc-post]').forEach(b=>b.onclick=async()=>{
    try{await api(`finance/income/${encodeURIComponent(b.dataset.incPost)}/post`,{});await navigate('finance');}
    catch(err){document.querySelector('#inc-q-msg').className='error';document.querySelector('#inc-q-msg').textContent=err.message;}
  });

  document.querySelector('#fin-adv-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-adv-msg');
    try{await api('finance/advances',{entityId,period,employeeName:f.get('employeeName'),purpose:f.get('purpose'),amountCentavos:Math.round(Number(f.get('pesos'))*100)});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-adv-rel]').forEach(b=>b.onclick=async()=>{
    try{await api(`finance/advances/${encodeURIComponent(b.dataset.advRel)}/release`,{});await navigate('finance');}
    catch(err){document.querySelector('#adv-q-msg').className='error';document.querySelector('#adv-q-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-adv-liq]').forEach(b=>b.onclick=()=>{finState.liqId=b.dataset.advLiq;navigate('finance');});
  document.querySelector('#liq-cancel')?.addEventListener('click',()=>{finState.liqId='';navigate('finance');});
  const liqForm=document.querySelector('#fin-liq-form');
  if(liqForm){
    const chk=liqForm.querySelector('input[name="hasReceipt"]'),refB=liqForm.querySelector('[data-rec-ref]'),missB=liqForm.querySelector('[data-rec-miss]');
    const sync=()=> {refB.classList.toggle('hidden',!chk.checked);missB.classList.toggle('hidden',chk.checked);};
    chk.addEventListener('change',sync);sync();
    liqForm.addEventListener('submit',async e=>{
      e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-liq-msg');
      const hasReceipt=chk.checked;
      try{
        await api(`finance/advances/${encodeURIComponent(finState.liqId)}/liquidate`,{period,items:[{description:f.get('description'),amountCentavos:Math.round(Number(f.get('pesos'))*100),hasReceipt,...(hasReceipt?{receiptRef:f.get('receiptRef')}:{missingReceiptReason:f.get('missingReceiptReason')})}]});
        finState.liqId='';await navigate('finance');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
  }

  document.querySelectorAll('[data-bill-post]').forEach(b=>b.onclick=async()=>{
    try{await api(`finance/ap-ar/from-billing/${encodeURIComponent(b.dataset.billPost)}`,{period});await navigate('finance');}
    catch(err){document.querySelector('#bill-post-msg').className='error';document.querySelector('#bill-post-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-apar-settle]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Settlement / OR / deposit reference (5+ characters)','Paid / collected via bank transfer');if(!reason)return;
    try{await api(`finance/ap-ar/${encodeURIComponent(b.dataset.aparSettle)}/settle`,{period,reason});await navigate('finance');}
    catch(err){document.querySelector('#apar-msg').className='error';document.querySelector('#apar-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-lset-settle]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Loyalty inter-branch settlement reference (5+ characters)','Cleared monthly rewards inter-branch voucher');if(!reason)return;
    try{await api(`loyalty/settlements/${encodeURIComponent(b.dataset.lsetSettle)}/settle`,{reason});await navigate('finance');}
    catch(err){document.querySelector('#lset-msg').className='error';document.querySelector('#lset-msg').textContent=err.message;}
  });

  const glForm=document.querySelector('#fin-gl-form');
  if(glForm){
    wireToggle(glForm,'intercompany','[data-gl-ic]');
    glForm.addEventListener('submit',async e=>{
      e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-gl-msg');
      const amt=Math.round(Number(f.get('pesos'))*100),intercompany=glForm.querySelector('input[name="intercompany"]').checked;
      try{
        await api('finance/journals',{
          entityId,period,date:f.get('date'),description:f.get('description'),
          intercompany,...(intercompany?{counterpartyEntityId:f.get('counterpartyEntityId')}:{}),
          lines:[{accountCode:f.get('debitCode'),debitCentavos:amt,creditCentavos:0},{accountCode:f.get('creditCode'),debitCentavos:0,creditCentavos:amt}]
        });
        await navigate('finance');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
  }
  document.querySelectorAll('[data-gl-rev]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Reversal reason (5+ characters)');if(!reason)return;
    try{await api(`finance/journals/${encodeURIComponent(b.dataset.glRev)}/reverse`,{period,reason});await navigate('finance');}
    catch(err){document.querySelector('#gl-rev-msg').className='error';document.querySelector('#gl-rev-msg').textContent=err.message;}
  });
  document.querySelector('#fin-close-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-close-msg');
    try{await api(`finance/periods/${encodeURIComponent(entityId)}/${encodeURIComponent(period)}/close`,{reason:f.get('reason')});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#tax-draft-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#tax-draft-msg');
    try{await api('compliance/tax-profiles',{entityId:f.get('entityId'),mode:f.get('mode'),rateBps:Number(f.get('rateBps')),effectiveDate:f.get('effectiveDate'),birSignoffRef:f.get('birSignoffRef'),reason:f.get('reason')});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-tax-app]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('BIR / compliance approval reason (5+ characters)','Verified BIR COR registration and rate schedule');if(!reason)return;
    try{await api(`compliance/tax-profiles/${encodeURIComponent(b.dataset.taxApp)}/approve`,{reason});await navigate('finance');}
    catch(err){document.querySelector('#tax-app-msg').className='error';document.querySelector('#tax-app-msg').textContent=err.message;}
  });
  document.querySelector('#tax-prev-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#tax-prev-msg');
    try{finState.taxPreview=await api('compliance/tax-preview',{entityId:f.get('entityId'),grossCentavos:Math.round(Number(f.get('grossPesos'))*100)});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#stat-draft-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#stat-draft-msg');
    try{await api('compliance/statutory-tables',{label:f.get('label'),legalSignoffRef:f.get('legalSignoffRef'),sssEmployeeBps:Number(f.get('sssEmployeeBps')),sssEmployerBps:Number(f.get('sssEmployerBps')),philhealthEmployeeBps:Number(f.get('philhealthEmployeeBps')),philhealthEmployerBps:Number(f.get('philhealthEmployerBps')),pagibigFixedCentavos:Math.round(Number(f.get('pagibigPesos'))*100),withholdingBps:Number(f.get('withholdingBps')),effectiveDate:f.get('effectiveDate'),reason:f.get('reason')});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#fin-budget-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-budget-msg');
    try{await api('finance/budgets',{entityId,period,accountCode:f.get('accountCode'),budgetCentavos:Math.round(Number(f.get('pesos'))*100),reason:f.get('reason')});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#fin-bank-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-bank-msg');
    try{await api('finance/bank-reconciliation/lines',{entityId,statementDate:f.get('statementDate'),reference:f.get('reference'),direction:f.get('direction'),amountCentavos:Math.round(Number(f.get('pesos'))*100),description:f.get('description')});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-bank-match]').forEach(b=>b.onclick=async()=>{
    const lid=b.dataset.bankMatch;
    const jid=document.querySelector(`[data-bank-sel="${lid}"]`)?.value;
    try{await api(`finance/bank-reconciliation/lines/${encodeURIComponent(lid)}/match`,{journalId:jid});await navigate('finance');}
    catch(err){const p=document.querySelector('#fin-bank-match-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#fin-asset-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-asset-msg');
    try{await api('finance/assets',{entityId,assetCode:f.get('assetCode'),name:f.get('name'),acquiredDate:f.get('acquiredDate'),costCentavos:Math.round(Number(f.get('costPesos'))*100),salvageCentavos:Math.round(Number(f.get('salvagePesos'))*100),usefulLifeMonths:Number(f.get('usefulLifeMonths')),reason:f.get('reason')});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-fa-dep]').forEach(b=>b.onclick=async()=>{
    try{await api(`finance/assets/${encodeURIComponent(b.dataset.faDep)}/depreciate`,{period});await navigate('finance');}
    catch(err){const p=document.querySelector('#fin-fa-act-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#fin-rec-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#fin-rec-msg');
    try{await api('finance/recurring',{entityId,title:f.get('title'),categoryAccountCode:f.get('categoryAccountCode'),paymentSource:f.get('paymentSource'),amountCentavos:Math.round(Number(f.get('pesos'))*100),dayOfMonth:Number(f.get('dayOfMonth')),reason:f.get('reason')});await navigate('finance');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-rec-run]').forEach(b=>b.onclick=async()=>{
    try{await api(`finance/recurring/${encodeURIComponent(b.dataset.recRun)}/run`,{period});await navigate('finance');}
    catch(err){const p=document.querySelector('#fin-rec-act-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-stat-app]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Statutory approval reason (5+ characters)','Verified HR and legal counsel rate schedule');if(!reason)return;
    try{await api(`compliance/statutory-tables/${encodeURIComponent(b.dataset.statApp)}/approve`,{reason});await navigate('finance');}
    catch(err){document.querySelector('#stat-app-msg').className='error';document.querySelector('#stat-app-msg').textContent=err.message;}
  });
}

function renderCameraKiosk(emps,deviceLabel,formId='kiosk-form',msgId='kiosk-msg'){
  const empSelect=emps.length
    ?`<select name="employeeId">${emps.map(e=>`<option value="${esc(e.id)}">${esc(e.code)} · ${esc(e.name)} (${esc(e.roleTitle||'')})</option>`).join('')}</select>`
    :`<input name="employeeCode" required placeholder="EMP-005">`;
  return `<div class="panel"><h2>Camera-enabled attendance clock · ${esc(deviceLabel)}</h2>
    <p class="muted">PIN verification + camera evidence. <b>No facial recognition by default.</b> Raw punches are immutable.</p>
    <form id="${esc(formId)}">
      <div class="split"><label>Employee${empSelect}</label><label>PIN (demo: 1234..6789)<input name="pin" type="password" required minlength="4" maxlength="8" placeholder="••••"></label></div>
      <div class="split"><label>Punch type<select name="type"><option value="clock-in">Clock in</option><option value="break-start">Start break</option><option value="break-end">End break</option><option value="clock-out">Clock out</option></select></label><label>Work date (Asia/Manila)<input name="workDate" type="date" value="${esc(today())}" required></label></div>
      <div class="kiosk-box">
        <video class="kiosk-preview hidden" autoplay muted playsinline></video>
        <canvas class="kiosk-preview" width="320" height="180"></canvas>
        <div class="row"><button type="button" data-cam-start>Enable live camera</button><button type="button" class="primary" data-cam-snap>Capture photo snapshot</button><span class="muted" data-cam-status>Snapshot pending</span></div>
      </div>
      <label>Camera unavailable fallback reason (if no photo captured)<input name="cameraUnavailableReason" maxlength="200" placeholder="Optional if photo captured"></label>
      <button class="primary" type="submit">Submit attendance punch</button><p id="${esc(msgId)}"></p>
    </form></div>`;
}

function bindCameraKiosk(formSel,msgSel,returnView,deviceId,onSuccess){
  const form=document.querySelector(formSel);
  if(!form)return;
  const video=form.querySelector('video'),canvas=form.querySelector('canvas'),status=form.querySelector('[data-cam-status]');
  const ctx=canvas.getContext('2d');
  let capturedUrl='',stream=null;
  const drawFrame=(label)=>{
    ctx.fillStyle='#101c2e';ctx.fillRect(0,0,canvas.width,canvas.height);
    if(video&&!video.classList.contains('hidden')&&video.readyState>=2){ctx.drawImage(video,0,0,canvas.width,canvas.height);}
    ctx.fillStyle='#6358d9';ctx.fillRect(0,canvas.height-32,canvas.width,32);
    ctx.fillStyle='#ffffff';ctx.font='12px sans-serif';
    ctx.fillText(`RDV KIOSK ${deviceId} · NO FACE RECOGNITION`,10,22);
    ctx.fillText(label||new Date().toISOString().slice(0,19),10,canvas.height-11);
    capturedUrl=canvas.toDataURL('image/png');
    status.textContent='Photo captured ✓';
  };
  drawFrame('Preview ready — click Capture photo snapshot');capturedUrl='';
  form.querySelector('[data-cam-start]')?.addEventListener('click',async()=>{
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw Error('Camera API unavailable in browser');
      stream=await navigator.mediaDevices.getUserMedia({video:true});
      video.srcObject=stream;video.classList.remove('hidden');canvas.classList.add('hidden');
      status.textContent='Live camera active';
    }catch(err){status.textContent='Using demo snapshot ('+err.message+')';}
  });
  form.querySelector('[data-cam-snap]')?.addEventListener('click',()=>{
    canvas.classList.remove('hidden');
    drawFrame(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',dateStyle:'short',timeStyle:'medium'}).format(new Date()));
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector(msgSel);
    try{
      if(stream)stream.getTracks().forEach(t=>t.stop());
      await api('hr/punches',{
        ...(f.get('employeeId')?{employeeId:f.get('employeeId')}:{employeeCode:f.get('employeeCode')}),
        pin:f.get('pin'),type:f.get('type'),workDate:f.get('workDate'),deviceId,
        ...(capturedUrl?{photoDataUrl:capturedUrl}:{cameraUnavailableReason:f.get('cameraUnavailableReason')})
      });
      if(onSuccess)await onSuccess();else await navigate(returnView);
    }catch(err){p.className='error';p.textContent=err.message;}
  });
}

async function hrView(){
  if(!hrState.period)hrState.period=today().slice(0,7);
  const [cfg,emps,scheds,punches,corrs,reqs,timesheets,runs,extRuns,templates,evals,jobs,applicants,hrAnalytics]=await Promise.all([
    api('hr/config'),
    api('hr/employees'),
    api('hr/schedules'),
    api('hr/punches'),
    api('hr/corrections'),
    api('hr/requests'),
    api('hr/timesheets'),
    api('hr/payroll-runs').catch(()=>[]),
    api('hr/external-payroll-reports').catch(()=>[]),
    api('hr/kpi/templates'),
    api('hr/kpi/evaluations'),
    api('hr/jobs').catch(()=>[]),
    api('hr/applicants').catch(()=>[]),
    api('hr/analytics').catch(()=>null)
  ]);
  if(!hrState.employerId||!cfg.entities.some(e=>e.id===hrState.employerId))hrState.employerId='commissary';
  const period=hrState.period,employerId=hrState.employerId;
  const isSuper=me.user.roles.includes('superadmin');
  const isHrAdmin=me.user.roles.some(r=>['superadmin','hr'].includes(r));
  const isFinAdmin=me.user.roles.some(r=>['superadmin','finance'].includes(r));
  const entName=id=>cfg.entities.find(e=>e.id===id)?.name||id;
  const wpLabel=e=>e.workplaceType==='branch'?(cfg.branches.find(b=>b.id===e.workplaceId)?.name||e.workplaceId):entName(e.workplaceId);
  const hrs=m=>(m===null||m===undefined)?'Pending':(m/60).toFixed(2)+' h';

  const tabBar=`<div class="tabs">
    <button class="${hrState.tab==='overview'?'active':''}" data-htab="overview">Overview & Policies</button>
    <button class="${hrState.tab==='directory'?'active':''}" data-htab="directory">Directory & Schedules (${emps.length})</button>
    <button class="${hrState.tab==='kiosk'?'active':''}" data-htab="kiosk">Attendance & Kiosk (${punches.length})</button>
    <button class="${hrState.tab==='timesheets'?'active':''}" data-htab="timesheets">Timesheets & Requests (${timesheets.length})</button>
    <button class="${hrState.tab==='payroll'?'active':''}" data-htab="payroll">Payroll & Finance Link (${runs.length})</button>
    <button class="${hrState.tab==='kpi'?'active':''}" data-htab="kpi">KPI Templates & Reviews (${evals.length})</button>
    ${isHrAdmin?`<button class="${hrState.tab==='recruit'?'active':''}" data-htab="recruit">Recruitment & Analytics (${jobs.length})</button>`:''}
  </div>`;

  let body='';
  if(hrState.tab==='overview'){
    const polRows=cfg.entities.map(e=>{
      const p=cfg.hrPolicies.find(x=>x.entityId===e.id);
      return [e.name,p?.payrollMode||'central',p?.headOfficeSharing||'full',p?.cameraPolicy?.required?'Photo required (no face rec.)':'Optional',p?.statutoryStatus||'illustrative-not-configured',p?.updatedBy||'seed'];
    });
    const branchStaffRows=cfg.branches.map(b=>{
      const cnt=emps.filter(e=>e.workplaceType==='branch'&&e.workplaceId===b.id).length;
      return [b.name,'Branch (principal)',String(cnt)];
    });
    const centralStaffRows=cfg.entities.filter(e=>e.id!=='principal').map(e=>{
      const cnt=emps.filter(x=>x.workplaceType==='entity'&&x.workplaceId===e.id).length;
      return [e.name,'Entity / HQ',String(cnt)];
    });
    const modeForm=isSuper?`<div class="panel section"><h2>Update employer HR & payroll mode (Superadmin)</h2><form id="hr-pol-form">
      <div class="split"><label>Employer entity<select name="entityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id===employerId?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><label>Payroll mode<select name="payrollMode"><option value="central">central</option><option value="franchise-managed">franchise-managed</option><option value="external">external</option></select></label></div>
      <label>Head office visibility<select name="headOfficeSharing"><option value="full">full (central controlled)</option><option value="summary-only">summary-only (franchise privacy)</option></select></label>
      <label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
      <button class="primary" type="submit">Save HR policy</button><p id="hr-pol-msg"></p>
    </form></div>`:'';
    body=`<div class="grid">${metric('Active employees',emps.length,'Across branches & central units')}${metric('Payroll runs',runs.length+extRuns.length,'Monthly & cutoff runs')}${metric('Legal employers',cfg.entities.length,'Independent payroll policies')}${metric('Attendance punches',punches.length,`Open requests: ${corrs.filter(c=>c.status==='pending').length+reqs.filter(r=>r.status==='pending').length}`)}</div>
    <div class="split mb-14">
      <div class="panel"><h2>Headcount by branch & unit</h2>${table(['Workplace','Scope','Staff'],[...branchStaffRows,...centralStaffRows])}</div>
      <div class="panel"><h2>Employer payroll policies</h2><p class="muted">Central vs franchise-managed payroll isolation.</p><div class="kv-list">${cfg.entities.map(e=>{const p=cfg.hrPolicies.find(x=>x.entityId===e.id);return `<div class="kv-row"><span>${esc(e.name)}</span><b>${esc(p?.payrollMode||'central')} (${esc(p?.headOfficeSharing||'full')})</b></div>`;}).join('')}</div></div>
    </div>
    <div class="panel section"><h2>Legal employer HR & payroll policy matrix</h2><p class="muted">Employer, workplace, Finance mode, and ownership are configured independently. Camera attendance captures timestamped evidence with <b>no face recognition by default</b>.</p>${table(['Entity / Employer','Payroll mode','Head office access','Camera attendance','Statutory tables','Updated by'],polRows)}</div>${modeForm}`;
  }else if(hrState.tab==='directory'){
    const eRows=emps.map(e=>[e.code,e.name,entName(e.employerEntityId),wpLabel(e),e.roleTitle,e.salaryRestricted?'Restricted (franchise-private)':`${peso(e.hourlyRateCentavos)}/h`,e.status]);
    const sRows=scheds.map(s=>{
      const emp=emps.find(x=>x.id===s.employeeId);
      const tot=Object.values(s.days).reduce((t,d)=>t+(d.scheduledMinutes||0),0);
      return [emp?.code||s.employeeId,emp?.name||'—',s.weekStart,`${s.days.mon.startTime}–${s.days.mon.endTime} (brk ${s.days.mon.unpaidBreakMinutes}m)`,hrs(tot),s.status];
    });
    const addEmpForm=isHrAdmin?`<div class="panel section"><h2>Add employee record</h2><form id="hr-emp-form">
      <div class="split"><label>ID<input name="id" required pattern="[a-z0-9\\-]{3,40}" placeholder="emp-007"></label><label>Code<input name="code" required minlength="3" maxlength="20" placeholder="EMP-007"></label></div>
      <div class="split"><label>Name<input name="name" required minlength="2" maxlength="80" placeholder="Pat V."></label><label>Role title<select name="roleTitle">${cfg.roles.map(r=>`<option>${esc(r)}</option>`).join('')}</select></label></div>
      <div class="split"><label>Legal employer<select name="employerEntityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label><label>Hourly rate (₱)<input name="ratePesos" type="number" min="1" step="0.01" value="110" required></label></div>
      <div class="split"><label>Workplace type<select name="workplaceType"><option value="entity">Entity / Office</option><option value="branch">Cafe Branch</option></select></label><label>Workplace ID<input name="workplaceId" required value="commissary" placeholder="commissary or ozamiz-main"></label></div>
      <div class="split"><label>Kiosk PIN (4–8 digits)<input name="pin" required pattern="\\d{4,8}" value="7890"></label><label>Linked account ID (optional)<input name="accountId" placeholder="Optional demo id"></label></div>
      <label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
      <button class="primary" type="submit">Create employee</button><p id="hr-emp-msg"></p>
    </form></div>`:'';
    body=`<div class="panel"><h2>Employee directory (${emps.length})</h2>${table(['Code','Name','Legal employer','Workplace','Role','Pay rate','Status'],eRows)}</div>
    <div class="panel section"><h2>Weekly shift schedules</h2>${table(['Code','Name','Week of','Standard weekday shift','Weekly scheduled','Status'],sRows)}</div>${addEmpForm}`;
  }else if(hrState.tab==='kiosk'){
    const pRows=punches.map(p=>[manilaTime(p.timestamp),p.workDate,`${p.employeeCode} ${p.employeeName}`,p.type,p.deviceId,p.faceRecognitionUsed?'Flagged':'No face rec.',p.hasPhoto?`<button data-view-photo="${esc(p.id)}">View photo</button>`:(p.cameraUnavailableReason||'No photo')]);
    let photoCard='';
    if(hrState.photoPunchId){
      try{
        const ph=await api(`hr/punches/${encodeURIComponent(hrState.photoPunchId)}/photo`);
        photoCard=`<div class="panel section"><div class="row"><h3>Captured punch evidence · ${esc(ph.workDate)} (${esc(ph.type)})</h3><button class="right" id="close-photo">Close</button></div>
        ${ph.photoDataUrl?`<img class="photo-thumb" src="${esc(ph.photoDataUrl)}" alt="Attendance punch snapshot">`:`<p class="muted">Fallback reason: ${esc(ph.cameraUnavailableReason)}</p>`}
        <small class="muted">Face recognition used: ${ph.faceRecognitionUsed?'Yes':'No'} · Retention: ${ph.retentionDays} days</small></div>`;
      }catch(err){photoCard=`<div class="panel section"><p class="error">${esc(err.message)}</p></div>`;}
    }
    body=`<div class="split">${renderCameraKiosk(emps,'HR-KIOSK-01')}
      <div class="panel"><h2>Attendance evidence & privacy</h2><p class="muted">Captured photos are access-controlled per legal employer and workplace, never exposed in public directories or bulk listings.</p>${photoCard||'<p class="muted">Select "View photo" on any punch row to inspect captured evidence (audited).</p>'}</div>
    </div>
    <div class="panel section"><h2>Attendance punch log (${punches.length})</h2>${table(['Time','Date','Employee','Type','Device','Biometrics','Evidence'],pRows,{rawCols:[6]})}</div>`;
  }else if(hrState.tab==='timesheets'){
    const tsRows=timesheets.map(t=>[t.employeeCode+' '+t.employeeName,`${t.periodStart}..${t.periodEnd}`,hrs(t.scheduledMinutes),hrs(t.renderedMinutes),t.approvedRegularMinutes===null?'Pending approval':hrs(t.approvedRegularMinutes),t.approvedOtMinutes===null?`${hrs(t.suggestedOtMinutes)} (req)`:hrs(t.approvedOtMinutes),t.status,t.status==='pending-approval'?`<button class="primary" data-ts-app="${esc(t.id)}" data-reg="${t.renderedMinutes}" data-ot="${t.suggestedOtMinutes}">Approve payable hours</button>`:`Approved (${t.approvedBy})`]);
    const cRows=corrs.map(c=>[c.workDate,c.employeeCode+' '+c.employeeName,c.correctionType,c.proposedTimestamp?manilaTime(c.proposedTimestamp):`${c.proposedBreakMinutes}m break`,c.reason,c.status,c.status==='pending'?(c.submittedBy===me.user.id?'Maker-checker':`<button class="primary" data-corr-app="${esc(c.id)}">Approve</button> <button class="danger" data-corr-rej="${esc(c.id)}">Reject</button>`):c.status]);
    const rRows=reqs.map(r=>[r.workDate,r.employeeCode+' '+r.employeeName,r.kind,`${r.minutes} min`,r.reason,r.status,r.status==='pending'?(r.submittedBy===me.user.id?'Maker-checker':`<button class="primary" data-req-dec="${esc(r.id)}" data-st="approved">Approve</button> <button class="danger" data-req-dec="${esc(r.id)}" data-st="rejected">Reject</button>`):r.status]);
    body=`<div class="panel"><h2>Build timesheet (Rendered vs Approved hours)</h2><form id="hr-ts-form"><div class="split"><label>Employee<select name="employeeId">${emps.map(e=>`<option value="${esc(e.id)}">${esc(e.code)} · ${esc(e.name)}</option>`).join('')}</select></label><label>Period start<input name="periodStart" type="date" value="${esc(today())}" required></label><label>Period end<input name="periodEnd" type="date" value="${esc(today())}" required></label></div><button class="primary" type="submit">Build timesheet from punches</button><p id="hr-ts-msg"></p></form></div>
    <div class="panel section"><h2>Timesheets (${timesheets.length})</h2>${table(['Employee','Range','Scheduled','Rendered (actual)','Approved regular','Overtime','Status','Action'],tsRows,{rawCols:[7]})}<p id="ts-act-msg"></p></div>
    <div class="panel section"><h2>Attendance correction requests (${corrs.length})</h2><p class="muted">Raw punches are never overwritten; approved corrections adjust computed timesheet hours.</p>${table(['Date','Employee','Type','Proposed','Reason','Status','Action'],cRows,{rawCols:[6],wrapCols:[4]})}<p id="corr-msg"></p></div>
    <div class="panel section"><h2>Leave & overtime requests (${reqs.length})</h2>${table(['Date','Employee','Kind','Duration','Reason','Status','Action'],rRows,{rawCols:[6],wrapCols:[4]})}<p id="req-msg"></p></div>`;
  }else if(hrState.tab==='payroll'){
    const pRows=runs.map(r=>[r.id,entName(r.employerEntityId),`${r.period} (${r.cutoffLabel})`,r.payrollMode,String(r.employeeCount),peso(r.totalGrossCentavos),r.summaryOnly?'Summary only (franchise privacy)':peso(r.totalNetPayCentavos),r.status+(r.financePosted?' · GL posted':''),r.summaryOnly?'Summary only (local employer owns approval)':(r.status==='draft'?(r.preparedBy===me.user.id?'Maker-checker (awaiting approver)':`<button class="primary" data-pay-app="${esc(r.id)}">Approve batch</button>`):(r.status==='approved'?`<button class="primary" data-pay-rel="${esc(r.id)}">Release payslips</button>`:(!r.financePosted&&r.payrollMode==='central'&&isFinAdmin?`<button class="primary" data-pay-gl="${esc(r.id)}">Post accrual to GL</button>`:(r.financePosted?`GL: ${r.financeJournalId.slice(0,14)}`:'Released'))))]);
    const extRows=extRuns.map(x=>[x.id,entName(x.employerEntityId),`${x.period} (${x.cutoffLabel})`,String(x.employeeCount),`${x.totalWorkedHours} h`,peso(x.totalLaborCostCentavos),x.referenceRef,'Reporting only (no GL)']);
    body=`<div class="split">
      <div class="panel"><h2>Create central or local payroll run</h2><p class="muted">Requires approved timesheets. Statutory deductions use illustrative tables (not actual government computations).</p><form id="hr-pay-form">
        <div class="split"><label>Legal employer<select name="employerEntityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id===employerId?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><label>Period (YYYY-MM)<input name="period" type="month" value="${esc(period)}" required></label></div>
        <label>Cutoff label<input name="cutoffLabel" required minlength="2" maxlength="20" value="01-15"></label>
        <label>Reason<textarea name="reason" required minlength="5" maxlength="500">Scheduled payroll batch calculation</textarea></label>
        <button class="primary" type="submit">Generate draft payroll run</button><p id="hr-pay-msg"></p>
      </form></div>
      <div class="panel"><h2>Submit external payroll summary</h2><p class="muted">For entities configured as external payroll. Reporting-only; prevents duplicate RDV runs.</p><form id="hr-ext-form">
        <div class="split"><label>Employer<select name="employerEntityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label><label>Period<input name="period" type="month" value="${esc(period)}" required></label></div>
        <div class="split"><label>Cutoff<input name="cutoffLabel" required value="01-15"></label><label>Staff count<input name="employeeCount" type="number" min="1" step="1" value="10" required></label></div>
        <div class="split"><label>Worked hours<input name="totalWorkedHours" type="number" min="0" step="1" value="800" required></label><label>Total labor cost (₱)<input name="costPesos" type="number" min="1" step="0.01" value="95000" required></label></div>
        <div class="split"><label>Reference<input name="referenceRef" required minlength="2" maxlength="100" placeholder="EXT-PAY-1201"></label><label>Declaration note<input name="declarationNote" required minlength="5" maxlength="300" value="Paid per external payroll summary"></label></div>
        <button type="submit">Submit summary report</button><p id="hr-ext-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>Payroll batch register (${runs.length})</h2>${table(['Run ID','Employer','Period','Mode','Staff','Gross ₱','Net ₱','Status','Action'],pRows,{rawCols:[8]})}<p id="pay-act-msg"></p></div>
    <div class="panel section"><h2>External payroll submissions (${extRuns.length})</h2>${table(['Report ID','Employer','Period','Staff','Hours','Labor cost ₱','Ref','Boundary'],extRows)}</div>`;
  }else if(hrState.tab==='kpi'){
    const tRows=templates.map(t=>[t.roleTitle,`v${t.version}`,t.effectiveDate,t.measures.map(m=>`${m.label} (${pct(m.weightBps)})`).join(', '),t.status,t.status==='draft'&&isHrAdmin?`<button class="primary" data-kpi-pub-t="${esc(t.id)}">Publish template</button>`:t.status]);
    const evRows=evals.map(e=>[e.period,e.employeeCode+' '+e.employeeName,e.roleTitle,`v${e.templateVersion}`,e.scoreBps===null?'Pending review':pct(e.scoreBps),e.status,e.employeeResponse?`${e.employeeResponse.action}: ${e.employeeResponse.note}`:'—',e.status==='draft'&&isHrAdmin?`<button class="primary" data-kpi-pub-e="${esc(e.id)}">Publish to RDV People</button>`:e.status]);
    const createTmplForm=isHrAdmin?`<div class="panel"><h2>New KPI template version</h2><p class="muted">Publishing syncs future evaluations prospectively while keeping historical published evaluations frozen. Weights must total 100%.</p><form id="hr-kpit-form">
      <div class="split"><label>Role title<select name="roleTitle">${cfg.roles.map(r=>`<option>${esc(r)}</option>`).join('')}</select></label><label>Effective date<input name="effectiveDate" type="date" min="${today()}" value="${today()}" required></label></div>
      <div class="split"><label>Measure 1 key / label<input name="m1Label" required value="Output attainment (%)"></label><label>Weight (%) / Target<input name="m1Target" type="number" min="1" value="95" required></label></div>
      <div class="split"><label>Measure 2 label (30%)<input name="m2Label" required value="Quality pass rate (%)"></label><label>Measure 2 target<input name="m2Target" type="number" min="1" value="98" required></label></div>
      <div class="split"><label>Measure 3 label (30%)<input name="m3Label" required value="Checklist & compliance (%)"></label><label>Measure 3 target<input name="m3Target" type="number" min="1" value="100" required></label></div>
      <label>Reason (M1=40%, M2=30%, M3=30%)<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
      <button type="submit">Save draft v2+ template</button><p id="hr-kpit-msg"></p>
    </form></div>`:'';
    body=`<div class="split">${createTmplForm}
      <div class="panel"><h2>Create employee KPI evaluation</h2><p class="muted">Automatically uses the active effective-dated published template for the employee's role. No automatic payroll penalty.</p><form id="hr-kpie-form">
        <div class="split"><label>Employee<select name="employeeId">${emps.map(e=>`<option value="${esc(e.id)}">${esc(e.code)} · ${esc(e.name)} (${esc(e.roleTitle)})</option>`).join('')}</select></label><label>Period (YYYY-MM)<input name="period" type="month" value="${esc(period)}" required></label></div>
        <div class="split"><label>Evaluation date<input name="evaluationDate" type="date" value="${today()}" required></label><label>Actuals JSON (key: integer)<input name="actualsJson" required value='{"attainment":94,"quality":99,"waste":25,"checklist":95}'></label></div>
        <label>Supervisor feedback<textarea name="feedback" required minlength="3" maxlength="400">Solid shift performance and quality compliance</textarea></label>
        <button class="primary" type="submit">Score draft evaluation</button><p id="hr-kpie-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>KPI templates & versions (${templates.length})</h2>${table(['Role','Ver','Effective','Measures','Status','Action'],tRows,{rawCols:[5],wrapCols:[3]})}<p id="kpit-act-msg"></p></div>
    <div class="panel section"><h2>KPI evaluations (${evals.length})</h2>${table(['Period','Employee','Role','Template','Score','Status','Employee response','Action'],evRows,{rawCols:[7],wrapCols:[6]})}<p id="kpie-act-msg"></p></div>`;
  }else if(hrState.tab==='recruit'&&isHrAdmin){
    const empBreakdownRows=(hrAnalytics?.byEmployer||[]).map(x=>[x.employerName,String(x.headcount),String(x.activeCount),peso(x.avgHourlyRateCentavos)]);
    const jRows=jobs.map(j=>[j.title,entName(j.employerEntityId),j.workplaceType==='branch'?(cfg.branches.find(b=>b.id===j.workplaceId)?.name||j.workplaceId):entName(j.workplaceId),`${j.remainingOpenings}/${j.openings}`,peso(j.hourlyRateCentavos)+'/h',j.status]);
    const aRows=applicants.map(a=>{
      const act=a.stage==='hired'
        ?badge(`Hired (${a.hiredEmployeeId})`,'ok')
        :(a.stage==='offer'
          ?`<button class="primary" data-app-hire="${esc(a.id)}">Hire to Directory</button> <button class="danger" data-app-stage="${esc(a.id)}" data-next="rejected">Reject</button>`
          :`<button data-app-stage="${esc(a.id)}" data-next="interview">Interview</button> <button class="primary" data-app-stage="${esc(a.id)}" data-next="offer">Move to Offer</button> <button class="danger" data-app-stage="${esc(a.id)}" data-next="rejected">Reject</button>`);
      return [a.fullName,a.jobTitle,entName(a.employerEntityId),a.contactNote||'—',a.stage,act];
    });
    const st=hrAnalytics?.applicantsByStage||{applied:0,screening:0,interview:0,offer:0,hired:0,rejected:0};
    body=`<div class="grid">
      ${metric('Active employees',hrAnalytics?.activeEmployees??emps.length,`${hrAnalytics?.totalEmployees??emps.length} total headcount`)}
      ${metric('Open job requisitions',hrAnalytics?.openJobsCount??0,`Pipeline: ${st.applied} applied · ${st.interview} interview · ${st.offer} offer`)}
      ${metric('Punches today',hrAnalytics?.punchesToday??0,'Attendance kiosk & HR punches')}
      ${metric('Avg KPI score',hrAnalytics?.avgKpiScoreBps!==null&&hrAnalytics?.avgKpiScoreBps!==undefined?pct(hrAnalytics.avgKpiScoreBps):'—',`${hrAnalytics?.publishedKpiCount??0} published reviews`)}
    </div>
    <div class="panel section"><h2>Workforce breakdown by legal employer</h2>${table(['Legal Employer','Headcount','Active','Avg Hourly Rate'],empBreakdownRows)}</div>
    <div class="split section">
      <div class="panel"><h2>Post job opening</h2><form id="hr-job-form">
        <div class="split"><label>Job title<select name="title">${cfg.roles.map(r=>`<option>${esc(r)}</option>`).join('')}</select></label><label>Openings<input name="openings" type="number" min="1" max="50" value="2" required></label></div>
        <div class="split"><label>Legal employer<select name="employerEntityId">${cfg.entities.map(e=>`<option value="${esc(e.id)}" ${e.id==='commissary'?'selected':''}>${esc(e.name)}</option>`).join('')}</select></label><label>Hourly rate (₱)<input name="ratePesos" type="number" min="1" step="0.01" value="110.00" required></label></div>
        <div class="split"><label>Workplace type<select name="workplaceType"><option value="branch">Branch</option><option value="entity">Central entity</option></select></label><label>Workplace ID<select name="workplaceId">${cfg.branches.map(b=>`<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}${cfg.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label></div>
        <label>Requisition reason<input name="reason" required minlength="5" maxlength="500" value="Approved store staffing requisition"></label>
        <button class="primary" type="submit">Create job posting</button><p id="hr-job-msg"></p>
      </form></div>
      <div class="panel"><h2>Add job applicant</h2><form id="hr-app-form">
        <label>Open requisition<select name="jobId">${jobs.filter(j=>j.status==='open').map(j=>`<option value="${esc(j.id)}">${esc(j.title)} (${esc(j.workplaceId)} · ${j.remainingOpenings} left)</option>`).join('')||'<option value="">No open jobs yet</option>'}</select></label>
        <div class="split"><label>Candidate full name<input name="fullName" required minlength="2" maxlength="80" placeholder="Marco Reyes"></label><label>Contact note (optional)<input name="contactNote" maxlength="120" placeholder="Referred by shift lead"></label></div>
        <button class="primary" type="submit" ${jobs.some(j=>j.status==='open')?'':'disabled'}>Add applicant</button><p id="hr-app-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>Job requisitions (${jobs.length})</h2>${table(['Title','Legal Employer','Workplace','Remaining','Rate','Status'],jRows)}</div>
    <div class="panel section"><h2>Applicant pipeline (${applicants.length})</h2>${table(['Candidate','Job','Employer','Note','Stage','Action'],aRows,{rawCols:[5]})}<p id="hr-app-act-msg"></p></div>`;
  }

  shell(`${tabBar}${body}`);

  document.querySelectorAll('[data-htab]').forEach(b=>b.onclick=()=>{hrState.tab=b.dataset.htab;navigate('hr');});
  document.querySelector('#hr-pol-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-pol-msg');
    try{await api(`hr/policies/${encodeURIComponent(f.get('entityId'))}`,{payrollMode:f.get('payrollMode'),headOfficeSharing:f.get('headOfficeSharing'),reason:f.get('reason')});await navigate('hr');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#hr-emp-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-emp-msg');
    try{await api('hr/employees',{id:f.get('id'),code:f.get('code'),name:f.get('name'),roleTitle:f.get('roleTitle'),employerEntityId:f.get('employerEntityId'),workplaceType:f.get('workplaceType'),workplaceId:f.get('workplaceId'),hourlyRateCentavos:Math.round(Number(f.get('ratePesos'))*100),pin:f.get('pin'),...(f.get('accountId')?{accountId:f.get('accountId')}:{}),reason:f.get('reason')});await navigate('hr');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  bindCameraKiosk('#kiosk-form','#kiosk-msg','hr','HR-KIOSK-01');
  document.querySelectorAll('[data-view-photo]').forEach(b=>b.onclick=()=>{hrState.photoPunchId=b.dataset.viewPhoto;navigate('hr');});
  document.querySelector('#close-photo')?.addEventListener('click',()=>{hrState.photoPunchId='';navigate('hr');});

  document.querySelector('#hr-ts-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-ts-msg');
    try{await api('hr/timesheets/build',{employeeId:f.get('employeeId'),periodStart:f.get('periodStart'),periodEnd:f.get('periodEnd')});await navigate('hr');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-ts-app]').forEach(b=>b.onclick=async()=>{
    const mins=Number(prompt('Approved regular minutes',b.dataset.reg));if(!Number.isInteger(mins)||mins<0)return;
    const ot=Number(prompt('Approved OT minutes',b.dataset.ot||'0'));if(!Number.isInteger(ot)||ot<0)return;
    const reason=prompt('Approval note (5+ chars)','Verified attendance and break deductions');if(!reason)return;
    try{await api(`hr/timesheets/${encodeURIComponent(b.dataset.tsApp)}/approve`,{approvedRegularMinutes:mins,approvedOtMinutes:ot,reason});await navigate('hr');}
    catch(err){document.querySelector('#ts-act-msg').className='error';document.querySelector('#ts-act-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-corr-app]').forEach(b=>b.onclick=async()=>{
    try{await api(`hr/corrections/${encodeURIComponent(b.dataset.corrApp)}/approve`,{});await navigate('hr');}
    catch(err){document.querySelector('#corr-msg').className='error';document.querySelector('#corr-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-corr-rej]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Rejection reason (5+ chars)');if(!reason)return;
    try{await api(`hr/corrections/${encodeURIComponent(b.dataset.corrRej)}/reject`,{reason});await navigate('hr');}
    catch(err){document.querySelector('#corr-msg').className='error';document.querySelector('#corr-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-req-dec]').forEach(b=>b.onclick=async()=>{
    const st=b.dataset.st,reason=st==='rejected'?prompt('Rejection reason (5+ chars)'):'Approved';
    if(st==='rejected'&&!reason)return;
    try{await api(`hr/requests/${encodeURIComponent(b.dataset.reqDec)}/decide`,{status:st,reason});await navigate('hr');}
    catch(err){document.querySelector('#req-msg').className='error';document.querySelector('#req-msg').textContent=err.message;}
  });

  document.querySelector('#hr-pay-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-pay-msg');
    try{await api('hr/payroll-runs',{employerEntityId:f.get('employerEntityId'),period:f.get('period'),cutoffLabel:f.get('cutoffLabel'),reason:f.get('reason')});await navigate('hr');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#hr-ext-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-ext-msg');
    try{await api('hr/external-payroll-reports',{employerEntityId:f.get('employerEntityId'),period:f.get('period'),cutoffLabel:f.get('cutoffLabel'),employeeCount:Number(f.get('employeeCount')),totalWorkedHours:Number(f.get('totalWorkedHours')),totalLaborCostCentavos:Math.round(Number(f.get('costPesos'))*100),referenceRef:f.get('referenceRef'),declarationNote:f.get('declarationNote')});await navigate('hr');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-pay-app]').forEach(b=>b.onclick=async()=>{
    try{await api(`hr/payroll-runs/${encodeURIComponent(b.dataset.payApp)}/approve`,{});await navigate('hr');}
    catch(err){document.querySelector('#pay-act-msg').className='error';document.querySelector('#pay-act-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-pay-rel]').forEach(b=>b.onclick=async()=>{
    try{await api(`hr/payroll-runs/${encodeURIComponent(b.dataset.payRel)}/release`,{});await navigate('hr');}
    catch(err){document.querySelector('#pay-act-msg').className='error';document.querySelector('#pay-act-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-pay-gl]').forEach(b=>b.onclick=async()=>{
    try{await api(`hr/payroll-runs/${encodeURIComponent(b.dataset.payGl)}/post-finance`,{});await navigate('hr');}
    catch(err){document.querySelector('#pay-act-msg').className='error';document.querySelector('#pay-act-msg').textContent=err.message;}
  });

  document.querySelector('#hr-kpit-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-kpit-msg');
    try{
      await api('hr/kpi/templates',{
        roleTitle:f.get('roleTitle'),effectiveDate:f.get('effectiveDate'),reason:f.get('reason'),
        measures:[
          {key:'m1',label:f.get('m1Label'),weightBps:4000,targetValue:Number(f.get('m1Target')),direction:'higher'},
          {key:'m2',label:f.get('m2Label'),weightBps:3000,targetValue:Number(f.get('m2Target')),direction:'higher'},
          {key:'m3',label:f.get('m3Label'),weightBps:3000,targetValue:Number(f.get('m3Target')),direction:'higher'}
        ]
      });
      await navigate('hr');
    }catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-kpi-pub-t]').forEach(b=>b.onclick=async()=>{
    try{await api(`hr/kpi/templates/${encodeURIComponent(b.dataset.kpiPubT)}/publish`,{});await navigate('hr');}
    catch(err){document.querySelector('#kpit-act-msg').className='error';document.querySelector('#kpit-act-msg').textContent=err.message;}
  });
  document.querySelector('#hr-kpie-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-kpie-msg');
    try{await api('hr/kpi/evaluations',{employeeId:f.get('employeeId'),period:f.get('period'),evaluationDate:f.get('evaluationDate'),actuals:JSON.parse(f.get('actualsJson')),feedback:f.get('feedback')});await navigate('hr');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-kpi-pub-e]').forEach(b=>b.onclick=async()=>{
    try{await api(`hr/kpi/evaluations/${encodeURIComponent(b.dataset.kpiPubE)}/publish`,{});await navigate('hr');}
    catch(err){document.querySelector('#kpie-act-msg').className='error';document.querySelector('#kpie-act-msg').textContent=err.message;}
  });
  document.querySelector('#hr-job-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-job-msg');
    try{await api('hr/jobs',{title:f.get('title'),employerEntityId:f.get('employerEntityId'),workplaceType:f.get('workplaceType'),workplaceId:f.get('workplaceId'),openings:Number(f.get('openings')),hourlyRateCentavos:Math.round(Number(f.get('ratePesos'))*100),reason:f.get('reason')});await navigate('hr');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#hr-app-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#hr-app-msg');
    try{await api('hr/applicants',{jobId:f.get('jobId'),fullName:f.get('fullName'),contactNote:f.get('contactNote')});await navigate('hr');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-app-stage]').forEach(b=>b.onclick=async()=>{
    try{await api(`hr/applicants/${encodeURIComponent(b.dataset.appStage)}/stage`,{stage:b.dataset.next,note:`Moved to ${b.dataset.next}`});await navigate('hr');}
    catch(err){const p=document.querySelector('#hr-app-act-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-app-hire]').forEach(b=>b.onclick=async()=>{
    const suffix=Math.random().toString(36).slice(2,5);
    const employeeId=prompt('New Employee ID (lowercase letters/digits/dashes)',`emp-${suffix}`);if(!employeeId)return;
    const employeeCode=prompt('New Employee Code',`EMP-${suffix.toUpperCase()}`);if(!employeeCode)return;
    const pin=prompt('Initial 4-8 digit kiosk PIN','4567');if(!pin)return;
    try{await api(`hr/applicants/${encodeURIComponent(b.dataset.appHire)}/hire`,{employeeId,employeeCode,pin,reason:'Completed hiring approval and onboarding'});await navigate('hr');}
    catch(err){const p=document.querySelector('#hr-app-act-msg');p.className='error';p.textContent=err.message;}
  });
}

async function peopleView(){
  const d=await api('people/me');
  const emp=d.profile;
  const hrs=m=>(m===null||m===undefined)?'Pending':(m/60).toFixed(2)+' h';
  const latestKpi=d.kpiEvaluations[0];
  const totRendered=d.timesheets.reduce((s,t)=>s+t.renderedMinutes,0);
  const totApproved=d.timesheets.reduce((s,t)=>s+(t.approvedRegularMinutes||0)+(t.approvedOtMinutes||0),0);

  const tabBar=`<div class="tabs">
    <button class="${peopleState.tab==='dashboard'?'active':''}" data-ptab="dashboard">My Dashboard</button>
    <button class="${peopleState.tab==='kpis'?'active':''}" data-ptab="kpis">My KPIs (${d.kpiEvaluations.length})</button>
    <button class="${peopleState.tab==='attendance'?'active':''}" data-ptab="attendance">My Attendance & Schedule</button>
    <button class="${peopleState.tab==='requests'?'active':''}" data-ptab="requests">My Hours & Requests</button>
    <button class="${peopleState.tab==='payslips'?'active':''}" data-ptab="payslips">My Payslips (${d.payslips.length})</button>
  </div>`;

  let body='';
  if(peopleState.tab==='dashboard'){
    body=`<div class="grid">
      ${metric('Published KPI',latestKpi?pct(latestKpi.scoreBps):'None published',latestKpi?`${latestKpi.period} (v${latestKpi.templateVersion})`:'Draft reviews hidden')}
      ${metric('Rendered hours',hrs(totRendered),'Actual punches net of breaks')}
      ${metric('Approved hours',hrs(totApproved),'Manager/HR approved')}
      ${metric('Released payslips',String(d.payslips.length),'Own employer-released only')}
    </div>
    <div class="panel section"><h2>My profile & employment scope</h2>${table(['Employee code','Name','Role','Employer','Status'],[[emp.code,emp.name,emp.roleTitle,emp.employerEntityId,emp.status]])}</div>`;
  }else if(peopleState.tab==='kpis'){
    const kpiCards=d.kpiEvaluations.length?d.kpiEvaluations.map(ev=>`<div class="panel section">
      <div class="row"><h3>${esc(ev.period)} · Template v${ev.templateVersion}</h3>${badge('Published', 'ok')}<b class="right">${esc(pct(ev.scoreBps))}</b></div>
      <p class="muted">Feedback: ${esc(ev.feedback)} · No automatic payroll penalty applies.</p>
      ${table(['Measure','Weight','Target','Actual','Score'],ev.results.map(r=>[r.label,pct(r.weightBps),String(r.targetValue),String(r.actualValue),pct(r.scoreBps)]))}
      <div class="row section">${ev.employeeResponse?badge(`Responded (${ev.employeeResponse.action}): ${ev.employeeResponse.note}`,'purple'):`<button class="primary" data-pkpi-ack="${esc(ev.id)}">Acknowledge score</button> <button data-pkpi-rev="${esc(ev.id)}">Request KPI review</button>`}</div>
    </div>`).join(''):'<div class="panel"><p class="muted">No published KPI evaluations yet. Draft evaluations are hidden from self-service.</p></div>';
    body=`${kpiCards}<p id="pkpi-msg"></p>`;
  }else if(peopleState.tab==='attendance'){
    const schedDays=d.schedule?Object.entries(d.schedule.days).map(([day,s])=>[day.toUpperCase(),s.restDay?'Rest day':`${s.startTime}–${s.endTime}`,`${s.unpaidBreakMinutes}m`,hrs(s.scheduledMinutes)]):[];
    body=`<div class="panel"><h2>My published weekly schedule (${esc(d.schedule?.weekStart||'—')})</h2>${table(['Day','Shift','Break','Scheduled'],schedDays)}</div>
    <div class="panel section"><h2>My recorded punches (read-only)</h2>${table(['Date','Time','Type','Device','Photo'],d.punches.map(p=>[p.workDate,manilaTime(p.timestamp),p.type,p.deviceId,p.hasPhoto?'Captured':'Fallback']))}</div>
    <div class="panel section"><h2>Submit attendance correction request</h2><form id="p-corr-form">
      <div class="split"><label>Work date<input name="workDate" type="date" value="${today()}" required></label><label>Correction type<select name="correctionType"><option value="missing-out">Missing clock-out</option><option value="missing-in">Missing clock-in</option><option value="adjust-break">Adjust break minutes</option></select></label></div>
      <div class="split"><label>Proposed time (HH:MM, for missing punch)<input name="timeHhMm" value="17:00" pattern="\\d{2}:\\d{2}"></label><label>Proposed break min (if adjust-break)<input name="breakMin" type="number" min="0" max="240" value="60"></label></div>
      <label>Reason<textarea name="reason" required minlength="5" maxlength="500" placeholder="Kiosk offline during exit"></textarea></label>
      <button class="primary" type="submit">Submit correction</button><p id="p-corr-msg"></p>
    </form></div>`;
  }else if(peopleState.tab==='requests'){
    body=`<div class="panel"><h2>My rendered vs approved hours</h2>${table(['Period range','Scheduled','Rendered','Approved regular','Approved OT','Status'],d.timesheets.map(t=>[`${t.periodStart}..${t.periodEnd}`,hrs(t.scheduledMinutes),hrs(t.renderedMinutes),hrs(t.approvedRegularMinutes),t.approvedOtMinutes===null?'Pending':hrs(t.approvedOtMinutes),t.status]))}</div>
    <div class="panel section"><h2>Submit leave or overtime request</h2><form id="p-req-form">
      <div class="split"><label>Kind<select name="kind"><option value="leave">Leave</option><option value="overtime">Overtime</option></select></label><label>Work date<input name="workDate" type="date" value="${today()}" required></label></div>
      <label>Duration (minutes, 15–960)<input name="minutes" type="number" min="15" max="960" step="15" value="120" required></label>
      <label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
      <button class="primary" type="submit">Submit request</button><p id="p-req-msg"></p>
    </form></div>
    <div class="panel section"><h2>My submitted requests & corrections</h2>${table(['Date','Kind / Type','Detail','Status'],[...d.requests.map(r=>[r.workDate,r.kind,`${r.minutes}m · ${r.reason}`,r.status]),...d.corrections.map(c=>[c.workDate,c.correctionType,c.reason,c.status])],{wrapCols:[2]})}</div>`;
  }else if(peopleState.tab==='payslips'){
    body=`<div class="panel"><h2>My released payslips</h2><p class="muted">Only payslips formally released by your legal employer appear here. Illustrative deductions only.</p>
    ${table(['Period','Cutoff','Employer','Regular','OT','Gross ₱','Deductions ₱','Net pay ₱','Print'],d.payslips.map((p,idx)=>[p.period,p.cutoffLabel,p.employerEntityId,hrs(p.approvedRegularMin),hrs(p.approvedOtMin),peso(p.grossCentavos),peso(p.deductionsCentavos),peso(p.netPayCentavos),`<button type="button" data-print-slip="${idx}">Print Payslip</button>`]),{rawCols:[8]})}</div>`;
  }

  shell(`${tabBar}${body}`);
  document.querySelectorAll('[data-ptab]').forEach(b=>b.onclick=()=>{peopleState.tab=b.dataset.ptab;navigate('people');});
  document.querySelectorAll('[data-pkpi-ack]').forEach(b=>b.onclick=async()=>{
    try{await api(`people/kpi/${encodeURIComponent(b.dataset.pkpiAck)}/respond`,{action:'acknowledge',note:'Score reviewed and acknowledged'});await navigate('people');}
    catch(err){document.querySelector('#pkpi-msg').className='error';document.querySelector('#pkpi-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-pkpi-rev]').forEach(b=>b.onclick=async()=>{
    const note=prompt('Explain KPI discrepancy or uncontrollable cause (5+ chars)');if(!note)return;
    try{await api(`people/kpi/${encodeURIComponent(b.dataset.pkpiRev)}/respond`,{action:'request-review',note});await navigate('people');}
    catch(err){document.querySelector('#pkpi-msg').className='error';document.querySelector('#pkpi-msg').textContent=err.message;}
  });
  document.querySelector('#p-corr-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#p-corr-msg');
    const cType=f.get('correctionType'),wd=f.get('workDate');
    try{
      await api('hr/corrections',{employeeId:emp.id,workDate:wd,correctionType:cType,...(cType==='adjust-break'?{proposedBreakMinutes:Number(f.get('breakMin'))}:{proposedTimestamp:`${wd}T${f.get('timeHhMm')}:00+08:00`}),reason:f.get('reason')});
      await navigate('people');
    }catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#p-req-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#p-req-msg');
    try{await api('hr/requests',{employeeId:emp.id,kind:f.get('kind'),workDate:f.get('workDate'),minutes:Number(f.get('minutes')),reason:f.get('reason')});await navigate('people');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-print-slip]').forEach(b=>b.onclick=()=>{
    const ps=d.payslips[Number(b.dataset.printSlip)];if(!ps)return;
    openPrintPreview({title:`Payslip · ${ps.period} (${ps.cutoffLabel})`,bodyHtml:`<div class="p-doc-head"><div><h2>Employee Payslip Statement</h2><small>Employee: ${esc(emp.code)} · ${esc(emp.name)}</small></div><div><b>Employer: ${esc(ps.employerEntityId)}</b></div></div>${table(['Item','Detail'],[['Pay period',`${ps.period} (${ps.cutoffLabel})`],['Regular hours',hrs(ps.approvedRegularMin)],['Overtime hours',hrs(ps.approvedOtMin)],['Gross pay',peso(ps.grossCentavos)],['Illustrative deductions',peso(ps.deductionsCentavos)],['Net pay',peso(ps.netPayCentavos)]])}<p class="muted section">RDV People Self-Service · Local sample statutory tables (not BIR/SSS certified).</p>`});
  });
}

async function cafeView(){
  const roles=me.user.roles;
  const isSells=roles.some(r=>['manager','cashier'].includes(r));
  const isManager=roles.includes('manager');
  const isKitchenOnly=roles.includes('kitchen')&&!isSells&&!roles.includes('gm')&&!roles.includes('superadmin');
  const isAdminOrGm=!isSells&&roles.some(r=>['gm','superadmin'].includes(r));

  if(isKitchenOnly){
    await kitchenOnlyView();
    return;
  }
  if(isAdminOrGm){
    await cafeOversightView();
    return;
  }
  await posWorkspaceView(isManager);
}

function getOffSnap(branchId){return offlineDb.getSnap(branchId);}
function saveOffSnap(branchId,snap){offlineDb.saveSnap(branchId,snap);}
function getOffQueue(branchId){return offlineDb.getQueue(branchId);}
function saveOffQueue(branchId,q){offlineDb.saveQueue(branchId,q);}
function getOffKds(branchId){return offlineDb.getKds(branchId);}
function saveOffKds(branchId,t){offlineDb.saveKds(branchId,t);}
function getOffLogs(branchId){return offlineDb.getLogs(branchId);}
function saveOffLogs(branchId,logs){offlineDb.saveLogs(branchId,logs);}
function appendOffLog(branchId,terminalId,eventType,summary,payload={}){
  return offlineDb.appendLog(branchId,{
    clientEventId:`log-${Date.now().toString(36)}-${crypto.randomUUID().slice(0,8)}`,
    branchId,
    ...(terminalId?{terminalId}:{}),
    eventType,
    clientCapturedAt:new Date().toISOString(),
    businessDate:today(),
    summary:String(summary||'Offline tablet event').slice(0,240),
    payload
  });
}

async function syncOfflineBranch(branchId,terminalId){
  let syncedSales=0,replayedSales=0,heldSales=0,staleSnapshot=false;
  while(true){
    const q=getOffQueue(branchId);
    if(!q.length)break;
    const chunk=q.slice(0,25);
    const res=await api('pos/offline-sync',{branchId,...(terminalId?{terminalId}:{}),snapshot:getOffSnap(branchId),events:chunk});
    syncedSales+=res.syncedCount||0;
    replayedSales+=res.replayedCount||0;
    heldSales+=res.heldCount||0;
    if(res.staleSnapshot)staleSnapshot=true;
    const doneIds=new Set((res.results||[]).map(x=>x.saleId));
    saveOffQueue(branchId,q.filter(x=>!doneIds.has(x.saleId)));
    saveOffKds(branchId,getOffKds(branchId).filter(x=>!doneIds.has(x.saleId)));
    if(!doneIds.size)break;
  }
  let syncedLogs=0;
  while(true){
    const logs=getOffLogs(branchId);
    if(!logs.length)break;
    const chunk=logs.slice(0,50);
    const res=await api('pos/offline-logs',{branchId,...(terminalId?{terminalId}:{}),logs:chunk});
    syncedLogs+=(res.syncedCount||0)+(res.replayedCount||0);
    const doneIds=new Set((res.results||[]).map(x=>x.clientEventId));
    saveOffLogs(branchId,logs.filter(x=>!doneIds.has(x.clientEventId)));
    if(!doneIds.size)break;
  }
  return {syncedSales,replayedSales,heldSales,syncedLogs,staleSnapshot};
}

function offlineColdStartPosView(cachedTerm){
  const branchId=cachedTerm.branchId;
  const snap=getOffSnap(branchId);
  if(!snap){login();return;}
  const branchName=snap.branchName||cachedTerm.branchName||branchId;
  const items=(snap.items||[]).filter(i=>i.type==='finished');
  const priceOf=id=>{const p=(snap.prices||[]).filter(x=>x.itemId===id&&x.status==='published').sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||b.version-a.version)[0];return p?p.priceCentavos:0;};
  const itemName=id=>(snap.items||[]).find(i=>i.id===id)?.name||id;
  const q=getOffQueue(branchId);
  const logs=getOffLogs(branchId);
  const r=cafeState.lastReceipt;
  const rCard=r?`<div class="receipt-box"><div class="row"><b>Offline receipt captured · ${esc(peso(r.totalCentavos))}</b>${badge('Cash','ok')}${r.discountCentavos?badge(`Discount -${peso(r.discountCentavos)}`,'purple'):''}${badge('UNSYNCED · OFFLINE TABLET','warn')}<button type="button" class="primary right" id="cs-bt-print">Print 58mm BT</button><button type="button" id="cs-dismiss">Dismiss</button></div><p class="my-6">Receipt: <code>${esc(r.localReceiptNo)} (${esc(r.saleId)})</code></p></div>`:'';
  app.innerHTML=`<div class="main"><div class="top"><span><b>RAAN DAY VU · Offline Cold-Start POS</b> (${esc(branchName)})</span><div class="row">${badge(`Queued Sales: ${q.length}`,'warn')}${badge(`Queued Logs: ${logs.length}`,'purple')}<button type="button" id="cs-bt-connect">Connect 58mm BT</button><button type="button" class="primary" id="cs-online-login">Sign In & Sync Online</button></div></div>
  ${rCard}
  <div class="panel mb-14"><div class="row">${badge('OFFLINE STANDALONE MODE','warn')}<small class="muted">${esc(btPrinter.statusSummary())} · Snapshot ${esc(snap.snapshotId)}</small></div><p id="cs-bt-msg" class="muted my-6">${esc(cafeState.btStatus)}</p></div>
  <div class="pos-split">
    <div class="panel"><h2>Menu (Cached Offline)</h2><label>Line modifier<input id="cs-mod" maxlength="120" placeholder="e.g. Less sweet"></label><div class="pos-grid">${items.map(i=>`<button class="pos-card" data-cs-add="${esc(i.id)}">${badge((i.station||'bar').toUpperCase(),'purple')}<b>${esc(i.name)}</b><span class="price">${esc(peso(priceOf(i.id)))}</span></button>`).join('')}</div></div>
    <div class="panel"><h2>Offline Cash Ticket</h2><div id="cs-cart"></div>
      <label>Discount (Max 50% · Tax Not Configured)<select id="cs-disc"><option value="none" ${cafeState.discountKey==='none'?'selected':''}>No discount</option><option value="promo10" ${cafeState.discountKey==='promo10'?'selected':''}>Promo 10% (promo-pct)</option><option value="sc20" ${cafeState.discountKey==='sc20'?'selected':''}>Senior / PWD 20% Preview</option><option value="fixed20" ${cafeState.discountKey==='fixed20'?'selected':''}>Fixed ₱20 Off (min ₱40)</option></select></label>
      <div class="row my-8"><button type="button" data-cs-quick="exact">Exact</button><button type="button" data-cs-quick="20000">₱200</button><button type="button" data-cs-quick="50000">₱500</button></div>
      <label>Cash received (₱)<input id="cs-tender" type="number" min="0" step="0.01"></label>
      <p id="cs-chg" class="muted"></p>
      <button id="cs-charge" class="primary" disabled>Save Offline Cash Sale</button>
    </div>
  </div></div>`;
  const subOf=()=>cafeState.cart.reduce((t,l)=>t+priceOf(l.itemId)*l.qty,0);
  const discOf=sub=>{
    if(sub<=0)return null;
    if(cafeState.discountKey==='promo10')return {type:'promo-pct',bps:1000,referenceCode:'PROMO10',reason:'Offline Promo 10%'};
    if(cafeState.discountKey==='sc20')return {type:'senior-pwd-preview',bps:2000,referenceCode:'SC-PREVIEW',reason:'Offline Senior/PWD 20% preview'};
    if(cafeState.discountKey==='fixed20'&&sub>=4000)return {type:'fixed',amountCentavos:2000,referenceCode:'FIXED20',reason:'Offline Fixed PHP 20'};
    return null;
  };
  const discAmtOf=(s,d)=>!d?0:(d.type==='fixed'?d.amountCentavos:Math.floor((s*d.bps+5000)/10000));
  const netOf=()=>{const s=subOf();return s-discAmtOf(s,discOf(s));};
  const drawCs=()=>{
    const s=subOf(),d=discOf(s),da=discAmtOf(s,d),t=s-da;
    document.querySelector('#cs-cart').innerHTML=`<div class="tablewrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th><th></th></tr></thead><tbody>${cafeState.cart.map((l,idx)=>`<tr><td>${esc(itemName(l.itemId))}</td><td>${l.qty}</td><td>${esc(peso(priceOf(l.itemId)*l.qty))}</td><td><button data-cs-dec="${idx}">−</button> <button data-cs-inc="${idx}">+</button></td></tr>`).join('')||'<tr><td colspan="4">Cart is empty.</td></tr>'}</tbody></table></div><p><b>Net Total ${esc(peso(t))}</b>${da>0?` (Disc −${esc(peso(da))})`:''}</p>`;
    const tendered=Math.round(Number(document.querySelector('#cs-tender').value||0)*100);
    document.querySelector('#cs-chg').textContent=t>0&&tendered>=t?`Change ${peso(tendered-t)}`:'';
    document.querySelector('#cs-charge').disabled=!(t>0&&tendered>=t);
    document.querySelectorAll('[data-cs-dec]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.csDec);cafeState.cart[i].qty-=1;if(cafeState.cart[i].qty<=0)cafeState.cart.splice(i,1);drawCs();});
    document.querySelectorAll('[data-cs-inc]').forEach(b=>b.onclick=()=>{cafeState.cart[Number(b.dataset.csInc)].qty+=1;drawCs();});
  };
  document.querySelectorAll('[data-cs-add]').forEach(b=>b.onclick=()=>{const m=(document.querySelector('#cs-mod').value||'').trim();const ex=cafeState.cart.find(l=>l.itemId===b.dataset.csAdd&&(l.modifiers||'')===m);if(ex)ex.qty+=1;else cafeState.cart.push({itemId:b.dataset.csAdd,qty:1,...(m?{modifiers:m}:{})});drawCs();});
  document.querySelector('#cs-disc').onchange=e=>{cafeState.discountKey=e.target.value;drawCs();};
  document.querySelector('#cs-tender').oninput=drawCs;
  document.querySelectorAll('[data-cs-quick]').forEach(b=>b.onclick=()=>{const v=b.dataset.csQuick==='exact'?netOf():Number(b.dataset.csQuick);document.querySelector('#cs-tender').value=(v/100).toFixed(2);drawCs();});
  document.querySelector('#cs-online-login').onclick=()=>{cafeState.offlineOnlyBoot=false;login();};
  document.querySelector('#cs-dismiss')?.addEventListener('click',()=>{cafeState.lastReceipt=null;offlineColdStartPosView(cachedTerm);});
  document.querySelector('#cs-bt-connect').onclick=async()=>{
    try{const dev=await btPrinter.connect();cafeState.btStatus=`Connected ${dev.name}`;offlineColdStartPosView(cachedTerm);}
    catch(err){document.querySelector('#cs-bt-msg').textContent=err.message;}
  };
  document.querySelector('#cs-bt-print')?.addEventListener('click',async()=>{
    try{
      const job=await btPrinter.printReceipt(cafeState.lastReceipt,{branchName,itemLabel:itemName,openDrawer:true});
      appendOffLog(branchId,cachedTerm.terminalId,'receipt.print',`58mm BT printed offline receipt ${cafeState.lastReceipt.localReceiptNo}`,{bytes:job.byteLength,mode:job.mode});
      cafeState.btStatus=`Printed ${job.byteLength} B (${job.mode})`;offlineColdStartPosView(cachedTerm);
    }catch(err){appendOffLog(branchId,cachedTerm.terminalId,'printer.error',err.message);document.querySelector('#cs-bt-msg').textContent=err.message;}
  });
  document.querySelector('#cs-charge').onclick=()=>{
    const sub=subOf(),disc=discOf(sub),discAmt=discAmtOf(sub,disc),net=sub-discAmt;
    const tendered=Math.round(Number(document.querySelector('#cs-tender').value||0)*100);
    const queue=getOffQueue(branchId);
    const saleId='off-'+crypto.randomUUID().slice(0,12);
    const localReceiptNo=`OFF-${today().replace(/-/g,'')}-${String(queue.length+1).padStart(3,'0')}`;
    const nowIso=new Date().toISOString();
    const lines=cafeState.cart.map(l=>({...l,itemName:itemName(l.itemId),lineTotalCentavos:priceOf(l.itemId)*l.qty}));
    queue.push({saleId,localReceiptNo,clientCapturedAt:nowIso,businessDate:today(),...(cachedTerm.terminalId?{terminalId:cachedTerm.terminalId}:{}),orderType:'takeaway',lines:cafeState.cart,...(disc?{discount:disc}:{}),clientTotalCentavos:net,payment:{method:'cash',tenderedCentavos:tendered}});
    saveOffQueue(branchId,queue);
    cafeState.lastReceipt={saleId,localReceiptNo,branchId,soldAt:nowIso,offlineUnsynced:true,lines,subtotalCentavos:sub,discountCentavos:discAmt,totalCentavos:net,payment:{method:'cash',tenderedCentavos:tendered,changeCentavos:Math.max(0,tendered-net)}};
    cafeState.cart=[];cafeState.discountKey='none';
    offlineColdStartPosView(cachedTerm);
  };
  drawCs();
}

function renderOrderBoard(metrics){
  const prep=metrics?.displayBoard?.preparing||[];
  const ready=metrics?.displayBoard?.ready||[];
  return `<div class="split mb-14">
    <div class="panel"><h2>Preparing (${prep.length})</h2><div class="row">${prep.map(x=>badge(`${x.ticketNo} · ${x.orderType}`,'warn')).join(' ')||'<span class="muted">None preparing.</span>'}</div></div>
    <div class="panel"><h2>Ready for Pickup (${ready.length}) · Avg prep ${esc(String(metrics?.avgPrepSeconds??0))}s</h2><div class="row">${ready.map(x=>badge(`${x.ticketNo} · READY`,'ok')).join(' ')||'<span class="muted">None waiting for pickup.</span>'}</div></div>
  </div>`;
}

function renderKdsCards(tickets){
  if(!tickets.length)return '<div class="panel"><p class="muted">No tickets in queue.</p></div>';
  return `<div class="kds-grid">${tickets.map(t=>{
    const mins=elapsedMin(t.createdAt);
    const over=t.status==='open'&&mins>=10;
    let actionHtml='';
    if(t.status==='open'){
      actionHtml=t.offlineLocal
        ?`<button class="primary" data-prepare="${esc(t.id)}">Mark Ready</button>`
        :`<div class="row"><button data-start="${esc(t.id)}">Start Prep</button><button class="primary" data-prepare="${esc(t.id)}">Mark Ready</button></div>`;
    }else if(t.status==='in-progress'){
      actionHtml=`<button class="primary" data-prepare="${esc(t.id)}">Mark Ready</button>`;
    }else if(t.status==='prepared'){
      actionHtml=`<div class="row"><small class="muted">Ready (${t.prepSeconds??0}s) · ${manilaTime(t.preparedAt)}</small>${t.offlineLocal?'':`<button class="primary" data-serve="${esc(t.id)}">Mark Served</button>`}</div>`;
    }else{
      actionHtml=`<small class="muted">Served by ${esc(t.servedBy)} (${t.prepSeconds??0}s prep)</small>`;
    }
    return `<div class="kds-card ${over?'warn':''}">
      <div class="row"><b>#${esc(t.saleId.slice(0,8))}</b>${t.offlineLocal?badge('OFFLINE LOCAL','warn'):''}${badge(t.orderType||'takeaway','purple')}${badge(t.status,t.status==='prepared'||t.status==='served'?'ok':(over||t.status==='in-progress'?'warn':'purple'))}<span class="right muted">${mins}m</span></div>
      <small>Station: ${esc(t.station||'bar')}${t.terminalId?' · '+esc(t.terminalId):''} · ${manilaTime(t.createdAt)}</small>
      <div>${t.lines.map(l=>`<div><b>${esc(l.qty)} × ${esc(l.itemName||l.itemId)}</b>${l.modifiers?`<br><small>${esc(l.modifiers)}</small>`:''}</div>`).join('')}</div>
      ${actionHtml}
    </div>`;
  }).join('')}</div>`;
}

function bindKdsActions(branchId){
  document.querySelectorAll('[data-start]').forEach(b=>b.onclick=async()=>{
    try{await api(`tickets/${encodeURIComponent(b.dataset.start)}/start`,{});await navigate('cafe');}
    catch(err){document.querySelector('#kds-msg').className='error';document.querySelector('#kds-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-prepare]').forEach(b=>b.onclick=async()=>{
    const id=b.dataset.prepare;
    if(id.startsWith('off-tkt-')){
      const kt=getOffKds(branchId).map(t=>t.id===id?{...t,status:'prepared',preparedBy:me.user.id,preparedAt:new Date().toISOString()}:t);
      saveOffKds(branchId,kt);
      await navigate('cafe');
      return;
    }
    try{await api(`tickets/${encodeURIComponent(id)}/prepared`,{});await navigate('cafe');}
    catch(err){document.querySelector('#kds-msg').className='error';document.querySelector('#kds-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-serve]').forEach(b=>b.onclick=async()=>{
    try{await api(`tickets/${encodeURIComponent(b.dataset.serve)}/served`,{});await navigate('cafe');}
    catch(err){document.querySelector('#kds-msg').className='error';document.querySelector('#kds-msg').textContent=err.message;}
  });
}

async function kitchenOnlyView(){
  const branchId=me.user.branchIds[0];
  const [bs,tickets,tMetrics]=await Promise.all([api('branches'),api(`tickets?branchId=${encodeURIComponent(branchId)}&status=${encodeURIComponent(cafeState.kdsStatus)}`),api(`tickets/metrics?branchId=${encodeURIComponent(branchId)}`)]);
  const branchName=bs.find(b=>b.id===branchId)?.name||branchId;
  shell(`${renderOrderBoard(tMetrics)}
  <div class="row mb-14"><button class="${cafeState.kdsStatus==='open'?'primary':''}" data-kds-filter="open">Open queue</button><button class="${cafeState.kdsStatus==='ready'?'primary':''}" data-kds-filter="ready">Ready (${tMetrics.readyCount})</button><button class="${cafeState.kdsStatus==='all'?'primary':''}" data-kds-filter="all">All tickets</button><button id="kds-refresh">Refresh</button></div>
  ${renderKdsCards(tickets)}<p id="kds-msg"></p>`);
  document.querySelectorAll('[data-kds-filter]').forEach(b=>b.onclick=()=>{cafeState.kdsStatus=b.dataset.kdsFilter;navigate('cafe');});
  document.querySelector('#kds-refresh').onclick=()=>navigate('cafe');
  bindKdsActions(branchId);
}

function renderTablesWaitlistPanel(tables,waitlist){
  const tRows=tables.map(t=>[t.tableCode,String(t.seats),t.status,t.guestCount!==undefined?String(t.guestCount):'—',t.orderId||'—',manilaTime(t.updatedAt)]);
  const wRows=waitlist.map(w=>[w.guestFirstName,String(w.partySize),`${w.quotedMinutes}m`,w.note||'—',w.status,w.status==='waiting'?`<button class="primary" data-wl-seat="${esc(w.id)}">Seat</button> <button class="danger" data-wl-cancel="${esc(w.id)}">Cancel</button>`:manilaTime(w.updatedAt||w.createdAt)]);
  return `<div class="split">
    <div class="panel"><h2>Update floor table</h2><form id="cafe-table-form">
      <div class="split"><label>Table code<input name="tableCode" required pattern="[A-Za-z0-9\\-]{1,20}" placeholder="T-01"></label><label>Seats<input name="seats" type="number" min="1" max="50" value="4" required></label></div>
      <div class="split"><label>Status<select name="status"><option value="available">Available</option><option value="occupied">Occupied</option><option value="reserved">Reserved</option><option value="cleaning">Cleaning</option></select></label><label>Guest count<input name="guestCount" type="number" min="0" max="50" value="0"></label></div>
      <label>Order ID (optional)<input name="orderId" maxlength="64" placeholder="Optional open ticket ID"></label>
      <button class="primary" type="submit">Save table state</button><p id="cafe-table-msg"></p>
    </form></div>
    <div class="panel"><h2>Add to waitlist (Zero PII)</h2><p class="muted">Captures first name and party size only — no phone or CRM fields stored.</p><form id="cafe-wl-form">
      <div class="split"><label>First name / alias<input name="guestFirstName" required minlength="2" maxlength="40" placeholder="Maria"></label><label>Party size<input name="partySize" type="number" min="1" max="30" value="2" required></label></div>
      <div class="split"><label>Quoted wait (mins)<input name="quotedMinutes" type="number" min="1" max="240" value="15" required></label><label>Note<input name="note" maxlength="120" placeholder="Window booth"></label></div>
      <button class="primary" type="submit">Add to waitlist</button><p id="cafe-wl-msg"></p>
    </form></div>
  </div>
  <div class="panel section"><h2>Floor tables (${tables.length})</h2>${table(['Table','Seats','Status','Guests','Order ID','Updated'],tRows)}</div>
  <div class="panel section"><h2>Guest waitlist (${waitlist.length})</h2>${table(['Guest','Party','Quoted','Note','Status','Action'],wRows,{rawCols:[5]})}</div>`;
}

function bindTablesWaitlistActions(branchId){
  document.querySelector('#cafe-table-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cafe-table-msg');
    try{await api('cafe/tables',{branchId,tableCode:f.get('tableCode'),seats:Number(f.get('seats')),status:f.get('status'),guestCount:Number(f.get('guestCount')||0),orderId:f.get('orderId')});await navigate('cafe');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#cafe-wl-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cafe-wl-msg');
    try{await api('cafe/waitlist',{branchId,guestFirstName:f.get('guestFirstName'),partySize:Number(f.get('partySize')),quotedMinutes:Number(f.get('quotedMinutes')),note:f.get('note')});await navigate('cafe');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-wl-seat]').forEach(b=>b.onclick=async()=>{
    try{await api(`cafe/waitlist/${encodeURIComponent(b.dataset.wlSeat)}/status`,{status:'seated'});await navigate('cafe');}
    catch(err){alert(err.message);}
  });
  document.querySelectorAll('[data-wl-cancel]').forEach(b=>b.onclick=async()=>{
    try{await api(`cafe/waitlist/${encodeURIComponent(b.dataset.wlCancel)}/status`,{status:'cancelled'});await navigate('cafe');}
    catch(err){alert(err.message);}
  });
}

function renderChecklistsPanel(checklists,date){
  const rows=checklists.map(c=>[c.date,c.checklistType,`${c.passedCount}/${c.totalCount} passed`,c.items.map(i=>`${i.label}: ${i.passed?'PASS':'FAIL'}`).join(' · '),c.completedBy,manilaTime(c.completedAt)]);
  return `<div class="panel"><h2>Submit branch opening / food-safety / closing checklist (${esc(date)})</h2><form id="cafe-chk-form">
    <div class="split"><label>Checklist type<select name="checklistType"><option value="opening">Opening Checklist</option><option value="food-safety">Food Safety (Temp & Sanitation)</option><option value="closing">Closing Checklist</option></select></label><label>Business date<input name="date" type="date" value="${esc(date)}" required></label></div>
    <div class="checklist my-8">
      <label><input type="checkbox" name="c1" checked> Espresso grinder calibrated & chiller temp <= 4°C</label>
      <label><input type="checkbox" name="c2" checked> Sanitizer stations & food-contact surfaces verified</label>
      <label><input type="checkbox" name="c3" checked> Cash float / terminal seal & FIFO date labels verified</label>
    </div>
    <label>Supervisor / shift note<input name="note" maxlength="200" placeholder="All stations sanitized prior to shift"></label>
    <button class="primary" type="submit">Submit checklist</button><p id="cafe-chk-msg"></p>
  </form></div>
  <div class="panel section"><h2>Submitted checklists (${checklists.length})</h2>${table(['Date','Type','Score','Checks','Submitted by','Time'],rows,{wrapCols:[3]})}</div>`;
}

function bindChecklistsActions(branchId){
  document.querySelector('#cafe-chk-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cafe-chk-msg');
    const items=[
      {label:'Chiller temp & calibration verified',passed:!!f.get('c1')},
      {label:'Sanitizer & food-contact surfaces verified',passed:!!f.get('c2')},
      {label:'Cash float & FIFO date labels verified',passed:!!f.get('c3')}
    ];
    try{await api('cafe/checklists',{branchId,date:f.get('date'),checklistType:f.get('checklistType'),items,note:f.get('note')});await navigate('cafe');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
}

function renderMenuEngineeringPanel(menuEng){
  const mRows=(menuEng?.menuItems||[]).map(m=>[m.itemName,m.station,peso(m.priceCentavos),peso(m.recipeCostCentavos),peso(m.marginCentavos),pct(m.marginBps),String(m.unitsSold),peso(m.totalContributionCentavos),badge(m.quadrant,m.quadrant==='Star'?'ok':(m.quadrant==='Dog'?'bad':'purple'))]);
  const dRows=(menuEng?.ingredientDemand7d||[]).map(d=>[d.itemName,d.unit,`${d.consumedWindowQty} ${d.unit}`,`${d.projected7dQty} ${d.unit}`]);
  return `<div class="grid">
    ${metric('Lookback window',`${menuEng?.days??30} days`,`As of ${menuEng?.asOfDate||today()}`)}
    ${metric('Total units sold',menuEng?.totalUnitsSold??0,'Branch settled non-refunded sales')}
    ${metric('Suggested daily staff hours',`${menuEng?.suggestedDailyStaffHours??8} h/day`,'Indicative only · scheduling guide')}
  </div>
  <div class="panel section"><h2>Menu Engineering & Profitability Quadrants</h2><p class="muted">Computed from published prices and Commissary BOM component supply costs in whole centavos.</p>${table(['Menu Item','Station','Price','Recipe Cost','Margin ₱','Margin %','Units Sold','Total Contribution','Quadrant'],mRows,{rawCols:[8]})}</div>
  <div class="panel section"><h2>7-Day Projected Ingredient Demand (Indicative)</h2>${table(['Ingredient / Packaging','Unit','Window Consumed','Projected 7-Day Need'],dRows)}</div>`;
}

function renderGmComparisonPanel(comp){
  const rows=(comp?.branches||[]).map(b=>[b.branchName,String(b.orders),String(b.refundedOrders),peso(b.grossCentavos),peso(b.refundsCentavos),peso(b.netSalesCentavos),peso(b.avgTicketCentavos),String(b.openKdsCount),String(b.openShiftCount),String(b.checklistsCompletedToday)]);
  return `<div class="panel"><h2>GM Multi-Store Comparison (${esc(comp?.date||today())})</h2><p class="muted">Authorized for GM & Superadmin only; ranked by Net Sales across assigned stores.</p>${table(['Branch','Orders','Refunds','Gross sales','Refunds ₱','Net sales','Avg ticket','Open KDS','Open shifts','Checklists today'],rows)}</div>`;
}

async function posWorkspaceView(isManager){
  const branchId=me.user.branchIds[0];
  if(!cafeState.date)cafeState.date=today();
  const date=cafeState.date;
  const cachedSnap=getOffSnap(branchId);
  const canCompare=me.user.roles.includes('gm')||me.user.roles.includes('superadmin');
  const canMenuEng=isManager||canCompare;
  let cat,terminals,report,openOrders,salesList,tickets,closings,journal,shifts,breakdown,tMetrics,tables=[],waitlist=[],checklists=[],offlineLogs=[],gmComp=null,menuEng=null;
  if(cafeState.offlineMode&&cachedSnap){
    cat={items:cachedSnap.items||[],prices:cachedSnap.prices||[],boms:cachedSnap.boms||[],branches:[{id:branchId,name:cachedSnap.branchName||branchId}]};
    terminals=cachedSnap.terminals||[];
    report={date:today(),orders:0,refundedOrders:0,voidedOrders:0,grossCentavos:0,refundsCentavos:0,netCentavos:0,closed:false};
    openOrders=[];salesList=[];tickets=[];closings=[];journal=[];shifts=[];breakdown=null;tMetrics={readyCount:0,avgPrepSeconds:0,displayBoard:{preparing:[],ready:[]}};
  }else{
    [cat,terminals,report,openOrders,salesList,tickets,closings,journal,shifts,breakdown,tMetrics,tables,waitlist,checklists,offlineLogs,gmComp,menuEng]=await Promise.all([
      api('catalog'),
      api(`terminals?branchId=${encodeURIComponent(branchId)}`),
      api(`reports/daily?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(today())}`),
      api(`orders?branchId=${encodeURIComponent(branchId)}&status=open`),
      api(`sales?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`),
      api(`tickets?branchId=${encodeURIComponent(branchId)}&status=${encodeURIComponent(cafeState.kdsStatus)}`),
      isManager?api(`closings?branchId=${encodeURIComponent(branchId)}`):Promise.resolve([]),
      isManager?api(`journal?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`):Promise.resolve([]),
      api(`shifts?branchId=${encodeURIComponent(branchId)}`),
      api(`reports/breakdown?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`),
      api(`tickets/metrics?branchId=${encodeURIComponent(branchId)}`),
      api(`cafe/tables?branchId=${encodeURIComponent(branchId)}`).catch(()=>[]),
      api(`cafe/waitlist?branchId=${encodeURIComponent(branchId)}`).catch(()=>[]),
      api(`cafe/checklists?branchId=${encodeURIComponent(branchId)}`).catch(()=>[]),
      isManager?api(`pos/offline-logs?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`).catch(()=>[]):Promise.resolve([]),
      canCompare?api(`cafe/gm-comparison?date=${encodeURIComponent(date)}`).catch(()=>null):Promise.resolve(null),
      canMenuEng?api(`cafe/menu-engineering?branchId=${encodeURIComponent(branchId)}&days=30`).catch(()=>null):Promise.resolve(null)
    ]);
  }
  const payLabel=p=>{
    if(!p)return 'No payment';
    if(p.method==='cash')return `Cash (chg ${peso(p.changeCentavos)})`;
    if(p.method==='ewallet')return `E-Wallet (${p.referenceNo})`;
    if(p.method==='card')return `Card (${p.referenceNo})`;
    if(p.method==='split')return `Split (${p.tenders.map(t=>`${t.method} ${peso(t.amountCentavos)}`).join(' + ')})`;
    return p.method;
  };
  const offQueue=getOffQueue(branchId);
  const offLogsQ=getOffLogs(branchId);
  const offKdsAll=getOffKds(branchId);
  const offKdsFiltered=cafeState.kdsStatus==='open'?offKdsAll.filter(t=>t.status==='open'):offKdsAll;
  const allKdsTickets=[...offKdsFiltered,...tickets];
  const branchName=cat.branches.find(b=>b.id===branchId)?.name||branchId;
  const activeTerminals=terminals.filter(t=>t.status==='active');
  if(!cafeState.terminalId||!activeTerminals.some(t=>t.id===cafeState.terminalId))cafeState.terminalId=activeTerminals[0]?.id||'';
  const items=cat.items.filter(i=>i.type==='finished');
  const priceOf=id=>{const p=cat.prices.filter(x=>x.itemId===id&&x.status==='published').sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||b.version-a.version)[0];return p?p.priceCentavos:0;};
  const itemName=id=>cat.items.find(i=>i.id===id)?.name||id;
  const unitOf=id=>cat.items.find(i=>i.id===id)?.unit||'';

  const tabBar=`<div class="tabs">
    <button class="${cafeState.tab==='pos'?'active':''}" data-tab="pos">POS Terminal</button>
    <button class="${cafeState.tab==='tickets'?'active':''}" data-tab="tickets">Open Tickets (${openOrders.length})</button>
    <button class="${cafeState.tab==='receipts'?'active':''}" data-tab="receipts">Receipts & Refunds</button>
    <button class="${cafeState.tab==='kds'?'active':''}" data-tab="kds">Kitchen / Bar Display (${allKdsTickets.filter(t=>t.status==='open').length})</button>
    <button class="${cafeState.tab==='tables'?'active':''}" data-tab="tables">Tables & Waitlist</button>
    <button class="${cafeState.tab==='checklists'?'active':''}" data-tab="checklists">Checklists</button>
    ${canMenuEng?`<button class="${cafeState.tab==='menueng'?'active':''}" data-tab="menueng">Menu & Forecast</button>`:''}
    ${canCompare?`<button class="${cafeState.tab==='compare'?'active':''}" data-tab="compare">Multi-Store Comparison</button>`:''}
    <button class="${cafeState.tab==='close'?'active':''}" data-tab="close">Daily Close & Journal</button>
    <button class="${cafeState.tab==='att'?'active':''}" data-tab="att">Attendance Kiosk</button>
  </div>`;

  let body='';
  if(cafeState.tab==='pos'){
    const r=cafeState.lastReceipt;
    const payTag=r?.payment?.method==='split'?'Split':r?.payment?.method==='ewallet'?'E-Wallet':r?.payment?.method==='card'?'Card':'Cash';
    const receiptCard=r?`<div class="receipt-box">
      <div class="row"><b>${r.offlineUnsynced?'Offline receipt captured':'Payment completed'} · ${esc(peso(r.totalCentavos))}</b>${badge(payTag,'ok')}${r.discountCentavos?badge(`Discount -${peso(r.discountCentavos)}`,'purple'):''}${r.offlineUnsynced?badge('UNSYNCED · OFFLINE LOCAL RECEIPT','warn'):''}${badge('Tax: not configured','warn')}<button type="button" class="primary right" id="bt-print-receipt">Print 58mm BT</button><button type="button" id="print-receipt">Thermal Receipt</button><button type="button" id="dismiss-receipt">Dismiss</button></div>
      <p class="my-6">Sale / Receipt ID: <code>${esc(r.localReceiptNo?`${r.localReceiptNo} (${r.saleId})`:r.saleId)}</code> · ${esc(payLabel(r.payment))}</p>
      ${!r.offlineUnsynced&&isManager?`<small class="muted">Stock deducted once: ${esc(r.consumption.map(c=>`${c.qty}${unitOf(c.itemId)==='g'?' g':' pc'} ${itemName(c.itemId)}`).join(', '))}</small>`:''}
    </div>`:'';
    const bannerBox=cafeState.banner?`<div class="note">${esc(cafeState.banner)}</div>`:'';
    const pendingSyncCount=offQueue.length+offLogsQ.length;
    const offBar=`<div class="panel mb-14"><div class="row">
      ${cafeState.offlineMode?badge('OFFLINE MODE','warn'):badge('Online','ok')}
      <small class="muted">${cachedSnap?`30d Signed catalog: ${cachedSnap.snapshotId}`:'No signed catalog cached'}</small>
      <button type="button" id="pos-off-cache" ${cafeState.offlineMode?'disabled':''}>Cache Signed Catalog</button>
      <button type="button" id="pos-off-toggle" class="${cafeState.offlineMode?'primary':''}">${cafeState.offlineMode?'Switch Online':'Go Offline Mode'}</button>
      <button type="button" id="pos-off-sync" class="primary" ${cafeState.offlineMode||!pendingSyncCount?'disabled':''}>Sync Queued Sales & Logs (${offQueue.length}+${offLogsQ.length})</button>
    </div>
    <div class="row my-6">
      ${badge('58mm BT','purple')}
      <small class="muted">${esc(btPrinter.statusSummary())}${cafeState.btStatus?` · ${esc(cafeState.btStatus)}`:''}</small>
      <input id="bt-tagline" class="inline" maxlength="32" value="${esc(getReceiptTagline())}" placeholder="Receipt header / tagline">
      <button type="button" id="bt-connect">Connect 58mm BT</button>
      <button type="button" id="bt-test-print">Test 58mm Print</button>
    </div>
    ${cafeState.syncMsg?`<p class="my-6 muted" id="pos-off-msg">${esc(cafeState.syncMsg)}</p>`:'<p class="my-6" id="pos-off-msg"></p>'}</div>`;
    const unsyncedBanner=(cafeState.offlineMode||pendingSyncCount)?`<div class="note">OFFLINE / UNSYNCED QUEUE ACTIVE · ${offQueue.length} queued sale(s), ${offLogsQ.length} queued log(s) · Stored durably in IndexedDB for multi-day offline recovery.</div>`:'';
    const mLook=cafeState.memberLookup;
    const loyBar=cafeState.offlineMode
      ?`<div class="panel mb-14"><p class="muted">Offline mode active: RDV Rewards lookup and QR redemption require an online connection.</p></div>`
      :`<div class="panel mb-14"><div class="row">
      <label class="field-mid">RDV Rewards member or QR token<input id="pos-loy-input" maxlength="40" placeholder="RDV-MEM-001 or QR-..."></label>
      <div class="pt-16 row">
        <button type="button" id="pos-loy-lookup">Lookup Member / QR</button>
        ${mLook?`<button type="button" id="pos-loy-clear">Clear</button>`:''}
      </div>
      ${mLook?`<div class="pt-16 row">${badge(mLook.memberCode,'purple')} <b>${esc(mLook.label)}</b> ${badge(mLook.tier)} ${mLook.verified?badge('OTP Verified','ok'):badge('Unverified','warn')} <span>${mLook.pointsBalance} pts</span> ${mLook.token?`<button type="button" class="primary" id="pos-loy-redeem">Redeem ${esc(mLook.token.rewardTitle)}</button>`:''}</div>`:''}
    </div>
    ${r&&!r.offlineUnsynced&&mLook?.verified?`<div class="row my-6"><button type="button" class="primary" id="pos-loy-award">Award points to ${esc(mLook.memberCode)} for ${esc(r.saleId.slice(0,8))}</button></div>`:''}
    ${cafeState.loyMsg?`<p class="my-6 muted" id="pos-loy-msg">${esc(cafeState.loyMsg)}</p>`:`<p class="my-6" id="pos-loy-msg"></p>`}</div>`;
    body=`${receiptCard}${bannerBox}${unsyncedBanner}${offBar}${loyBar}
    <div class="panel mb-14"><div class="row">
      <label class="field-mid">Terminal<select id="pos-terminal">${activeTerminals.map(t=>`<option value="${esc(t.id)}" ${t.id===cafeState.terminalId?'selected':''}>${esc(t.name)} (${esc(t.id)})</option>`).join('')||'<option value="">No active terminal</option>'}</select></label>
      <label class="field-compact">Order type<select id="pos-type"><option value="takeaway" ${cafeState.orderType==='takeaway'?'selected':''}>Takeaway</option><option value="dine-in" ${cafeState.orderType==='dine-in'?'selected':''}>Dine-in</option></select></label>
      <label class="field-grow">Order / table note<input id="pos-note" maxlength="120" value="${esc(cafeState.orderNote)}" placeholder="e.g. Table 08 or Less ice"></label>
      <div class="pt-16">${report.closed?badge('Business day closed','bad'):badge('Open for sales','ok')}</div>
    </div></div>
    <div class="pos-split">
      <div class="panel"><h2>Menu</h2><label>Line modifier (applied when tapping item)<input id="line-mod" maxlength="120" placeholder="e.g. Less sweet, extra hot"></label><div class="pos-grid">${items.map(i=>`<button class="pos-card" data-add="${esc(i.id)}">${badge((i.station||'bar').toUpperCase(),'purple')}<b>${esc(i.name)}</b><span class="price">${esc(peso(priceOf(i.id)))}</span></button>`).join('')}</div></div>
      <div class="panel"><h2>Ticket ${cafeState.activeOrder?`<small class="badge purple">Held #${esc(cafeState.activeOrder.slice(0,8))}</small>`:''}</h2>
        ${cafeState.activeOrder?`<p><button id="cancel-resume">Cancel resumed ticket</button></p>`:''}
        <div id="cart"></div>
        <label>Discount (Max 50% · Tax Not Configured)<select id="pos-discount">
          <option value="none" ${cafeState.discountKey==='none'?'selected':''}>No discount</option>
          <option value="promo10" ${cafeState.discountKey==='promo10'?'selected':''}>Promo 10% (promo-pct)</option>
          <option value="sc20" ${cafeState.discountKey==='sc20'?'selected':''}>Senior / PWD 20% Preview (Tax Not Configured)</option>
          <option value="fixed20" ${cafeState.discountKey==='fixed20'?'selected':''}>Fixed ₱20 Off (min ₱40 subtotal)</option>
        </select></label>
        <label>Payment method<select id="pay-method" ${cafeState.offlineMode?'disabled':''}>
          <option value="cash" ${(cafeState.offlineMode?'cash':cafeState.payMethod)==='cash'?'selected':''}>Cash</option>
          <option value="ewallet" ${!cafeState.offlineMode&&cafeState.payMethod==='ewallet'?'selected':''}>GCash / E-Wallet (Demo)</option>
          <option value="card" ${!cafeState.offlineMode&&cafeState.payMethod==='card'?'selected':''}>Card (Demo)</option>
          <option value="split" ${!cafeState.offlineMode&&cafeState.payMethod==='split'?'selected':''}>Split (Cash + E-Wallet / Card)</option>
        </select></label>
        <div id="pay-box-cash">
          <div class="row my-8">
            <button type="button" data-quick="exact">Exact</button>
            <button type="button" data-quick="10000">₱100</button>
            <button type="button" data-quick="20000">₱200</button>
            <button type="button" data-quick="50000">₱500</button>
            <button type="button" data-quick="100000">₱1,000</button>
            <button type="button" data-quick="clear">Clear</button>
          </div>
          <label>Cash received (₱)<input id="tender" type="number" min="0" step="0.01"></label>
          <p id="change" class="muted"></p>
        </div>
        <div id="pay-box-ref" class="hidden">
          <label>Reference / Approval #<input id="pay-ref" maxlength="40" value="${esc(cafeState.payRef)}" placeholder="e.g. GCASH-882190 or APPR-4410"></label>
          <p id="pay-ref-note" class="muted"></p>
        </div>
        <div id="pay-box-split" class="hidden">
          <div class="split">
            <label>Cash portion (₱)<input id="split-cash" type="number" min="0.01" step="0.01" value="${esc(cafeState.splitCash)}"></label>
            <label>Second tender<select id="split-method"><option value="ewallet" ${cafeState.splitSecondMethod==='ewallet'?'selected':''}>GCash / E-Wallet</option><option value="card" ${cafeState.splitSecondMethod==='card'?'selected':''}>Card</option></select></label>
          </div>
          <label>Second tender Reference #<input id="split-ref" maxlength="40" value="${esc(cafeState.splitRef)}" placeholder="e.g. GCASH-9910"></label>
          <p id="split-summary" class="muted"></p>
        </div>
        <div class="row">
          ${cafeState.activeOrder?'':'<button id="hold-ticket" disabled>Save / Hold Ticket</button>'}
          <button id="charge" class="primary" disabled>Charge Cash</button>
        </div>
        <p id="pay-result"></p>
      </div>
    </div>`;
  }else if(cafeState.tab==='tickets'){
    const rows=openOrders.map(o=>[
      o.id.slice(0,8),o.orderType,o.terminalId||'—',
      o.lines.map(l=>`${l.qty}× ${itemName(l.itemId)}${l.modifiers?` (${l.modifiers})`:''}`).join(', '),
      peso(o.previewTotalCentavos),manilaTime(o.createdAt),
      `<button class="primary" data-resume="${esc(o.id)}">Resume & Pay</button> <button class="danger" data-void="${esc(o.id)}">Void</button>`
    ]);
    body=`<div class="panel"><h2>Open / held tickets</h2><p class="muted">Saved orders do not deduct stock or post journal entries until paid. Voiding before payment leaves zero stock/journal impact.</p>${table(['Order','Type','Terminal','Items','Preview total','Created','Actions'],rows,{rawCols:[6],wrapCols:[3]})}<p id="ticket-msg"></p></div>`;
  }else if(cafeState.tab==='receipts'){
    const rows=salesList.map(s=>{
      const r=s.response;
      return [r.saleId,manilaTime(r.soldAt),r.terminalId||'—',r.lines.map(l=>`${l.qty}× ${itemName(l.itemId)}`).join(', '),peso(r.totalCentavos),payLabel(r.payment),s.status,`${s.status==='posted'?`<button data-pick-refund="${esc(r.saleId)}">Refund</button> `:'Refunded '}<button type="button" data-print-sale="${esc(r.saleId)}">Receipt</button>`];
    });
    body=`<div class="panel"><div class="row mb-10"><h2>Receipts · ${esc(date)}</h2><a class="badge purple right" href="/api/reports/export?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}" download="rdv-pos-${esc(branchId)}-${esc(date)}.csv">Export POS CSV</a></div><label class="field-narrow">Business date<input id="rec-date" type="date" value="${esc(date)}"></label>${table(['Sale / Receipt ID','Time','Terminal','Items','Total','Payment','Status','Action'],rows,{rawCols:[7],wrapCols:[3]})}</div>
    <div class="panel section"><h2>Refund a sale</h2><p class="muted">Branch refunds do not restore stock. Central staff handle physically recoverable items. Creates a reversing journal entry.</p><form id="refund-form"><label>Sale ID<input name="sale" required minlength="8" maxlength="64" value="${esc(cafeState.refundSaleId)}"></label><label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button type="submit" class="danger">Refund sale</button><p id="refund-result"></p></form></div>`;
  }else if(cafeState.tab==='kds'){
    body=`${renderOrderBoard(tMetrics)}<div class="row mb-14"><button class="${cafeState.kdsStatus==='open'?'primary':''}" data-kds-filter="open">Open queue</button><button class="${cafeState.kdsStatus==='ready'?'primary':''}" data-kds-filter="ready">Ready (${tMetrics.readyCount??0})</button><button class="${cafeState.kdsStatus==='all'?'primary':''}" data-kds-filter="all">All tickets</button><button id="kds-refresh">Refresh</button></div>${renderKdsCards(allKdsTickets)}<p id="kds-msg"></p>`;
  }else if(cafeState.tab==='close'){
    const shiftRows=shifts.map(sh=>{
      const exp=sh.status==='open'?sh.liveSummary?.expectedCashCentavos:sh.expectedCashCentavos;
      const act=sh.status==='open'?`<button class="primary" data-shift-close="${esc(sh.id)}" data-exp="${exp??0}">Close shift</button>`:`Var ${peso(sh.varianceCentavos??0)} (${sh.closeReason})`;
      return [sh.id,sh.terminalId||'Branch',sh.openedBy,manilaTime(sh.openedAt),peso(sh.openingFloatCentavos),peso(exp??0),sh.status==='closed'?peso(sh.countedCashCentavos):'Open',sh.status,act];
    });
    const shiftPanel=`<div class="split section">
      <div class="panel"><h2>Cash drawer shifts</h2>${table(['Shift','Terminal','Opened by','Opened','Float','Expected cash','Counted','Status','Action'],shiftRows,{rawCols:[8],wrapCols:[8]})}<p id="shift-msg"></p></div>
      <div class="panel"><h2>Open cash drawer shift</h2><form id="shift-open-form">
        <div class="split"><label>Terminal<select name="terminalId">${activeTerminals.map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('')}</select></label><label>Opening float (₱)<input name="openingPesos" type="number" min="0" step="0.01" value="2000.00" required></label></div>
        <label>Shift note<input name="note" maxlength="120" placeholder="Morning shift drawer count verified"></label>
        <button class="primary" type="submit">Open shift</button><p id="shift-open-msg"></p>
      </form></div>
    </div>`;
    const bdPayRows=(breakdown?.byPaymentMethod||[]).map(m=>[m.method.toUpperCase(),String(m.salesCount),peso(m.grossCentavos),peso(m.refundsCentavos),peso(m.netCentavos)]);
    const bdItemRows=(breakdown?.byItem||[]).map(i=>[i.itemName||itemName(i.itemId),String(i.grossQty),peso(i.grossCentavos),String(i.refundedQty),peso(i.netCentavos)]);
    const bdCashierRows=(breakdown?.byCashier||[]).map(c=>[c.cashierId,String(c.orders),peso(c.grossCentavos),peso(c.discountsCentavos),peso(c.refundsCentavos),peso(c.netCentavos)]);
    const bdDiscRows=(breakdown?.byDiscount||[]).map(d=>[d.type,String(d.count),peso(d.discountCentavos)]);
    const breakdownPanel=`<div class="split section">
      <div class="panel"><h2>Sales by payment method (${esc(date)})</h2>${table(['Method','Sales','Gross','Refunds','Net'],bdPayRows)}</div>
      <div class="panel"><h2>Sales by item (${esc(date)})</h2>${table(['Item','Sold qty','Gross','Refunded qty','Net'],bdItemRows)}</div>
    </div><div class="split section">
      <div class="panel"><h2>Sales by cashier (${esc(date)})</h2>${table(['Cashier','Orders','Gross','Discounts','Refunds','Net'],bdCashierRows)}</div>
      <div class="panel"><h2>Discounts applied (${esc(date)})</h2>${table(['Discount type','Count','Total discounted'],bdDiscRows)}</div>
    </div>`;
    const closePanel=isManager
      ?(report.closed
        ?`<div class="note">Today (${esc(today())}) is closed. New sales, payments and refunds for today are blocked.</div>`
        :`<div class="panel section"><h2>Close business day (${esc(today())})</h2><p class="muted">Closing locks ${esc(today())} against new sales, payments or refunds.</p><form id="close-day"><label>Closing reason / handoff note<textarea name="reason" required minlength="5" maxlength="500"></textarea></label><button class="primary" type="submit">Close business day</button><p id="close-result"></p></form></div>`)
      :`<div class="note">Only branch managers or superadmin can close the business day or view the sales journal.</div>`;
    const offlineLogsPanel=isManager?`<div class="panel section"><h2>Synced offline tablet logs · ${esc(date)}</h2><p class="muted">Hardware prints, offline/online transitions, and local tablet events uploaded upon reconnection.</p>${table(['Captured time','Event type','Terminal','Actor','Summary'],offlineLogs.map(l=>[manilaTime(l.clientCapturedAt),l.eventType,l.terminalId||'—',l.actorId,l.summary]),{wrapCols:[4]})}</div>`:'';
    const journalPanel=isManager?`<div class="panel section"><h2>Sales journal · ${esc(date)}</h2><label class="field-narrow">Business date<input id="j-date" type="date" value="${esc(date)}"></label>${renderJournalPanel(journal)}</div><div class="panel section"><h2>Daily closings</h2>${table(['Date','Orders','Refunded','Voided','Gross','Refunds','Net','Closed by','Reason'],closings.map(c=>[c.date,String(c.orders),String(c.refundedOrders),String(c.voidedOrders??0),peso(c.grossCentavos),peso(c.refundsCentavos),peso(c.netCentavos),c.closedBy,c.reason]))}</div>`:'';
    body=`<div class="panel"><div class="row mb-10"><h2>Today's totals (${esc(report.date)})</h2><button type="button" class="right" id="print-zread">Print X-Read / Z-Read</button></div>${table(['Orders','Refunded','Voided','Gross','Refunds','Net','Status'],[[report.orders,report.refundedOrders,report.voidedOrders??0,peso(report.grossCentavos),peso(report.refundsCentavos),peso(report.netCentavos),report.closed?'Closed':'Open']])}</div>${shiftPanel}${breakdownPanel}${closePanel}${journalPanel}${offlineLogsPanel}`;
  }else if(cafeState.tab==='att'){
    const branchEmps=isManager?await api(`hr/employees?workplaceId=${encodeURIComponent(branchId)}`).catch(()=>[]):[];
    const recentPunches=isManager?await api('hr/punches').catch(()=>[]):[];
    body=`<div class="split">${renderCameraKiosk(branchEmps,`CAFE-KIOSK-${branchId.toUpperCase()}`,'cafe-kiosk-form','cafe-kiosk-msg')}
      <div class="panel"><h2>Branch attendance policy</h2><p class="muted">Branch kiosk records are shared with Main HR & RDV People. PIN is separate from cashier authorization; no facial recognition by default.</p>
      ${isManager?`<h3>Recent branch punches</h3>${table(['Time','Employee','Type','Photo'],recentPunches.slice(0,8).map(p=>[manilaTime(p.timestamp),`${p.employeeCode} ${p.employeeName}`,p.type,p.hasPhoto?'Captured':'Fallback']))}`:'<p class="muted">Enter your Employee Code (e.g. EMP-005) and PIN to punch.</p>'}</div>
    </div>`;
  }else if(cafeState.tab==='tables'){
    body=renderTablesWaitlistPanel(tables,waitlist);
  }else if(cafeState.tab==='checklists'){
    body=renderChecklistsPanel(checklists,date);
  }else if(cafeState.tab==='menueng'&&canMenuEng){
    body=renderMenuEngineeringPanel(menuEng);
  }else if(cafeState.tab==='compare'&&canCompare){
    body=renderGmComparisonPanel(gmComp);
  }

  shell(`${tabBar}${body}`);

  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{cafeState.tab=b.dataset.tab;cafeState.banner='';navigate('cafe');});

  const thermalHtmlFor=rObj=>{
    const sub=rObj.subtotalCentavos??(rObj.totalCentavos+(rObj.discountCentavos||0));
    const disc=rObj.discountCentavos||0;
    const itemRows=(rObj.lines||[]).map(l=>`<div class="p-row"><span>${l.qty}x ${esc(l.itemName||itemName(l.itemId))}</span><span>${esc(peso(l.lineTotalCentavos??(priceOf(l.itemId)*l.qty)))}</span></div>`).join('');
    const taglineHtml=getReceiptTagline()?`<div class="p-center">${esc(getReceiptTagline())}</div>`:'';
    return `<div class="p-center p-bold">RAAN DAY VU</div><div class="p-center">${esc(branchName)}</div>${taglineHtml}<div class="p-warn">NOT AN OFFICIAL RECEIPT · TAX NOT CONFIGURED</div><hr class="p-hr"><div class="p-row"><span>Receipt</span><span>${esc(rObj.localReceiptNo||String(rObj.saleId||'').slice(0,12))}</span></div><div class="p-row"><span>Time</span><span>${esc(manilaTime(rObj.soldAt||new Date().toISOString()))}</span></div><div class="p-row"><span>Tender</span><span>${esc(payLabel(rObj.payment))}</span></div><hr class="p-hr">${itemRows||'<div class="p-row"><span>Order items</span><span>'+(esc(peso(sub)))+'</span></div>'}<hr class="p-hr"><div class="p-row"><span>Subtotal</span><span>${esc(peso(sub))}</span></div>${disc>0?`<div class="p-row"><span>Discount</span><span>-${esc(peso(disc))}</span></div>`:''}<div class="p-row p-bold"><span>NET TOTAL</span><span>${esc(peso(rObj.totalCentavos))}</span></div><hr class="p-hr"><div class="p-center">Local / Staging Demo · Thank you!</div>`;
  };
  const btPrintReceiptObj=async rObj=>{
    const job=await btPrinter.printReceipt(rObj,{branchName,itemLabel:itemName,tagline:getReceiptTagline(),openDrawer:true});
    appendOffLog(branchId,cafeState.terminalId,'receipt.print',`58mm BT printed receipt ${rObj.localReceiptNo||String(rObj.saleId||'').slice(0,10)}`,{bytes:job.byteLength,mode:job.mode});
    cafeState.btStatus=`Printed ${job.byteLength} B (${job.mode})`;
    return cafeState.btStatus;
  };
  document.querySelector('#print-receipt')?.addEventListener('click',()=>{if(cafeState.lastReceipt)openPrintPreview({title:'Thermal POS Receipt Preview',kind:'thermal',bodyHtml:thermalHtmlFor(cafeState.lastReceipt),onBtPrint:()=>btPrintReceiptObj(cafeState.lastReceipt)});});
  document.querySelector('#bt-print-receipt')?.addEventListener('click',async()=>{
    if(!cafeState.lastReceipt)return;
    const p=document.querySelector('#pos-off-msg');
    try{await btPrintReceiptObj(cafeState.lastReceipt);await navigate('cafe');}
    catch(err){appendOffLog(branchId,cafeState.terminalId,'printer.error',err.message);if(p){p.className='error';p.textContent=err.message;}}
  });

  if(cafeState.tab==='pos'){
    if(!window._rdvBtAutoTried&&window.Capacitor?.isNativePlatform?.()){
      window._rdvBtAutoTried=true;
      btPrinter.autoReconnect().catch(()=>{});
    }
    const subTotalOf=()=>cafeState.cart.reduce((t,l)=>t+priceOf(l.itemId)*l.qty,0);
    const discountPayloadOf=sub=>{
      if(sub<=0)return null;
      if(cafeState.discountKey==='promo10')return {type:'promo-pct',bps:1000,referenceCode:'PROMO10',reason:'POS Promo 10% UAT discount'};
      if(cafeState.discountKey==='sc20')return {type:'senior-pwd-preview',bps:2000,referenceCode:'SC-PREVIEW',reason:'Senior/PWD 20% preview discount (tax not configured)'};
      if(cafeState.discountKey==='fixed20'&&sub>=4000)return {type:'fixed',amountCentavos:2000,referenceCode:'FIXED20',reason:'POS Fixed PHP 20 discount'};
      return null;
    };
    const discountCentavosOf=(sub,d)=>!d?0:(d.type==='fixed'?d.amountCentavos:Math.floor((sub*d.bps+5000)/10000));
    const totalOf=()=>{const s=subTotalOf();return s-discountCentavosOf(s,discountPayloadOf(s));};
    const draw=()=>{
      const sub=subTotalOf();
      const discObj=discountPayloadOf(sub);
      const discAmt=discountCentavosOf(sub,discObj);
      const t=sub-discAmt;
      const method=cafeState.offlineMode?'cash':cafeState.payMethod;
      const totHtml=discAmt>0?`<p>Subtotal ${esc(peso(sub))} · Discount −${esc(peso(discAmt))}<br><b>Net Total ${esc(peso(t))}</b></p>`:`<p><b>Total ${esc(peso(t))}</b></p>`;
      document.querySelector('#cart').innerHTML=`<div class="tablewrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Amount</th><th></th></tr></thead><tbody>${cafeState.cart.map((l,idx)=>`<tr><td class="wrap">${esc(itemName(l.itemId))}${l.modifiers?`<br><small>${esc(l.modifiers)}</small>`:''}</td><td>${l.qty}</td><td>${esc(peso(priceOf(l.itemId)*l.qty))}</td><td><button data-dec="${idx}">−</button> <button data-inc="${idx}">+</button></td></tr>`).join('')||'<tr><td colspan="4">Cart is empty.</td></tr>'}</tbody></table></div>${totHtml}`;
      document.querySelector('#pay-box-cash').classList.toggle('hidden',method!=='cash');
      document.querySelector('#pay-box-ref').classList.toggle('hidden',!(method==='ewallet'||method==='card'));
      document.querySelector('#pay-box-split').classList.toggle('hidden',method!=='split');
      const chargeBtn=document.querySelector('#charge');
      let canPay=false;
      if(method==='cash'){
        const tenderEl=document.querySelector('#tender');
        const tendered=Math.round(Number(tenderEl.value||0)*100);
        canPay=t>0&&tendered>=t&&!report.closed;
        document.querySelector('#change').textContent=report.closed?'Business day is closed.':(t>0&&tendered>=t?`Change ${peso(tendered-t)}`:(t>0&&tenderEl.value?'Cash received is less than the total.':''));
        chargeBtn.textContent='Charge Cash';
      }else if(method==='ewallet'||method==='card'){
        const ref=(document.querySelector('#pay-ref').value||'').trim();
        canPay=t>0&&ref.length>=4&&!report.closed;
        document.querySelector('#pay-ref-note').textContent=report.closed?'Business day is closed.':(t>0?`Exact ${method==='ewallet'?'E-Wallet':'Card'} charge: ${peso(t)} (4+ char reference required).`:'Add items first.');
        chargeBtn.textContent=method==='ewallet'?'Record E-Wallet':'Record Card';
      }else{
        const cashPart=Math.round(Number(document.querySelector('#split-cash').value||0)*100);
        const rem=t-cashPart;
        const sRef=(document.querySelector('#split-ref').value||'').trim();
        canPay=t>0&&cashPart>0&&rem>0&&sRef.length>=4&&!report.closed;
        document.querySelector('#split-summary').textContent=t>0&&cashPart>0&&rem>0?`Cash ${peso(cashPart)} + ${cafeState.splitSecondMethod==='ewallet'?'E-Wallet':'Card'} ${peso(rem)}`:'Enter a positive cash portion less than the total and 4+ char reference.';
        chargeBtn.textContent='Charge Split';
      }
      chargeBtn.disabled=!canPay;
      const holdBtn=document.querySelector('#hold-ticket');
      if(holdBtn)holdBtn.disabled=t<=0||report.closed||cafeState.offlineMode;
      document.querySelectorAll('[data-dec]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.dec);cafeState.cart[i].qty-=1;if(cafeState.cart[i].qty<=0)cafeState.cart.splice(i,1);draw();});
      document.querySelectorAll('[data-inc]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.inc);cafeState.cart[i].qty+=1;draw();});
    };
    document.querySelector('#pos-discount').onchange=e=>{cafeState.discountKey=e.target.value;draw();};
    document.querySelector('#pay-method').onchange=e=>{cafeState.payMethod=e.target.value;draw();};
    document.querySelector('#pay-ref').oninput=e=>{cafeState.payRef=e.target.value;draw();};
    document.querySelector('#split-cash').oninput=e=>{cafeState.splitCash=e.target.value;draw();};
    document.querySelector('#split-method').onchange=e=>{cafeState.splitSecondMethod=e.target.value;draw();};
    document.querySelector('#split-ref').oninput=e=>{cafeState.splitRef=e.target.value;draw();};
    document.querySelector('#pos-terminal').onchange=e=>{cafeState.terminalId=e.target.value;};
    document.querySelector('#pos-type').onchange=e=>{cafeState.orderType=e.target.value;};
    document.querySelector('#pos-note').oninput=e=>{cafeState.orderNote=e.target.value;};
    document.querySelector('#pos-off-cache')?.addEventListener('click',async()=>{
      const p=document.querySelector('#pos-off-msg');
      try{
        const s=await api(`pos/offline-snapshot?branchId=${encodeURIComponent(branchId)}`);
        s.branchName=branchName;
        saveOffSnap(branchId,s);
        offlineDb.saveMeta(branchId,{branchId,branchName,terminalId:cafeState.terminalId||'',snapshotId:s.snapshotId,cachedAt:new Date().toISOString()});
        cafeState.syncMsg=`Cached 30-day signed catalog ${s.snapshotId} (${s.items.length} items) in IndexedDB.`;
        await navigate('cafe');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#pos-off-toggle')?.addEventListener('click',async()=>{
      const p=document.querySelector('#pos-off-msg');
      try{
        if(!cafeState.offlineMode){
          if(!getOffSnap(branchId)){
            const s=await api(`pos/offline-snapshot?branchId=${encodeURIComponent(branchId)}`);
            s.branchName=branchName;
            saveOffSnap(branchId,s);
            offlineDb.saveMeta(branchId,{branchId,branchName,terminalId:cafeState.terminalId||'',snapshotId:s.snapshotId,cachedAt:new Date().toISOString()});
          }
          cafeState.offlineMode=true;
          cafeState.memberLookup=null;
          cafeState.loyMsg='';
          appendOffLog(branchId,cafeState.terminalId,'network.offline','Tablet switched to Offline POS Mode');
          cafeState.syncMsg='Switched to Offline Mode. New cash sales and logs queue durably in IndexedDB.';
        }else{
          cafeState.offlineMode=false;
          appendOffLog(branchId,cafeState.terminalId,'network.online','Tablet switched back to Online Mode');
          cafeState.syncMsg='Switched back Online. Click Sync Queued Sales & Logs to upload queued records.';
        }
        await navigate('cafe');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#pos-off-sync')?.addEventListener('click',async()=>{
      const p=document.querySelector('#pos-off-msg');
      if(!getOffQueue(branchId).length&&!getOffLogs(branchId).length)return;
      try{
        const r=await syncOfflineBranch(branchId,cafeState.terminalId);
        cafeState.syncMsg=`Offline sync complete: ${r.syncedSales} sale(s) posted, ${r.replayedSales} replayed, ${r.heldSales} held, ${r.syncedLogs} log(s) synced${r.staleSnapshot?' (stale catalog flagged)':''}.`;
        await navigate('cafe');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#bt-tagline')?.addEventListener('change',e=>{setReceiptTagline(e.target.value);});
    document.querySelector('#bt-connect')?.addEventListener('click',async()=>{
      const p=document.querySelector('#pos-off-msg');
      try{const dev=await btPrinter.connect();cafeState.btStatus=`Connected ${dev.name}`;await navigate('cafe');}
      catch(err){if(p){p.className='error';p.textContent=err.message;}}
    });
    document.querySelector('#bt-test-print')?.addEventListener('click',async()=>{
      const p=document.querySelector('#pos-off-msg');
      try{
        const job=await btPrinter.printReceipt({saleId:'TEST-58MM',localReceiptNo:'BT-TEST-01',branchId,soldAt:new Date().toISOString(),lines:[{itemId:'hot-americano',itemName:'58mm Test Line',qty:1,lineTotalCentavos:0}],subtotalCentavos:0,discountCentavos:0,totalCentavos:0,payment:{method:'cash',tenderedCentavos:0,changeCentavos:0}},{branchName,itemLabel:itemName,tagline:getReceiptTagline(),openDrawer:true});
        appendOffLog(branchId,cafeState.terminalId,'receipt.print',`58mm BT test slip (${job.byteLength} bytes, ${job.mode})`,{mode:job.mode,bytes:job.byteLength});
        cafeState.btStatus=`Test printed ${job.byteLength} B (${job.mode})`;
        await navigate('cafe');
      }catch(err){appendOffLog(branchId,cafeState.terminalId,'printer.error',err.message);if(p){p.className='error';p.textContent=err.message;}}
    });
    document.querySelector('#dismiss-receipt')?.addEventListener('click',()=>{cafeState.lastReceipt=null;navigate('cafe');});
    document.querySelector('#pos-loy-lookup')?.addEventListener('click',async()=>{
      const raw=(document.querySelector('#pos-loy-input').value||'').trim().toUpperCase();
      const p=document.querySelector('#pos-loy-msg');
      if(!raw){p.className='error';p.textContent='Enter a member code or QR token.';return;}
      try{
        const payload=raw.startsWith('QR-')?{qrToken:raw}:{memberCode:raw};
        cafeState.memberLookup=await api('loyalty/checkout/lookup',payload);
        cafeState.loyMsg=`Loaded ${cafeState.memberLookup.memberCode} (narrow checkout view — zero PII).`;
        await navigate('cafe');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#pos-loy-clear')?.addEventListener('click',()=>{cafeState.memberLookup=null;cafeState.loyMsg='';navigate('cafe');});
    document.querySelector('#pos-loy-redeem')?.addEventListener('click',async()=>{
      const p=document.querySelector('#pos-loy-msg');
      const qr=cafeState.memberLookup?.token?.qrToken;if(!qr)return;
      try{
        const res=await api('loyalty/checkout/redeem',{qrToken:qr,branchId});
        cafeState.memberLookup=await api('loyalty/checkout/lookup',{memberCode:cafeState.memberLookup.memberCode});
        cafeState.loyMsg=`Redeemed ${res.redemption.rewardCode} (-${Math.abs(res.redemption.pointsDelta)} pts). Balance: ${res.balance.pointsBalance} pts.`;
        await navigate('cafe');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#pos-loy-award')?.addEventListener('click',async()=>{
      const p=document.querySelector('#pos-loy-msg');
      if(!cafeState.lastReceipt||!cafeState.memberLookup)return;
      try{
        const res=await api('loyalty/earn',{saleId:cafeState.lastReceipt.saleId,customerId:cafeState.memberLookup.customerId});
        cafeState.memberLookup=await api('loyalty/checkout/lookup',{memberCode:cafeState.memberLookup.memberCode});
        cafeState.loyMsg=`Awarded +${res.event.pointsDelta} pts for sale ${cafeState.lastReceipt.saleId.slice(0,8)}. Balance: ${res.balance.pointsBalance} pts.`;
        await navigate('cafe');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#cancel-resume')?.addEventListener('click',()=>{cafeState.activeOrder=null;cafeState.cart=[];navigate('cafe');});
    document.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>{
      const itemId=b.dataset.add;
      const mod=(document.querySelector('#line-mod').value||'').trim();
      const existing=cafeState.cart.find(l=>l.itemId===itemId&&(l.modifiers||'')===mod);
      if(existing)existing.qty+=1;else cafeState.cart.push({itemId,qty:1,...(mod?{modifiers:mod}:{})});
      draw();
    });
    document.querySelectorAll('[data-quick]').forEach(b=>b.onclick=()=>{
      if(b.dataset.quick==='clear'){document.querySelector('#tender').value='';draw();return;}
      const v=b.dataset.quick==='exact'?totalOf():Number(b.dataset.quick);
      document.querySelector('#tender').value=(v/100).toFixed(2);
      draw();
    });
    document.querySelector('#tender').oninput=draw;
    document.querySelector('#hold-ticket')?.addEventListener('click',async()=>{
      const p=document.querySelector('#pay-result');
      try{
        const ord=await api('orders',{branchId,...(cafeState.terminalId?{terminalId:cafeState.terminalId}:{}),orderType:cafeState.orderType,note:cafeState.orderNote,lines:cafeState.cart});
        cafeState.cart=[];cafeState.orderNote='';cafeState.banner=`Ticket #${ord.id.slice(0,8)} saved to Open Tickets. No stock or journal posted yet.`;
        await navigate('cafe');
      }catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#charge').onclick=async()=>{
      const p=document.querySelector('#pay-result');
      try{
        const total=totalOf();
        const method=cafeState.offlineMode?'cash':cafeState.payMethod;
        let payment;
        if(method==='cash'){
          const tendered=Math.round(Number(document.querySelector('#tender').value)*100);
          payment={method:'cash',tenderedCentavos:tendered};
        }else if(method==='ewallet'||method==='card'){
          payment={method,amountCentavos:total,referenceNo:(document.querySelector('#pay-ref').value||'').trim()};
        }else{
          const cashAmt=Math.round(Number(document.querySelector('#split-cash').value)*100);
          const secondAmt=total-cashAmt;
          payment={method:'split',tenders:[{method:'cash',amountCentavos:cashAmt},{method:cafeState.splitSecondMethod,amountCentavos:secondAmt,referenceNo:(document.querySelector('#split-ref').value||'').trim()}]};
        }
        const queueOffline=()=>{
          const q=getOffQueue(branchId);
          const saleId='off-'+crypto.randomUUID().slice(0,12);
          const localReceiptNo=`OFF-${today().replace(/-/g,'')}-${String(q.length+1).padStart(3,'0')}`;
          const sub=subTotalOf(),discObj=discountPayloadOf(sub),discAmt=discountCentavosOf(sub,discObj),totalCentavos=sub-discAmt;
          const nowIso=new Date().toISOString();
          const enrichedLines=cafeState.cart.map(l=>({...l,itemName:itemName(l.itemId),lineTotalCentavos:priceOf(l.itemId)*l.qty}));
          q.push({saleId,localReceiptNo,clientCapturedAt:nowIso,businessDate:today(),...(cafeState.terminalId?{terminalId:cafeState.terminalId}:{}),orderType:cafeState.orderType,lines:cafeState.cart,...(discObj?{discount:discObj}:{}),clientTotalCentavos:totalCentavos,payment});
          saveOffQueue(branchId,q);
          const kt=getOffKds(branchId);
          kt.push({id:`off-tkt-${saleId}`,saleId,branchId,terminalId:cafeState.terminalId||null,orderType:cafeState.orderType,station:items.find(i=>i.id===cafeState.cart[0]?.itemId)?.station||'bar',status:'open',offlineLocal:true,lines:cafeState.cart.map(l=>({...l,itemName:itemName(l.itemId)})),createdAt:nowIso});
          saveOffKds(branchId,kt);
          return {saleId,localReceiptNo,branchId,soldAt:nowIso,offlineUnsynced:true,lines:enrichedLines,subtotalCentavos:sub,discountCentavos:discAmt,totalCentavos,consumption:[],payment:{method:'cash',tenderedCentavos:payment.tenderedCentavos,changeCentavos:Math.max(0,payment.tenderedCentavos-totalCentavos)}};
        };
        let r;
        if(cafeState.offlineMode&&!cafeState.activeOrder){
          r=queueOffline();
        }else{
          try{
            const discObj=discountPayloadOf(subTotalOf());
            r=cafeState.activeOrder
              ?await api(`orders/${encodeURIComponent(cafeState.activeOrder)}/pay`,{payment,...(discObj?{discount:discObj}:{})})
              :await api('sales',{saleId:crypto.randomUUID(),branchId,...(cafeState.terminalId?{terminalId:cafeState.terminalId}:{}),orderType:cafeState.orderType,lines:cafeState.cart,payment,...(discObj?{discount:discObj}:{})});
          }catch(netErr){
            if((netErr instanceof TypeError||netErr?.isNetworkError)&&!cafeState.activeOrder&&getOffSnap(branchId)&&method==='cash'){
              cafeState.offlineMode=true;
              r=queueOffline();
            }else throw netErr;
          }
        }
        cafeState.cart=[];cafeState.activeOrder=null;cafeState.orderNote='';cafeState.banner='';cafeState.payRef='';cafeState.splitCash='';cafeState.splitRef='';cafeState.discountKey='none';cafeState.lastReceipt=r;
        await navigate('cafe');
      }catch(err){p.className='error';p.textContent=err.message;}
    };
    draw();
  }else if(cafeState.tab==='tickets'){
    document.querySelectorAll('[data-resume]').forEach(b=>b.onclick=()=>{
      const ord=openOrders.find(x=>x.id===b.dataset.resume);if(!ord)return;
      cafeState.activeOrder=ord.id;cafeState.cart=ord.lines.map(l=>({...l}));cafeState.orderType=ord.orderType||'takeaway';cafeState.orderNote=ord.note||'';if(ord.terminalId)cafeState.terminalId=ord.terminalId;
      cafeState.tab='pos';navigate('cafe');
    });
    document.querySelectorAll('[data-void]').forEach(b=>b.onclick=async()=>{
      const reason=prompt('Void reason (5+ characters)');if(!reason)return;
      const p=document.querySelector('#ticket-msg');
      try{await api(`orders/${encodeURIComponent(b.dataset.void)}/void`,{reason});await navigate('cafe');}
      catch(err){p.className='error';p.textContent=err.message;}
    });
  }else if(cafeState.tab==='receipts'){
    document.querySelector('#rec-date').onchange=e=>{cafeState.date=e.target.value;navigate('cafe');};
    document.querySelectorAll('[data-print-sale]').forEach(b=>b.onclick=()=>{
      const s=salesList.find(x=>x.response?.saleId===b.dataset.printSale);
      if(s?.response)openPrintPreview({title:`Reprint Receipt · ${s.response.saleId.slice(0,8)}`,kind:'thermal',bodyHtml:thermalHtmlFor(s.response)});
    });
    document.querySelectorAll('[data-pick-refund]').forEach(b=>b.onclick=()=>{
      cafeState.refundSaleId=b.dataset.pickRefund;
      const input=document.querySelector('#refund-form input[name=sale]');
      if(input){input.value=cafeState.refundSaleId;document.querySelector('#refund-form textarea[name=reason]')?.focus();}
    });
    document.querySelector('#refund-form').onsubmit=async e=>{
      e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#refund-result');
      try{await api(`sales/${encodeURIComponent(f.get('sale'))}/refund`,{reason:f.get('reason'),recoverable:false});cafeState.refundSaleId='';await navigate('cafe');}
      catch(err){p.className='error';p.textContent=err.message;}
    };
  }else if(cafeState.tab==='kds'){
    document.querySelectorAll('[data-kds-filter]').forEach(b=>b.onclick=()=>{cafeState.kdsStatus=b.dataset.kdsFilter;navigate('cafe');});
    document.querySelector('#kds-refresh').onclick=()=>navigate('cafe');
    bindKdsActions(branchId);
  }else if(cafeState.tab==='close'){
    document.querySelector('#j-date')?.addEventListener('change',e=>{cafeState.date=e.target.value;navigate('cafe');});
    document.querySelector('#shift-open-form')?.addEventListener('submit',async e=>{
      e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#shift-open-msg');
      try{await api('shifts/open',{branchId,terminalId:f.get('terminalId'),openingFloatCentavos:Math.round(Number(f.get('openingPesos'))*100),note:f.get('note')});await navigate('cafe');}
      catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelectorAll('[data-shift-close]').forEach(b=>b.onclick=async()=>{
      const expPesos=(Number(b.dataset.exp||0)/100).toFixed(2);
      const raw=prompt(`Counted cash in drawer ₱ (Expected ₱${expPesos})`,expPesos);
      if(raw===null)return;
      const reason=prompt('Shift handoff / variance note (5+ characters)','End-of-shift drawer count verified');
      if(!reason)return;
      const p=document.querySelector('#shift-msg');
      try{await api(`shifts/${encodeURIComponent(b.dataset.shiftClose)}/close`,{countedCashCentavos:Math.round(Number(raw)*100),reason});await navigate('cafe');}
      catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#close-day')?.addEventListener('submit',async e=>{
      e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#close-result');
      try{await api('closings',{branchId,date:today(),reason:f.get('reason')});await navigate('cafe');}
      catch(err){p.className='error';p.textContent=err.message;}
    });
    document.querySelector('#print-zread')?.addEventListener('click',()=>{
      const pRows=(breakdown?.byPaymentMethod||[]).map(m=>[m.method.toUpperCase(),String(m.salesCount),peso(m.grossCentavos),peso(m.refundsCentavos),peso(m.netCentavos)]);
      const cRows=(breakdown?.byCashier||[]).map(c=>[c.cashierId,String(c.orders),peso(c.grossCentavos),peso(c.discountsCentavos),peso(c.refundsCentavos),peso(c.netCentavos)]);
      openPrintPreview({title:`${report.closed?'Z-Read (Closed)':'X-Read (Mid-Day)'} · ${branchName} · ${date}`,bodyHtml:`<div class="p-doc-head"><div><h2>${report.closed?'Z-READ DAILY CLOSE':'X-READ SHIFT SNAPSHOT'}</h2><small>${esc(branchName)} · Business date: ${esc(date)}</small></div><div><b>NOT AN OFFICIAL BIR Z-READ · TAX NOT CONFIGURED</b></div></div><h3>Sales Summary</h3>${table(['Orders','Refunded','Voided','Gross','Refunds','Net','Day Status'],[[report.orders,report.refundedOrders,report.voidedOrders??0,peso(report.grossCentavos),peso(report.refundsCentavos),peso(report.netCentavos),report.closed?'Closed':'Open']])}<h3 class="section">By Payment Method</h3>${table(['Method','Sales','Gross','Refunds','Net'],pRows)}<h3 class="section">By Cashier</h3>${table(['Cashier','Orders','Gross','Discounts','Refunds','Net'],cRows)}<p class="muted section">Printed ${esc(manilaTime(new Date().toISOString()))} Manila · Local RDV POS</p>`});
    });
  }else if(cafeState.tab==='att'){
    bindCameraKiosk('#cafe-kiosk-form','#cafe-kiosk-msg','cafe',`CAFE-KIOSK-${branchId.toUpperCase()}`);
  }else if(cafeState.tab==='tables'){
    bindTablesWaitlistActions(branchId);
  }else if(cafeState.tab==='checklists'){
    bindChecklistsActions(branchId);
  }
}

async function cafeOversightView(){
  const bs=await api('branches');
  if(!cafeState.date)cafeState.date=today();
  if(!cafeState.branchId||!bs.some(b=>b.id===cafeState.branchId))cafeState.branchId=bs[0]?.id||'';
  const date=cafeState.date,branchId=cafeState.branchId;
  const isSuper=me.user.roles.includes('superadmin');
  const [reports,salesList,tickets,closings,journal,terminals,gmComp,tables,waitlist,checklists,menuEng]=await Promise.all([
    Promise.all(bs.map(b=>api(`reports/daily?branchId=${encodeURIComponent(b.id)}&date=${encodeURIComponent(date)}`).then(r=>({name:b.name,...r})))),
    api(`sales?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`),
    api(`tickets?branchId=${encodeURIComponent(branchId)}&status=all`),
    api(`closings?branchId=${encodeURIComponent(branchId)}`),
    api(`journal?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`),
    api(`terminals?branchId=${encodeURIComponent(branchId)}`),
    api(`cafe/gm-comparison?date=${encodeURIComponent(date)}`),
    api(`cafe/tables?branchId=${encodeURIComponent(branchId)}`).catch(()=>[]),
    api(`cafe/waitlist?branchId=${encodeURIComponent(branchId)}`).catch(()=>[]),
    api(`cafe/checklists?branchId=${encodeURIComponent(branchId)}`).catch(()=>[]),
    api(`cafe/menu-engineering?branchId=${encodeURIComponent(branchId)}&days=30`).catch(()=>null)
  ]);
  const termPanel=isSuper?`<div class="panel section"><h2>Terminals · ${esc(bs.find(b=>b.id===branchId)?.name||branchId)}</h2>${table(['Terminal ID','Name','Status','Action'],terminals.map(t=>[t.id,t.name,t.status,`<button data-term-toggle="${esc(t.id)}" data-next="${t.status==='active'?'false':'true'}">${t.status==='active'?'Disable':'Enable'}</button>`]),{rawCols:[3]})}
  <form id="new-terminal" class="section"><h3>Add terminal</h3><div class="split"><label>Terminal ID<input name="id" required pattern="[a-z0-9][a-z0-9\\-]{1,39}" placeholder="city-counter-1"></label><label>Name<input name="name" required minlength="2" maxlength="60" placeholder="Counter 1"></label></div><button class="primary" type="submit">Create terminal</button><p id="term-msg"></p></form></div>`:'';

  const ovTabs=`<div class="tabs">
    <button class="${cafeState.ovTab==='overview'?'active':''}" data-ovtab="overview">Branch Oversight</button>
    <button class="${cafeState.ovTab==='compare'?'active':''}" data-ovtab="compare">Multi-Store Comparison</button>
    <button class="${cafeState.ovTab==='tables'?'active':''}" data-ovtab="tables">Tables & Waitlist</button>
    <button class="${cafeState.ovTab==='checklists'?'active':''}" data-ovtab="checklists">Checklists</button>
    <button class="${cafeState.ovTab==='menueng'?'active':''}" data-ovtab="menueng">Menu & Forecast</button>
  </div>`;

  let ovBody='';
  if(cafeState.ovTab==='compare'){
    ovBody=renderGmComparisonPanel(gmComp);
  }else if(cafeState.ovTab==='tables'){
    ovBody=renderTablesWaitlistPanel(tables,waitlist);
  }else if(cafeState.ovTab==='checklists'){
    ovBody=renderChecklistsPanel(checklists,date);
  }else if(cafeState.ovTab==='menueng'){
    ovBody=renderMenuEngineeringPanel(menuEng);
  }else{
    ovBody=`<div class="panel"><h2>Multi-branch daily summary (${esc(date)})</h2>${table(['Branch','Orders','Refunded','Voided','Gross','Refunds','Net','Status'],reports.map(r=>[r.name,String(r.orders),String(r.refundedOrders),String(r.voidedOrders??0),peso(r.grossCentavos),peso(r.refundsCentavos),peso(r.netCentavos),r.closed?'Closed':'Open']))}</div>
    <div class="panel section"><h3>Receipts (${salesList.length})</h3>${table(['Sale ID','Time','Terminal','Total','Status'],salesList.map(s=>[s.response.saleId,manilaTime(s.response.soldAt),s.response.terminalId||'—',peso(s.response.totalCentavos),s.status]))}</div>
    <div class="panel section"><h2>KDS tickets</h2>${renderKdsCards(tickets)}</div>
    <div class="panel section"><h2>Sales journal (${esc(date)})</h2>${renderJournalPanel(journal)}</div>
    <div class="panel section"><h2>Daily closings</h2>${table(['Date','Orders','Refunded','Voided','Gross','Refunds','Net','Closed by','Reason'],closings.map(c=>[c.date,String(c.orders),String(c.refundedOrders),String(c.voidedOrders??0),peso(c.grossCentavos),peso(c.refundsCentavos),peso(c.netCentavos),c.closedBy,c.reason]))}</div>
    ${termPanel}`;
  }

  shell(`<div class="panel mb-14"><div class="split"><label class="field-narrow">Business date<input id="ov-date" type="date" value="${esc(date)}"></label><label class="field-branch">Active branch<select id="ov-branch">${bs.map(b=>`<option value="${esc(b.id)}" ${b.id===branchId?'selected':''}>${esc(b.name)}</option>`).join('')}</select></label></div></div>
  ${ovTabs}${ovBody}`);

  document.querySelectorAll('[data-ovtab]').forEach(b=>b.onclick=()=>{cafeState.ovTab=b.dataset.ovtab;navigate('cafe');});
  document.querySelector('#ov-date').onchange=e=>{cafeState.date=e.target.value;navigate('cafe');};
  document.querySelector('#ov-branch').onchange=e=>{cafeState.branchId=e.target.value;navigate('cafe');};
  document.querySelectorAll('[data-term-toggle]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Reason for terminal status change (5+ characters)');if(!reason)return;
    try{await api(`terminals/${encodeURIComponent(b.dataset.termToggle)}/status`,{active:b.dataset.next==='true',reason});await navigate('cafe');}
    catch(err){alert(err.message);}
  });
  document.querySelector('#new-terminal')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#term-msg');
    try{await api('terminals',{id:f.get('id'),branchId,name:f.get('name')});await navigate('cafe');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  if(cafeState.ovTab==='tables')bindTablesWaitlistActions(branchId);
  if(cafeState.ovTab==='checklists')bindChecklistsActions(branchId);
}

async function realestateView(){
  if(!reState.period)reState.period=today().slice(0,7);
  const period=reState.period;
  const isRe=me.user.roles.some(r=>['superadmin','realestate'].includes(r));
  const isFin=me.user.roles.some(r=>['superadmin','finance'].includes(r));
  const isSuper=me.user.roles.includes('superadmin');
  const [ov,reExpenses]=await Promise.all([
    api(`realestate/overview?period=${encodeURIComponent(period)}`),
    api('finance/expenses?entityId=realestate').catch(()=>[])
  ]);
  const propName=id=>ov.properties.find(p=>p.id===id)?.name||id;
  const totalCarrying=ov.properties.reduce((s,p)=>s+p.carryingCentavos,0);
  const totalIndicative=ov.properties.reduce((s,p)=>s+(p.indicativeEstimateCentavos||0),0);
  const billedRent=ov.rentInvoices.filter(r=>r.period===period).reduce((s,r)=>s+r.baseRentCentavos,0);
  const openRent=ov.rentInvoices.filter(r=>r.period===period&&r.status==='unpaid').reduce((s,r)=>s+r.baseRentCentavos,0);

  const tabBar=`<div class="tabs">
    <button class="${reState.tab==='portfolio'?'active':''}" data-retab="portfolio">Portfolio & Acquisitions (${ov.properties.length})</button>
    <button class="${reState.tab==='construction'?'active':''}" data-retab="construction">Construction & CAPEX (${ov.contractorClaims.length})</button>
    <button class="${reState.tab==='leases'?'active':''}" data-retab="leases">Leases & Rent Billing (${ov.rentInvoices.length})</button>
    <button class="${reState.tab==='maint'?'active':''}" data-retab="maint">Maintenance & Permits (${ov.maintenanceOrders.length})</button>
    <button class="${reState.tab==='links'?'active':''}" data-retab="links">Finance & HR Links</button>
  </div>`;

  const periodHdr=`<div class="panel mb-14"><div class="row"><label class="field-compact">Period (YYYY-MM)<input id="re-period" type="month" value="${esc(period)}"></label>
    ${badge('100% Holdings-owned','purple')}${badge(`Entity revenue: ${peso(ov.financeSummary.revenueCentavos)}`,'ok')}${badge(`Entity OPEX: ${peso(ov.financeSummary.operatingExpensesCentavos)}`)}${badge('Market estimates not posted to GL','warn')}
  </div></div>`;

  let body='';
  if(reState.tab==='portfolio'){
    const pRows=ov.properties.map(p=>[p.code,p.name,p.location,p.classification,peso(p.carryingCentavos),p.indicativeEstimateCentavos===null?'Not valued':peso(p.indicativeEstimateCentavos),p.status]);
    const aRows=ov.acquisitions.map(a=>[a.code,a.name,a.location,peso(a.askingCentavos),peso(a.estAnnualNoiCentavos),a.dueDiligence,a.status,isSuper&&['review','draft'].includes(a.status)&&a.requestedBy!==me.user.id?`<button class="primary" data-acq-dec="${esc(a.id)}" data-dec="approve">Approve</button> <button class="danger" data-acq-dec="${esc(a.id)}" data-dec="reject">Reject</button>`:(a.decisionReason||a.status)]);
    body=`<div class="grid">${metric('Properties',ov.properties.length,'Real Estate portfolio')}${metric('Carrying value (GL basis)',peso(totalCarrying),'Book assets (not revalued)')}${metric('Indicative market est.',peso(totalIndicative),'Uncertified separate estimates')}${metric(`Rent billed (${period})`,peso(billedRent),`Outstanding: ${peso(openRent)}`)}</div>
    <div class="split mb-14">
      <div class="panel"><h2>Property & valuation register</h2><p class="muted">Title holder is distinct from tenant/operator; indicative estimates never adjust GL carrying values.</p>${table(['Code','Property','Location','Classification','Carrying value','Indicative est.','Status'],pRows)}</div>
      <div class="panel"><h2>Portfolio & lease summary (${esc(period)})</h2><p class="muted">Holding entity ownership and rental income boundaries.</p><div class="kv-list"><div class="kv-row"><span>Active leases</span><b>${ov.leases.length}</b></div><div class="kv-row"><span>Entity revenue (${esc(period)})</span><b>${esc(peso(ov.financeSummary.revenueCentavos))}</b></div><div class="kv-row"><span>OPEX (${esc(period)})</span><b>${esc(peso(ov.financeSummary.operatingExpensesCentavos))}</b></div><div class="kv-row"><span>Intercompany rent</span><b>${esc(peso(ov.financeSummary.intercompanyRevenueCentavos))}</b></div></div></div>
    </div>
    <div class="split section">
      <div class="panel"><h2>Register property</h2><form id="re-prop-form"><div class="split"><label>Name<input name="name" required minlength="3" maxlength="100"></label><label>Location<input name="location" required minlength="2" maxlength="100"></label></div><div class="split"><label>Classification<input name="classification" value="Investment property" required></label><label>Status<select name="status"><option value="vacant">Vacant</option><option value="construction">Construction</option></select></label></div><div class="split"><label>Carrying cost (₱)<input name="carryingPesos" type="number" min="0" step="0.01" required></label><label>Indicative estimate (₱, optional)<input name="estPesos" type="number" min="0" step="0.01"></label></div><button class="primary" type="submit">Add property</button><p id="re-prop-msg"></p></form></div>
      <div class="panel"><h2>New acquisition pipeline</h2><form id="re-acq-form"><div class="split"><label>Opportunity<input name="name" required minlength="3" maxlength="100"></label><label>Location<input name="location" required minlength="2" maxlength="100"></label></div><div class="split"><label>Asking price (₱)<input name="askingPesos" type="number" min="1" step="0.01" required></label><label>Est. acq. costs (₱)<input name="acqCostPesos" type="number" min="0" step="0.01" value="0" required></label></div><div class="split"><label>Est. annual NOI (₱)<input name="noiPesos" type="number" min="0" step="0.01" required></label><label>Due diligence<input name="dueDiligence" required value="Title & zoning check"></label></div><button class="primary" type="submit">Submit for executive review</button><p id="re-acq-msg"></p></form></div>
    </div>
    <div class="panel section"><h2>Acquisition pipeline (no commitments until approved)</h2>${table(['Code','Opportunity','Location','Asking','Est. NOI','Due diligence','Status','Decision'],aRows,{rawCols:[7]})}<p id="re-acq-dec-msg"></p></div>`;
  }else if(reState.tab==='construction'){
    const prj=ov.constructionProjects[0];
    const msRows=prj?prj.milestones.map(ms=>[ms.name,`${ms.weightPct}%`,ms.targetMonth,`${ms.progressPct}%`,isRe?`<button data-ms-up="${esc(prj.id)}" data-ms-id="${esc(ms.id)}" data-ms-cur="${ms.progressPct}">Update %</button>`:'—']):[];
    const clRows=ov.contractorClaims.map(c=>{
      let act='—';
      if(c.status==='submitted')act=isFin&&c.submittedBy!==me.user.id?`<button class="primary" data-clm-app="${esc(c.id)}">Approve</button>`:badge('Awaiting Finance approver','warn');
      else if(c.status==='approved')act=isFin?`<button class="primary" data-clm-post="${esc(c.id)}">Post CAPEX (1500)</button>`:badge('Approved for CAPEX GL','ok');
      else act=`CAPEX GL (${c.journalId.slice(0,12)})`;
      return [c.claimNumber,c.contractorName,c.period,peso(c.grossCertifiedCentavos),`${peso(c.retentionCentavos)} (${pct(c.retentionBps)})`,peso(c.netPayableCentavos),c.status,act];
    });
    body=`${prj?`<div class="grid">${metric('Project',prj.code,propName(prj.propertyId))}${metric('Approved budget',peso(prj.approvedBudgetCentavos),'Baseline v1')}${metric('Actual CAPEX posted',peso(prj.actualCostCentavos),`Commitments: ${peso(prj.openCommitmentsCentavos)}`)}${metric('Physical progress',`${prj.progressPct}%`,'Weighted certified milestones')}</div>
    <div class="panel section"><h2>Construction milestones · ${esc(prj.name)}</h2>${table(['Milestone','Weight','Target','Progress','Action'],msRows,{rawCols:[4]})}<p id="re-ms-msg"></p></div>`:''}
    <div class="panel section"><h2>Submit certified contractor progress claim (CAPEX only)</h2><p class="muted">Construction claims post to 1500 Property & Fleet (CAPEX), separated from 6100 OPEX and cafe ingredient procurement.</p>
      <form id="re-clm-form"><div class="split"><label>Project<select name="projectId">${ov.constructionProjects.map(x=>`<option value="${esc(x.id)}">${esc(x.code)} · ${esc(x.name)}</option>`).join('')}</select></label><label>Contractor<input name="contractorName" required minlength="2" maxlength="100"></label></div>
      <div class="split"><label>Gross certified (₱)<input name="grossPesos" type="number" min="1" step="0.01" required></label><label>Retention (%)<input name="retentionPct" type="number" min="0" max="50" step="0.01" value="10" required></label></div>
      <div class="split"><label>Evidence ref<input name="evidenceRef" required minlength="2" maxlength="120" placeholder="CERT-2026-03"></label><label>Date (${esc(period)})<input name="date" type="date" value="${esc(period===today().slice(0,7)?today():period+'-01')}" required></label></div>
      <label>Work description<textarea name="description" required minlength="5" maxlength="200"></textarea></label>
      <button class="primary" type="submit">Submit progress claim</button><p id="re-clm-msg"></p></form>
    </div>
    <div class="panel section"><h2>Contractor progress claims (${ov.contractorClaims.length})</h2>${table(['Claim #','Contractor','Period','Gross','Retention','Net AP','Status','Action'],clRows,{rawCols:[7]})}<p id="re-clm-act-msg"></p></div>`;
  }else if(reState.tab==='leases'){
    const lRows=ov.leases.map(l=>[l.code,propName(l.propertyId),l.tenantName,l.intercompany?`Intercompany (${l.counterpartyEntityId})`:'External',peso(l.monthlyBaseRentCentavos),peso(l.securityDepositCentavos),l.status,`<button class="primary" data-rent-bill="${esc(l.id)}">Bill ${esc(period)} rent</button>`]);
    const invRows=ov.rentInvoices.map(i=>{
      let act=i.status==='unpaid'?(isFin?`<button class="primary" data-rent-col="${esc(i.id)}">Collect cash</button>`:'Unpaid'):`Paid (${i.collectionJournalId?.slice(0,10)})`;
      if(i.intercompany&&!i.counterpartyPosted&&isFin)act+=` <button data-rent-cp="${esc(i.id)}">Mirror ${esc(i.counterpartyEntityId)} 6200</button>`;
      return [i.docNumber,i.leaseCode,i.tenantName,i.period,peso(i.baseRentCentavos),i.intercompany?`IC (${i.counterpartyPosted?'mirrored':'mirror pending'})`:'External',i.status,act];
    });
    body=`<div class="panel"><h2>Lease agreements</h2><p class="muted">Security deposits are tracked separately from rental income. Related-party leases post to 4200/1200 for group elimination.</p>${table(['Lease','Property','Tenant','Type','Base rent/mo','Security deposit','Status','Action'],lRows,{rawCols:[7]})}<p id="re-bill-msg"></p></div>
    <div class="panel section"><h2>New lease agreement</h2><form id="re-lease-form">
      <div class="split"><label>Property<select name="propertyId">${ov.properties.map(p=>`<option value="${esc(p.id)}">${esc(p.code)} · ${esc(p.name)}</option>`).join('')}</select></label><label>Tenant name<input name="tenantName" required minlength="2" maxlength="100"></label></div>
      <div class="split"><label>Monthly base rent (₱)<input name="rentPesos" type="number" min="1" step="0.01" required></label><label>Security deposit (₱)<input name="depositPesos" type="number" min="0" step="0.01" value="0" required></label></div>
      <label class="checkline"><input type="checkbox" name="intercompany"> Related-party / intercompany lease</label>
      <div data-re-ic class="hidden"><label>Counterparty RDV entity<select name="counterpartyEntityId"><option value="logistics">Logistics</option><option value="holdings">Holdings</option><option value="commissary">Commissary</option><option value="principal">Cafe Corp. (Principal)</option></select></label></div>
      <button class="primary" type="submit">Create lease</button><p id="re-lease-msg"></p>
    </form></div>
    <div class="panel section"><h2>Rent invoices & collections (${ov.rentInvoices.length})</h2>${table(['Invoice #','Lease','Tenant','Period','Base rent','Scope','Status','Action'],invRows,{rawCols:[7]})}<p id="re-inv-msg"></p></div>`;
  }else if(reState.tab==='maint'){
    const wRows=ov.maintenanceOrders.map(w=>[w.code,propName(w.propertyId),w.task,w.assignee,w.dueDate,peso(w.costCentavos||0),w.status,w.status!=='complete'&&isRe?`<button class="primary" data-wo-done="${esc(w.id)}">Complete & route OPEX</button>`:(w.expenseId?'OPEX submitted':w.status)]);
    const prmRows=ov.propertyPermits.map(p=>[p.name,p.targetRef,p.docRef,p.reviewSchedule,p.status]);
    body=`<div class="panel"><h2>Maintenance work orders (OPEX 6100)</h2>${table(['WO #','Property','Task','Assignee','Due','Cost','Status','Action'],wRows,{rawCols:[7]})}<p id="re-wo-msg"></p></div>
    <div class="split section">
      <div class="panel"><h2>Schedule maintenance</h2><form id="re-wo-form"><label>Property<select name="propertyId">${ov.properties.map(p=>`<option value="${esc(p.id)}">${esc(p.code)} · ${esc(p.name)}</option>`).join('')}</select></label><label>Task<input name="task" required minlength="3" maxlength="160"></label><div class="split"><label>Assignee<input name="assignee" value="EMP-004" required></label><label>Estimated cost (₱)<input name="costPesos" type="number" min="0" step="0.01" value="0" required></label></div><button class="primary" type="submit">Create work order</button><p id="re-wo-form-msg"></p></form></div>
      <div class="panel"><h2>Permits & document vault</h2>${table(['Document','Ref target','Reference','Review','Status'],prmRows)}<form id="re-prm-form" class="section"><h3>Add permit / title record</h3><div class="split"><label>Document name<input name="name" required minlength="3" maxlength="80"></label><label>Target ref<input name="targetRef" value="RE-001" required></label></div><div class="split"><label>Doc ref<input name="docRef" required minlength="2" maxlength="120"></label><label>Status<select name="status"><option value="verified">verified</option><option value="due">due</option><option value="pending">pending</option></select></label></div><button type="submit">Record document</button><p id="re-prm-msg"></p></form></div>
    </div>`;
  }else{
    body=`${deptExpensePanel('realestate','Real Estate',reExpenses,'re-exp-form','re-exp-msg')}
    <div class="panel section"><h2>Real Estate Finance & HR summary (${esc(period)})</h2><div class="grid">${metric('Rental & other revenue',peso(ov.financeSummary.revenueCentavos),'Posted accrual revenue')}${metric('Operating expenses',peso(ov.financeSummary.operatingExpensesCentavos),'OPEX 6100 / 6200 only')}${metric('CAPEX carrying assets',peso(totalCarrying),'Separate from OPEX')}${metric('Intercompany rent',peso(ov.financeSummary.intercompanyRevenueCentavos),'4200 elimination scope')}</div></div>`;
  }

  shell(`${periodHdr}${tabBar}${body}`);
  document.querySelectorAll('[data-retab]').forEach(b=>b.onclick=()=>{reState.tab=b.dataset.retab;navigate('realestate');});
  document.querySelector('#re-period').onchange=e=>{if(e.target.value){reState.period=e.target.value;navigate('realestate');}};

  document.querySelector('#re-prop-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#re-prop-msg');
    const estStr=String(f.get('estPesos')||'').trim();
    try{await api('realestate/properties',{name:f.get('name'),location:f.get('location'),classification:f.get('classification'),status:f.get('status'),carryingCentavos:Math.round(Number(f.get('carryingPesos'))*100),indicativeEstimateCentavos:estStr?Math.round(Number(estStr)*100):null});await navigate('realestate');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#re-acq-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#re-acq-msg');
    try{await api('realestate/acquisitions',{name:f.get('name'),location:f.get('location'),askingCentavos:Math.round(Number(f.get('askingPesos'))*100),estAcqCostCentavos:Math.round(Number(f.get('acqCostPesos'))*100),estAnnualNoiCentavos:Math.round(Number(f.get('noiPesos'))*100),dueDiligence:f.get('dueDiligence')});await navigate('realestate');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-acq-dec]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Decision reason (5+ characters)');if(!reason)return;
    try{await api(`realestate/acquisitions/${encodeURIComponent(b.dataset.acqDec)}/decide`,{decision:b.dataset.dec,reason});await navigate('realestate');}
    catch(err){document.querySelector('#re-acq-dec-msg').className='error';document.querySelector('#re-acq-dec-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-ms-up]').forEach(b=>b.onclick=async()=>{
    const val=Number(prompt('New milestone progress % (0–100)',b.dataset.msCur));if(!Number.isInteger(val))return;
    const reason=prompt('Inspection / evidence reason (5+ characters)','Certified engineer site inspection');if(!reason)return;
    try{await api(`realestate/projects/${encodeURIComponent(b.dataset.msUp)}/milestone`,{milestoneId:b.dataset.msId,progressPct:val,reason});await navigate('realestate');}
    catch(err){document.querySelector('#re-ms-msg').className='error';document.querySelector('#re-ms-msg').textContent=err.message;}
  });
  document.querySelector('#re-clm-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#re-clm-msg');
    try{await api('realestate/claims',{projectId:f.get('projectId'),contractorName:f.get('contractorName'),period,date:f.get('date'),grossCertifiedCentavos:Math.round(Number(f.get('grossPesos'))*100),retentionBps:Math.round(Number(f.get('retentionPct'))*100),evidenceRef:f.get('evidenceRef'),description:f.get('description')});await navigate('realestate');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-clm-app]').forEach(b=>b.onclick=async()=>{
    try{await api(`realestate/claims/${encodeURIComponent(b.dataset.clmApp)}/approve`,{});await navigate('realestate');}
    catch(err){document.querySelector('#re-clm-act-msg').className='error';document.querySelector('#re-clm-act-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-clm-post]').forEach(b=>b.onclick=async()=>{
    try{await api(`realestate/claims/${encodeURIComponent(b.dataset.clmPost)}/post-capex`,{});await navigate('realestate');}
    catch(err){document.querySelector('#re-clm-act-msg').className='error';document.querySelector('#re-clm-act-msg').textContent=err.message;}
  });
  const lsForm=document.querySelector('#re-lease-form');
  if(lsForm){
    const icChk=lsForm.querySelector('input[name="intercompany"]'),icBox=lsForm.querySelector('[data-re-ic]');
    const sync=()=>icBox?.classList.toggle('hidden',!icChk?.checked);
    icChk?.addEventListener('change',sync);sync();
    lsForm.addEventListener('submit',async e=>{
      e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#re-lease-msg');
      const intercompany=icChk.checked;
      try{await api('realestate/leases',{propertyId:f.get('propertyId'),tenantName:f.get('tenantName'),intercompany,...(intercompany?{counterpartyEntityId:f.get('counterpartyEntityId')}:{}),monthlyBaseRentCentavos:Math.round(Number(f.get('rentPesos'))*100),securityDepositCentavos:Math.round(Number(f.get('depositPesos'))*100)});await navigate('realestate');}
      catch(err){p.className='error';p.textContent=err.message;}
    });
  }
  document.querySelectorAll('[data-rent-bill]').forEach(b=>b.onclick=async()=>{
    try{await api('realestate/rent-invoices',{leaseId:b.dataset.rentBill,period});await navigate('realestate');}
    catch(err){document.querySelector('#re-bill-msg').className='error';document.querySelector('#re-bill-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-rent-cp]').forEach(b=>b.onclick=async()=>{
    try{await api(`realestate/rent-invoices/${encodeURIComponent(b.dataset.rentCp)}/post-counterparty`,{});await navigate('realestate');}
    catch(err){document.querySelector('#re-inv-msg').className='error';document.querySelector('#re-inv-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-rent-col]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Collection receipt reference (5+ characters)','Rent transfer settled to bank');if(!reason)return;
    try{await api(`realestate/rent-invoices/${encodeURIComponent(b.dataset.rentCol)}/collect`,{period,reason});await navigate('realestate');}
    catch(err){document.querySelector('#re-inv-msg').className='error';document.querySelector('#re-inv-msg').textContent=err.message;}
  });
  document.querySelector('#re-wo-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#re-wo-form-msg');
    try{await api('realestate/maintenance',{propertyId:f.get('propertyId'),task:f.get('task'),assignee:f.get('assignee'),costCentavos:Math.round(Number(f.get('costPesos'))*100)});await navigate('realestate');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-wo-done]').forEach(b=>b.onclick=async()=>{
    const pesos=Number(prompt('OPEX cost incurred (₱, 0 if no cost)','500'));if(!Number.isFinite(pesos)||pesos<0)return;
    const costCentavos=Math.round(pesos*100);
    const ref=costCentavos>0?prompt('Receipt reference (or type NONE for no-receipt reason)','OR-MAINT-01'):'';
    if(costCentavos>0&&!ref)return;
    const hasReceipt=ref!=='NONE';
    const miss=!hasReceipt?prompt('Missing receipt reason (10+ chars)','Emergency repair without printed OR'):null;
    try{await api(`realestate/maintenance/${encodeURIComponent(b.dataset.woDone)}/complete`,{period,costCentavos,hasReceipt,...(hasReceipt?{receiptRef:ref}:{missingReceiptReason:miss})});await navigate('realestate');}
    catch(err){document.querySelector('#re-wo-msg').className='error';document.querySelector('#re-wo-msg').textContent=err.message;}
  });
  document.querySelector('#re-prm-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#re-prm-msg');
    try{await api('realestate/permits',{name:f.get('name'),targetRef:f.get('targetRef'),docRef:f.get('docRef'),status:f.get('status')});await navigate('realestate');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  bindDeptExpenseForm('#re-exp-form','#re-exp-msg','realestate','realestate');
}

async function holdingsView(){
  if(!holdState.period)holdState.period=today().slice(0,7);
  const period=holdState.period;
  const ov=await api(`holdings/overview?period=${encodeURIComponent(period)}`);
  const c=ov.consolidation;
  const entName=id=>ov.entities.find(e=>e.id===id)?.name||id;

  const tabBar=`<div class="tabs">
    <button class="${holdState.tab==='overview'?'active':''}" data-htab="overview">Overview & Group Performance</button>
    <button class="${holdState.tab==='entities'?'active':''}" data-htab="entities">Entities & Branch Equity (${ov.branchOperatorRequests.filter(r=>r.status==='pending').length})</button>
    <button class="${holdState.tab==='capital'?'active':''}" data-htab="capital">Capital & Intercompany (${ov.capitalRequests.length})</button>
    <button class="${holdState.tab==='dividends'?'active':''}" data-htab="dividends">Dividends & Valuations (${ov.dividends.length})</button>
    <button class="${holdState.tab==='gov'?'active':''}" data-htab="gov">Shareholders & Capital Link</button>
  </div>`;

  let body='';
  if(holdState.tab==='overview'){
    const compRows=c.controlledEntities.map(e=>[e.name,bpsLabel(e.ownershipBps),peso(e.revenueCentavos),peso(e.directCostsCentavos+e.operatingExpensesCentavos),peso(e.netIncomeCentavos)]);
    compRows.push(['Standalone sum (controlled)','—',peso(c.standaloneSum.revenueCentavos),peso(c.standaloneSum.directCostsCentavos+c.standaloneSum.operatingExpensesCentavos),peso(c.standaloneSum.netIncomeCentavos)]);
    compRows.push(['Eliminations (IC rent/services + dividends)','—',`-${peso(c.eliminations.totalIncomeEliminatedCentavos)}`,`-${peso(c.eliminations.eliminatedCentavos)}`,peso(c.eliminations.eliminatedCentavos-c.eliminations.totalIncomeEliminatedCentavos)]);
    compRows.push(['Consolidated RDV Group','100% controlled',peso(c.consolidated.revenueCentavos),peso(c.consolidated.directCostsCentavos+c.consolidated.operatingExpensesCentavos),peso(c.consolidated.netIncomeCentavos)]);
    body=`<div class="grid">${metric('Confirmed subsidiaries',ov.entities.filter(e=>e.ownershipBps===10000).length,'Logistics & Real Estate (100%)')}${metric('Group revenue',peso(c.consolidated.revenueCentavos),`Consolidated (${period})`)}${metric('Group net profit',peso(c.consolidated.netIncomeCentavos),'After IC & dividend eliminations')}${metric('Open capital requests',ov.capitalRequests.filter(x=>x.status==='pending').length,'Pending authorization')}</div>
    <div class="split mb-14">
      <div class="panel"><h2>Group performance (${esc(period)})</h2><p class="muted">Controlled entities only (Holdings + Logistics + Real Estate). Unconfirmed entities and independent franchises are excluded.</p>${table(['Entity','Control','Revenue','Expenses','Net profit'],compRows,{wrapCols:[0]})}</div>
      <div class="panel"><h2>Consolidation & capital summary</h2><p class="muted">Eliminations & shareholder readiness (${esc(period)}).</p><div class="kv-list"><div class="kv-row"><span>Standalone controlled revenue</span><b>${esc(peso(c.standaloneSum.revenueCentavos))}</b></div><div class="kv-row"><span>IC & dividend eliminations</span><b>${esc(peso(c.eliminations.totalIncomeEliminatedCentavos))}</b></div><div class="kv-row"><span>Consolidated net income</span><b>${esc(peso(c.consolidated.netIncomeCentavos))}</b></div><div class="kv-row"><span>Capital investors / pending</span><b>${ov.capitalReadiness.investorCount} / ${ov.capitalReadiness.pendingVerificationCount}</b></div></div></div>
    </div>
    <div class="panel section"><h2>Royalty entitlements (read-only from Brand & Franchising)</h2><p class="muted">Ownership stake and royalty entitlement are independent controls.</p>${table(['Branch','Principal %','Holdings %','Effective date'],ov.royaltySummary.map(r=>[r.name+(r.beneficiaryAssumption?' *':''),pct(r.principalBps),pct(r.holdingsBps),r.effectiveDate]))}</div>`;
  }else if(holdState.tab==='entities'){
    const eRows=ov.entities.map(e=>[e.name,e.controlled?'Controlled':'Unconfirmed / excluded',bpsLabel(e.ownershipBps)]);
    const bRows=ov.branchOperators.map(b=>[b.branchName,b.operatorLabel,bpsLabel(b.holdingsStakeBps),b.controlStatus]);
    const rRows=ov.branchOperatorRequests.map(r=>[r.branchName,r.operatorLabel,bpsLabel(r.holdingsStakeBps),r.controlStatus,r.reason,r.requestedBy,r.status,r.status==='pending'&&r.requestedBy!==me.user.id?`<button class="primary" data-bop-dec="${esc(r.id)}" data-dec="approve">Approve</button> <button class="danger" data-bop-dec="${esc(r.id)}" data-dec="reject">Reject</button>`:(r.decisionReason||r.status)]);
    body=`<div class="panel"><h2>Legal entity ownership registry</h2>${table(['Entity','Consolidation scope','Holdings stake'],eRows)}</div>
    <div class="panel section"><h2>Branch equity & legal operator register</h2><p class="muted">Branch is an operating unit, not automatically a legal entity or 100%-owned branch.</p>${table(['Branch','Legal operator','Holdings stake','Control assessment'],bRows)}</div>
    <div class="panel section"><h2>Request branch operator / equity mapping (2-person approval)</h2><form id="h-bop-form">
      <div class="split"><label>Branch<select name="branchId">${ov.branchOperators.map(b=>`<option value="${esc(b.branchId)}">${esc(b.branchName)}</option>`).join('')}</select></label><label>Registered operator name<input name="operatorLabel" required minlength="2" maxlength="100" placeholder="RDV Cafe Corp. / Franchisee"></label></div>
      <div class="split"><label>Linked entity (optional)<select name="operatorEntityId"><option value="">External / unlisted operator</option>${ov.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label><label>Holdings stake (%, optional)<input name="stakePct" type="number" min="0" max="100" step="0.01"></label></div>
      <div class="split"><label>Control assessment<select name="controlStatus"><option value="independent-franchise">Independent franchise</option><option value="confirmed-controlled">Confirmed controlled</option><option value="confirmed-minority">Confirmed minority</option><option value="unconfirmed">Unconfirmed</option></select></label><label>Reason / evidence<input name="reason" required minlength="5" maxlength="500"></label></div>
      <button class="primary" type="submit">Submit mapping for approval</button><p id="h-bop-msg"></p>
    </form></div>
    <div class="panel section"><h2>Branch mapping approval queue</h2>${table(['Branch','Operator','Stake','Control','Reason','By','Status','Decision'],rRows,{rawCols:[7],wrapCols:[4]})}<p id="h-bop-dec-msg"></p></div>`;
  }else if(holdState.tab==='capital'){
    const capRows=ov.capitalRequests.map(r=>{
      let act='—';
      if(r.status==='pending')act=r.requestedBy!==me.user.id?`<button class="primary" data-cap-app="${esc(r.id)}">Approve</button>`:badge('Maker-checker','warn');
      else if(r.status==='approved')act=`<button class="primary" data-cap-disb="${esc(r.id)}">Disburse via Finance</button>`;
      else act=`Disbursed (${r.glOutId?.slice(0,12)})`;
      return [r.code,entName(r.recipientEntityId),r.instrument,peso(r.amountCentavos),r.purpose,r.status,act];
    });
    const loanRows=ov.intercompanyLoans.map(l=>[l.code,entName(l.lenderEntityId),entName(l.borrowerEntityId),peso(l.principalCentavos),pct(l.interestRateBps)+' p.a.',l.status]);
    body=`<div class="panel"><h2>Capital requests (equity or intercompany loan — not OPEX)</h2>${table(['Code','Recipient','Instrument','Amount','Purpose','Status','Action'],capRows,{rawCols:[6],wrapCols:[4]})}<p id="h-cap-act-msg"></p></div>
    <div class="panel section"><h2>Propose capital allocation / funding</h2><form id="h-cap-form">
      <div class="split"><label>Recipient entity<select name="recipientEntityId">${ov.entities.filter(e=>e.id!=='holdings').map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label><label>Instrument<select name="instrument"><option value="equity">Equity contribution</option><option value="intercompany-loan">Intercompany loan</option></select></label></div>
      <div class="split"><label>Amount (₱)<input name="amountPesos" type="number" min="1" step="0.01" required></label><label>Purpose<input name="purpose" required minlength="5" maxlength="180"></label></div>
      <label>Reason / board authority<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
      <button class="primary" type="submit">Submit capital request</button><p id="h-cap-msg"></p>
    </form></div>
    <div class="panel section"><h2>Intercompany loan register (matched 1200 AR / 2200 AP)</h2>${table(['Code','Lender','Borrower','Principal','Rate','Status'],loanRows)}</div>`;
  }else if(holdState.tab==='dividends'){
    const dRows=ov.dividends.map(d=>[d.divNumber,d.declaringEntityName,pct(d.ownershipBps),peso(d.grossDividendCentavos),peso(d.entitledCentavos),d.controlled?'Eliminated on consolidation':'External income',d.status,d.status==='declared'?`<button class="primary" data-div-rec="${esc(d.id)}">Record cash receipt</button>`:`Settled (${d.glRecId?.slice(0,12)})`]);
    const vRows=ov.entityValuations.map(v=>[entName(v.entityId),peso(v.investedCostCentavos),peso(v.indicativeValueCentavos),v.method,'None (indicative only)']);
    body=`<div class="split">
      <div class="panel"><h2>Declare dividend (separates declaration from receipt)</h2><form id="h-div-form">
        <label>Declaring subsidiary (confirmed stake required)<select name="declaringEntityId">${ov.entities.filter(e=>e.id!=='holdings'&&e.ownershipBps>0).map(e=>`<option value="${esc(e.id)}">${esc(e.name)} (${pct(e.ownershipBps)})</option>`).join('')}</select></label>
        <div class="split"><label>Gross dividend (₱)<input name="grossPesos" type="number" min="1" step="0.01" required></label><label>Board resolution ref<input name="boardResolutionRef" required minlength="2" maxlength="100" placeholder="BR-2026-12"></label></div>
        <label>Reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
        <button class="primary" type="submit">Declare dividend</button><p id="h-div-msg"></p>
      </form></div>
      <div class="panel"><h2>Record indicative valuation (non-GL estimate)</h2><form id="h-val-form">
        <label>Entity<select name="entityId">${ov.entities.filter(e=>e.id!=='holdings').map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label>
        <div class="split"><label>Invested cost (₱)<input name="costPesos" type="number" min="0" step="0.01" required></label><label>Indicative value (₱)<input name="estPesos" type="number" min="0" step="0.01" required></label></div>
        <div class="split"><label>Method<input name="method" required minlength="3" maxlength="80" placeholder="Market multiple / DCF"></label><label>Reason<input name="reason" required minlength="5" maxlength="500"></label></div>
        <button class="primary" type="submit">Save indicative valuation</button><p id="h-val-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>Dividend register</h2>${table(['Div #','Declarer','Stake','Gross','Holdings entitlement','Consolidation','Status','Action'],dRows,{rawCols:[7]})}<p id="h-div-act-msg"></p></div>
    <div class="panel section"><h2>Valuation & return estimates (zero ledger impact)</h2>${table(['Entity','Invested cost','Indicative value','Method','GL impact'],vRows)}</div>`;
  }else{
    const shRows=ov.shareholders.map(s=>[s.name,s.shareClass,s.shares===null?'To configure':String(s.shares),bpsLabel(s.ownershipBps),s.status]);
    body=`<div class="panel"><h2>Holdings shareholder register (authoritative cap table <= 100%)</h2>${table(['Shareholder','Class','Shares','Ownership','Status'],shRows)}
      <form id="h-sh-form" class="section"><h3>Add / verify shareholder</h3><div class="split"><label>Name<input name="name" required minlength="2" maxlength="100"></label><label>Share class<input name="shareClass" value="Common A" required></label></div>
      <div class="split"><label>Shares<input name="shares" type="number" min="1" step="1" required></label><label>Ownership (%)<input name="ownershipPct" type="number" min="0.01" max="100" step="0.01" required></label></div>
      <label>Evidence / stock & transfer book reason<textarea name="reason" required minlength="5" maxlength="500"></textarea></label>
      <button class="primary" type="submit">Save verified shareholder</button><p id="h-sh-msg"></p></form>
    </div>
    <div class="grid section">${metric('Holdings HR headcount',ov.holdingsHeadcount,'Administered via Main HR')}${metric('RDV Capital investors',ov.capitalReadiness.investorCount,'Separate module (requires capital grant)')}${metric('Pending investment verifications',ov.capitalReadiness.pendingVerificationCount,'Holdings equity + Finance payment')}</div>
    <div class="note">RDV Capital Management is organizationally under Holdings but remains a separate module and investor interface gated by explicit Capital / Investor role grants.</div>`;
  }

  shell(`<div class="panel mb-14"><label class="field-compact">Period (YYYY-MM)<input id="h-period" type="month" value="${esc(period)}"></label></div>${tabBar}${body}`);
  document.querySelectorAll('[data-htab]').forEach(b=>b.onclick=()=>{holdState.tab=b.dataset.htab;navigate('holdings');});
  document.querySelector('#h-period').onchange=e=>{if(e.target.value){holdState.period=e.target.value;navigate('holdings');}};

  document.querySelector('#h-bop-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#h-bop-msg');
    const stStr=String(f.get('stakePct')||'').trim();
    try{await api(`holdings/branch-operators/${encodeURIComponent(f.get('branchId'))}/request`,{operatorLabel:f.get('operatorLabel'),operatorEntityId:f.get('operatorEntityId')||null,holdingsStakeBps:stStr?Math.round(Number(stStr)*100):null,controlStatus:f.get('controlStatus'),reason:f.get('reason')});await navigate('holdings');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-bop-dec]').forEach(b=>b.onclick=async()=>{
    const dec=b.dataset.dec,reason=dec==='reject'?prompt('Rejection reason (5+ characters)'):'';
    if(dec==='reject'&&!reason)return;
    try{await api(`holdings/branch-operators/requests/${encodeURIComponent(b.dataset.bopDec)}/decide`,{decision:dec,...(reason?{reason}:{})});await navigate('holdings');}
    catch(err){document.querySelector('#h-bop-dec-msg').className='error';document.querySelector('#h-bop-dec-msg').textContent=err.message;}
  });
  document.querySelector('#h-cap-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#h-cap-msg');
    try{await api('holdings/capital-requests',{recipientEntityId:f.get('recipientEntityId'),instrument:f.get('instrument'),amountCentavos:Math.round(Number(f.get('amountPesos'))*100),purpose:f.get('purpose'),period,reason:f.get('reason')});await navigate('holdings');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-cap-app]').forEach(b=>b.onclick=async()=>{
    try{await api(`holdings/capital-requests/${encodeURIComponent(b.dataset.capApp)}/approve`,{});await navigate('holdings');}
    catch(err){document.querySelector('#h-cap-act-msg').className='error';document.querySelector('#h-cap-act-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-cap-disb]').forEach(b=>b.onclick=async()=>{
    try{await api(`holdings/capital-requests/${encodeURIComponent(b.dataset.capDisb)}/disburse`,{period});await navigate('holdings');}
    catch(err){document.querySelector('#h-cap-act-msg').className='error';document.querySelector('#h-cap-act-msg').textContent=err.message;}
  });
  document.querySelector('#h-div-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#h-div-msg');
    try{await api('holdings/dividends',{declaringEntityId:f.get('declaringEntityId'),grossDividendCentavos:Math.round(Number(f.get('grossPesos'))*100),boardResolutionRef:f.get('boardResolutionRef'),period,reason:f.get('reason')});await navigate('holdings');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-div-rec]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Deposit / remittance reference (5+ characters)','Dividend cash remitted to Holdings bank');if(!reason)return;
    try{await api(`holdings/dividends/${encodeURIComponent(b.dataset.divRec)}/receive`,{period,reason});await navigate('holdings');}
    catch(err){document.querySelector('#h-div-act-msg').className='error';document.querySelector('#h-div-act-msg').textContent=err.message;}
  });
  document.querySelector('#h-val-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#h-val-msg');
    try{await api('holdings/valuations',{entityId:f.get('entityId'),investedCostCentavos:Math.round(Number(f.get('costPesos'))*100),indicativeValueCentavos:Math.round(Number(f.get('estPesos'))*100),method:f.get('method'),reason:f.get('reason')});await navigate('holdings');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#h-sh-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#h-sh-msg');
    try{await api('holdings/shareholders',{name:f.get('name'),shareClass:f.get('shareClass'),shares:Number(f.get('shares')),ownershipBps:Math.round(Number(f.get('ownershipPct'))*100),reason:f.get('reason')});await navigate('holdings');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
}

async function capitalView(){
  const ov=await api('capital/overview');
  const invName=id=>ov.investors.find(i=>i.id===id)?.fullName||id;
  const approvedCapital=ov.investments.filter(x=>x.status==='approved').reduce((s,x)=>s+x.principalCentavos,0);
  const isHoldings=me.user.roles.includes('superadmin');
  const isFin=me.user.roles.some(r=>['superadmin','finance'].includes(r));

  const tabBar=`<div class="tabs">
    <button class="${capState.tab==='overview'?'active':''}" data-ktab="overview">Overview & Analytics</button>
    <button class="${capState.tab==='registry'?'active':''}" data-ktab="registry">Investors & Import (${ov.investors.length})</button>
    <button class="${capState.tab==='investments'?'active':''}" data-ktab="investments">Investments & Verification (${ov.investments.length})</button>
    <button class="${capState.tab==='reports'?'active':''}" data-ktab="reports">Reports & Bulletins (${ov.publishedReports.length})</button>
    <button class="${capState.tab==='inbox'?'active':''}" data-ktab="inbox">Private Inbox (${ov.capitalMessages.length})</button>
  </div>`;

  let body='';
  if(capState.tab==='overview'){
    const multiCount=ov.investors.filter(i=>ov.investments.filter(x=>x.investorId===i.id).length>1).length;
    const byCity={};ov.investors.forEach(i=>{byCity[i.city]=(byCity[i.city]||0)+1;});
    const byEntity=ov.entities.map(e=>[e.name,String(ov.investments.filter(x=>x.entityId===e.id).length),peso(ov.investments.filter(x=>x.entityId===e.id&&x.status==='approved').reduce((s,x)=>s+x.principalCentavos,0))]);
    body=`<div class="grid">${metric('Unique investors',ov.investors.length,'Single identity across entities')}${metric('Multi-entity investors',multiCount,'2+ assigned investments')}${metric('Approved capital',peso(approvedCapital),'Holdings equity + Finance cash verified')}${metric('Private messages',ov.capitalMessages.length,'1-to-1 confidential threads')}</div>
    <div class="split section">
      <div class="panel"><h2>Capital by issuing entity</h2>${table(['Entity','Assignments','Approved capital'],byEntity)}</div>
      <div class="panel"><h2>Demographic snapshot (city / age band)</h2>${table(['City / region','Investors'],Object.entries(byCity).map(([c,n])=>[c,String(n)]))}</div>
    </div>
    <div class="note">RDV Capital Management operates under Holdings without forming a separate corporation. Holdings verifies equity; Finance verifies cash settlements.</div>`;
  }else if(capState.tab==='registry'){
    const rows=ov.investors.map(i=>[i.code,i.fullName,i.email,i.investorType,i.city,i.ageBand,String(ov.investments.filter(x=>x.investorId===i.id).length),i.status]);
    body=`<div class="panel"><h2>Investor registry (${ov.investors.length})</h2>${table(['Code','Name','Email','Type','City','Age band','Investments','Status'],rows)}</div>
    <div class="split section">
      <div class="panel"><h2>Add single investor</h2><form id="cap-inv-form">
        <div class="split"><label>Full name<input name="fullName" required minlength="2" maxlength="100"></label><label>Email<input name="email" type="email" required></label></div>
        <div class="split"><label>Type<select name="investorType"><option value="individual">individual</option><option value="corporate">corporate</option></select></label><label>City / region<input name="city" value="Cagayan de Oro"></label></div>
        <label>Age band<input name="ageBand" value="35-44"></label>
        <button class="primary" type="submit">Register investor</button><p id="cap-inv-msg"></p>
      </form></div>
      <div class="panel"><h2>Bulk import investors (CSV lines: Name,Email,City,AgeBand)</h2><form id="cap-imp-form">
        <label>Paste 1 to 100 investor lines<textarea name="csv" required placeholder="Ana Santos,ana@example.invalid,Ozamiz City,35-44"></textarea></label>
        <button class="primary" type="submit">Validate & import list</button><p id="cap-imp-msg"></p>
      </form></div>
    </div>`;
  }else if(capState.tab==='investments'){
    const rows=ov.investments.map(x=>{
      const act=[];
      if(!x.holdingsVerified)act.push(isHoldings?`<button class="primary" data-ivm-eq="${esc(x.id)}">Verify equity (Holdings)</button>`:'Pending Holdings equity');
      if(!x.financeVerified)act.push(isFin?`<button class="primary" data-ivm-pay="${esc(x.id)}">Verify payment (Finance)</button>`:'Pending Finance cash');
      return [x.code,invName(x.investorId),x.entityName,x.instrument,pct(x.equityBps),peso(x.principalCentavos),peso(x.indicativeValuationCentavos),x.status,act.join(' ')||'Verified'];
    });
    const dRows=ov.investorDistributions.map(d=>[invName(d.investorId),d.period,peso(d.declaredCentavos),peso(d.paidCentavos),peso(d.declaredCentavos-d.paidCentavos),d.status]);
    body=`<div class="panel"><h2>Investment assignments & dual verification</h2><p class="muted">Requires both Holdings equity verification and Finance cash confirmation before appearing in the Investor Portal.</p>${table(['Code','Investor','Entity','Instrument','Equity','Paid capital','Indicative value','Status','Verification'],rows,{rawCols:[8]})}<p id="cap-ivm-act-msg"></p></div>
    <div class="panel section"><h2>Assign investment</h2><form id="cap-ivm-form">
      <div class="split"><label>Investor<select name="investorId">${ov.investors.map(i=>`<option value="${esc(i.id)}">${esc(i.code)} · ${esc(i.fullName)}</option>`).join('')}</select></label><label>Issuing entity<select name="entityId">${ov.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label></div>
      <div class="split"><label>Paid capital (₱)<input name="principalPesos" type="number" min="1" step="0.01" required></label><label>Indicative value (₱)<input name="valPesos" type="number" min="0" step="0.01" required></label></div>
      <div class="split"><label>Equity (%)<input name="equityPct" type="number" min="0.01" max="100" step="0.01" required></label><label>Reason<input name="reason" required minlength="5" maxlength="500" value="Signed subscription agreement"></label></div>
      <button class="primary" type="submit">Assign for dual verification</button><p id="cap-ivm-msg"></p>
    </form></div>
    <div class="panel section"><h2>Investor distribution summary (declared vs paid)</h2>${table(['Investor','Period','Declared','Paid','Unpaid','Status'],dRows)}</div>`;
  }else if(capState.tab==='reports'){
    const rRows=ov.publishedReports.map(r=>[r.title,r.entityName,r.period,r.frequency,peso(r.netProfitCentavos),`${(r.grantedInvestorIds||[]).length} investor(s)`,r.status,r.status==='draft'&&r.createdBy!==me.user.id?`<button class="primary" data-rep-pub="${esc(r.id)}">Publish snapshot</button>`:(r.status==='draft'?badge('Maker-checker','warn'):'Immutable snapshot')]);
    const bRows=ov.capitalBulletins.map(b=>[b.title,`${(b.targetInvestorIds||[]).length} targeted`,b.status,b.status==='draft'&&isHoldings&&b.createdBy!==me.user.id?`<button class="primary" data-bul-pub="${esc(b.id)}">Compliance approve & publish</button>`:(b.status==='draft'?badge('Pending compliance','warn'):'Published')]);
    body=`<div class="panel"><h2>Report publication register</h2>${table(['Title','Entity','Period','Type','Net profit','Audience','Status','Action'],rRows,{rawCols:[7]})}<p id="cap-rep-act-msg"></p></div>
    <div class="split section">
      <div class="panel"><h2>Draft financial report snapshot</h2><form id="cap-rep-form">
        <div class="split"><label>Entity<select name="entityId">${ov.entities.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label><label>Period<input name="period" type="month" value="${esc(today().slice(0,7))}" required></label></div>
        <div class="split"><label>Frequency<select name="frequency"><option value="monthly">monthly</option><option value="quarterly">quarterly</option><option value="annual">annual</option></select></label><label>Title<input name="title" required minlength="4" maxlength="120"></label></div>
        <div class="split"><label>Revenue (₱)<input name="revPesos" type="number" step="0.01" required></label><label>Expenses (₱)<input name="expPesos" type="number" step="0.01" required></label></div>
        <label>Grant investors</label><div class="checklist">${ov.investors.map(i=>`<label><input type="checkbox" name="grants" value="${esc(i.id)}">${esc(i.fullName)}</label>`).join('')}</div>
        <label>Commentary<textarea name="commentary" required minlength="4" maxlength="400"></textarea></label>
        <button class="primary" type="submit">Save draft snapshot</button><p id="cap-rep-msg"></p>
      </form></div>
      <div class="panel"><h2>Draft targeted opportunity bulletin</h2><form id="cap-bul-form">
        <label>Title<input name="title" required minlength="4" maxlength="120"></label>
        <label>Announcement & brief</label><textarea name="body" required minlength="5" maxlength="600"></textarea>
        <label>Target audience (no group threads)</label><div class="checklist">${ov.investors.map(i=>`<label><input type="checkbox" name="targets" value="${esc(i.id)}">${esc(i.fullName)}</label>`).join('')}</div>
        <button class="primary" type="submit">Draft for compliance review</button><p id="cap-bul-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>Targeted opportunity bulletins</h2>${table(['Title','Audience','Status','Action'],bRows,{rawCols:[3]})}<p id="cap-bul-act-msg"></p></div>`;
  }else{
    if(!capState.inboxInvId||!ov.investors.some(i=>i.id===capState.inboxInvId))capState.inboxInvId=ov.investors[0]?.id||'';
    const selInv=capState.inboxInvId;
    const thread=ov.capitalMessages.filter(m=>m.investorId===selInv);
    body=`<div class="panel"><h2>Confidential 1-to-1 investor inbox</h2><label class="field-branch">Investor<select id="cap-inbox-sel">${ov.investors.map(i=>`<option value="${esc(i.id)}" ${i.id===selInv?'selected':''}>${esc(i.code)} · ${esc(i.fullName)}</option>`).join('')}</select></label>
      ${table(['From','Subject','Message','Time'],thread.map(m=>[m.senderType==='capital'?`Capital (${m.senderId})`:invName(m.investorId),m.subject,m.message,manilaTime(m.createdAt)]),{wrapCols:[2]})}
      <form id="cap-msg-form" class="section"><h3>Send private 1-to-1 reply</h3><label>Subject<input name="subject" value="RDV Capital response" required></label><label>Private reply<textarea name="message" required minlength="2" maxlength="600"></textarea></label><button class="primary" type="submit">Send private reply</button><p id="cap-msg-err"></p></form>
    </div>`;
  }

  shell(`${tabBar}${body}`);
  document.querySelectorAll('[data-ktab]').forEach(b=>b.onclick=()=>{capState.tab=b.dataset.ktab;navigate('capital');});
  document.querySelector('#cap-inbox-sel')?.addEventListener('change',e=>{capState.inboxInvId=e.target.value;navigate('capital');});

  document.querySelector('#cap-inv-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cap-inv-msg');
    try{await api('capital/investors',{fullName:f.get('fullName'),email:f.get('email'),investorType:f.get('investorType'),city:f.get('city'),ageBand:f.get('ageBand')});await navigate('capital');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#cap-imp-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cap-imp-msg');
    const rows=String(f.get('csv')||'').split(/\r?\n/).map(l=>l.trim()).filter(Boolean).map(l=>{const [fullName,email,city,ageBand]=l.split(',').map(x=>(x||'').trim());return {fullName,email,city,ageBand};});
    try{const r=await api('capital/investors/import',{rows});p.className='success';p.textContent=`Imported ${r.importedCount} investor(s), skipped ${r.skippedCount}.`;await navigate('capital');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#cap-ivm-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cap-ivm-msg');
    try{await api('capital/investments',{investorId:f.get('investorId'),entityId:f.get('entityId'),principalCentavos:Math.round(Number(f.get('principalPesos'))*100),indicativeValuationCentavos:Math.round(Number(f.get('valPesos'))*100),equityBps:Math.round(Number(f.get('equityPct'))*100),reason:f.get('reason')});await navigate('capital');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-ivm-eq]').forEach(b=>b.onclick=async()=>{
    try{await api(`capital/investments/${encodeURIComponent(b.dataset.ivmEq)}/verify-equity`,{});await navigate('capital');}
    catch(err){document.querySelector('#cap-ivm-act-msg').className='error';document.querySelector('#cap-ivm-act-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-ivm-pay]').forEach(b=>b.onclick=async()=>{
    try{await api(`capital/investments/${encodeURIComponent(b.dataset.ivmPay)}/verify-payment`,{});await navigate('capital');}
    catch(err){document.querySelector('#cap-ivm-act-msg').className='error';document.querySelector('#cap-ivm-act-msg').textContent=err.message;}
  });
  document.querySelector('#cap-rep-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cap-rep-msg');
    try{await api('capital/reports',{entityId:f.get('entityId'),period:f.get('period'),frequency:f.get('frequency'),title:f.get('title'),revenueCentavos:Math.round(Number(f.get('revPesos'))*100),expensesCentavos:Math.round(Number(f.get('expPesos'))*100),grantedInvestorIds:f.getAll('grants'),commentary:f.get('commentary')});await navigate('capital');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-rep-pub]').forEach(b=>b.onclick=async()=>{
    try{await api(`capital/reports/${encodeURIComponent(b.dataset.repPub)}/publish`,{});await navigate('capital');}
    catch(err){document.querySelector('#cap-rep-act-msg').className='error';document.querySelector('#cap-rep-act-msg').textContent=err.message;}
  });
  document.querySelector('#cap-bul-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cap-bul-msg');
    try{await api('capital/bulletins',{title:f.get('title'),body:f.get('body'),targetInvestorIds:f.getAll('targets')});await navigate('capital');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-bul-pub]').forEach(b=>b.onclick=async()=>{
    try{await api(`capital/bulletins/${encodeURIComponent(b.dataset.bulPub)}/approve-publish`,{});await navigate('capital');}
    catch(err){document.querySelector('#cap-bul-act-msg').className='error';document.querySelector('#cap-bul-act-msg').textContent=err.message;}
  });
  document.querySelector('#cap-msg-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cap-msg-err');
    try{await api(`capital/messages/${encodeURIComponent(capState.inboxInvId)}/reply`,{subject:f.get('subject'),message:f.get('message')});await navigate('capital');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
}

async function investorView(){
  const p=await api('investor/portfolio');
  if(!p.investor){shell('<h1>RDV Capital Portal</h1><div class="note">No linked investor profile for this account.</div>');return;}
  const totalCapital=p.investments.reduce((s,x)=>s+x.principalCentavos,0);
  const totalVal=p.investments.reduce((s,x)=>s+x.indicativeValuationCentavos,0);
  const totalDecl=p.distributions.reduce((s,x)=>s+x.declaredCentavos,0);
  const totalPaid=p.distributions.reduce((s,x)=>s+x.paidCentavos,0);

  const tabBar=`<div class="tabs">
    <button class="${invState.tab==='portfolio'?'active':''}" data-itab="portfolio">My Portfolio (${p.investments.length})</button>
    <button class="${invState.tab==='dist'?'active':''}" data-itab="dist">Distributions (${p.distributions.length})</button>
    <button class="${invState.tab==='reports'?'active':''}" data-itab="reports">Published Reports (${p.reports.length})</button>
    <button class="${invState.tab==='opp'?'active':''}" data-itab="opp">Opportunities (${p.bulletins.length})</button>
    <button class="${invState.tab==='msgs'?'active':''}" data-itab="msgs">Private Messages (${p.messages.length})</button>
  </div>`;

  let body='';
  if(invState.tab==='portfolio'){
    body=`<div class="grid">${metric('Approved invested capital',peso(totalCapital),`${p.investments.length} verified holding(s)`)}${metric('Indicative valuation',peso(totalVal),'Approved management estimates (not guaranteed)')}${metric('Cash distributions received',peso(totalPaid),`Declared total: ${peso(totalDecl)}`)}${metric('Unpaid declared balance',peso(totalDecl-totalPaid),'Pending settlement')}</div>
    <div class="panel section"><h2>My assigned entity holdings</h2>${table(['Code','Issuing entity','Instrument','Equity','Paid capital','Indicative valuation','Effective','Status'],p.investments.map(x=>[x.code,x.entityName,x.instrument,pct(x.equityBps),peso(x.principalCentavos),peso(x.indicativeValuationCentavos),x.effectiveDate,x.status]))}</div>`;
  }else if(invState.tab==='dist'){
    body=`<div class="panel"><h2>Declared entitlements vs actual cash paid</h2>${table(['Period','Entity','Declared','Paid','Outstanding','Payment ref','Status'],p.distributions.map(d=>[d.period,d.entityId,peso(d.declaredCentavos),peso(d.paidCentavos),peso(d.declaredCentavos-d.paidCentavos),d.paymentRef||'—',d.status]))}</div>`;
  }else if(invState.tab==='reports'){
    const selRep=invState.reportId?p.reports.find(r=>r.id===invState.reportId):p.reports[0];
    const detail=selRep?`<div class="panel section"><div class="row mb-10"><h2>${esc(selRep.title)} (${esc(selRep.period)})</h2><button type="button" class="right" id="print-inv-report">Print Snapshot</button></div><div class="grid">${metric('Period revenue',peso(selRep.revenueCentavos),selRep.entityName)}${metric('Period expenses',peso(selRep.expensesCentavos),selRep.frequency)}${metric('Net profit',peso(selRep.netProfitCentavos),'Immutable published snapshot')}</div><p>${esc(selRep.commentary)}</p></div>`:'';
    body=`<div class="panel"><h2>Published reports granted to you (drafts hidden)</h2>${table(['Title','Entity','Period','Type','Published','Action'],p.reports.map(r=>[r.title,r.entityName,r.period,r.frequency,manilaTime(r.publishedAt),`<button class="primary" data-rep-view="${esc(r.id)}">Open snapshot</button>`]),{rawCols:[5]})}${detail}</div>`;
  }else if(invState.tab==='opp'){
    const bRows=p.bulletins.map(b=>{
      const done=p.interests.some(x=>x.bulletinId===b.id);
      return `<div class="panel section"><h2>${esc(b.title)}</h2><p>${esc(b.body)}</p><p class="muted">${esc(b.disclaimer)}</p>${done?badge('Interest expressed (not a commitment)','ok'):`<button class="primary" data-bul-int="${esc(b.id)}">Express non-binding interest</button>`}</div>`;
    }).join('')||'<div class="panel"><p class="muted">No targeted bulletins right now.</p></div>';
    body=`<div class="note">Targeted bulletins are confidential invitations to learn more. Expressing interest is NOT an investment commitment, and no public comments exist.</div>${bRows}<p id="inv-opp-msg"></p>`;
  }else{
    body=`<div class="panel"><h2>Private 1-to-1 conversation with RDV Capital</h2><p class="muted">No other investor can view your messages or replies.</p>${table(['From','Subject','Message','Time'],p.messages.map(m=>[m.senderType==='investor'?'You':'RDV Capital',m.subject,m.message,manilaTime(m.createdAt)]),{wrapCols:[2]})}
      <form id="inv-msg-form" class="section"><h3>Send private message</h3><label>Subject<input name="subject" required minlength="2" maxlength="100" value="Inquiry about portfolio / opportunity"></label><label>Message<textarea name="message" required minlength="2" maxlength="600"></textarea></label><button class="primary" type="submit">Send privately</button><p id="inv-msg-err"></p></form>
    </div>`;
  }

  shell(`${tabBar}${body}`);
  document.querySelectorAll('[data-itab]').forEach(b=>b.onclick=()=>{invState.tab=b.dataset.itab;navigate('investor');});
  document.querySelectorAll('[data-rep-view]').forEach(b=>b.onclick=()=>{invState.reportId=b.dataset.repView;navigate('investor');});
  document.querySelectorAll('[data-bul-int]').forEach(b=>b.onclick=async()=>{
    try{await api(`investor/bulletins/${encodeURIComponent(b.dataset.bulInt)}/interest`,{note:'Requesting approved brief for review'});await navigate('investor');}
    catch(err){document.querySelector('#inv-opp-msg').className='error';document.querySelector('#inv-opp-msg').textContent=err.message;}
  });
  document.querySelector('#inv-msg-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),errEl=document.querySelector('#inv-msg-err');
    try{await api('investor/messages',{subject:f.get('subject'),message:f.get('message')});await navigate('investor');}
    catch(err){errEl.className='error';errEl.textContent=err.message;}
  });
  document.querySelector('#print-inv-report')?.addEventListener('click',()=>{
    const selRep=invState.reportId?p.reports.find(r=>r.id===invState.reportId):p.reports[0];if(!selRep)return;
    openPrintPreview({title:`Investor Report · ${selRep.title}`,bodyHtml:`<div class="p-doc-head"><div><h2>${esc(selRep.title)}</h2><small>${esc(selRep.entityName)} · Period: ${esc(selRep.period)} (${esc(selRep.frequency)})</small></div><div><b>Investor: ${esc(p.investor.code)}</b></div></div>${table(['Metric','Amount'],[['Period revenue',peso(selRep.revenueCentavos)],['Period expenses',peso(selRep.expensesCentavos)],['Net profit',peso(selRep.netProfitCentavos)]])}<p class="section">${esc(selRep.commentary)}</p><p class="muted section">Immutable published snapshot · Published ${esc(manilaTime(selRep.publishedAt))} Manila.</p>`});
  });
}

async function customerView(){
  const d=await api('customer-intelligence/dashboard');
  const pol=d.activePolicy;
  const tabBar=`<div class="tabs">
    <button class="${custState.tab==='overview'?'active':''}" data-ctab="overview">Intelligence & Segments</button>
    <button class="${custState.tab==='members'?'active':''}" data-ctab="members">Directory & Audited Export (${d.customers.length})</button>
    <button class="${custState.tab==='policies'?'active':''}" data-ctab="policies">Versioned Loyalty Rules (${d.policies.length})</button>
    <button class="${custState.tab==='campaigns'?'active':''}" data-ctab="campaigns">Opt-Out Campaigns (${d.campaigns.length})</button>
    <button class="${custState.tab==='fraud'?'active':''}" data-ctab="fraud">Fraud, Support & Settlements (${d.fraudSignals.length + (d.supportTickets||[]).filter(t=>t.status==='open').length})</button>
  </div>`;

  let body='';
  if(custState.tab==='overview'){
    const verified=d.customers.filter(c=>c.verified).length;
    const optedOut=d.customers.filter(c=>c.marketingOptOut).length;
    const segRows=Object.entries(d.segmentCounts).map(([tier,cnt])=>[tier,String(cnt)]);
    const brRows=d.branchStats.map(b=>[b.branchName,String(b.memberCount),String(b.verifiedCount),peso(b.lifetimeSpendCentavos)]);
    body=`<div class="note">Restricted Workspace: Marketing & Superadmin ONLY. General managers, branch managers, HR, Finance, and staff cannot view customer intelligence or demographics.</div>
    <div class="grid">
      ${metric('Total members',d.customers.length,'Masked contacts on standard views')}
      ${metric('OTP verified',verified,'Gov ID not required')}
      ${metric('Marketing opt-out',optedOut,'Excluded from promotions')}
      ${metric('Active earn rule',`${pol?.earnPointsPerUnit||1} pt / ${peso(pol?.earnUnitCentavos||2500)}`,`Policy v${pol?.version||1} (${pol?.status||'published'})`)}
    </div>
    <div class="split section">
      <div class="panel"><h2>Tier distribution</h2>${table(['Tier','Members'],segRows)}</div>
      <div class="panel"><h2>Preferred branch breakdown</h2>${table(['Branch','Members','Verified','Lifetime Spend'],brRows)}</div>
    </div>`;
  }else if(custState.tab==='members'){
    const rows=d.customers.map(c=>[c.memberCode,c.displayName,c.maskedPhone,c.maskedEmail,`${c.ageBand} · ${c.city}`,c.tier,c.rfmSegment,peso(c.lifetimeSpendCentavos),`${c.pointsBalance} pts`,c.verified?badge('Verified','ok'):badge('Unverified','warn'),c.marketingOptOut?badge('Opted out','bad'):badge('Subscribed','ok'),c.deletionRequested?badge('Deletion req','bad'):'Active']);
    const expBox=custState.exportPreview?`<div class="panel section"><h3>Audited Export Result (${custState.exportPreview.rowCount} rows)</h3><p class="muted">Generated by ${esc(custState.exportPreview.generatedBy)} · Reason: ${esc(custState.exportPreview.reason)}</p>${table(['Member','Tier','RFM','Age','City','Opt-out','Spend','Points'],custState.exportPreview.rows.map(r=>[r.memberCode,r.tier,r.rfmSegment,r.ageBand,r.city,r.marketingOptOut?'Yes':'No',peso(r.lifetimeSpendCentavos),String(r.pointsBalance)]))}</div>`:'';
    body=`<div class="panel"><h2>Customer Intelligence Registry (Masked Contact)</h2>${table(['Code','Name','Phone','Email','Demographics','Tier','RFM','Spend','Points','OTP','Marketing','Status'],rows,{rawCols:[9,10,11]})}</div>
    <div class="panel section"><h2>Audited CRM Export</h2><form id="crm-exp-form"><label>Export reason (5+ chars, recorded in audit trail)<input name="reason" required minlength="5" maxlength="200" value="Monthly marketing cohort review"></label><button class="primary" type="submit">Generate audited export</button><p id="crm-exp-msg"></p></form>${expBox}</div>`;
  }else if(custState.tab==='policies'){
    const pRows=d.policies.map(p=>[`v${p.version}`,p.effectiveFrom,`${p.earnPointsPerUnit} pt / ${peso(p.earnUnitCentavos)}`,peso(p.pointValueCentavos),`${p.fraudVelocityLimitPerDay}/day`,p.status==='published'?badge('Published','ok'):badge('Draft','warn'),p.status==='draft'?`<button class="primary" data-lpol-pub="${esc(p.id)}">Publish</button>`:`Published by ${p.publishedBy}`]);
    const rRows=d.rewards.map(r=>[r.code,r.title,`${r.pointsCost} pts`,peso(r.valueCentavos),r.active?'Active':'Inactive']);
    body=`<div class="split">
      <div class="panel"><h2>Central Loyalty Policy Versions</h2>${table(['Ver','Effective','Earn Rate','Point Value','Velocity Cap','Status','Action'],pRows,{rawCols:[5,6]})}<p id="lpol-msg"></p></div>
      <div class="panel"><h2>Draft New Loyalty Rule Version</h2><form id="lpol-form">
        <div class="split"><label>Spend per point (₱)<input name="earnPesos" type="number" min="1" step="1" value="25" required></label><label>Points per unit<input name="earnPointsPerUnit" type="number" min="1" step="1" value="1" required></label></div>
        <div class="split"><label>Point redemption value (₱)<input name="valPesos" type="number" min="1" step="1" value="1" required></label><label>Effective date<input name="effectiveFrom" type="date" value="${esc(today())}" required></label></div>
        <button class="primary" type="submit">Create draft version</button><p id="lpol-form-msg"></p>
      </form></div>
    </div>
    <div class="panel section"><h2>Central Reward Catalog</h2>${table(['Code','Reward','Points Cost','Value','Status'],rRows)}</div>`;
  }else if(custState.tab==='campaigns'){
    const cRows=d.campaigns.map(c=>[c.title,c.channel,c.targetSegment,c.targetBranchId||'All branches',c.status==='active'?badge('Active','ok'):badge('Draft','warn'),`${c.eligibleCount} eligible · ${c.skippedOptOutCount} opt-out skipped`,c.status==='draft'?`<button class="primary" data-cmp-act="${esc(c.id)}">Activate</button>`:`Activated`]);
    body=`<div class="split">
      <div class="panel"><h2>Promotional Campaigns</h2><p class="muted">Customers with marketing opt-out or deletion requests are automatically excluded upon activation.</p>${table(['Title','Channel','Segment','Branch','Status','Audience','Action'],cRows,{rawCols:[4,6]})}<p id="cmp-act-msg"></p></div>
      <div class="panel"><h2>Create Draft Campaign</h2><form id="cmp-form">
        <label>Title<input name="title" required minlength="3" maxlength="100" placeholder="Weekend Iced Latte Boost"></label>
        <div class="split"><label>Channel<select name="channel"><option value="in-app">In-app</option><option value="sms">SMS</option><option value="email">Email</option></select></label><label>Target tier<select name="targetSegment"><option value="all">All tiers</option><option value="Bronze">Bronze</option><option value="Silver">Silver</option><option value="Gold">Gold</option></select></label></div>
        <label>Message<textarea name="message" required minlength="5" maxlength="300"></textarea></label>
        <button class="primary" type="submit">Save draft campaign</button><p id="cmp-form-msg"></p>
      </form></div>
    </div>`;
  }else{
    const fRows=d.fraudSignals.map(f=>[manilaTime(f.createdAt),f.type,f.severity,f.memberCode||f.customerId,f.branchId,f.saleId?.slice(0,8)||'—',f.status]);
    const eRows=d.pointsEvents.map(e=>[manilaTime(e.createdAt),e.type,e.memberCode,e.branchId,String(e.pointsDelta),e.saleId?.slice(0,12)||e.qrToken||'—']);
    const sRows=d.settlements.map(s=>[s.period,s.memberCode,s.rewardCode,s.homeBranchId,s.redeemBranchId,peso(s.settlementCentavos),s.status]);
    const supRows=(d.supportTickets||[]).map(t=>[manilaTime(t.createdAt),t.memberCode,t.category,t.subject,t.message,t.status,t.status==='open'?`<button class="primary" data-sup-res="${esc(t.id)}">Resolve & Reply</button>`:`${t.resolution||'Resolved'} (${t.resolvedBy||''})`]);
    body=`<div class="panel"><h2>Customer Support Inquiries (${(d.supportTickets||[]).length})</h2>${table(['Time','Member','Category','Subject','Message','Status','Action'],supRows,{rawCols:[6],wrapCols:[4,6]})}<p id="crm-sup-msg"></p></div>
    <div class="panel section"><h2>OTP / Fraud & Exception Signals</h2>${table(['Time','Type','Severity','Member','Branch','Sale','Status'],fRows)}</div>
    <div class="split section">
      <div class="panel"><h2>Points Ledger Events</h2>${table(['Time','Type','Member','Branch','Delta','Ref'],eRows)}</div>
      <div class="panel"><h2>Cross-Branch Settlements</h2>${table(['Period','Member','Reward','Home','Redeem','Value','Status'],sRows)}</div>
    </div>`;
  }

  shell(`${tabBar}${body}`);
  document.querySelectorAll('[data-ctab]').forEach(b=>b.onclick=()=>{custState.tab=b.dataset.ctab;navigate('customer');});
  document.querySelector('#crm-exp-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#crm-exp-msg');
    try{custState.exportPreview=await api(`customer-intelligence/export?reason=${encodeURIComponent(f.get('reason'))}`);await navigate('customer');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#lpol-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#lpol-form-msg');
    try{await api('customer-intelligence/policies',{earnUnitCentavos:Math.round(Number(f.get('earnPesos'))*100),earnPointsPerUnit:Number(f.get('earnPointsPerUnit')),pointValueCentavos:Math.round(Number(f.get('valPesos'))*100),effectiveFrom:f.get('effectiveFrom')});await navigate('customer');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-lpol-pub]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Publish reason (5+ chars)','Approved marketing loyalty schedule');if(!reason)return;
    try{await api(`customer-intelligence/policies/${encodeURIComponent(b.dataset.lpolPub)}/publish`,{reason});await navigate('customer');}
    catch(err){document.querySelector('#lpol-msg').className='error';document.querySelector('#lpol-msg').textContent=err.message;}
  });
  document.querySelector('#cmp-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#cmp-form-msg');
    try{await api('customer-intelligence/campaigns',{title:f.get('title'),channel:f.get('channel'),targetSegment:f.get('targetSegment'),message:f.get('message')});await navigate('customer');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-cmp-act]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Activation reason (5+ chars)','Approved campaign launch');if(!reason)return;
    try{await api(`customer-intelligence/campaigns/${encodeURIComponent(b.dataset.cmpAct)}/activate`,{reason});await navigate('customer');}
    catch(err){document.querySelector('#cmp-act-msg').className='error';document.querySelector('#cmp-act-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-sup-res]').forEach(b=>b.onclick=async()=>{
    const resolution=prompt('Support reply / resolution (5+ chars)','Points and order verified — credited cleanly.');if(!resolution)return;
    try{await api(`customer-intelligence/support/${encodeURIComponent(b.dataset.supRes)}/resolve`,{resolution});await navigate('customer');}
    catch(err){document.querySelector('#crm-sup-msg').className='error';document.querySelector('#crm-sup-msg').textContent=err.message;}
  });
}

async function rewardsView(){
  const [meData,menuData,ordData,supList]=await Promise.all([
    api('rewards/me'),
    api('rewards/menu'),
    api('rewards/orders'),
    api('rewards/support')
  ]);
  const bs=meData.branches||[];
  const c=meData.customer,b=meData.balance;
  if(!rewState.orderBranchId||!bs.some(x=>x.id===rewState.orderBranchId))rewState.orderBranchId=c.preferredBranchId||bs[0]?.id||'ozamiz-main';
  const tabBar=`<div class="tabs">
    <button class="${rewState.tab==='card'?'active':''}" data-rtab="card">Membership Card</button>
    <button class="${rewState.tab==='order'?'active':''}" data-rtab="order">Order & Pickup (${ordData.orders.length})</button>
    <button class="${rewState.tab==='redeem'?'active':''}" data-rtab="redeem">Redeem Rewards (${meData.activeTokens.length})</button>
    <button class="${rewState.tab==='activity'?'active':''}" data-rtab="activity">Points Activity (${meData.events.length})</button>
    <button class="${rewState.tab==='offers'?'active':''}" data-rtab="offers">Promotions (${meData.campaigns.length})</button>
    <button class="${rewState.tab==='support'?'active':''}" data-rtab="support">Support & Alerts (${supList.length})</button>
    <button class="${rewState.tab==='privacy'?'active':''}" data-rtab="privacy">Preferences & Privacy</button>
  </div>`;

  let body='';
  if(rewState.tab==='card'){
    const otpBox=`<div class="panel"><h2>Phone OTP Verification (No Government ID Required)</h2>
      <p class="muted">Guest cash purchases at POS never require membership. Verify your mobile number via SMS OTP to earn or redeem points.</p>
      <form id="rew-otp-req"><label>Mobile number<input name="phone" required value="+639171234567"></label><button class="primary" type="submit">Request verification OTP</button></form>
      ${rewState.demoOtp?`<div class="note my-8">Demo OTP for testing: <b>${esc(rewState.demoOtp)}</b> (Challenge <code>${esc(rewState.otpChallengeId)}</code>)</div>`:''}
      <form id="rew-otp-ver" class="section"><div class="split"><label>Challenge ID<input name="challengeId" value="${esc(rewState.otpChallengeId)}" required></label><label>6-digit OTP<input name="code" value="${esc(rewState.demoOtp)}" required></label></div><button type="submit">Verify OTP</button></form>
      <p id="rew-otp-msg">${esc(rewState.msg)}</p>
    </div>`;
    body=`<div class="grid">
      ${metric('Points balance',`${b.pointsBalance} pts`,`${b.totalEarned} earned · ${b.totalRedeemed} redeemed`)}
      ${metric('Membership tier',c.tier,`Lifetime spend ${peso(c.lifetimeSpendCentavos)}`)}
      ${metric('Verification',c.verified?'OTP Verified':'Unverified',`Gov ID required: ${c.govIdRequired?'Yes':'No'}`)}
      ${metric('Member code',c.memberCode,c.maskedPhone)}
    </div>
    <div class="split section">
      <div class="panel"><h2>Digital Loyalty Card</h2><p>Show your member code <b>${esc(c.memberCode)}</b> at any RDV Cafe branch to earn points on cash purchases, or generate a 5-minute single-use QR voucher in Redeem Rewards.</p><p class="muted">Home branch: ${esc(bs.find(x=>x.id===c.preferredBranchId)?.name||c.preferredBranchId||'None')} · Marketing: ${c.marketingOptOut?'Opted out':'Subscribed'}</p></div>
      ${otpBox}
    </div>`;
  }else if(rewState.tab==='order'){
    const menuCards=menuData.items.map(it=>`<button type="button" class="pos-card" data-rew-add="${esc(it.id)}">${badge(it.station.toUpperCase(),'purple')}<b>${esc(it.name)}</b><span class="price">${esc(peso(it.unitPriceCentavos))}</span></button>`).join('');
    const bagTotal=rewState.bag.reduce((t,l)=>{const it=menuData.items.find(x=>x.id===l.itemId);return t+(it?it.unitPriceCentavos*l.qty:0);},0);
    const bagRows=rewState.bag.map((l,idx)=>{const it=menuData.items.find(x=>x.id===l.itemId);return [it?.name||l.itemId,String(l.qty),peso((it?.unitPriceCentavos||0)*l.qty),`<button type="button" data-rew-dec="${idx}">−</button> <button type="button" data-rew-inc="${idx}">+</button>`];});
    const oRows=ordData.orders.map(o=>[o.id,o.branchName,o.lines.map(l=>`${l.qty} × ${menuData.items.find(x=>x.id===l.itemId)?.name||l.itemId}`).join(', '),peso(o.previewTotalCentavos),o.status,o.ticketStatus||'Pending counter payment',manilaTime(o.createdAt)]);
    body=`<div class="split">
      <div class="panel"><h2>Digital Cafe Menu</h2><p class="muted">Select items for takeaway pickup. Orders go directly to the branch counter for cash/e-wallet/card settlement and kitchen prep.</p><div class="pos-grid">${menuCards}</div></div>
      <div class="panel"><h2>Pickup Order Bag</h2>
        <label>Pickup branch<select id="rew-ord-branch">${bs.map(x=>`<option value="${esc(x.id)}" ${x.id===rewState.orderBranchId?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
        ${table(['Item','Qty','Subtotal',''],bagRows,{rawCols:[3]})}
        <p><b>Total due at counter: ${esc(peso(bagTotal))}</b></p>
        <label>Pickup note (optional)<input id="rew-ord-note" maxlength="60" value="${esc(rewState.pickupNote)}" placeholder="e.g. Arriving in 10 mins"></label>
        <button type="button" id="rew-place-order" class="primary" ${!rewState.bag.length||c.deletionRequested?'disabled':''}>Place Pickup Order</button>
        <p id="rew-ord-msg"></p>
      </div>
    </div>
    <div class="panel section"><h2>My Mobile Orders & KDS Tracker (${ordData.orders.length})</h2>${table(['Order ID','Branch','Items','Total','Order Status','KDS Status','Placed'],oRows,{wrapCols:[2]})}</div>`;
  }else if(rewState.tab==='support'){
    const sRows=supList.map(s=>[manilaTime(s.createdAt),s.category,s.subject,s.message,s.status,s.resolution||'Pending marketing reply']);
    const nRows=(ordData.notifications||[]).map(n=>[manilaTime(n.createdAt),n.kind,n.message]);
    body=`<div class="split">
      <div class="panel"><h2>Submit Customer Support Inquiry</h2><form id="rew-sup-form">
        <div class="split"><label>Category<select name="category"><option value="order">Mobile / Branch Order</option><option value="points">Points & Vouchers</option><option value="branch">Branch Experience</option><option value="account">Account & Privacy</option></select></label><label>Subject<input name="subject" required minlength="3" maxlength="100" placeholder="Order pickup timing inquiry"></label></div>
        <label>Message<textarea name="message" required minlength="5" maxlength="400"></textarea></label>
        <button class="primary" type="submit">Send inquiry</button><p id="rew-sup-msg"></p>
      </form></div>
      <div class="panel"><h2>Notifications & Alerts (${nRows.length})</h2>${table(['Time','Type','Message'],nRows,{wrapCols:[2]})}</div>
    </div>
    <div class="panel section"><h2>My Support Inquiries (${supList.length})</h2>${table(['Submitted','Category','Subject','Message','Status','Resolution'],sRows,{wrapCols:[3,5]})}</div>`;
  }else if(rewState.tab==='redeem'){
    const cards=meData.rewards.map(r=>`<div class="panel"><h3>${esc(r.title)}</h3><p class="metric">${r.pointsCost} pts</p><p class="muted">Value: ${esc(peso(r.valueCentavos))} · Code: ${esc(r.code)}</p><button class="primary" data-rew-qr="${esc(r.id)}" ${!c.verified||b.pointsBalance<r.pointsCost?'disabled':''}>Generate 5-min QR</button></div>`).join('');
    const tRows=meData.activeTokens.map(t=>[t.id,meData.rewards.find(r=>r.id===t.rewardId)?.title||t.rewardId,`${t.pointsCost} pts`,manilaTime(t.expiresAt)]);
    body=`${!c.verified?'<div class="note">Verify your phone via OTP on the Membership Card tab before generating a redemption QR code.</div>':''}
    <div class="grid">${cards}</div>
    <div class="panel section"><h2>Active Single-Use QR Vouchers</h2><p class="muted">Present the QR token code below to the cafe cashier. Each token expires in 5 minutes and cannot be replayed.</p>${table(['QR Token','Reward','Points','Expires (Manila)'],tRows)}<p id="rew-qr-msg"></p></div>`;
  }else if(rewState.tab==='activity'){
    const eRows=meData.events.map(e=>[manilaTime(e.createdAt),e.type,e.branchId,String(e.pointsDelta),e.saleId?.slice(0,12)||e.qrToken||'—',e.reason||'—']);
    body=`<div class="panel"><h2>Your Points Activity</h2>${table(['Time','Type','Branch','Points Delta','Ref','Note'],eRows)}</div>`;
  }else if(rewState.tab==='offers'){
    const list=c.marketingOptOut
      ?'<div class="note">You have opted out of marketing promotions. You still earn and redeem points normally!</div>'
      :(meData.campaigns.map(m=>`<div class="panel"><h3>${esc(m.title)}</h3><p>${esc(m.message)}</p><small class="muted">Channel: ${esc(m.channel)}</small></div>`).join('')||'<div class="panel"><p class="muted">No active campaigns right now.</p></div>');
    body=`<div class="grid">${list}</div>`;
  }else{
    body=`<div class="split">
      <div class="panel"><h2>Optional Preferences & Marketing Consent</h2><form id="rew-priv-form">
        <label>Preferred branch<select name="preferredBranchId">${bs.map(x=>`<option value="${esc(x.id)}" ${x.id===c.preferredBranchId?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
        <div class="split"><label>Optional age band<input name="ageBand" value="${esc(c.ageBand)}" placeholder="e.g. 25-34"></label><label>Optional city<input name="city" value="${esc(c.city)}" placeholder="e.g. Ozamiz City"></label></div>
        <label class="checkline"><input type="checkbox" name="marketingOptOut" ${c.marketingOptOut?'checked':''}> Opt out of promotional marketing (earning & redeeming points stay active)</label>
        <button class="primary" type="submit">Save privacy settings</button><p id="rew-priv-msg"></p>
      </form></div>
      <div class="panel"><h2>Account Deletion Request</h2><p class="muted">Submitting a deletion request immediately stops marketing outreach and freezes new points actions while your request is processed.</p>
        ${c.deletionRequested?badge('Deletion requested','bad'):`<button class="danger" id="rew-del-btn">Request account deletion</button>`}
      </div>
    </div>`;
  }

  shell(`${tabBar}${body}`);
  document.querySelectorAll('[data-rtab]').forEach(b=>b.onclick=()=>{rewState.tab=b.dataset.rtab;navigate('rewards');});
  document.querySelector('#rew-otp-req')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target);
    try{const res=await api('rewards/otp/request',{phone:f.get('phone')});rewState.otpChallengeId=res.challengeId;rewState.demoOtp=res.demoOtp;rewState.msg=`OTP sent to ${res.maskedPhone}`;await navigate('rewards');}
    catch(err){rewState.msg=err.message;document.querySelector('#rew-otp-msg').className='error';document.querySelector('#rew-otp-msg').textContent=err.message;}
  });
  document.querySelector('#rew-otp-ver')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target);
    try{await api('rewards/otp/verify',{challengeId:f.get('challengeId'),code:f.get('code')});rewState.msg='Mobile number verified cleanly (no gov ID required).';rewState.demoOtp='';await navigate('rewards');}
    catch(err){document.querySelector('#rew-otp-msg').className='error';document.querySelector('#rew-otp-msg').textContent=err.message;}
  });
  document.querySelectorAll('[data-rew-qr]').forEach(b=>b.onclick=async()=>{
    try{const tok=await api('rewards/qr',{rewardId:b.dataset.rewQr});rewState.lastQr=tok;await navigate('rewards');}
    catch(err){document.querySelector('#rew-qr-msg').className='error';document.querySelector('#rew-qr-msg').textContent=err.message;}
  });
  document.querySelector('#rew-priv-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#rew-priv-msg');
    const optOut=e.target.querySelector('input[name="marketingOptOut"]').checked;
    try{await api('rewards/privacy',{preferredBranchId:f.get('preferredBranchId'),ageBand:f.get('ageBand'),city:f.get('city'),marketingOptOut:optOut});await navigate('rewards');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#rew-del-btn')?.addEventListener('click',async()=>{
    if(!confirm('Request membership account deletion and stop promotions?'))return;
    await api('rewards/privacy',{requestDeletion:true});await navigate('rewards');
  });
  document.querySelector('#rew-ord-branch')?.addEventListener('change',e=>{rewState.orderBranchId=e.target.value;});
  document.querySelector('#rew-ord-note')?.addEventListener('input',e=>{rewState.pickupNote=e.target.value;});
  document.querySelectorAll('[data-rew-add]').forEach(btn=>btn.onclick=()=>{
    const id=btn.dataset.rewAdd;const row=rewState.bag.find(x=>x.itemId===id);
    if(row)row.qty++;else rewState.bag.push({itemId:id,qty:1});
    navigate('rewards');
  });
  document.querySelectorAll('[data-rew-dec]').forEach(btn=>btn.onclick=()=>{
    const i=Number(btn.dataset.rewDec);if(--rewState.bag[i].qty<=0)rewState.bag.splice(i,1);navigate('rewards');
  });
  document.querySelectorAll('[data-rew-inc]').forEach(btn=>btn.onclick=()=>{
    rewState.bag[Number(btn.dataset.rewInc)].qty++;navigate('rewards');
  });
  document.querySelector('#rew-place-order')?.addEventListener('click',async()=>{
    const p=document.querySelector('#rew-ord-msg');
    try{
      const ord=await api('rewards/orders',{branchId:rewState.orderBranchId,lines:rewState.bag,pickupNote:rewState.pickupNote});
      rewState.bag=[];rewState.pickupNote='';
      await navigate('rewards');
      const m=document.querySelector('#rew-ord-msg');if(m){m.className='success';m.textContent=`Placed pickup order ${ord.id}`;}
    }catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#rew-sup-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#rew-sup-msg');
    try{await api('rewards/support',{category:f.get('category'),subject:f.get('subject'),message:f.get('message')});await navigate('rewards');}
    catch(err){p.className='error';p.textContent=err.message;}
  });
}

async function opsView(){
  const [ob,atts,spec,ready]=await Promise.all([
    api(`ops/outbox?status=${encodeURIComponent(opsState.statusFilter)}`),
    api('attachments'),
    api('ops/openapi'),
    api('ops/readiness')
  ]);
  const tabBar=`<div class="tabs">
    <button class="${opsState.tab==='outbox'?'active':''}" data-otab="outbox">Outbox & Reconciliation (${ob.summary.total})</button>
    <button class="${opsState.tab==='attachments'?'active':''}" data-otab="attachments">Private Attachments Vault (${atts.length})</button>
    <button class="${opsState.tab==='openapi'?'active':''}" data-otab="openapi">OpenAPI 3.1 Contract (${Object.keys(spec.paths||{}).length})</button>
    <button class="${opsState.tab==='readiness'?'active':''}" data-otab="readiness">Readiness & Signoffs (${ready.signedCount}/${ready.totalGates})</button>
  </div>`;

  let body='';
  if(opsState.tab==='outbox'){
    const eRows=(ob.events||[]).map(ev=>{
      const act=ev.status==='dead-letter'
        ?`<button class="primary" data-ob-retry="${esc(ev.id)}">Retry</button> <button data-ob-rec="${esc(ev.id)}">Reconcile</button>`
        :(ev.status==='processed'?badge('Delivered','ok'):(ev.status==='reconciled'?badge('Reconciled','purple'):badge('Pending','warn')));
      return [manilaTime(ev.createdAt),ev.eventType,ev.aggregateId.slice(0,14),ev.status,`${ev.attempts}/${ev.maxAttempts}`,ev.lastError||JSON.stringify(ev.payload),act];
    });
    body=`<div class="grid">
      ${metric('Pending',ob.summary.pending,'Queued transactional events')}
      ${metric('Processed',ob.summary.processed,'Deduplicated consumer delivery')}
      ${metric('Dead-letter',ob.summary.deadLetter,'Exhausted retries (requires review)')}
      ${metric('Reconciled',ob.summary.reconciled,'Manually resolved dead-letters')}
    </div>
    <div class="panel section"><div class="row mb-10">
      <label class="field-compact">Filter status<select id="ops-ob-filter"><option value="all" ${opsState.statusFilter==='all'?'selected':''}>All</option><option value="pending" ${opsState.statusFilter==='pending'?'selected':''}>Pending</option><option value="processed" ${opsState.statusFilter==='processed'?'selected':''}>Processed</option><option value="dead-letter" ${opsState.statusFilter==='dead-letter'?'selected':''}>Dead-letter</option><option value="reconciled" ${opsState.statusFilter==='reconciled'?'selected':''}>Reconciled</option></select></label>
      <div class="pt-16 row"><button id="ops-process-btn" class="primary">Process Pending Batch</button></div>
    </div>
    ${opsState.msg?`<p class="my-6 muted" id="ops-ob-msg">${esc(opsState.msg)}</p>`:'<p id="ops-ob-msg"></p>'}
    ${table(['Time','Event type','Aggregate','Status','Attempts','Details / Error','Action'],eRows,{rawCols:[6],wrapCols:[5]})}</div>`;
  }else if(opsState.tab==='attachments'){
    const aRows=atts.map(a=>[a.id,a.moduleId,`${a.scopeType}:${a.scopeId}`,a.fileName,a.mimeType,`${a.sizeBytes} B`,a.sha256.slice(0,14)+'...',a.retentionUntil,`<button class="primary" data-att-inspect="${esc(a.id)}">Inspect & Verify</button>`]);
    const ins=opsState.inspectAtt;
    const insBox=ins?`<div class="note my-8">Verified Private Binary: <b>${esc(ins.fileName)}</b> (${esc(ins.mimeType)}, ${ins.sizeBytes} bytes) · Scan: <b>${esc(ins.scanStatus)}</b> · SHA-256: <code>${esc(ins.sha256)}</code> · Retention until ${esc(ins.retentionUntil)}</div>`:'';
    body=`<div class="note">Private Local Vault enforces server-side module/scope ACLs, MIME allowlist, binary magic-byte inspection, SHA-256 integrity checksums, and zero Customer Intelligence leakage.</div>
    <div class="panel section"><h2>Upload private attachment</h2><form id="att-form">
      <div class="split"><label>Module<select name="moduleId"><option value="cafe">cafe</option><option value="finance">finance</option><option value="hr">hr</option><option value="commissary">commissary</option><option value="logistics">logistics</option><option value="realestate">realestate</option><option value="customer">customer (Marketing/Admin only)</option><option value="ops">ops</option></select></label><label>Scope type<select name="scopeType"><option value="branch">branch</option><option value="entity">entity</option><option value="owner">owner</option></select></label></div>
      <div class="split"><label>Scope ID<input name="scopeId" required value="ozamiz-main" placeholder="ozamiz-main or logistics"></label><label>File name<input name="fileName" required minlength="3" maxlength="120" value="shift-evidence.pdf"></label></div>
      <div class="split"><label>MIME type<select name="mimeType"><option value="application/pdf">application/pdf</option><option value="image/png">image/png</option><option value="image/jpeg">image/jpeg</option><option value="image/webp">image/webp</option></select></label><label>Local file (optional, max 64 KB)<input id="att-file" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf"></label></div>
      <div class="row my-8"><button type="submit" class="primary">Upload Selected File</button><button type="button" id="att-sample-pdf">Upload Verified Sample PDF</button></div>
      <p id="att-msg"></p>
    </form></div>
    <div class="panel section"><h2>Authorized private attachments (${atts.length})</h2>${insBox}${table(['ID','Module','Scope','File name','MIME','Size','SHA-256','Retain until','Action'],aRows,{rawCols:[8]})}</div>`;
  }else if(opsState.tab==='openapi'){
    const routeRows=[];
    for(const [p,methods] of Object.entries(spec.paths||{})){
      for(const [m,meta] of Object.entries(methods)){
        routeRows.push([m.toUpperCase(),p,(meta.tags||[]).join(', '),meta.summary||'']);
      }
    }
    body=`<div class="grid">
      ${metric('OpenAPI version',spec.openapi||'3.1.0','Checked-in docs/openapi.json')}
      ${metric('Documented paths',Object.keys(spec.paths||{}).length,'Across all 14 modules + ops')}
      ${metric('Operations',routeRows.length,'Session cookie + strict RBAC')}
    </div>
    <div class="panel section"><div class="row mb-10"><h2>${esc(spec.info?.title||'RDV API')} (${esc(spec.info?.version||'')})</h2><a class="badge purple right" href="/api/ops/openapi" download="rdv-openapi-3.1.json">Download OpenAPI 3.1 JSON</a></div>
    <p class="muted">${esc(spec.info?.description||'')}</p>
    ${table(['Method','Path','Tag','Summary'],routeRows,{wrapCols:[1,3]})}</div>`;
  }else{
    const ac=ready.automatedChecks||{};
    const diagCards=[
      metric('GL Balance Check',ac.glBalanced?.passed?'PASS':'FAIL',ac.glBalanced?.detail||''),
      metric('Stock Ledger Parity',ac.stockLedgerBalanced?.passed?'PASS':'FAIL',ac.stockLedgerBalanced?.detail||''),
      metric('Outbox Dead-Letters',ac.zeroDeadLetters?.passed?'PASS':'FAIL',ac.zeroDeadLetters?.detail||''),
      metric('Tax & Statutory Audit',ac.complianceAudited?.passed?'PASS':'FAIL',ac.complianceAudited?.detail||'')
    ].join('');
    const gateRows=(ready.signoffs||[]).map(g=>{
      const statusBadge=g.status==='signed'?badge('Signed','ok'):(g.status==='submitted'?badge('Submitted','warn'):badge('Pending','bad'));
      let act='—';
      if(g.status==='pending'){
        act=`<button class="primary" data-ro-sub="${esc(g.id)}">Submit Evidence</button>`;
      }else if(g.status==='submitted'){
        act=g.submittedBy===me.user.id
          ?`<span class="muted">Awaiting 2nd superadmin</span> <button data-ro-sub="${esc(g.id)}">Update</button>`
          :`<button class="primary" data-ro-ver="${esc(g.id)}">Verify (2nd Superadmin)</button>`;
      }else{
        act=`Verified by ${esc(g.verifiedBy)}`;
      }
      return [g.title,g.ownerRole,statusBadge,g.documentRef||'—',g.signerName||'—',g.submittedBy||'—',act];
    });
    body=`<div class="note row">
      <span><b>Go-Live Gate:</b> ${ready.goLiveEligible?badge('ELIGIBLE FOR CONTROLLED LAUNCH','ok'):badge(`BLOCKED · ${ready.signedCount}/${ready.totalGates} GATES SIGNED`,'bad')}</span>
      <span class="muted">${esc(ready.modeNote||'')}</span>
    </div>
    <div class="grid section">${diagCards}</div>
    <div class="panel section"><h2>External & Legal Pre-Go-Live Signoff Gates (2-Person Maker-Checker)</h2>
      <p class="muted">Every external tax, statutory, legal entity, privacy, security, and migration gate requires submitted documentary evidence plus verification by a second superadmin.</p>
      ${opsState.msg?`<p class="my-6 muted" id="ops-ro-msg">${esc(opsState.msg)}</p>`:'<p id="ops-ro-msg"></p>'}
      ${table(['Signoff Gate','Owner','Status','Document Ref','Signer','Submitted by','Action'],gateRows,{rawCols:[2,6],wrapCols:[0,3]})}
    </div>`;
  }

  shell(`${tabBar}${body}`);
  document.querySelectorAll('[data-otab]').forEach(b=>b.onclick=()=>{opsState.tab=b.dataset.otab;opsState.msg='';navigate('ops');});
  document.querySelector('#ops-ob-filter')?.addEventListener('change',e=>{opsState.statusFilter=e.target.value;navigate('ops');});
  document.querySelector('#ops-process-btn')?.addEventListener('click',async()=>{
    try{const r=await api('ops/outbox/process',{});opsState.msg=`Processed ${r.processedCount}, deduplicated ${r.deduplicatedCount}, failed ${r.failedCount}.`;await navigate('ops');}
    catch(err){const p=document.querySelector('#ops-ob-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-ob-retry]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Requeue reason (5+ characters)','Transient downstream issue resolved');if(!reason)return;
    try{await api(`ops/outbox/${encodeURIComponent(b.dataset.obRetry)}/retry`,{reason});opsState.msg='Requeued event to pending.';await navigate('ops');}
    catch(err){const p=document.querySelector('#ops-ob-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-ob-rec]').forEach(b=>b.onclick=async()=>{
    const resolution=prompt('Reconciliation resolution summary (5+ chars)','Verified manually on ledger; safe to close');if(!resolution)return;
    const reason=prompt('Audit reason (5+ chars)','Failed-job manual reconciliation signoff');if(!reason)return;
    try{await api(`ops/outbox/${encodeURIComponent(b.dataset.obRec)}/reconcile`,{resolution,reason});opsState.msg='Reconciled dead-letter event.';await navigate('ops');}
    catch(err){const p=document.querySelector('#ops-ob-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#att-sample-pdf')?.addEventListener('click',async()=>{
    const form=document.querySelector('#att-form'),f=new FormData(form),p=document.querySelector('#att-msg');
    const samplePdfB64=btoa('%PDF-1.4\n%RDV-LOCAL-VAULT-SAMPLE\n');
    try{
      await api('attachments',{moduleId:f.get('moduleId'),scopeType:f.get('scopeType'),scopeId:f.get('scopeId'),fileName:f.get('fileName'),mimeType:'application/pdf',dataBase64:samplePdfB64});
      await navigate('ops');
    }catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelector('#att-form')?.addEventListener('submit',async e=>{
    e.preventDefault();const f=new FormData(e.target),p=document.querySelector('#att-msg'),fi=document.querySelector('#att-file')?.files?.[0];
    if(!fi){p.className='error';p.textContent='Choose a local file <= 64 KB or click Upload Verified Sample PDF.';return;}
    try{
      const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Read failed'));r.readAsDataURL(fi);});
      const b64=String(dataUrl).split(',')[1]||'';
      await api('attachments',{moduleId:f.get('moduleId'),scopeType:f.get('scopeType'),scopeId:f.get('scopeId'),fileName:f.get('fileName')||fi.name,mimeType:f.get('mimeType'),dataBase64:b64});
      await navigate('ops');
    }catch(err){p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-att-inspect]').forEach(b=>b.onclick=async()=>{
    try{opsState.inspectAtt=await api(`attachments/${encodeURIComponent(b.dataset.attInspect)}/content`);await navigate('ops');}
    catch(err){alert(err.message);}
  });
  document.querySelectorAll('[data-ro-sub]').forEach(b=>b.onclick=async()=>{
    const documentRef=prompt('Signed Document Reference (3-100 chars)','BOARD-RES-2026-001');if(!documentRef)return;
    const signerName=prompt('Signer Name & Title (2-80 chars)','Corporate Secretary / Legal');if(!signerName)return;
    const reason=prompt('Audit Submission Reason (5+ chars)','Uploaded signed legal gate evidence for second-superadmin verification');if(!reason)return;
    try{await api(`ops/signoffs/${encodeURIComponent(b.dataset.roSub)}/submit`,{documentRef,signerName,reason});opsState.msg=`Submitted signoff evidence for ${b.dataset.roSub}.`;await navigate('ops');}
    catch(err){const p=document.querySelector('#ops-ro-msg');p.className='error';p.textContent=err.message;}
  });
  document.querySelectorAll('[data-ro-ver]').forEach(b=>b.onclick=async()=>{
    const reason=prompt('Maker-checker verification note (5+ chars)','Verified executed document reference and authority');if(!reason)return;
    try{await api(`ops/signoffs/${encodeURIComponent(b.dataset.roVer)}/verify`,{reason});opsState.msg=`Verified and signed off gate ${b.dataset.roVer}.`;await navigate('ops');}
    catch(err){const p=document.querySelector('#ops-ro-msg');p.className='error';p.textContent=err.message;}
  });
}

async function start(){
  await offlineDb.init();
  const isNativeCap=Boolean(window.Capacitor?.isNativePlatform?.());
  if('serviceWorker' in navigator){
    if(isNativeCap){
      navigator.serviceWorker.getRegistrations().then(rs=>rs.forEach(r=>r.unregister())).catch(()=>{});
      if('caches' in window){caches.keys().then(ks=>ks.filter(k=>k.startsWith('rdv-static-shell')).forEach(k=>caches.delete(k))).catch(()=>{});}
    }else{
      navigator.serviceWorker.register('/sw.js').catch(()=>{});
    }
  }
  if(!window._rdvOnlineBound){
    window._rdvOnlineBound=true;
    window.addEventListener('online',async()=>{
      const bId=me?.user?.branchIds?.[0];
      if(!bId||cafeState.offlineMode)return;
      if(getOffQueue(bId).length||getOffLogs(bId).length){
        try{
          const r=await syncOfflineBranch(bId,cafeState.terminalId);
          cafeState.syncMsg=`Auto-synced on reconnect: ${r.syncedSales} sale(s), ${r.syncedLogs} log(s).`;
          if(view==='cafe')await navigate('cafe');
        }catch{}
      }
    });
  }
  try{me=await api('me');await navigate('home');}catch{login();}
}
start();
