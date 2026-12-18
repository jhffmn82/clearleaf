'use strict';
const {Store}=require('../backend/store.cjs');
const {AutoExtract}=require('../backend/autostart.cjs');
const {api}=require('../serve.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['icons','views','portal','answers','ask-view'])require('../dist/'+file+'.js');
const setup=t=>{const store=new Store(':memory:');t.after(()=>store.close());return store;};
// Exercise the route handlers directly, without opening a socket or a disk database.
const post=async(store,route,body={})=>api(store,null,'/api/'+route,body);
const report=id=>({resourceType:'DiagnosticReport',id:String(id),conclusion:quote});
const key='synthetic-secret-for-unit-tests';
const quote='Patient denies asthma but reports maternal diabetes.';
const entry=(focus,subject='patient',assertion='negated')=>({sentence:1,quote,focus,subject,assertion,category:'conditions'});
const reply=(entries=[entry('asthma'),entry('diabetes','family','historical')])=>
  Response.json({model:'fixture/not-live',choices:[{finish_reason:'stop',message:{content:JSON.stringify({entries})}}]});
test('only verified mentions enter FTS, with independent qualifiers and the same exact source quote',async t=>{
  const store=setup(t);
  const text='Patient ID: C\nPatient name: Doe. Hidden.\nEncounter ID: V\nDocument date: 2026-12-01\n\n'+quote;
  const r={resourceType:'Note',text,suggestions:[{start:text.indexOf(quote),end:text.length,category:'medications'}],extractions:[entry('asthma')]};
  const initial=store.input([r]);
  assert.equal(store.stats().fact,0);
  const sql=store.db;
  assert.equal(sql.prepare("SELECT count(*) AS n FROM search WHERE search MATCH 'maternal'").get().n,1);
  const request=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer '+key);
    const req=JSON.parse(options.body);
    assert.equal(req.model,'openrouter/free');
    assert.doesNotMatch(options.body,/Doe|Hidden|synthetic-secret-for-unit-tests/);
    assert.deepEqual(JSON.parse(req.messages[1].content).sentences,[{sentence:1,quote}]);
    return reply();
  });
  store.extraction.start(initial.jobs,key);await store.extraction.done;
  assert.equal(request.mock.calls.length,1);
  assert.equal(store.stats().modelFacts,2);
  store.input([{resourceType:'Encounter',id:'V',subject:{reference:'Patient/C'},period:{start:'2026-12-01'}}]);
  assert.equal(store.input([r]).jobs.length,0);
  assert.equal(store.stats().fact,2);
  const hits=store.hits(sql.prepare("SELECT pid,rid FROM record WHERE kind='fact' ORDER BY rid").all());
  assert.equal(hits.length,2);
  assert.match(hits[0].body,/patient negated asthma/);
  assert.match(hits[1].body,/family historical diabetes/);
  assert.equal(sql.prepare("SELECT count(*) AS n FROM search WHERE search MATCH 'historical'").get().n,1);
  for(const h of hits){
    const e=h.evidence[0];
    assert.deepEqual(e.paths,['text']);
    assert.equal(text.slice(e.start,e.end),quote);
    assert.equal(e.date,'2026-12-01');
    assert.equal(e.model,'fixture/not-live');
  }
  assert.equal(AskView.build({hits},null).evidence.length,2);
  assert.equal(store.publish().built,0);
  sql.exec('DELETE FROM embedding_queue');
  assert.equal(store.publish().built,1);
  const graph=Portal.hydrate(store.published('Patient/C'));
  assert.equal(graph.visits[0].narrative[0].text,quote);
  assert.equal(graph.docs[0].extraction.state,'complete');
  assert.equal(graph.docs[0].facts.length,2);
  assert.match(Views.evidence(graph.docs[0],'1'),/diabetes/);
  for(const table of ['extraction','resource','graph_node','record','wiki'])
    assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM '+table).all()).includes(key));
});
test('rejected quotes, 429 responses and retry do not masquerade as successful extraction',async t=>{
  const s=setup(t);
  const r={resourceType:'ClinicalImpression',id:'x',summary:quote};
  const {jobs}=s.input([r]);
  const responses=[reply([{...entry('asthma'),quote:'Patient has asthma.'}]),new Response(key,{status:429}),reply()];
  t.mock.method(globalThis,'fetch',async()=>responses.shift());
  for(const i of [1,2,3]){
    s.extraction.start(jobs,key);await s.extraction.done;
    const job=s.extraction.list().items[0];
    assert.equal(job.attempts,i);
    assert.equal(job.state,i<3?'failed':'complete');
    assert.ok(!job.error.includes(key));
    assert.equal(s.stats().modelFacts,i<3?0:2);
  }
  assert.equal(s.stats().patients,0);
  assert.equal(s.stats().library,1);
});
test('changed document invalidates the earlier async result and exact duplicates never enqueue again',async t=>{
  const s=setup(t);
  const r={resourceType:'DiagnosticReport',id:'r',subject:{reference:'Patient/P'},conclusion:quote,meta:{versionId:'1'}};
  const {jobs}=s.input([r]);
  let release;
  t.mock.method(globalThis,'fetch',()=>new Promise(resolve=>{release=resolve;}));
  s.extraction.start(jobs,key);
  const revised=s.input([{...r,conclusion:'Updated report.',meta:{versionId:'2'}}]);
  assert.notEqual(revised.jobs[0],jobs[0]);
  assert.deepEqual(s.input([r]).jobs,[],'do not offer another version for automatic transfer');
  release(reply());await s.extraction.done;
  assert.equal(s.stats().fact,0);
  assert.equal(s.stats().extractions.pending,1);
  assert.equal(s.extraction.list().items.length,1);
  assert.throws(()=>s.extraction.start(jobs,key));
  assert.equal(s.db.prepare("SELECT count(*) AS n FROM search WHERE search MATCH 'maternal'").get().n,0);
});
test('new SMART fields queue independently and a long text passage stores bounded evidence',t=>{
  const s=setup(t);
  const subject={reference:'Patient/long'};
  const html='<div><h2>Follow up</h2><p>Review in April.</p></div>';
  s.input([{resourceType:'Composition',id:'a',subject,section:[{text:{div:html}}]},
    {resourceType:'MedicationStatement',id:'b',subject,note:[{text:quote}]},
    {resourceType:'ClinicalImpression',id:'c',subject,summary:quote},
    {resourceType:'DocumentReference',id:'d',subject,content:[{attachment:{data:Buffer.from(html).toString('base64'),contentType:'text/html'}}]},
    {resourceType:'Note',text:'Patient ID: long\n'+'x'.repeat(90000)}]);
  assert.equal(s.stats().extractions.pending,5);
  assert.equal(s.stats().modelFacts,0);
  const chunks=s.db.prepare("SELECT evidence FROM record WHERE kind='chunk' AND bundle LIKE 'Note/%'").all();
  assert.equal(chunks.length,90);
  assert.ok(chunks.reduce((a,b)=>a+b.evidence.length,0)<150000);
  for(const chunk of chunks)assert.equal(JSON.parse(chunk.evidence)[0].text.length,1000);
});

test('a run spans pages, respects workspace and optional kind, and never picks up later imports',async t=>{
  const s=setup(t),other=setup(t);
  other.input([report(1)]);
  const first=s.input(Array.from({length:33},(_,i)=>report(i+1))).jobs;
  s.input([{resourceType:'ClinicalImpression',id:'other',summary:quote}]);
  const fetch=t.mock.method(globalThis,'fetch',async()=>reply());
  const kind='DiagnosticReport';
  // Make the last report complete and another failed. Completed rows still
  // determine the upper ID boundary, but only pending/failed rows are sent.
  await post(s,'run-extraction',{ids:[first.at(-1)],key});
  await s.extraction.done;
  s.db.prepare("UPDATE extraction SET state='failed' WHERE id=?").run(first[1]);
  const page=await post(s,'extractions',{kind});
  assert.equal(page.items.length,30);
  assert.equal(page.eligible,32);
  assert.equal(page.through,first.at(-1));
  const last=await post(s,'extractions',{kind,after:page.next});
  assert.equal(last.items.length,3);
  assert.equal(last.eligible,page.eligible);
  assert.equal(last.through,page.through);
  s.input([report('later')]);
  const request={all:true,key,kind,expected:page.eligible,through:page.through};
  assert.deepEqual(await post(s,'run-extraction',request),{accepted:32});
  await s.extraction.done;
  assert.equal(fetch.mock.calls.length,33);
  const summary=await post(s,'extractions');
  assert.deepEqual(summary.counts,{pending:2,failed:0,complete:33,running:0});
  assert.equal(summary.eligible,2);
  assert.equal((await post(other,'extractions')).eligible,1);
  await assert.rejects(post(s,'run-extraction',request),/stale/);
  assert.equal(fetch.mock.calls.length,33);
  assert.deepEqual(await post(s,'run-extraction',{all:true,key,expected:2,through:summary.through}),{accepted:2});
  await s.extraction.done;
  assert.equal((await post(s,'extractions')).eligible,0);
  assert.equal(fetch.mock.calls.length,35);
});

test('an all-pages run over 10,000 jobs stops after the in-flight note and leaves all others untouched',async t=>{
  const s=setup(t);
  s.input([report('first')]);
  // Only the first note needs a body. The remaining IDs must stay queued.
  s.db.exec(`WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n<10000)
    INSERT INTO extraction(key,version,pid,digest,chars,state)
    SELECT 'Note/'||n,1,'','fixture',10,CASE n WHEN 1 THEN 'failed' ELSE 'pending' END FROM ids`);
  const pending=Promise.withResolvers();
  const fetch=t.mock.method(globalThis,'fetch',()=>pending.promise);
  assert.deepEqual(await post(s,'stop-extraction'),{stopping:false});
  const {eligible,through}=await post(s,'extractions');
  assert.equal(eligible,10001);
  const request={all:true,key,through,expected:eligible};
  assert.deepEqual(await post(s,'run-extraction',request),{accepted:10001});
  assert.equal(fetch.mock.calls.length,1);
  assert.deepEqual(await post(s,'stop-extraction'),{stopping:true});
  assert.deepEqual(await post(s,'stop-extraction'),{stopping:true});
  const stopping=await post(s,'extractions');
  assert.equal(stopping.active,true);
  assert.equal(stopping.stopping,true);
  assert.equal(stopping.counts.running,1);
  await assert.rejects(post(s,'run-extraction',request),/busy/);
  pending.resolve(reply());
  await s.extraction.done;
  const stopped=await post(s,'extractions');
  assert.equal(stopped.active,false);
  assert.equal(stopped.stopping,false);
  assert.deepEqual(stopped.counts,{pending:9999,failed:1,complete:1,running:0});
  assert.equal(s.db.prepare('SELECT sum(attempts) AS n FROM extraction').get().n,1);
  const more=s.input([report('next')]).jobs;
  const incoming=more.concat(Array.from({length:10000},(_,i)=>i+2));
  fetch.mock.mockImplementation(async()=>reply());
  assert.deepEqual(s.extraction.enqueue(incoming,key),{accepted:10001});
  assert.deepEqual(s.extraction.stop(),{stopping:true});
  assert.deepEqual(s.extraction.enqueue(s.input([report('waiting')]).jobs,key),{accepted:0});
  await s.extraction.done;
  assert.equal(fetch.mock.calls.length,2);
  assert.equal(s.extraction.list().eligible,10001);
  const auto=new AutoExtract(s,{saved:()=>true,read:async()=>key});
  // The placeholder rows have no backing resource. Inspect the snapshot
  // without sending them through the extraction worker.
  const queued=t.mock.method(s.extraction,'enqueue',ids=>({accepted:ids.length}));
  assert.deepEqual(await auto.all(),{accepted:10001});
  assert.equal(queued.mock.calls[0].arguments[0][0],2);
});

test('auto-import appends new jobs once, without retrying a failure in the same run',async t=>{
  const s=setup(t);
  const {jobs}=s.input([report(1),report(2)]);
  const started=Promise.withResolvers(),pending=Promise.withResolvers();
  const credentials=[];
  const saved='second-fixture-key';
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    credentials.push(options.headers.Authorization);
    if(credentials.length===1)return reply([{...entry('asthma'),quote:'Fabricated text.'}]);
    if(credentials.length===2){started.resolve();return pending.promise;}
    return reply();
  });
  s.extraction.start(jobs,key);
  const done=s.extraction.done;
  await started.promise;
  assert.equal(s.extraction.list().items[0].state,'failed');
  const added=s.input([report(3)]).jobs;
  assert.deepEqual(s.extraction.enqueue([...jobs,...added,...added],saved),{accepted:1});
  assert.deepEqual(s.extraction.enqueue([...jobs,...added],saved),{accepted:0});
  assert.equal(s.extraction.done,done);
  pending.resolve(reply());
  await done;
  assert.deepEqual(credentials,['Bearer '+key,'Bearer '+key,'Bearer '+saved]);
  const ready=s.extraction.list();
  assert.deepEqual(ready.items.map(x=>x.attempts),[1,1,1]);
  assert.equal(ready.eligible,1);
  assert.ok(!JSON.stringify(ready).includes(saved));
  assert.deepEqual(s.extraction.enqueue(added,saved),{accepted:0});
  assert.deepEqual(s.extraction.enqueue([],saved),{accepted:0});
  assert.deepEqual(s.extraction.enqueue(jobs,saved),{accepted:1});
  await s.extraction.done;
  assert.equal(s.extraction.list().eligible,0);
});

test('new imports run in arrival order after the in-flight note, before the older backlog',async t=>{
  const s=setup(t);
  s.input([report('a'),report('b'),report('c')]);
  const auto=new AutoExtract(s,{saved:()=>true,read:async()=>key});
  const pending=Promise.withResolvers(),order=[];
  const running=s.stmt("SELECT key FROM extraction WHERE state='running'");
  t.mock.method(globalThis,'fetch',async()=>{
    order.push(running.get().key);
    return order.length===1?pending.promise:reply();
  });
  assert.deepEqual(await auto.all(),{accepted:3});
  const x=report('x'),y=report('y');
  const first=s.input([x,x,y]);
  assert.equal(first.jobs.length,2);
  assert.equal((await auto.imported(first)).autoQueued,2);
  assert.equal((await auto.imported(s.input([x,y,report('z')]))).autoQueued,1);
  assert.deepEqual(order,['DiagnosticReport/a']);
  pending.resolve(reply());
  await s.extraction.done;
  assert.deepEqual(order,['a','x','y','z','b','c'].map(id=>'DiagnosticReport/'+id));
  assert.equal(s.extraction.list().counts.complete,6);
});

test('only the current imported version runs, and its rate limit halts the priority and backlog queues',async t=>{
  const s=setup(t);
  const original={...report('update'),meta:{versionId:'1'},conclusion:'Obsolete text.'};
  const revised={...report('update'),meta:{versionId:'2'}};
  const final={...report('update'),meta:{versionId:'3'}};
  const initial=s.input([report('first'),report('waiting'),original]);
  const pending=Promise.withResolvers(),versions=[];
  t.mock.method(globalThis,'fetch',async()=>{
    versions.push(s.stmt("SELECT key,version FROM extraction WHERE state='running'").get());
    return versions.length===1?pending.promise:new Response('',{status:429});
  });
  s.extraction.start(initial.jobs,key);
  const newer=s.input([revised,original,revised]);
  assert.equal(newer.jobs.length,1);
  assert.deepEqual(s.extraction.enqueue(newer.jobs,key),{accepted:1});
  const latest=s.input([final,revised,final,report('also-waiting')]);
  assert.equal(latest.jobs.length,2);
  assert.deepEqual(s.extraction.enqueue(latest.jobs,key),{accepted:2});
  pending.resolve(reply());
  await s.extraction.done;
  assert.deepEqual(versions.map(x=>x.key),['DiagnosticReport/first','DiagnosticReport/update']);
  const jobs=s.extraction.list().items;
  const updated=jobs.find(x=>x.key==='DiagnosticReport/update');
  assert.equal(updated.id,latest.jobs[0]);
  assert.equal(updated.version,versions[1].version);
  assert.equal(updated.state,'failed');
  assert.equal(jobs.filter(x=>x.state==='pending'&&x.attempts===0).length,2);
});

test('rate limiting and stop both leave appended imports pending for a later run',async t=>{
  const s=setup(t);
  const first=s.input([report('first')]).jobs;
  let pending=Promise.withResolvers();
  const fetch=t.mock.method(globalThis,'fetch',()=>pending.promise);
  s.extraction.enqueue(first,key);
  const more=s.input([report('second')]).jobs;
  assert.deepEqual(s.extraction.enqueue(more,key),{accepted:1});
  pending.resolve(new Response('',{status:429}));
  await s.extraction.done;
  assert.equal(fetch.mock.calls.length,1);
  assert.deepEqual(s.extraction.list().items.map(x=>x.state),['failed','pending']);
  pending=Promise.withResolvers();
  s.extraction.enqueue(first,key);
  assert.deepEqual(s.extraction.enqueue(more,key),{accepted:1});
  s.extraction.stop();
  pending.resolve(reply());
  await s.extraction.done;
  assert.equal(fetch.mock.calls.length,2);
  assert.deepEqual(s.extraction.list().items.map(x=>x.state),['complete','pending']);
});

test('malformed or stale requests and mixed selections cannot start an extraction',async t=>{
  const s=setup(t);
  const fetch=t.mock.method(globalThis,'fetch',async()=>reply());
  const empty=await post(s,'extractions');
  assert.equal(empty.eligible,0);
  assert.equal(empty.through,0);
  const {jobs}=s.input([report(1),report(2)]);
  const valid={all:true,key,expected:2,through:jobs[1]};
  for(const change of [{all:false},{all:'true'},{ids:jobs},{ids:[]},{ids:null},{kind:null},{kind:'*'},
    {key:' '},{key:'has whitespace'},{through:null},{through:1.1},{through:0},{through:'2'},
    {expected:0},{expected:-1},{expected:'2'},{expected:Number.MAX_SAFE_INTEGER+1},{unexpected:true}]){
    await assert.rejects(post(s,'run-extraction',{...valid,...change}));
  }
  await assert.rejects(post(s,'run-extraction',{ids:jobs,key,through:2}));
  await assert.rejects(post(s,'run-extraction',{ids:Array(10001).fill(1),key}));
  await assert.rejects(post(s,'run-extraction',{...valid,expected:1}),/stale/);
  await assert.rejects(post(s,'stop-extraction',{ids:jobs}));
  assert.equal(fetch.mock.calls.length,0);
  assert.equal((await post(s,'extractions')).eligible,2);
});

test('provider credential, quota, billing and connection failures halt bulk transfers',async t=>{
  const s=setup(t);
  s.input([report(1),report(2)]);
  const {through}=await post(s,'extractions');
  const responses=[401,402,403,429,0];
  const fetch=t.mock.method(globalThis,'fetch',async()=>{
    const status=responses.shift();
    if(!status)throw Error('Offline');
    return new Response(key,{status});
  });
  for(let attempt=1;attempt<=5;attempt++){
    await post(s,'run-extraction',{all:true,key,expected:2,through});
    await s.extraction.done;
    const list=await post(s,'extractions');
    assert.equal(fetch.mock.calls.length,attempt);
    assert.equal(list.items[0].state,'failed');
    assert.equal(list.items[1].attempts,0);
    assert.equal(list.eligible,2);
    assert.ok(!JSON.stringify(list).includes(key));
  }
});

test('saved credentials automatically enqueue only incoming jobs and can append while active',async t=>{
  const s=setup(t);
  const older=s.input([report('older')]);
  const pending=Promise.withResolvers();
  const fetch=t.mock.method(globalThis,'fetch',async()=>fetch.mock.calls.length===0?pending.promise:reply());
  const read=t.mock.fn(async()=>key);
  const auto=new AutoExtract(s,{saved:()=>true,read});
  assert.equal(read.mock.calls.length,0);
  const first=s.input([report('new')]);
  assert.deepEqual(await auto.imported(first),{...first,autoQueued:1,keySaved:true,autoError:false});
  const second=s.input([report('next')]);
  assert.equal((await auto.imported(second)).autoQueued,1);
  assert.deepEqual(await auto.all(),{accepted:0});
  assert.equal(read.mock.calls.length,2);
  pending.resolve(reply());
  await s.extraction.done;
  assert.equal(fetch.mock.calls.length,2);
  assert.equal(s.extraction.list().eligible,1);
  assert.equal(s.extraction.list().items[0].id,older.jobs[0]);
  assert.equal(s.extraction.list().items[0].attempts,0);
  assert.equal((await auto.imported(s.input([report('next')]))).autoQueued,0);
  assert.equal(read.mock.calls.length,2);
});

test('missing, unreadable or removed credentials leave imports intact and never expose secrets',async t=>{
  const s=setup(t);
  const incoming=s.input([report('first')]);
  const fetch=t.mock.method(globalThis,'fetch',async()=>reply());
  let saved=false;
  const read=t.mock.fn(async()=>{throw Error(key);});
  const auto=new AutoExtract(s,{saved:()=>saved,read});
  const unchanged={...incoming,autoQueued:0,keySaved:false,autoError:false};
  assert.deepEqual(await auto.imported(incoming),unchanged);
  assert.deepEqual(await auto.all(),{accepted:0});
  assert.equal(read.mock.calls.length,0);
  saved=true;
  const failure={...unchanged,keySaved:true,autoError:true};
  assert.deepEqual(await auto.imported(incoming),failure);
  assert.deepEqual(await auto.all(),{accepted:0});
  read.mock.mockImplementation(async()=>'');
  assert.deepEqual(await auto.imported(incoming),failure);
  read.mock.mockImplementation(async()=>{saved=false;return key;});
  assert.deepEqual(await auto.imported(incoming),unchanged);
  assert.equal(s.extraction.list().eligible,1);
  assert.equal(fetch.mock.calls.length,0);
});

test('backlog starts once for pending and failed jobs in this store and skips completed ones',async t=>{
  const s=setup(t),other=setup(t);
  const unlock=Promise.withResolvers();
  const read=t.mock.fn(()=>unlock.promise);
  const auto=new AutoExtract(s,{saved:()=>true,read});
  const fetch=t.mock.method(globalThis,'fetch',async()=>reply());
  assert.deepEqual(await auto.all(),{accepted:0});
  assert.equal(read.mock.calls.length,0);
  other.input([report('unrelated')]);
  const {jobs}=s.input([report(1),report(2),report(3)]);
  s.db.prepare("UPDATE extraction SET state='failed' WHERE id=?").run(jobs[0]);
  s.db.prepare("UPDATE extraction SET state='complete' WHERE id=?").run(jobs[2]);
  const starting=auto.all();
  assert.deepEqual(await auto.all(),{accepted:0});
  unlock.resolve(key);
  assert.deepEqual(await starting,{accepted:2});
  await s.extraction.done;
  assert.deepEqual(s.extraction.list().items.map(x=>x.attempts),[1,1,0]);
  assert.equal(other.extraction.list().eligible,1);
  assert.deepEqual(await auto.all(),{accepted:0});
  assert.equal(fetch.mock.calls.length,2);
  assert.equal(read.mock.calls.length,1);
});

test('an older backlog trigger never restarts a run halted while the credential was unlocking',async t=>{
  const s=setup(t);
  const unlock=Promise.withResolvers();
  const auto=new AutoExtract(s,{saved:()=>true,read:()=>unlock.promise});
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('',{status:429}));
  const {jobs}=s.input([report(1),report(2)]);
  const starting=auto.all();
  s.extraction.start(jobs,key);
  await s.extraction.done;
  unlock.resolve(key);
  assert.deepEqual(await starting,{accepted:0});
  assert.equal(fetch.mock.calls.length,1);
  assert.deepEqual(s.extraction.list().items.map(x=>x.state),['failed','pending']);
});
