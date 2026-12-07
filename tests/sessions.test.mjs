import {test} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,rm,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
test('sessions survive restart; logout and sign-out-everywhere revoke them; raw tokens are not stored',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rdv-sess-')),port=31991,url='http://127.0.0.1:'+port;
 const start=()=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});let t=setTimeout(()=>reject(Error('server timeout')),5000);p.stdout.on('data',()=>{clearTimeout(t);resolve(p)});p.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))});});
 const stop=p=>new Promise(r=>{p.once('exit',r);p.kill();});
 const call=(path,cookie='',data)=>fetch(url+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,...(data===undefined?{}:{origin:url,'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
 const sign=async account=>{let r=await call('login','',{account,password:'RDV-demo-only'});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0]};
 let p=await start();
 try{
  const first=await sign('admin'),second=await sign('admin');
  assert.equal((await call('me',first)).status,200);
  await stop(p);p=await start();
  assert.equal((await call('me',first)).status,200,'session survives restart');
  const raw=first.split('=')[1];
  const stored=await readFile(join(dir,'state.json'),'utf8');
  assert.ok(!stored.includes(raw),'raw session token must not be stored');
  assert.equal((await call('logout',first,{})).status,200);
  assert.equal((await call('me',first)).status,401);
  assert.equal((await call('me',second)).status,200);
  assert.equal((await call('sessions/revoke-all',second,{})).status,200);
  assert.equal((await call('me',second)).status,401);
  const other=await sign('admin');
  assert.equal((await call('me',other)).status,200);
  const actions=(await (await call('audit',other)).json()).map(a=>a.action);
  assert.ok(actions.includes('sessions.revoked'));
 }finally{await stop(p);await rm(dir,{recursive:true,force:true});}
});
