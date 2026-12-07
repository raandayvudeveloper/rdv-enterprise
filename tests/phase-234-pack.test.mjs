import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {branches} from '../src/domain.mjs';
import {seedSixMonths} from '../scripts/seed-6m-demo.mjs';
import {importMigrationCsv} from '../scripts/import-csv.mjs';
import {openStore} from '../src/store.mjs';
import {encode58mmReceipt} from '../public/escpos.js';

test('P234-1: seedSixMonths generates 6 months of sales, expenses, commissary, logistics & 130 employees (10-15 per branch) with balanced GL & stock',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rdv-6m-'));
 try{
  const first=await seedSixMonths({mode:'demo',dataDir:dir});
  assert.equal(first.ok,true);
  assert.ok(first.counts.employees>=120,`Expected >=120 employees, got ${first.counts.employees}`);
  for(const b of branches){
   const cnt=first.counts.branchHeadcounts[b.id];
   assert.ok(cnt>=10&&cnt<=15,`Branch ${b.id} expected 10-15 staff, got ${cnt}`);
  }
  assert.equal(first.counts.salesSummaries,60);
  assert.equal(first.counts.payrollRuns,30);
  assert.ok(first.counts.supplyOrders>=60);
  assert.ok(first.counts.dispatches>=60);
  assert.ok(first.counts.billingDocuments>=60);
  assert.ok(first.counts.financeExpenses>=60);
  assert.ok(first.counts.financeIncome>=30);
  assert.equal(first.readiness.glBalanced.passed,true);
  assert.equal(first.readiness.stockLedgerBalanced.passed,true);

  // Idempotent re-run
  const second=await seedSixMonths({mode:'demo',dataDir:dir});
  assert.equal(second.ok,true);
  assert.equal(second.counts.employees,first.counts.employees);
  assert.equal(second.counts.glJournals,first.counts.glJournals);

  const prevDir=process.env.RDV_DATA_DIR;
  process.env.RDV_DATA_DIR=dir;
  const st=await openStore('demo');
  if(prevDir===undefined)delete process.env.RDV_DATA_DIR;else process.env.RDV_DATA_DIR=prevDir;
  const tsList=await st.list('timesheets');
  assert.equal(tsList.length,780);
  assert.ok(tsList.every(t=>typeof t.updatedAt==='string'&&t.updatedAt.length>=20),'Every seeded timesheet must include updatedAt');
 }finally{
  await rm(dir,{recursive:true,force:true});
 }
});

test('P234-2: importMigrationCsv validates dry-run, creates backup & idempotently loads items, stock, balanced TB, and PIN-hashed employees',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rdv-imp-'));
 try{
  const dry=await importMigrationCsv({
   mode:'demo',dataDir:dir,
   itemsPath:'samples/migration/loyverse-items.csv',
   stockPath:'samples/migration/erpnext-stock.csv',
   tbPath:'samples/migration/erpnext-opening-tb.csv',
   employeesPath:'samples/migration/erpnext-employees.csv',
   apply:false
  });
  assert.equal(dry.ok,true);
  assert.equal(dry.dryRun,true);
  assert.equal(dry.applied,false);
  assert.equal(dry.summary.itemsCount,5);
  assert.equal(dry.summary.employeesCount,6);
  assert.equal(dry.summary.balanced,true);

  // Initialize state first so pre-import backup is exercised
  const prevDir=process.env.RDV_DATA_DIR;
  process.env.RDV_DATA_DIR=dir;
  await openStore('demo');
  if(prevDir===undefined)delete process.env.RDV_DATA_DIR;else process.env.RDV_DATA_DIR=prevDir;

  const applied=await importMigrationCsv({
   mode:'demo',dataDir:dir,
   itemsPath:'samples/migration/loyverse-items.csv',
   stockPath:'samples/migration/erpnext-stock.csv',
   tbPath:'samples/migration/erpnext-opening-tb.csv',
   employeesPath:'samples/migration/erpnext-employees.csv',
   apply:true
  });
  assert.equal(applied.ok,true);
  assert.equal(applied.applied,true);
  assert.equal(applied.liveConnection,false);
  assert.ok(applied.backupFile&&applied.backupFile.includes('pre-import-'));
  assert.equal(applied.readiness.glBalanced.passed,true);
  assert.equal(applied.readiness.stockLedgerBalanced.passed,true);

  const backups=await readdir(join(dir,'backups'));
  assert.ok(backups.length>=1);

  const storePrev=process.env.RDV_DATA_DIR;
  process.env.RDV_DATA_DIR=dir;
  const store=await openStore('demo');
  const impEmp=await store.get('employees','emp-imp-01');
  if(storePrev===undefined)delete process.env.RDV_DATA_DIR;else process.env.RDV_DATA_DIR=storePrev;
  assert.equal(impEmp.code,'EMP-301');
  assert.equal(impEmp.pin,undefined);
  assert.ok(typeof impEmp.pinHash==='string'&&impEmp.pinHash.length===64);

  // Idempotent second apply
  const again=await importMigrationCsv({
   mode:'demo',dataDir:dir,
   itemsPath:'samples/migration/loyverse-items.csv',
   stockPath:'samples/migration/erpnext-stock.csv',
   tbPath:'samples/migration/erpnext-opening-tb.csv',
   employeesPath:'samples/migration/erpnext-employees.csv',
   apply:true
  });
  assert.equal(again.ok,true);
  assert.equal(again.readiness.glBalanced.passed,true);
  assert.equal(again.readiness.stockLedgerBalanced.passed,true);
 }finally{
  await rm(dir,{recursive:true,force:true});
 }
});

test('P234-3: Android version patching, BT autoReconnect, ESC/POS tagline & POS quick-cash controls work without inline style=',async()=>{
 const tmpAndroid=await mkdtemp(join(tmpdir(),'rdv-and-ver-'));
 try{
  const pkgDir=join(tmpAndroid,'app','src','main','java','com','raandayvu','pos');
  const manDir=join(tmpAndroid,'app','src','main');
  const appGradleDir=join(tmpAndroid,'app');
  await mkdir(pkgDir,{recursive:true});
  await writeFile(join(pkgDir,'MainActivity.java'),'package com.raandayvu.pos;\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {}\n');
  await writeFile(join(manDir,'AndroidManifest.xml'),'<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n  <application android:label="RDV Cafe POS">\n  </application>\n</manifest>\n');
  await writeFile(join(appGradleDir,'build.gradle'),'android {\n  defaultConfig {\n    versionCode 1\n    versionName "1.0"\n  }\n}\n');

  const out=await new Promise((resolve,reject)=>{
   const p=spawn(process.execPath,['mobile-pos-android/scripts/configure-android.mjs','--android-dir',tmpAndroid,'--version-code','42','--version-name','1.0.42'],{stdio:['ignore','pipe','pipe']});
   let so='',se='';
   p.stdout.on('data',d=>{so+=d;});
   p.stderr.on('data',d=>{se+=d;});
   p.on('exit',c=>c===0?resolve(JSON.parse(so)):reject(Error(se||so)));
  });
  assert.equal(out.versionPatched,true);
  const gradleTxt=await readFile(join(appGradleDir,'build.gradle'),'utf8');
  assert.ok(gradleTxt.includes('versionCode 42'));
  assert.ok(gradleTxt.includes('versionName "1.0.42"'));

  const encoded=encode58mmReceipt({
   saleId:'TEST-TAGLINE',branchId:'ozamiz-main',lines:[{itemId:'hot-americano',itemName:'Hot Americano',qty:1,lineTotalCentavos:12000}],
   subtotalCentavos:12000,discountCentavos:0,totalCentavos:12000,payment:{method:'cash',tenderedCentavos:12000,changeCentavos:0}
  },{branchName:'Ozamiz Main',tagline:'Flagship Roastery'});
  assert.ok(encoded.text.includes('Flagship Roastery'));

  const [btJs,appJs]=await Promise.all([
   readFile('public/bt-printer.js','utf8'),
   readFile('public/app.js','utf8')
  ]);
  assert.ok(btJs.includes('async autoReconnect()'));
  assert.ok(appJs.includes('data-quick="10000"')&&appJs.includes('data-quick="clear"'));
  assert.equal(/\sstyle\s*=/i.test(appJs),false);
 }finally{
  await rm(tmpAndroid,{recursive:true,force:true});
 }
});
