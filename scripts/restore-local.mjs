import {createHash} from 'node:crypto';
import {mkdir,readFile,rename,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';

function arg(name){
 const idx=process.argv.indexOf(name);
 return idx>=0&&idx+1<process.argv.length?process.argv[idx+1]:null;
}

const backupArg=arg('--backup');
if(!backupArg){
 console.error('Usage: node scripts/restore-local.mjs --backup <path/to/state-*.json> [--data-dir <dir>]');
 process.exit(1);
}

const backupFile=resolve(backupArg);
const checksumFile=backupFile+'.sha256';
const dataDir=resolve(arg('--data-dir')||process.env.RDV_DATA_DIR||'.local');
const targetFile=join(dataDir,'state.json');

const [rawBackup,rawChecksum]=await Promise.all([
 readFile(backupFile,'utf8'),
 readFile(checksumFile,'utf8')
]);

const expectedHex=rawChecksum.trim().split(/\s+/)[0];
const actualHex=createHash('sha256').update(rawBackup,'utf8').digest('hex');
if(!expectedHex||expectedHex!==actualHex){
 console.error('Checksum verification failed; aborting restore');
 process.exit(1);
}

const parsed=JSON.parse(rawBackup);
if(!Array.isArray(parsed.accounts)||!Array.isArray(parsed.entities)){
 console.error('Invalid backup schema; aborting restore');
 process.exit(1);
}

await mkdir(dataDir,{recursive:true});
const tmpFile=targetFile+'.restore.tmp';
await writeFile(tmpFile,rawBackup,'utf8');
await rename(tmpFile,targetFile);

console.log(JSON.stringify({
 ok:true,
 restoredTo:targetFile,
 sha256:actualHex,
 counts:{
  accounts:parsed.accounts.length,
  entities:parsed.entities.length,
  sales:(parsed.sales||[]).length,
  glJournals:(parsed.glJournals||[]).length,
  shifts:(parsed.shifts||[]).length
 }
}));
