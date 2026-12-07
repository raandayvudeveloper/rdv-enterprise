import {readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {buildOpenApiSpec} from '../src/openapi.mjs';

const execFileAsync=promisify(execFile);
const root=process.cwd();

async function main(){
 const results=[];

 // 1. Strict CSP inline HTML style= check (exclude canvas ctx.fillStyle)
 const [appJs,indexHtml]=await Promise.all([
  readFile(join(root,'public','app.js'),'utf8'),
  readFile(join(root,'public','index.html'),'utf8')
 ]);
 const inlineStyleMatches=[appJs,indexHtml].flatMap((src,i)=>{
  const fname=i===0?'public/app.js':'public/index.html';
  return src.split('\n').map((line,idx)=>({fname,lineNo:idx+1,line})).filter(x=>/\bstyle\s*=/.test(x.line)&&!/fillStyle|strokeStyle/.test(x.line));
 });
 if(inlineStyleMatches.length)throw Error(`Inline HTML style= found: ${inlineStyleMatches.map(x=>`${x.fname}:${x.lineNo}`).join(', ')}`);
 results.push({check:'CSP zero inline HTML style=',status:'PASS',detail:'0 violations across public/app.js & public/index.html'});

 // 2. HTML pattern="..." RegExp /v compilation check
 const patterns=[];
 const patRe=/pattern="([^"]+)"/g;
 for(const src of [appJs,indexHtml]){
  let match;
  while((match=patRe.exec(src))!==null){
   const unescaped=match[1].replace(/\\\\/g,'\\');
   patterns.push(unescaped);
  }
 }
 for(const p of patterns){
  new RegExp(p,'v');
 }
 results.push({check:'HTML pattern RegExp /v validity',status:'PASS',detail:`${patterns.length} pattern(s) compiled cleanly under /v`});

 // 3. OpenAPI 3.1 contract parity check
 const fileSpec=JSON.parse(await readFile(join(root,'docs','openapi.json'),'utf8'));
 const codeSpec=buildOpenApiSpec();
 if(JSON.stringify(fileSpec)!==JSON.stringify(codeSpec))throw Error('docs/openapi.json is out of sync with src/openapi.mjs');
 results.push({check:'OpenAPI 3.1 contract sync',status:'PASS',detail:`${Object.keys(codeSpec.paths).length} paths verified against docs/openapi.json`});

 // 4. Firestore rules & indexes sanity check
 const [rulesTxt,indexesJson]=await Promise.all([
  readFile(join(root,'firestore.rules'),'utf8'),
  readFile(join(root,'firestore.indexes.json'),'utf8')
 ]);
 if(!rulesTxt.includes('allow read, write: if false'))throw Error('firestore.rules missing deny-all default rule');
 const parsedIndexes=JSON.parse(indexesJson);
 if(!Array.isArray(parsedIndexes.indexes)||parsedIndexes.indexes.length<5)throw Error('firestore.indexes.json missing composite indexes');
 results.push({check:'Firestore deny-all rules & indexes',status:'PASS',detail:`${parsedIndexes.indexes.length} composite indexes & deny-all client rules verified`});

 // 5. Offline migration CSV dry-run validator
 const {stdout}=await execFileAsync(process.execPath,['scripts/dry-run-import.mjs'],{cwd:root});
 const parsedDry=JSON.parse(stdout);
 if(!parsedDry.ok)throw Error('Migration dry-run validation failed');
 results.push({check:'Migration dry-run CSV fixtures',status:'PASS',detail:`${parsedDry.summary?.itemsCount??0} items & balanced opening TB validated`});

 // 6. PWA assets & offline staging blueprint sanity check
 const [manifestRaw,swRaw,iconRaw,dockerfileRaw,dockerignoreRaw,stagingTplRaw]=await Promise.all([
  readFile(join(root,'public','manifest.webmanifest'),'utf8'),
  readFile(join(root,'public','sw.js'),'utf8'),
  readFile(join(root,'public','icon.svg'),'utf8'),
  readFile(join(root,'Dockerfile'),'utf8'),
  readFile(join(root,'.dockerignore'),'utf8'),
  readFile(join(root,'firebase.staging.json.template'),'utf8')
 ]);
 const manifest=JSON.parse(manifestRaw);
 if(!manifest.name||!manifest.start_url||!Array.isArray(manifest.icons)||!manifest.icons.length)throw Error('public/manifest.webmanifest missing required PWA fields');
 if(!swRaw.includes("'/api/'")||!swRaw.includes('caches.open'))throw Error('public/sw.js must skip /api/ and cache static shell only');
 if(!iconRaw.includes('<svg'))throw Error('public/icon.svg must be valid SVG');
 if(!dockerfileRaw.includes('USER rdv')||!dockerignoreRaw.includes('.local'))throw Error('Dockerfile/.dockerignore hardening incomplete');
 await execFileAsync(process.execPath,['--check',join(root,'public','app.js')],{cwd:root});
 await execFileAsync(process.execPath,['--check',join(root,'public','sw.js')],{cwd:root});
 const stagingTpl=JSON.parse(stagingTplRaw);
 if(!stagingTpl.hosting?.rewrites?.some(r=>r.source==='/api/**'&&r.run?.serviceId))throw Error('firebase.staging.json.template missing /api/** Cloud Run rewrite');
 results.push({check:'PWA assets & staging blueprint',status:'PASS',detail:'Manifest, /api/-safe SW, JS syntax, SVG icon, Dockerfile & Cloud Run template verified'});

 // 7. Option B Android POS, 58mm ESC/POS, CI/APK & durable offline store checks
 await Promise.all([
  execFileAsync(process.execPath,['--check',join(root,'public','api-config.js')],{cwd:root}),
  execFileAsync(process.execPath,['--check',join(root,'public','escpos.js')],{cwd:root}),
  execFileAsync(process.execPath,['--check',join(root,'public','bt-printer.js')],{cwd:root}),
  execFileAsync(process.execPath,['--check',join(root,'public','offline-db.js')],{cwd:root}),
  execFileAsync(process.execPath,['--check',join(root,'mobile-pos-android','scripts','configure-android.mjs')],{cwd:root})
 ]);
 const [capCfgRaw,btJava,ciYml,uatBook]=await Promise.all([
  readFile(join(root,'mobile-pos-android','capacitor.config.json'),'utf8'),
  readFile(join(root,'mobile-pos-android','android-plugin','RdvBluetoothPrinterPlugin.java'),'utf8'),
  readFile(join(root,'.github','workflows','ci-and-apk.yml'),'utf8'),
  readFile(join(root,'docs','UAT_TEST_SCRIPTS.md'),'utf8')
 ]);
 const capCfg=JSON.parse(capCfgRaw);
 if(!capCfg.appId||capCfg.webDir!=='www')throw Error('mobile-pos-android/capacitor.config.json invalid');
 if(!btJava.includes('00001101-0000-1000-8000-00805F9B34FB'))throw Error('RdvBluetoothPrinterPlugin.java missing Bluetooth SPP UUID');
 if(!ciYml.includes('build-android-pos-apk')||!uatBook.includes('Script 8'))throw Error('CI APK workflow or UAT booklet missing');
 results.push({check:'Option B Android POS & 58mm ESC/POS',status:'PASS',detail:'API config, ESC/POS, IndexedDB, Capacitor configurator, CI APK workflow & UAT booklet verified'});

 console.log(JSON.stringify({ok:true,checks:results},null,2));
}

main().catch(err=>{
 console.error(JSON.stringify({ok:false,error:err.message},null,2));
 process.exit(1);
});
