'use strict';
const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const saved=globalThis.fetch;
globalThis.fetch=()=>{throw Error('No network in tests');};
after(()=>{globalThis.fetch=saved;});
require('../dist/cohort-counts.js');
const {service}=require('../dist/research.js');
const {interpret,resolve,examples,answerPlan,verified,view,answerHTML}=require('../dist/research-ask.js');
const api=service(ClearleafCounts);
const parse=q=>interpret(q,api);
const result=q=>resolve(parse(q),api);
const key='dummy-research-key';
const response=claims=>Response.json({choices:[{message:{content:JSON.stringify({claims})}}]});

test('questions select the exact totals and grouped SQL from the complete bundled snapshot',()=>{
  assert.equal(api.charts,625);
  for(const q of examples){
    const plan=parse(q);
    const selected=api.query(plan.filters,plan.group||'source');
    const answer=result(q);
    assert.equal(answer.sql,selected.sql);
    assert.equal(answer.groupSQL,plan.group?selected.groupSQL:'');
    assert.equal(answer.evidence.length,1+(plan.group?selected.groups.length:0));
    assert.equal(answer.evidence[0].rows,selected.rows);
    assert.equal(answer.evidence[0].patients,selected.patients);
    assert.ok(answer.evidence[0].rows>0);
  }
  assert.deepEqual(parse(examples[0]),{filters:{category:'medications',kind:'fact'},metric:'patients',group:'',rank:'count'});
  assert.deepEqual(parse(examples[1]),{filters:{kind:'fact'},metric:'rows',group:'category',rank:'most'});
  assert.deepEqual(parse(examples[2]),{filters:{kind:'fact',category:'results',period:'2020–2026'},metric:'rows',group:'source',rank:'count'});
  assert.deepEqual(parse(examples[3]),{filters:{kind:'chunk'},metric:'rows',group:'period',rank:'count'});
  assert.equal(result('How many distinct patients are in the database?').evidence[0].patients,api.charts);
  assert.deepEqual(parse('How many distinct patients in the full cohort have at least one medication fact?'),parse(examples[0]));
  assert.equal(parse('How many MedicationRequest records are there?').filters.source,'MedicationRequest');
  assert.equal(parse('Count diagnostic reports between 2010 and 2019').filters.source,'DiagnosticReport');
  assert.equal(parse('Compare chart abstracts by period').metric,'rows');
});

test('unavailable concepts, qualifiers and dates never silently select a broader cohort',()=>{
  for(const q of ['How many patients have diabetes?', 'Which patients have allergies?',
    'How many patients without conditions?', 'How many patients have a current medication?',
    'How many patients have medication facts about aspirin?', 'Count female patients over 50',
    'Count records in 2024', 'Count facts from 2011-2019','How many facts about LDL?',
    'List all patients', 'SELECT * FROM record', 'John has a condition', 'Rank facts by source and by category'])
    assert.throws(()=>parse(q),Error,q);
});

test('the relay accepts only finite plans and never sends free text, names, credentials or SQL',async t=>{
  const plan=parse('Please show me the total number of distinct patients in the database');
  const claim={text:api.charts+' distinct patients have indexed records.',sources:[1]};
  const mock=t.mock.method(globalThis,'fetch',async()=>response([claim]));
  for(const invalid of [null,{...plan,question:'extra'}, {...plan,filters:{category:'diabetes'}},
    {...plan,rank:'any'}, {...plan,filters:{pid:'Patient/example'}},{...plan,group:'source;DELETE'}])
    await assert.rejects(answerPlan(invalid,api,key));
  await assert.rejects(answerPlan(plan,api,''));
  assert.equal(mock.mock.callCount(),0);
  const values=await answerPlan(plan,api,key);
  assert.deepEqual(values,[claim]);
  const [url,request]=mock.mock.calls[0].arguments;
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(request.credentials,'omit');
  assert.equal(request.redirect,'error');
  assert.equal(request.headers.Authorization,'Bearer '+key);
  assert.doesNotMatch(request.body,/dummy-research-key|Please show|archive_map|SELECT|Patient\/|pid|SQL/);
  const body=JSON.parse(request.body);
  assert.equal(body.model,'openrouter/free');
  const payload=JSON.parse(body.messages[1].content);
  assert.deepEqual(payload.evidence,[{number:1,label:'All matches',rows:api.query().rows,patients:api.charts}]);
  assert.match(answerHTML(values),/href="#rq-row-1"/);
});

test('wrong metric, wrong rank, fake counts and invalid references cannot be displayed as supported',()=>{
  const r=result('Which category has the most facts?');
  const top=r.evidence[1],other=r.evidence.at(-1);
  const claim={text:top.label+' has '+top.rows.toLocaleString('en-US')+' indexed rows.',sources:[2]};
  assert.deepEqual(verified({claims:[claim]},r),[claim]);
  for(const sources of [[],[0],[1],[2.1],['2'],[r.evidence.length+1],[2,1]])
    assert.throws(()=>verified({claims:[{...claim,sources}]},r));
  assert.throws(()=>verified({claims:[{text:other.rows+' rows',sources:[r.evidence.length]}]},r));
  for(const text of ['Unverified.',top.patients+' rows',top.rows+' distinct patients',top.rows+'%',top.rows+'.1 rows',
                    '-'+top.rows+' rows','999999999 rows',top.rows+' rows [1]'])
    assert.throws(()=>verified({claims:[{...claim,text}]},r));
});

test('result panels display SQL, visible row targets and the right key mode, including empty results',()=>{
  const r=result(examples[1]);
  const html=view(r);
  assert.match(html,/COUNT\(DISTINCT pid\)/);
  assert.match(html,/GROUP BY category/);
  assert.match(html,/id="rq-row-2"/);
  assert.match(html,/type="password"/);
  assert.doesNotMatch(view(r,true),/type="password"/);
  assert.match(view(r,true),/saved key/);
  const empty=resolve({filters:{kind:'abstract',period:'2020–2026'},group:'',metric:'rows',rank:'count'},api);
  assert.match(view(empty),/No indexed rows/);
  assert.doesNotMatch(view(empty),/Generate answer/);
  assert.doesNotMatch(answerHTML([{text:'<img src=x>',sources:[1]}]),/<img/);
});

test('upstream failures and malformed output reveal no key or provider response',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response(key,{status:429}));
  const plan=parse('How many patients?');
  await assert.rejects(answerPlan(plan,api,key),e=>!e.message.includes(key));
  mock.mock.mockImplementationOnce(async()=>response([{text:key+' '+api.charts,sources:[1]}]));
  await assert.rejects(answerPlan(plan,api,key),e=>!e.message.includes(key));
});
