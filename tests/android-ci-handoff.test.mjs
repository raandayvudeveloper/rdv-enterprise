import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {normalizeApiBase,getApiBase,setApiBase,apiUrl} from '../public/api-config.js';

let server,dir,url;
const port=32034;

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-ac-'));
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

test('AC1: normalizeApiBase rejects unsafe protocols/public HTTP, accepts HTTPS & LAN HTTP, and /api-config.js serves 200',async()=>{
 assert.equal(normalizeApiBase(''),'');
 assert.equal(normalizeApiBase(' https://staging.raandayvu.example/ '), 'https://staging.raandayvu.example');
 assert.equal(normalizeApiBase('http://192.168.1.44:3000/'), 'http://192.168.1.44:3000');
 assert.equal(normalizeApiBase('192.168.1.44:3000'), 'http://192.168.1.44:3000');
 assert.equal(normalizeApiBase('http://localhost:3000'), 'http://localhost:3000');
 assert.equal(normalizeApiBase('localhost:3000'), 'http://localhost:3000');
 assert.throws(()=>normalizeApiBase('javascript:alert(1)'));
 assert.throws(()=>normalizeApiBase('ftp://files.example.com'));
 assert.throws(()=>normalizeApiBase('http://public-unencrypted.example.com'));

 const prevLs=globalThis.localStorage;
 const store=new Map();
 globalThis.localStorage={
  getItem:k=>store.has(k)?store.get(k):null,
  setItem:(k,v)=>store.set(k,String(v)),
  removeItem:k=>store.delete(k)
 };
 try{
  assert.equal(getApiBase(),'');
  assert.equal(apiUrl('sales'),'/api/sales');
  setApiBase('https://staging.example.com/');
  assert.equal(getApiBase(),'https://staging.example.com');
  assert.equal(apiUrl('/config'),'https://staging.example.com/api/config');
  setApiBase('');
  assert.equal(getApiBase(),'');
 }finally{
  globalThis.localStorage=prevLs;
 }

 const res=await fetch(url+'/api-config.js');
 assert.equal(res.status,200);
 assert.ok((res.headers.get('content-type')||'').includes('text/javascript'));
 assert.ok((res.headers.get('content-security-policy')||'').includes("style-src 'self'"));
});

test('AC2: Opt-in RDV_ALLOWED_ORIGINS supports Capacitor https://localhost preflight & login while blocking evil origins',async()=>{
 const cPort=32035,cUrl='http://127.0.0.1:'+cPort;
 const cDir=await mkdtemp(join(tmpdir(),'rdv-cors-'));
 const cSrv=spawn(process.execPath,['src/server.mjs'],{
  env:{...process.env,PORT:String(cPort),RDV_MODE:'demo',RDV_DATA_DIR:cDir,RDV_ALLOWED_ORIGINS:'https://localhost'},
  stdio:['ignore','pipe','pipe']
 });
 try{
  await new Promise((resolve,reject)=>{
   const t=setTimeout(()=>reject(Error('cors server timeout')),5000);
   cSrv.stdout.on('data',()=>{clearTimeout(t);resolve();});
   cSrv.on('exit',()=>reject(Error('cors server exited')));
  });

  const opt=await fetch(cUrl+'/api/login',{method:'OPTIONS',headers:{origin:'https://localhost'}});
  assert.equal(opt.status,204);
  assert.equal(opt.headers.get('access-control-allow-origin'),'https://localhost');
  assert.equal(opt.headers.get('access-control-allow-credentials'),'true');

  const okLogin=await fetch(cUrl+'/api/login',{
   method:'POST',
   headers:{origin:'https://localhost','content-type':'application/json'},
   body:JSON.stringify({account:'cashier',password:'RDV-demo-only'})
  });
  assert.equal(okLogin.status,200);
  assert.equal(okLogin.headers.get('access-control-allow-origin'),'https://localhost');

  const evil=await fetch(cUrl+'/api/login',{
   method:'POST',
   headers:{origin:'https://evil.example','content-type':'application/json'},
   body:JSON.stringify({account:'cashier',password:'RDV-demo-only'})
  });
  assert.equal(evil.status,403);
 }finally{
  cSrv.kill();
  await new Promise(r=>cSrv.once('exit',r));
  await rm(cDir,{recursive:true,force:true});
 }
});

test('AC3: configure-android.mjs idempotently wires Bluetooth SPP plugin, MainActivity & Manifest permissions + CI/UAT docs exist',async()=>{
 const tmpAndroid=await mkdtemp(join(tmpdir(),'rdv-and-'));
 try{
  const pkgDir=join(tmpAndroid,'app','src','main','java','com','raandayvu','pos');
  const manDir=join(tmpAndroid,'app','src','main');
  await mkdir(pkgDir,{recursive:true});
  await writeFile(join(pkgDir,'MainActivity.java'),'package com.raandayvu.pos;\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {}\n');
  await writeFile(join(manDir,'AndroidManifest.xml'),'<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n  <application android:label="RDV Cafe POS">\n  </application>\n</manifest>\n');

  const runCfg=()=>new Promise((resolve,reject)=>{
   const p=spawn(process.execPath,['mobile-pos-android/scripts/configure-android.mjs','--android-dir',tmpAndroid],{stdio:['ignore','pipe','pipe']});
   let out='',err='';
   p.stdout.on('data',d=>{out+=d;});
   p.stderr.on('data',d=>{err+=d;});
   p.on('exit',c=>c===0?resolve(JSON.parse(out)):reject(Error(err||out)));
  });

  const first=await runCfg();
  assert.equal(first.ok,true);
  assert.equal(first.pluginCopied,true);
  assert.equal(first.mainActivityPatched,true);
  assert.equal(first.permissionsAdded,5);

  const second=await runCfg();
  assert.equal(second.mainActivityPatched,false);
  assert.equal(second.permissionsAdded,0);

  const mainJava=await readFile(join(pkgDir,'MainActivity.java'),'utf8');
  assert.ok(mainJava.includes('registerPlugin(com.raandayvu.pos.printer.RdvBluetoothPrinterPlugin.class);'));
  const pluginJava=await readFile(join(pkgDir,'printer','RdvBluetoothPrinterPlugin.java'),'utf8');
  assert.ok(pluginJava.includes('00001101-0000-1000-8000-00805F9B34FB'));
  const manifest=await readFile(join(manDir,'AndroidManifest.xml'),'utf8');
  assert.ok(manifest.includes('android.permission.BLUETOOTH_CONNECT'));

  const [ciYml,uatDoc]=await Promise.all([
   readFile(join(process.cwd(),'.github','workflows','ci-and-apk.yml'),'utf8'),
   readFile(join(process.cwd(),'docs','UAT_TEST_SCRIPTS.md'),'utf8')
  ]);
  assert.ok(ciYml.includes('rdv-cafe-pos-debug-apk'));
  assert.ok(uatDoc.includes('Script 1:')&&uatDoc.includes('Script 8:'));
 }finally{
  await rm(tmpAndroid,{recursive:true,force:true});
 }
});
