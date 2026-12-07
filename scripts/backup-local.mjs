import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';

function arg(name){
 const idx=process.argv.indexOf(name);
 return idx>=0&&idx+1<process.argv.length?process.argv[idx+1]:null;
}

const dataDir=resolve(arg('--data-dir')||process.env.RDV_DATA_DIR||'.local');
const outDir=resolve(arg('--out-dir')||join(dataDir,'backups'));
const stateFile=join(dataDir,'state.json');

const raw=await readFile(stateFile,'utf8');
const parsed=JSON.parse(raw);
if(!Array.isArray(parsed.accounts)||!Array.isArray(parsed.entities)){
 throw Error('Invalid RDV state.json structure');
}

const sha256=createHash('sha256').update(raw,'utf8').digest('hex');
const stamp=new Date().toISOString().replace(/[:.]/g,'-');
await mkdir(outDir,{recursive:true});

const backupFile=join(outDir,`state-${stamp}.json`);
const checksumFile=backupFile+'.sha256';
await writeFile(backupFile,raw,'utf8');
await writeFile(checksumFile,`${sha256}  state-${stamp}.json\n`,'utf8');

console.log(JSON.stringify({
 ok:true,
 backupFile,
 checksumFile,
 sha256,
 bytes:Buffer.byteLength(raw,'utf8'),
 counts:{
  accounts:parsed.accounts.length,
  entities:parsed.entities.length,
  sales:(parsed.sales||[]).length,
  glJournals:(parsed.glJournals||[]).length,
  shifts:(parsed.shifts||[]).length
 }
}));
