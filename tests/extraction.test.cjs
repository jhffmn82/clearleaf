'use strict';
const {Store}=require('../backend/store.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['icons','views','portal','answers','ask-view'])require('../dist/'+file+'.js');
const setup=t=>{const store=new Store(':memory:');t.after(()=>store.close());return store;};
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
