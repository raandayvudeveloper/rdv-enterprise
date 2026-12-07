import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {computeShiftMinutes,computeRenderedMinutes,computeKpiScoreBps,computePayrollLine} from '../src/hr.mjs';

test('pure HR helpers compute overnight/break minutes, KPI basis points & whole-centavo payroll',()=>{
 assert.equal(computeShiftMinutes('07:00','16:00',60),480);
 assert.equal(computeShiftMinutes('22:00','07:00',60),480);

 const rendered=computeRenderedMinutes([
  {type:'clock-in',timestamp:'2026-12-01T22:00:00+08:00'},
  {type:'break-start',timestamp:'2026-12-02T02:00:00+08:00'},
  {type:'break-end',timestamp:'2026-12-02T03:00:00+08:00'},
  {type:'clock-out',timestamp:'2026-12-02T07:00:00+08:00'}
 ]);
 assert.equal(rendered.grossMinutes,540);
 assert.equal(rendered.breakMinutes,60);
 assert.equal(rendered.renderedMinutes,480);

 const kpi=computeKpiScoreBps([
  {key:'a',label:'Attainment',weightBps:5000,targetValue:100,direction:'higher'},
  {key:'w',label:'Waste',weightBps:5000,targetValue:30,direction:'lower'}
 ],{a:120,w:25}); // Both capped at 10000 bps (100%)
 assert.equal(kpi.scoreBps,10000);
 assert.equal(kpi.hasPendingReview,false);

 const missingKpi=computeKpiScoreBps([
  {key:'a',label:'Attainment',weightBps:5000,targetValue:100,direction:'higher'},
  {key:'w',label:'Waste',weightBps:5000,targetValue:30,direction:'lower'}
 ],{a:90}); // Missing w is NOT zero -> pendingReview
 assert.equal(missingKpi.hasPendingReview,true);
 assert.equal(missingKpi.scoreBps,null);

 const pay=computePayrollLine({id:'e1',code:'E1',name:'X',roleTitle:'R',hourlyRateCentavos:12500},480,60,800);
 assert.equal(pay.basicPayCentavos,100000);
 assert.equal(pay.otPayCentavos,15625);
 assert.equal(pay.grossCentavos,115625);
 assert.equal(pay.deductionsCentavos,9250);
 assert.equal(pay.netPayCentavos,106375);
});

let server,dir,url;
const port=32005;
const call=(path,cookie='',data)=>fetch(url+'/api/'+path,{
 method:data===undefined?'GET':'POST',
 headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},
 body:data===undefined?undefined:JSON.stringify(data)
});
const sign=async account=>{
 const r=await call('login','',{account,password:'RDV-demo-only'});
 assert.equal(r.status,200,`login ${account}`);
 return r.headers.get('set-cookie').split(';')[0];
};
const samplePng='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-hr-'));
 url='http://127.0.0.1:'+port;
 server=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('server timeout')),5000);
  server.stdout.on('data',()=>{clearTimeout(t);resolve();});
  server.on('exit',()=>{clearTimeout(t);reject(Error('server exited'));});
 });
});

after(async()=>{
 server.kill();
 await new Promise(r=>server.once('exit',r));
 await rm(dir,{recursive:true,force:true});
});

test('H1 & H2: camera attendance, photo scoping, overnight/break math, immutable corrections & timesheet approval',async()=>{
 const hr=await sign('hr'),employee=await sign('employee'),cashier=await sign('cashier'),marketing=await sign('marketing'),finance=await sign('finance');

 // Wrong PIN fails 401
 assert.equal((await call('hr/punches',employee,{employeeId:'emp-001',pin:'9999',type:'clock-in',workDate:'2026-12-01',photoDataUrl:samplePng})).status,401);

 // Overnight clock-in + break recorded with camera evidence, faceRecognitionUsed=false
 const pInRes=await call('hr/punches',employee,{
  employeeId:'emp-001',pin:'1234',type:'clock-in',workDate:'2026-12-01',
  timestamp:'2026-12-01T22:00:00+08:00',deviceId:'COMM-KIOSK-01',photoDataUrl:samplePng
 });
 assert.equal(pInRes.status,201);
 const pIn=await pInRes.json();
 assert.equal(pIn.faceRecognitionUsed,false);
 assert.equal(pIn.hasPhoto,true);
 assert.equal(pIn.photoDataUrl,undefined);

 await call('hr/punches',employee,{employeeId:'emp-001',pin:'1234',type:'break-start',workDate:'2026-12-01',timestamp:'2026-12-02T02:00:00+08:00',cameraUnavailableReason:'Camera sleeping mid-shift'});
 await call('hr/punches',employee,{employeeId:'emp-001',pin:'1234',type:'break-end',workDate:'2026-12-01',timestamp:'2026-12-02T03:00:00+08:00',cameraUnavailableReason:'Camera sleeping mid-shift'});

 // Scoped photo endpoint: hr and own employee allowed; marketing, finance, cashier denied 403
 assert.equal((await call(`hr/punches/${pIn.id}/photo`,hr)).status,200);
 assert.equal((await call(`hr/punches/${pIn.id}/photo`,employee)).status,200);
 assert.equal((await call(`hr/punches/${pIn.id}/photo`,marketing)).status,403);
 assert.equal((await call(`hr/punches/${pIn.id}/photo`,finance)).status,403);
 assert.equal((await call(`hr/punches/${pIn.id}/photo`,cashier)).status,403);

 // Employee submits missing clock-out correction (07:00 next morning)
 const corrRes=await call('hr/corrections',employee,{
  employeeId:'emp-001',workDate:'2026-12-01',correctionType:'missing-out',
  proposedTimestamp:'2026-12-02T07:00:00+08:00',reason:'Kiosk power reset before shift exit'
 });
 assert.equal(corrRes.status,201);
 const corr=await corrRes.json();
 // Maker-checker: HR approves (employee can't approve anyway)
 assert.equal((await call(`hr/corrections/${corr.id}/approve`,employee,{})).status,403);
 assert.equal((await call(`hr/corrections/${corr.id}/approve`,hr,{})).status,200);

 // Build timesheet: rendered = 480m (overnight 9h minus 1h break), approvedRegularMinutes still null!
 const tsRes=await call('hr/timesheets/build',hr,{employeeId:'emp-001',periodStart:'2026-12-01',periodEnd:'2026-12-01'});
 assert.equal(tsRes.status,201);
 const ts=await tsRes.json();
 assert.equal(ts.renderedMinutes,480);
 assert.equal(ts.approvedRegularMinutes,null);
 assert.equal(ts.status,'pending-approval');

 // Approve payable hours explicitly
 const tsApp=await call(`hr/timesheets/${ts.id}/approve`,hr,{approvedRegularMinutes:480,approvedOtMinutes:0,reason:'Verified overnight shift and break'});
 assert.equal(tsApp.status,200);
 assert.equal((await tsApp.json()).status,'approved');
});

test('H3: central, franchise-managed (summary-only) and external payroll modes + Finance GL accrual',async()=>{
 const hr=await sign('hr'),admin=await sign('admin'),finance=await sign('finance'),manager=await sign('manager'),cashier=await sign('cashier');

 // 1) Central payroll (commissary, emp-001 approved timesheet from H1/H2 in 2026-12)
 const runRes=await call('hr/payroll-runs',hr,{employerEntityId:'commissary',period:'2026-12',cutoffLabel:'01-15',reason:'December first half payroll'});
 assert.equal(runRes.status,201);
 const run=await runRes.json();
 assert.equal(run.totalGrossCentavos,100000); // 8h * P125 = P1,000

 // Duplicate run for same employer/period/cutoff refused 409
 assert.equal((await call('hr/payroll-runs',hr,{employerEntityId:'commissary',period:'2026-12',cutoffLabel:'01-15',reason:'Duplicate cutoff'})).status,409);

 // Maker-checker: hr cannot self-approve own prepared run; admin approves; hr releases payslips
 assert.equal((await call(`hr/payroll-runs/${run.id}/approve`,hr,{})).status,403);
 assert.equal((await call(`hr/payroll-runs/${run.id}/approve`,admin,{})).status,200);
 assert.equal((await call(`hr/payroll-runs/${run.id}/release`,hr,{})).status,200);

 // Finance posts central payroll accrual to Main Financials GL once
 const glPost=await call(`hr/payroll-runs/${run.id}/post-finance`,finance,{});
 assert.equal(glPost.status,200);
 assert.equal((await call(`hr/payroll-runs/${run.id}/post-finance`,finance,{})).status,409);

 // 2) Franchise-managed (principal): hr denied creating local franchise payroll; manager prepares & admin approves
 assert.equal((await call('hr/payroll-runs',hr,{employerEntityId:'principal',period:'2026-12',cutoffLabel:'01-15',reason:'Head office should not run franchise payroll'})).status,403);

 // Punch & approve emp-005 under Ozamiz Main manager
 await call('hr/punches',cashier,{employeeId:'emp-005',pin:'5678',type:'clock-in',workDate:'2026-12-03',timestamp:'2026-12-03T07:00:00+08:00',photoDataUrl:samplePng});
 await call('hr/punches',cashier,{employeeId:'emp-005',pin:'5678',type:'clock-out',workDate:'2026-12-03',timestamp:'2026-12-03T15:00:00+08:00',photoDataUrl:samplePng});
 const ts5=await (await call('hr/timesheets/build',manager,{employeeId:'emp-005',periodStart:'2026-12-03',periodEnd:'2026-12-03'})).json();
 await call(`hr/timesheets/${ts5.id}/approve`,manager,{approvedRegularMinutes:480,approvedOtMinutes:0,reason:'Ozamiz Main barista hours verified'});

 const frRunRes=await call('hr/payroll-runs',manager,{employerEntityId:'principal',period:'2026-12',cutoffLabel:'01-15',reason:'Local operator batch'});
 assert.equal(frRunRes.status,201);
 const frRun=await frRunRes.json();
 assert.equal((await call(`hr/payroll-runs/${frRun.id}/approve`,admin,{})).status,200);

 // Head office HR sees summary-only (lines masked); finance cannot auto-post franchise batch to group GL
 const hrRuns=await (await call('hr/payroll-runs',hr)).json();
 const frSummary=hrRuns.find(r=>r.id===frRun.id);
 assert.equal(frSummary.summaryOnly,true);
 assert.deepEqual(frSummary.lines,[]);
 assert.equal((await call(`hr/payroll-runs/${frRun.id}/post-finance`,finance,{})).status,409);

 // 3) External mode (switch logistics to external via superadmin): blocks RDV payroll run, accepts external summary report
 assert.equal((await call('hr/policies/logistics',admin,{payrollMode:'external',headOfficeSharing:'summary-only',reason:'Logistics uses external payroll vendor'})).status,200);
 assert.equal((await call('hr/payroll-runs',hr,{employerEntityId:'logistics',period:'2026-12',cutoffLabel:'01-15',reason:'Should block internal run'})).status,409);
 const extRes=await call('hr/external-payroll-reports',hr,{
  employerEntityId:'logistics',period:'2026-12',cutoffLabel:'01-15',
  employeeCount:12,totalWorkedHours:960,totalLaborCostCentavos:10800000,referenceRef:'EXT-LOG-1215',declarationNote:'Uploaded signed external payroll summary'
 });
 assert.equal(extRes.status,201);
 const ext=await extRes.json();
 assert.equal(ext.reportingOnly,true);
 assert.equal(ext.glPosted,false);
});

test('H4 & H5: KPI template versioning preserves history; RDV People enforces strict self-only privacy',async()=>{
 const hr=await sign('hr'),employee=await sign('employee'),cashier=await sign('cashier');

 // Evaluate emp-001 under v1 (2026-11) and publish
 const ev1Res=await call('hr/kpi/evaluations',hr,{
  employeeId:'emp-001',period:'2026-11',evaluationDate:'2026-11-28',
  actuals:{attainment:95,quality:98,waste:30,checklist:100},feedback:'Strong November run'
 });
 assert.equal(ev1Res.status,201);
 const ev1=await ev1Res.json();
 assert.equal(ev1.templateVersion,1);
 assert.equal(ev1.scoreBps,10000);
 assert.equal((await call(`hr/kpi/evaluations/${ev1.id}/publish`,hr,{})).status,200);

 // Publish KPI template v2 for Production lead (effective today)
 const todayIso=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'});
 const tmplV2Res=await call('hr/kpi/templates',hr,{
  roleTitle:'Production lead',effectiveDate:todayIso,reason:'Updated Q4 production targets',
  measures:[{key:'attainment',label:'Attainment (%)',weightBps:6000,targetValue:98,direction:'higher'},{key:'quality',label:'Quality (%)',weightBps:4000,targetValue:100,direction:'higher'}]
 });
 assert.equal(tmplV2Res.status,201);
 const tmplV2=await tmplV2Res.json();
 assert.equal(tmplV2.version,2);
 assert.equal((await call(`hr/kpi/templates/${tmplV2.id}/publish`,hr,{})).status,200);

 // Future evaluation drafts automatically use v2 while historical ev1 remains v1
 const ev2Res=await call('hr/kpi/evaluations',hr,{
  employeeId:'emp-001',period:'2026-12',evaluationDate:todayIso,
  actuals:{attainment:98,quality:90},feedback:'December mid-month checkpoint'
 });
 assert.equal(ev2Res.status,201);
 const ev2=await ev2Res.json();
 assert.equal(ev2.templateVersion,2);

 // Draft ev2 is hidden from RDV People; only ev1 (published) and released payslip appear!
 let mePeople=await (await call('people/me',employee)).json();
 assert.equal(mePeople.profile.id,'emp-001');
 assert.equal(mePeople.kpiEvaluations.length,1);
 assert.equal(mePeople.kpiEvaluations[0].id,ev1.id);
 assert.equal(mePeople.kpiEvaluations[0].templateVersion,1); // Historical v1 preserved!
 assert.equal(mePeople.payslips.length,1);
 assert.equal(mePeople.payslips[0].netPayCentavos,92000);

 // Publish ev2, verify employee sees it and can request human review
 assert.equal((await call(`hr/kpi/evaluations/${ev2.id}/publish`,hr,{})).status,200);
 assert.equal((await call(`people/kpi/${ev2.id}/respond`,employee,{action:'request-review',note:'Power outage affected batch speed'})).status,200);

 // Strict self-only isolation & Customer Intelligence boundary
 assert.equal((await call('hr/employees',employee)).status,403);
 assert.equal((await call('hr/payroll-runs',employee)).status,403);
 assert.equal((await call('modules/customer',employee)).status,403);
 assert.equal((await call('modules/customer',hr)).status,403);
 // Cashier cannot respond to emp-001's KPI evaluation
 assert.equal((await call(`people/kpi/${ev1.id}/respond`,cashier,{action:'acknowledge'})).status,403);
});

test('H6: Firebase emulator parity for camera attendance, timesheets, payroll GL & RDV People',async()=>{
 const emuPort=32006,emuUrl='http://127.0.0.1:'+emuPort;
 const emuProc=spawn(process.execPath,['src/server.mjs'],{
  env:{...process.env,PORT:String(emuPort),RDV_MODE:'firebase-emulator',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'},
  stdio:['ignore','pipe','pipe']
 });
 try{
  await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('emulator timeout')),12000);
   emuProc.stdout.on('data',()=>{clearTimeout(t);resolve();});
   emuProc.on('exit',()=>reject(Error('emulator exited')));
  });
  const eCall=(path,cookie='',data)=>fetch(emuUrl+'/api/'+path,{
   method:data===undefined?'GET':'POST',
   headers:{cookie,...(data===undefined?{}:{origin:emuUrl,'content-type':'application/json'})},
   body:data===undefined?undefined:JSON.stringify(data)
  });
  const eSign=async acc=>{
   const r=await eCall('login','',{account:acc,password:'RDV-demo-only'});
   assert.equal(r.status,200);
   return r.headers.get('set-cookie').split(';')[0];
  };
  const hrCookie=await eSign('hr'),adminCookie=await eSign('admin'),finCookie=await eSign('finance'),empCookie=await eSign('employee');

  const uniqueYear=2100+((Date.now()+Math.floor(Math.random()*700))%790);
  const emuPeriod=`${uniqueYear}-06`;
  const emuDate=`${emuPeriod}-05`;

  // Punch + build + approve timesheet on isolated unique date
  assert.equal((await eCall('hr/punches',empCookie,{employeeId:'emp-001',pin:'1234',type:'clock-in',workDate:emuDate,timestamp:`${emuDate}T08:00:00+08:00`,photoDataUrl:samplePng})).status,201);
  assert.equal((await eCall('hr/punches',empCookie,{employeeId:'emp-001',pin:'1234',type:'clock-out',workDate:emuDate,timestamp:`${emuDate}T16:00:00+08:00`,photoDataUrl:samplePng})).status,201);
  const ts=await (await eCall('hr/timesheets/build',hrCookie,{employeeId:'emp-001',periodStart:emuDate,periodEnd:emuDate})).json();
  assert.equal(ts.renderedMinutes,480);
  assert.equal((await eCall(`hr/timesheets/${ts.id}/approve`,hrCookie,{approvedRegularMinutes:480,approvedOtMinutes:0,reason:'Emulator hours verified'})).status,200);

  // Payroll run -> maker-checker approve -> release -> finance GL accrual
  const run=await (await eCall('hr/payroll-runs',hrCookie,{employerEntityId:'commissary',period:emuPeriod,cutoffLabel:'01-15',reason:'Emulator payroll batch'})).json();
  assert.equal((await eCall(`hr/payroll-runs/${run.id}/approve`,adminCookie,{})).status,200);
  assert.equal((await eCall(`hr/payroll-runs/${run.id}/release`,hrCookie,{})).status,200);
  assert.equal((await eCall(`hr/payroll-runs/${run.id}/post-finance`,finCookie,{})).status,200);

  const peopleMe=await (await eCall('people/me',empCookie)).json();
  assert.ok(peopleMe.payslips.some(p=>p.runId===run.id));
 }finally{
  emuProc.kill();
  await new Promise(r=>emuProc.once('exit',r));
 }
});
