'use strict';
const {Store}=require('../backend/store.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['icons','views','portal','answers','ask-view'])require('../dist/'+file+'.js');

test('publication waits for the queue, hydration never rereads clinical text, and repeated imports stay idempotent',async t=>{
  const store=new Store(':memory:');
  t.after(()=>store.close());
  const text='Patient ID: fc1\nPatient name: Jane Smith\nDocument date: 2026-12-17\nNo new concerns.';
  const input=[{resourceType:'Note',title:'Progress note',text}];
  const initial=store.input(input);
  assert.equal(initial.added,1);
  assert.equal(store.stats().fact,0);
  assert.equal(store.stats().extractions.pending,1);
  assert.equal(initial.jobs.length,1);
  t.mock.method(globalThis,'fetch',async()=>Response.json({model:'mock/fixture',choices:[{message:{content:JSON.stringify({entries:[
    {sentence:1,quote:'No new concerns.',focus:'new concerns',category:'notes',subject:'patient',assertion:'negated'}
  ]})}}]}));
  store.extraction.start(initial.jobs,'fake-key');
  await store.extraction.done;
  assert.equal(store.stats().modelFacts,1);
  assert.equal(store.input(input).ignored,1);
  assert.equal(store.directory().total,1);
  assert.equal(store.publish().waiting,1);
  assert.equal(store.published('Patient/fc1').ready,false);
  // Worker completion is simulated here. replay.cjs verifies actual embeddings.
  store.db.exec('DELETE FROM embedding_queue');
  assert.equal(store.publish().built,1);
  const loaded=store.published('Patient/fc1');
  const before=JSON.stringify(loaded.graph);
  const g=Portal.hydrate(loaded);
  assert.equal(g.patient.title,'Jane Smith');
  assert.equal(g.docs.length,1);
  assert.equal(g.facts[0].assertion,'negated');
  assert.equal(g.facts[0].focus,'new concerns');
  assert.equal(g.facts[0].model,'mock/fixture');
  assert.equal(g.facts[0].text,'No new concerns.');
  assert.equal(g.docs[0].body.slice(g.facts[0].start,g.facts[0].end),g.facts[0].text);
  assert.equal(g.records.find(x=>x.kind==='abstract').items[0].source.key,g.docs[0].key);
  assert.equal(store.rebuild().built,1);
  assert.equal(JSON.stringify(store.published('Patient/fc1').graph),before);
  store.input([{resourceType:'Patient',id:'fc1',name:[{text:'Verified synthetic name'}]}]);
  assert.equal(store.directory().total,1);
  assert.equal(store.directory().items[0].generated,0);
  assert.equal(store.published('Patient/fc1').ready,false);
  store.publish();
  assert.equal(Portal.hydrate(store.published('Patient/fc1')).patient.title,'Verified synthetic name');
});

test('generated answers resolve source claims across charts without exposing local IDs, other scopes or invented references',async t=>{
  const store=new Store(':memory:');
  t.after(()=>store.close());
  const docs=['Patient ID: A\nPenicillin caused a rash.','Patient ID: B\nPollen sensitivity was reported.','Unassigned example.'];
  store.input(docs.map(text=>({resourceType:'Note',title:'Chart',text})));
  const hits=store.hits(store.db.prepare("SELECT pid,rid FROM record WHERE kind='chunk' ORDER BY pid").all());
  const state=AskView.build({hits},null);
  assert.equal(state.evidence.length,2);
  assert.equal(AskView.build({hits},'Patient/A').evidence.length,1);
  assert.equal(AskView.build({hits},'').evidence.length,0);
  let claims=[{text:'The note records a rash after penicillin.',sources:[1]},{text:'The note reports pollen sensitivity.',sources:[2]}];
  t.mock.method(globalThis,'fetch',async(_,options)=>{
    assert.doesNotMatch(options.body,/Patient ID|Patient\/[AB]|Unassigned example|fake-key|Note\//);
    return Response.json({choices:[{message:{content:JSON.stringify({claims})}}]});
  });
  const run=()=>WikiAnswers.ask('Which reactions were documented?',state.evidence,'fake-key');
  const rendered=AskView.answer(state,await run());
  assert.match(rendered,/data-a="evidence"/);
  assert.match(rendered,/Patient\/A/);assert.match(rendered,/Patient\/B/);
  claims=[{text:'Mixed patients.',sources:[1,2]}];
  await assert.rejects(run());
});
