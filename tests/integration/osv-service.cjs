// Qualify the compiled egress boundary without sending the fixture's private fields.
const assert=require('node:assert/strict');
const fs=require('node:fs'), {join}=require('node:path'), {tmpdir}=require('node:os');
const data=fs.mkdtempSync(join(tmpdir(),'docketeer-recovery-'));
process.env.DOCKETEER_DATA_DIR=data;
process.once('exit',()=>fs.rmSync(data,{recursive:true,force:true}));
const {coordinate,queryInventory}=require('../../backend/dist/controllers/osv/service');
const {ownContainer}=require('../../backend/dist/controllers/osv/job');
const {recordJob,reclaim,jobLabel}=require('../../backend/dist/controllers/osv/jobRecovery');
const valid={name:'idna',version:'3.6',ecosystem:'PyPI'};
const signal=AbortSignal.timeout(30000);
const modified='2026-01-01T00:00:00Z';
const advisory={id:'TEST-1',modified,affected:[{package:{name:'idna',ecosystem:'PyPI'}}],aliases:['CVE-2024-12345']};
const response=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers});
(async()=>{
  const parent='c'.repeat(64), job='b'.repeat(64), image='sha256:'+'a'.repeat(64);
  const mount=(id,name)=>'10 1 9:1 /docker/containers/'+id+'/'+name+' /etc/'+name+' rw - ext4 /dev/root rw';
  assert.equal(ownContainer([mount(parent,'hosts'),mount(parent,'hostname')].join('\n')),parent);
  assert.throws(()=>ownContainer(mount(parent,'hosts')));
  assert.throws(()=>ownContainer([mount(parent,'hosts'),mount(job,'hostname')].join('\n')));
  const receipt={ticket:'69cbc64f-525e-48d1-a20f-fad36c38dfd8',parent,id:job,image,created:1};
  const inspect={Id:job,Name:'/docketeer-scan-'+receipt.ticket,Image:image,
    Config:{Labels:{[jobLabel]:receipt.ticket,'io.docketeer.scan-parent':parent}},
    HostConfig:{AutoRemove:true,ReadonlyRootfs:true,NetworkMode:'none'},Mounts:[{Type:'volume',Destination:'/input'}]};
  for(const change of [{Id:parent},{Name:'/other'},{Image:'sha256:'+job},{Config:{Labels:{}}},
    {HostConfig:{...inspect.HostConfig,AutoRemove:false}},{Mounts:[{Type:'bind',Destination:'/input'}]}]){
    const methods=[];
    await assert.rejects(reclaim(async method=>{methods.push(method);return Buffer.from(JSON.stringify({...inspect,...change}));},receipt));
    assert.deepEqual(methods,['GET']);
  }
  const { EngineStatusError } = require('../../backend/dist/controllers/docker/engine');
  fs.mkdirSync(join(data,'scan-jobs'),{mode:0o700});
  const saved=join(data,'scan-jobs',receipt.ticket);
  await recordJob(receipt);
  for (const status of [409,404]) {
    let removalRequests=0;
    await assert.rejects(reclaim(async (method,path,accepted)=>{
      if (method==='DELETE') {
        removalRequests++;
        if (accepted.includes(status)) return Buffer.from('{}');
        throw new EngineStatusError(status);
      }
      assert.equal(path,'/containers/'+job+'/json');
      if (removalRequests) throw new Error('readback interrupted');
      return Buffer.from(JSON.stringify(inspect));
    },receipt),/readback interrupted/);
    assert.equal(removalRequests,1);
    assert.deepEqual(JSON.parse(fs.readFileSync(saved,'utf8')),receipt);
  }
  const methods=[];
  await reclaim(async method=>{
    methods.push(method);
    if (method==='DELETE') throw new EngineStatusError(404);
    return Buffer.from(JSON.stringify(methods.length===1?inspect:{message:'No such container: '+job}));
  },receipt);
  assert.deepEqual(methods,['GET','DELETE','GET']);
  assert.equal(fs.existsSync(saved),false);
  assert.deepEqual(coordinate({...valid,path:'/private',layer:'fixture',commit:'a'.repeat(40)}),valid);
  for (const redacted of [{name:'/var/lib/thing'},{version:'file:../secret'},{ecosystem:'GIT'},
    {name:'https://token@host/a'},{name:'other@secret'},{version:'../../image'},{ecosystem:'unknown'}]) {
    assert.equal(coordinate({...valid,...redacted}),null);
  }
  const calls=[];
  global.fetch=async(url,opts)=>{
    calls.push(url);
    assert.ok(url.startsWith('https://api.osv.dev/v1/'));assert.equal(opts.redirect,'error');
    if (url.endsWith('/querybatch')) {
      const {queries}=JSON.parse(opts.body);
      assert.deepEqual(queries,[{package:{name:'idna',ecosystem:'PyPI'},version:'3.6',...(calls.length===2 && {page_token:'next'})}]);
      return response({results:[{vulns:[{id:'TEST-1',modified}],...(calls.length===1 && {next_page_token:'next'})}]});
    }
    assert.ok(url.endsWith('/vulns/TEST-1'));return response(advisory);
  };
  const ok=await queryInventory([valid,{...valid,secret:'fixture'}, {...valid,version:'/private'}],signal);
  assert.equal(ok.queried,1);assert.equal(ok.skipped,1);assert.equal(ok.everything.length,1);assert.equal(ok.everything[0].Severity,'Unknown');assert.equal(calls.length,3);
  assert.equal(ok.everything[0]['Data Source'],'https://osv.dev/vulnerability/TEST-1');
  let batches=0;
  global.fetch=async url=>{
    assert.ok(url.endsWith('/querybatch'));
    return response({results:[++batches===1?{vulns:[{id:'TEST-1',modified}]}:{}]});
  };
  assert.deepEqual((await queryInventory([valid],signal)).everything,ok.everything);
  assert.equal((await queryInventory([valid],signal)).everything.length,0);
  assert.equal(batches,2);
  for (const malformed of [{},{results:[]},{results:[null]},{results:[{wrong:[]}]},{results:[{vulns:[{}]}]},{results:[{next_page_token:'same'}]}]) {
    global.fetch=async()=>response(malformed);await assert.rejects(queryInventory([valid],signal));
  }
  const revision='2026-01-02T00:00:00.123456789Z';
  const match={results:[{vulns:[{id:'TEST-1',modified:revision}]}]};
  const current={...advisory,modified:revision};
  for (const bad of [{...current,id:'TEST-2'},{...current,modified:'2026-01-02T00:00:00.123456799Z'},
    {...current,affected:[]},{...current,withdrawn:revision},{...current,severity:['invalid']}]) {
    global.fetch=async url=>response(url.endsWith('/querybatch')?match:bad);
    await assert.rejects(queryInventory([valid],signal));
  }
  const alpine={name:'openssl',version:'3.5.9-r0',ecosystem:'Alpine:v3.22'};
  global.fetch=async url=>response(url.endsWith('/querybatch') ? match :
    {...current, modified:'2026-01-02T00:00:00.123456788Z', summary:'Older description',
      affected:[{package:{name:'openssl',ecosystem:'Alpine:v3.24'}}],database_specific:{severity:'HIGH'}});
  const lagged=await queryInventory([alpine],signal);
  assert.equal(lagged.everything.length,1);
  assert.equal(lagged.everything[0].Severity,'Unknown');
  assert.equal(lagged.everything[0]['Rating source'],'Awaiting current OSV advisory details');
  assert.equal(lagged.everything[0].Ecosystem,alpine.ecosystem);
  assert.equal(lagged.everything[0].Modified,revision);
  assert.equal(lagged.everything[0].Aliases,'');
  assert.equal(lagged.everything[0].Description,'');
  const truncatedId = 'TEST-PRECISION';
  const truncated = '2026-01-02T00:00:00.123321Z';
  const fullPrecision = '2026-01-02T00:00:00.123321875Z';
  let precisionBatches = 0, precisionDetails = 0;
  global.fetch = async url => {
    if (url.endsWith('/querybatch')) {
      precisionBatches++;
      return response({ results: [{ vulns: [{ id: truncatedId, modified: truncated }] }] });
    }
    precisionDetails++;
    return response({ ...current, id: truncatedId, modified: fullPrecision, summary: 'Validated advisory' });
  };
  const precise = await queryInventory([valid], signal);
  assert.equal(precise.everything[0].Modified, fullPrecision);
  assert.equal(precise.everything[0].Description, 'Validated advisory');
  assert.deepEqual(await queryInventory([valid], signal), precise);
  assert.equal(precisionBatches, 2);
  assert.equal(precisionDetails, 1);
  const held=Promise.withResolvers(), matching=Promise.withResolvers();
  let details=0, detailSignal;
  batches=0;
  global.fetch=async(url,opts)=>{
    if (url.endsWith('/querybatch')) {
      if (++batches===2) matching.resolve();
      return response(match);
    }
    details++;detailSignal=opts.signal;
    return held.promise;
  };
  const abort=new AbortController();
  const abandoned=assert.rejects(queryInventory([valid],abort.signal),{name:'AbortError'});
  const survivor=queryInventory([alpine],signal);
  await matching.promise;
  await new Promise(resolve=>setImmediate(resolve));
  abort.abort();await abandoned;
  assert.equal(details,1);assert.equal(detailSignal.aborted,false);
  held.resolve(response({...current,database_specific:{severity:'HIGH'}}));
  const shared=(await survivor).everything[0];
  assert.equal(shared.Severity,'High');assert.equal(shared.Package,alpine.name);
  assert.equal((await queryInventory([valid],signal)).everything[0].Package,valid.name);
  assert.equal(details,1);assert.equal(batches,3);
  const retryRevision='2026-01-03T00:00:00Z';
  const rematch={results:[{vulns:[{id:'TEST-1',modified:retryRevision}]}]};
  const detailStarted=Promise.withResolvers();
  global.fetch=async(url,opts)=>{
    if (url.endsWith('/querybatch')) return response(rematch);
    detailStarted.resolve(opts.signal);
    return new Promise((_resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
  };
  const last=new AbortController();
  const cancelled=assert.rejects(queryInventory([valid],last.signal),{name:'AbortError'});
  const detached=await detailStarted.promise;
  last.abort();await cancelled;assert.equal(detached.aborted,true);
  global.fetch=async url=>response(url.endsWith('/querybatch')?rematch:{...current,modified:retryRevision});
  assert.equal((await queryInventory([valid],signal)).everything[0].Modified,retryRevision);
  let tries=0;
  global.fetch=async()=>++tries===1?response({},503):response({results:[{}]});
  assert.equal((await queryInventory([valid],signal)).everything.length,0);assert.equal(tries,2);
  // The first in-flight call extends the cooldown after the second has begun backing off.
  const first=Promise.withResolvers(),waiting=Promise.withResolvers();
  tries=0;global.fetch=async()=>{
    if (++tries===1) return first.promise;
    if (tries===2) {waiting.resolve();return response({},503);}
    return response({results:[{}]});
  };
  const concurrent=Promise.allSettled([queryInventory([valid],signal),queryInventory([valid],signal)]);
  await waiting.promise;
  await new Promise(resolve=>setImmediate(resolve));
  first.resolve(response({},429,{'Retry-After':'60'}));
  assert.deepEqual((await concurrent).map(r=>r.status),['rejected','rejected']);
  assert.equal(tries,2);
  await assert.rejects(queryInventory([valid],AbortSignal.abort()));assert.equal(tries,2);
  console.log('OSV disclosure, deduplication, pagination, detail identity, missing data, backoff and cancellation passed.');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
