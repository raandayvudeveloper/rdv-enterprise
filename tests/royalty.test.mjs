import {test} from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {branches,sampleSales,royaltyFor,royaltyStatement,monthEnd,assertMonth} from '../src/domain.mjs';
const danao=branches.find(b=>b.id==='danao');
test('royalty arithmetic uses whole centavos with half-up rounding',()=>{
 assert.equal(royaltyFor(100000000,300),3000000);
 assert.equal(royaltyFor(100000000,400),4000000);
 assert.equal(royaltyFor(1,5000),1);
 assert.equal(royaltyFor(1,4999),0);
});
test('Danao sample P1,000,000 at 3%+4% gives P70,000 total',()=>{
 const [row]=royaltyStatement('2026-11',[danao],[],sampleSales).filter(r=>r.branchId==='danao');
 assert.equal(row.grossCentavos,100000000);
 assert.equal(row.totalCentavos,7000000);
});
test('approved later rate changes only later months; earlier statements are unchanged',()=>{
 const versions=[{branchId:'danao',effectiveDate:'2026-12-01',createdAt:'2026-11-20T00:00:00.000Z',principalBps:200,holdingsBps:100}];
 const sales=[{branchId:'danao',month:'2026-11',grossCentavos:100000000},{branchId:'danao',month:'2026-12',grossCentavos:100000000}];
 const nov=royaltyStatement('2026-11',[danao],versions,sales)[0];
 const dec=royaltyStatement('2026-12',[danao],versions,sales)[0];
 assert.equal(nov.totalCentavos,7000000);
 assert.equal(dec.principalCentavos,2000000);
 assert.equal(dec.holdingsCentavos,1000000);
 assert.equal(dec.totalCentavos,3000000);
});
test('month validation and month-end dates',()=>{
 assert.equal(monthEnd('2026-11'),'2026-11-30');
 assert.equal(monthEnd('2028-02'),'2028-02-29');
 assert.throws(()=>assertMonth('2026-13'));
 assert.throws(()=>assertMonth('26-11'));
});
test('royalty statement route is superadmin only and validates month',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rdv-roy-')),port=31992,url='http://127.0.0.1:'+port;
 const p=spawn(process.execPath,['src/server.mjs'],{env:{...process.env,PORT:String(port),RDV_MODE:'demo',RDV_DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
 try{
  await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('server timeout')),5000);p.stdout.on('data',()=>{clearTimeout(t);resolve()});p.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))})});
  const call=(path,cookie='')=>fetch(url+'/api/'+path,{headers:{cookie}});
  const sign=async account=>{let r=await fetch(url+'/api/login',{method:'POST',headers:{origin:url,'content-type':'application/json'},body:JSON.stringify({account,password:'RDV-demo-only'})});return r.headers.get('set-cookie').split(';')[0]};
  const admin=await sign('admin'),gm=await sign('gm');
  assert.equal((await call('royalty-statements?month=2026-11',gm)).status,403);
  assert.equal((await call('royalty-statements?month=2026-13',admin)).status,400);
  const body=await (await call('royalty-statements?month=2026-11',admin)).json();
  assert.equal(body.rows.length,10);
  assert.equal(body.rows.find(r=>r.branchId==='danao').totalCentavos,7000000);
 }finally{p.kill();await new Promise(r=>p.once('exit',r));await rm(dir,{recursive:true,force:true});}
});
