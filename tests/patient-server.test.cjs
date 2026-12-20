'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createPatientServer,createServer}=require('../serve.cjs');
for(const file of ['icons','views','ask-view'])require('../dist/'+file+'.js');

const patient=id=>({resourceType:'Patient',id,name:[{given:['Test'],family:'Example'}]});
const report=(id,text='Patient denies asthma.')=>({
  resourceType:'DiagnosticReport',id:'r',status:'final',subject:{reference:'Patient/'+id},
  effectiveDateTime:'2026-12-01',conclusion:text
});
const list=id=>[patient(id),report(id)];
const secret='test-only-openrouter-credential';

// Disposable local HTTP server, real SQLite, and controlled worker/credential
// doubles. No production credential storage, external API or workspace access.
async function local(t,{saved=false,now=Date.now,provider,search,realPool=false}={}){
  const tempRoot=fs.mkdtempSync(path.join(os.tmpdir(),'clearleaf-patient-test-'));
  const credentials={saved:()=>saved,read:async()=>saved?secret:''};
  const workers=[];
  const server=createPatientServer({
    sessionClass:require('../backend/patient.cjs').PatientSessions,credentials,tempRoot,now,
    workers(file,store){
      const worker={file,store,closed:false,close(){this.closed=true;},async search(question,pid){
        assert.match(pid,/^Patient\//);
        if(search)return search(question,pid);
        const rows=store.stmt("SELECT pid,rid FROM record WHERE pid=? AND kind='fact'").all(pid);
        return {hits:store.hits(rows),semantic:false};
      }};
      if(realPool){
        const actual=require('../backend/pool.cjs').pool(file,store);
        worker.search=actual.search;
        worker.close=()=>{actual.close();worker.closed=true;};
      }
      workers.push(worker);
      return worker;
    }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const network=globalThis.fetch;
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push(url);
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer '+secret);
    const body=JSON.parse(options.body);
    assert.equal(body.model,'openrouter/free');
    return provider(JSON.parse(body.messages[1].content));
  });
  async function shutdown(){
    if(server.listening){
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
    }
    await server.cleaned;
    assert.deepEqual(fs.readdirSync(tempRoot),[]);
  }
  t.after(async()=>{
    await shutdown();
    assert.ok(workers.every(w=>w.closed));
    if(!provider)assert.equal(calls.length,0);
    fs.rmdirSync(tempRoot);
  });
  const get=(route,headers={})=>network(base+route,{headers});
  async function post(action,body={},handle,headers={}){
    const route=action.startsWith('/')?action:'/api/patient/'+action;
    const res=await network(base+route,{
      method:'POST',headers:{Origin:base,'Content-Type':'application/json',
        ...(handle?{'X-Clearleaf-Session':handle}:{}),...headers},
      body:JSON.stringify(body)
    });
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.equal(res.headers.has('access-control-allow-origin'),false);
    const text=await res.text();
    assert.ok(!text.includes(secret));
    return {status:res.status,data:JSON.parse(text)};
  }
  async function ok(...args){
    const {status,data}=await post(...args);
    assert.equal(status,200,args[0]);
    return data;
  }
  return {get,post,ok,workers,shutdown,calls};
}

test('patient HTTP allowlist denies workspace APIs, fixtures, arbitrary assets and cross-origin requests',async t=>{
  const {get,post,workers}=await local(t);
  for(const asset of ['/','/index.html?state=return','/wiki-smart.js','/vendor/fhir-client.js',
    '/portal.html','/portal.css','/patient-record.svg','/provider-record.svg',
    '/provider.html','/panel.js','/provider-ai.js']){
    const res=await get(asset);
    assert.equal(res.status,200,asset);
    assert.equal(res.headers.get('cache-control'),'no-store');
    await res.arrayBuffer();
  }
  for(const asset of ['/workspace.html','/review.html','/review.js','/wiki-sample.js','/app.js','/directory.js','/portal.js',
    '/data/store.sqlite','/cohort/index.json','/vendor/%2e%2e%2fwiki-sample.js','/backend/patient.cjs']){
    assert.equal((await get(asset)).status,404,asset);
  }
  for(const route of ['review','synthea/review','chart','directory','search','ask-saved','research-answer','save-key','extractions','ingest','synthea/chart','synthea/research-answer']){
    assert.equal((await post('/api/'+route)).status,404,route);
  }
  assert.deepEqual(await (await get('/api/patient/config')).json(),{keySaved:false});
  assert.equal((await get('/api/patient/config',{Origin:'https://example.org'})).status,403);
  assert.equal((await get('/api/patient/chart')).status,405);
  assert.equal((await post('open',{list:list('a')},null,{Origin:'null'})).status,403);
  assert.equal((await post('open',{list:list('a')},null,{Authorization:'Bearer test'})).status,403);
  assert.equal((await post('open',{list:list('a')},null,{'Content-Type':'text/plain'})).status,415);
  assert.equal(workers.length,0);
});

test('even a valid patient session cannot request the local review or its counts',async t=>{
  const {ok,post}=await local(t);
  const {session}=await ok('open',{list:list('a')});
  for(const route of ['/api/review','/api/synthea/review']){
    const reply=await post(route,{action:'list',month:'2026-01'},session);
    assert.equal(reply.status,404);
    assert.doesNotMatch(JSON.stringify(reply.data),/patients|total|count|passage|eligible/i);
  }
});

test('open and sync reject ambiguous ownership, extra credentials and nested foreign patient references',async t=>{
  const {post,ok,workers}=await local(t);
  for(const input of [[],[report('a')],[patient('a'),patient('a')],[patient('a'),patient('b')],
    [patient('a'),report('b')],[patient('a'),report('a'),report('a')],
    [patient('a'),{...report('a'),subject:undefined}],
    [patient('a'),{...report('a'),contained:[patient('b')]}],
    [patient('a'),{...report('a'),performer:[{reference:'Patient/b'}]}],
    [patient('a'),{...report('a'),subject:{reference:'https://other.invalid/Patient/a'}}],
    [{...patient('a'),access_token:'dummy'}],
    [patient('a'),{resourceType:'Note',id:'note',text:'Not from SMART.'}]]){
    assert.equal((await post('open',{list:input})).status,400);
  }
  assert.equal((await post('open',{list:list('a'),access_token:'test'})).status,400);
  assert.equal(workers.length,0);
  const {session}=await ok('open',{list:list('a')});
  assert.equal((await post('sync',{list:list('b')},session)).status,400);
  assert.equal((await post('sync',{list:[patient('a'),report('b')]},session)).status,400);
  assert.equal((await ok('chart',{},session)).rows.length,2);
  assert.equal(workers.length,1);
});

test('tab sessions and same-patient snapshots use separate databases and revoke old versions on sync',async t=>{
  const {post,ok,workers}=await local(t);
  const a=await ok('open',{list:list('a')});
  const b=await ok('open',{list:[patient('a')]});
  assert.match(a.session,/^[0-9a-f]{64}$/);
  assert.notEqual(a.session,b.session);
  assert.notEqual(workers[0].file,workers[1].file);
  assert.equal(a.pid,'Patient/a');
  assert.equal(a.keySaved,false);
  for(const action of ['chart','sync','search','ask','close']){
    assert.equal((await post(action)).status,401);
    assert.equal((await post(action,{},'0'.repeat(64))).status,401);
  }
  assert.equal((await post('chart',{pid:'Patient/b'},a.session)).status,400);
  assert.equal((await post('search',{question:'test',pid:null},a.session)).status,400);
  const chart=await ok('chart',{},a.session);
  assert.equal(chart.pid,a.pid);
  assert.equal(chart.stats.patients,1);
  assert.equal(chart.stats.library,0);
  assert.equal(chart.stats.extractions.pending,1);
  assert.equal(chart.active,false);
  assert.equal(chart.rows.length,2);
  assert.equal((await ok('chart',{},b.session)).rows.length,1);
  assert.deepEqual(await ok('sync',{list:list('a')},a.session),{pid:a.pid});
  assert.equal(workers.length,2,'identical snapshots do not restart imports');
  await ok('sync',{list:[patient('a'),report('a','Updated report.')]},a.session);
  assert.ok(workers[0].closed);
  assert.equal(fs.existsSync(workers[0].file),false);
  const revised=await ok('chart',{},a.session);
  assert.doesNotMatch(JSON.stringify(revised),/asthma/);
  assert.match(JSON.stringify(revised),/Updated report/);
  await ok('sync',{list:[patient('a')]},a.session);
  assert.equal((await ok('chart',{},a.session)).rows.length,1);
  assert.deepEqual(await ok('close',{},a.session),{closed:true});
  assert.equal((await post('chart',{},a.session)).status,401);
  assert.equal((await ok('chart',{},b.session)).rows.length,1);
});

test('idle timeout is independent per tab and shutdown removes temporary databases',async t=>{
  let now=0;
  const {post,ok,workers,shutdown}=await local(t,{now:()=>now});
  const a=await ok('open',{list:list('a')});
  const b=await ok('open',{list:list('b')});
  now=19*60000;
  await ok('chart',{},b.session);
  now=20*60000;
  assert.equal((await post('chart',{},a.session)).status,401);
  assert.ok(workers[0].closed);
  assert.equal((await ok('chart',{},b.session)).pid,'Patient/b');
  await shutdown();
  assert.ok(workers[1].closed);
});

test('saved-key extraction, search and reviewed P1 evidence remain bound to this snapshot',async t=>{
  const {get,ok,post,workers,calls}=await local(t,{saved:true,provider:input=>{
    const content=input.sentences?{entries:[{...input.sentences[0],focus:'asthma',
      category:'conditions',assertion:'negated',subject:'patient'}]}:
      {claims:[{text:'The patient denies asthma.',sources:[1]}]};
    return Response.json({model:'fixture/free',choices:[{message:{content:JSON.stringify(content)}}]});
  }});
  assert.deepEqual(await (await get('/api/patient/config')).json(),{keySaved:true});
  const a=await ok('open',{list:list('a')});
  assert.equal(a.keySaved,true);
  await workers[0].store.extraction.done;
  assert.equal((await ok('chart',{},a.session)).stats.modelFacts,1);
  const question='asthma';
  const results=await ok('search',{question},a.session);
  assert.ok(results.hits.every(hit=>hit.pid===a.pid));
  const evidence=AskView.build(results,a.pid,question).evidence.map(({alias,date,kind,text})=>({alias,date:date||'',kind,text}));
  assert.equal(evidence.length,1);
  assert.match(evidence[0].text,/assertion negated/);
  const input={question,scope:'chart',evidence};
  assert.equal((await ok('ask',input,a.session)).claims.length,1);
  assert.equal((await post('ask',{...input,scope:'directory'},a.session)).status,400);
  assert.equal((await post('ask',{...input,evidence:[{...evidence[0],text:'Invented evidence'}]},a.session)).status,400);
  const b=await ok('open',{list:[patient('b')]});
  assert.equal((await post('ask',input,b.session)).status,400);
  await ok('sync',{list:[patient('a')]},a.session);
  assert.equal((await post('ask',input,a.session)).status,400);
  assert.equal(calls.length,2);
});

test('late results from replaced snapshots cannot be returned to the tab',async t=>{
  const started=Promise.withResolvers(),late=Promise.withResolvers();
  const {ok,post}=await local(t,{search:()=>{
    started.resolve();
    return late.promise;
  }});
  const {session}=await ok('open',{list:list('a')});
  const query=post('search',{question:'asthma'},session);
  await started.promise;
  await ok('sync',{list:[patient('a')]},session);
  late.resolve({hits:[{pid:'Patient/a',body:'old snapshot'}]});
  const response=await query;
  assert.equal(response.status,401);
  assert.doesNotMatch(JSON.stringify(response.data),/old snapshot/);
});

test('local search workers index only this tab and release SQLite files on close',{timeout:90000},async t=>{
  const {ok,workers}=await local(t,{realPool:true});
  const {session,pid}=await ok('open',{list:list('isolated')});
  const result=await ok('search',{question:'asthma'},session);
  assert.ok(result.hits.length>0);
  assert.ok(result.hits.every(hit=>hit.pid===pid));
  await ok('close',{},session);
  assert.equal(fs.existsSync(path.dirname(workers[0].file)),false);
});

test('patient search preserves rank and returns the first 20 distinct source bundles',async t=>{
  const sources=Array.from({length:24},(_,i)=>'DiagnosticReport/'+i);
  const {ok}=await local(t,{search:async(question,pid)=>({
    semantic:true,pending:5,hits:sources.flatMap(bundle=>[
      {pid,bundle,rid:bundle+'~matched'},{pid,bundle,rid:bundle+'~other'}
    ])
  })});
  const reports=sources.map((_,i)=>({...report('a'),id:String(i)}));
  const {session}=await ok('open',{list:[patient('a'),...reports]});
  const result=await ok('search',{question:'asthma'},session);
  assert.equal(result.semantic,true);
  assert.equal(result.pending,5);
  assert.deepEqual(result.hits.map(x=>x.rid),sources.slice(0,20).map(k=>k+'~matched'));
});

test('workspace research accepts only a bounded aggregate plan and uses its own saved credential',async t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'clearleaf-research-test-'));
  const credentials={saved:()=>true,read:async()=>secret};
  const server=createServer({file:path.join(tmp,'isolated.sqlite'),credentials});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await fs.promises.rm(tmp,{recursive:true,force:true,maxRetries:30,retryDelay:25});
  });
  const network=globalThis.fetch;
  require('../dist/cohort-counts.js');
  const total=require('../dist/research.js').service(ClearleafCounts).query({}).patients;
  const claims=[{text:total+' distinct patients have indexed records.',sources:[1]}];
  const provider=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer '+secret);
    assert.equal(JSON.parse(options.body).model,'openrouter/free');
    assert.doesNotMatch(options.body,/Patient\/|test-only-openrouter-credential/);
    return Response.json({model:'fixture/free',choices:[{message:{content:JSON.stringify({claims})}}]});
  });
  const send=body=>network(base+'/api/research-answer',{
    method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify(body)
  });
  const plan={filters:{},group:'',metric:'patients',rank:'count'};
  for(const request of [{},{plan,question:'Arbitrary prompt'},{plan,evidence:[]},{plan:{...plan,filters:{pid:'outside'}}}]){
    assert.equal((await send(request)).status,400);
  }
  assert.equal(provider.mock.calls.length,0);
  const response=await send({plan});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{claims});
  assert.equal(provider.mock.calls.length,1);
});
