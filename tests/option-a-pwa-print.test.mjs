import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

let server,dir,url;
const port=32031;

before(async()=>{
 dir=await mkdtemp(join(tmpdir(),'rdv-opt-a-'));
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

test('OA1: PWA static routes return 200 with strict CSP, proper MIME types & /api/-safe service worker',async()=>{
 const checks=[
  ['/', 'text/html'],
  ['/manifest.webmanifest', 'application/manifest+json'],
  ['/sw.js', 'text/javascript'],
  ['/icon.svg', 'image/svg+xml'],
  ['/style.css', 'text/css']
 ];
 for(const [p,mime] of checks){
  const res=await fetch(url+p);
  assert.equal(res.status,200,`GET ${p}`);
  assert.ok((res.headers.get('content-type')||'').includes(mime),`${p} content-type`);
  assert.equal(res.headers.get('x-content-type-options'),'nosniff');
  assert.ok((res.headers.get('content-security-policy')||'').includes("style-src 'self'"));
 }
 const html=await (await fetch(url+'/')).text();
 assert.ok(html.includes('href="/manifest.webmanifest"'));
 assert.ok(html.includes('href="/icon.svg"'));

 const manifest=await (await fetch(url+'/manifest.webmanifest')).json();
 assert.equal(manifest.name,'RDV Enterprise');
 assert.equal(manifest.display,'standalone');

 const sw=await (await fetch(url+'/sw.js')).text();
 assert.ok(sw.includes("url.pathname.startsWith('/api/')"));
 assert.ok(sw.includes("req.method !== 'GET'"));
});

test('OA2: Print CSS (@media print, thermal 58/80mm, doc) & preview hooks keep zero inline HTML style=',async()=>{
 const [css,appJs,indexHtml]=await Promise.all([
  readFile(join(process.cwd(),'public','style.css'),'utf8'),
  readFile(join(process.cwd(),'public','app.js'),'utf8'),
  readFile(join(process.cwd(),'public','index.html'),'utf8')
 ]);
 assert.ok(css.includes('@media print'));
 assert.ok(css.includes('.print-thermal'));
 assert.ok(css.includes('.w-58')&&css.includes('.w-80'));
 assert.ok(css.includes('.print-doc'));

 for(const hook of ['openPrintPreview','print-receipt','data-print-sale','print-zread','data-print-slip','print-royalty','print-inv-report','sidebar-toggle','data-menu-toggle','data-sub-module',"navigator.serviceWorker.register('/sw.js')"]){
  assert.ok(appJs.includes(hook),`Missing hook ${hook} in public/app.js`);
 }
 assert.ok(css.includes('.shell.collapsed')&&css.includes('.subnav'),'Missing collapsible sidebar or dropdown subnav CSS');
 assert.equal(/\sstyle\s*=/i.test(appJs),false,'Inline HTML style= must be absent from public/app.js');
 assert.equal(/\sstyle\s*=/i.test(indexHtml),false,'Inline HTML style= must be absent from public/index.html');
});

test('OA3: Offline Cloud Run Dockerfile, Firebase staging template & runbook pass verify-readiness.mjs',async()=>{
 const [dockerfile,tplRaw,runbook]=await Promise.all([
  readFile(join(process.cwd(),'Dockerfile'),'utf8'),
  readFile(join(process.cwd(),'firebase.staging.json.template'),'utf8'),
  readFile(join(process.cwd(),'docs','STAGING_DEPLOY_RUNBOOK.md'),'utf8')
 ]);
 assert.ok(dockerfile.includes('USER rdv'));
 assert.ok(dockerfile.includes('NODE_ENV=production'));
 assert.ok(!dockerfile.includes('RDV-demo-only'));
 const tpl=JSON.parse(tplRaw);
 assert.equal(tpl.firestore.rules,'firestore.rules');
 assert.equal(tpl.hosting.public,'public');
 assert.ok(runbook.includes('Readiness & Signoffs'));

 const out=await new Promise((resolve,reject)=>{
  const proc=spawn(process.execPath,['scripts/verify-readiness.mjs'],{stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';
  proc.stdout.on('data',d=>{stdout+=d;});
  proc.stderr.on('data',d=>{stderr+=d;});
  proc.on('exit',code=>code===0?resolve(stdout):reject(Error(`verify-readiness failed ${code}: ${stderr||stdout}`)));
 });
 const summary=JSON.parse(out);
 assert.equal(summary.ok,true);
 assert.equal(summary.checks.length,7);
 assert.ok(summary.checks.every(c=>c.status==='PASS'));
});
