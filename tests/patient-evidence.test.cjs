'use strict';
const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const original={fetch:globalThis.fetch,vectors:globalThis.WikiVectors};
globalThis.fetch=()=>{throw Error('No network in this suite');};
globalThis.WikiVectors={score:async()=>{throw Error('Use keyword fallback');},clear(){}};
after(()=>{globalThis.fetch=original.fetch;globalThis.WikiVectors=original.vectors;});
for(const part of ['wiki-text','ledger','source-body','measurements','graph','wiki-search','icons','views',
  'answers','ask-view','read-note','patient-scope','patient-index'])require('../dist/'+part+'.js');

const day='2018-11-23',pid='Patient/example',subject={reference:pid};
const patient={resourceType:'Patient',id:'example',name:[{text:'Example chart'}]};
const q='What other tests were on the same panel as my total cholesterol result on November 23, 2018?';
const obs=(id,label,value,date=day)=>({id,resourceType:'Observation',subject,code:{text:label},status:'final',
  effectiveDateTime:date,valueQuantity:{value,unit:'mg/dL'}});
const total=obs('tc','Total Cholesterol',173.81);
const ldl=obs('ldl','Low Density Lipoprotein',84);
const hdl=obs('hdl','High Density Lipoprotein',60);
const tg=obs('tg','Triglycerides',139);
const refs=ids=>ids.map(id=>({reference:'Observation/'+id}));
const report={resourceType:'DiagnosticReport',id:'panel',subject,effectiveDateTime:day,code:{text:'Lipid Panel'},
  status:'final',result:refs(['tc','tg','ldl','hdl'])};
const fixture=[total,ldl,hdl,tg,report,obs('other','Glucose',92),obs('may','Total Cholesterol',212,'2018-05-21')];
async function setup(records=fixture){
  const index=new PatientIndex();
  const {chart}=await index.sync([patient,...structuredClone(records)]);
  return {index,chart,query:s=>index.search(s,chart)};
}
const ids=s=>s.evidence.map(x=>x.source);
const expected=['Observation/tc','DiagnosticReport/panel','Observation/tg','Observation/ldl','Observation/hdl'];

test('the second ranking pass changes source order without changing verified panel membership',async t=>{
  const {query,index}=await setup();
  const baseline=await query(q);
  const previous=globalThis.PatientReranker;
  require('../dist/ranking.js');
  t.after(()=>{index.close();globalThis.PatientReranker=previous;delete globalThis.ChartRanking;});
  let observed;
  globalThis.PatientReranker={score:async(question,passages)=>{
    observed={question,passages};
    return passages.map((_,i)=>i);
  }};
  const result=await query(q);
  assert.equal(observed.question,q);
  assert.ok(observed.passages.length>1&&observed.passages.length<=20);
  assert.ok(observed.passages.every(p=>p.length>0&&!p.includes('Patient/example')));
  assert.equal(result.data.reranked,true);
  assert.deepEqual(result.data.hits.map(x=>x.bundle),baseline.data.hits.map(x=>x.bundle).reverse());
  assert.match(AskView.summary(result),/Rank \d+ → \d+/);
  assert.deepEqual(ids(result),expected);
  for(const bad of [async()=>[NaN],async()=>{throw Error('offline');}]){
    globalThis.PatientReranker={score:bad};
    const fallback=await query(q);
    assert.equal(fallback.data.reranked,false);
    assert.deepEqual(fallback.data.hits,baseline.data.hits);
    assert.deepEqual(ids(fallback),expected);
  }
  await assert.rejects(ChartRanking.apply(q,[{pid:'one'},{pid:'two'}]),/context/);
});

test('panel expands the FHIR references with clicked targets even if only the anchor ranked',async()=>{
  const {chart,query}=await setup();
  const result=await query(q);
  assert.deepEqual(ids(result),expected);
  assert.equal(result.evidence[1].text,'Lipid Panel · final');
  const oneHit=result.data.hits.filter(hit=>hit.bundle==='Observation/tc');
  assert.equal(oneHit.length,1);
  const state=AskView.build({hits:oneHit},pid,q,chart);
  assert.equal(state.data.hits.length,1);
  assert.equal(state.panel.linkedOnly,3);
  assert.deepEqual(ids(state),expected);
  assert.ok(!state.evidence.some(x=>x.text.includes('Glucose')));
  const html=AskView.summary(state);
  assert.match(html,/3 of 3 other results came from outside/);
  for(const [i,row] of state.evidence.entries()){
    assert.equal(state.targets[row.index].source,expected[i]);
    assert.ok(html.includes('data-a="evidence" data-id="'+row.index+'"'));
    assert.equal(row.patient,pid);
    assert.equal(row.version,chart.nodes.get(row.source).row.current);
  }
  const answer=AskView.answer(state,[{text:'Multiple results.',sources:[2,3,4,5]}]);
  assert.match(answer,/\[2\][\s\S]*\[3\][\s\S]*\[4\][\s\S]*\[5\]/);
  assert.match(AskView.form(state,q),/class="card askBox answerOptions" >/);
  assert.match(AskView.form(state,q,true),/class="card askBox answerOptions" open>/);
});

test('missing, ambiguous or unavailable links never imply a panel from a shared date',async()=>{
  for(const subset of [
    [total,ldl], [total,ldl,{...report,result:refs(['tc','lost'])}],
    [total,ldl,{...report,status:'cancelled'}], [total,ldl,{...report,status:'entered-in-error'}],
    [total,ldl,report,{...report,id:'another'}], [total,ldl,report,{...total,id:'duplicate'}],
    [total,{...ldl,status:'cancelled'},report]
  ]){
    const {query}=await setup(subset);
    const state=await query(q);
    assert.ok(state.notice);
    assert.equal(state.evidence.length,0);
    assert.ok(!state.panel);
    assert.equal(AskView.form(state,q,true),'');
  }
});

test('report text uses the precise stored passage, unavailable and repeated references stay out',async()=>{
  const narrative='One exact passage from the synthetic report.';
  const {query}=await setup([total,ldl,{...report,conclusion:narrative,result:refs(['tc','ldl','ldl','unknown'])}]);
  const state=await query(q);
  assert.deepEqual(ids(state),['Observation/tc','DiagnosticReport/panel','Observation/ldl']);
  assert.ok(state.panel.partial);
  assert.equal(state.evidence[1].text,narrative);
  assert.equal(state.evidence[1].start,0);
  assert.equal(state.evidence[1].end,narrative.length);
});

test('a large panel never exceeds 20 prompt rows and explicitly indicates omitted results',async()=>{
  const children=Array.from({length:25},(_,i)=>obs('x'+i,'Result '+i,100+i));
  const {query}=await setup([total,...children,{...report,result:refs(['tc',...children.map(x=>x.id)])}]);
  const state=await query(q);
  assert.equal(state.evidence.length,20);
  assert.equal(state.panel.others.length,18);
  assert.equal(state.panel.truncated,true);
  assert.match(AskView.summary(state),/additional entries/);
});

test('measurement identity, dates, topic aliases and missing allergy data constrain the exact answer preview',async t=>{
  t.mock.method(WikiVectors,'score',async(_,records)=>records.map(()=>0.99));
  const heart={resourceType:'Condition',id:'mi',subject,code:{text:'Myocardial infarction'},recordedDate:day};
  const rate={...obs('rate','Heart rate',80),valueQuantity:{value:80,unit:'bpm'}};
  const {query}=await setup([total,ldl,fixture.at(-1),heart,rate]);
  for(const date of ['Nov. 2018','November of 2018','November 23, 2018','11/23/2018','2018-11-23']){
    assert.deepEqual(ids(await query('What was my total cholesterol in '+date+'?')),['Observation/tc']);
  }
  assert.deepEqual(ids(await query('What about my LDL cholesterol?')),['Observation/ldl']);
  assert.deepEqual(ids(await query('Have I had a heart attack?')),['Condition/mi']);
  for(const question of ['What was my HDL cholesterol?', 'What allergies do I have?', 'Did I have a stroke?',
    'What was my LDL cholesterol in October 2023?', 'What was my total cholesterol on November 24, 2018?']){
    const state=await query(question);
    assert.ok(state.data.hits.length>0);
    assert.equal(state.evidence.length,0);
    assert.match(AskView.summary(state),/No confirmed match/);
    assert.match(AskView.listHTML(state),/may be unrelated/);
    assert.equal(AskView.form(state,question),'');
  }
});

test('non-HDL and ratio questions cannot substitute individual cholesterol values',async()=>{
  const {query}=await setup([total,obs('ldl','LDL cholesterol',84),obs('hdl','HDL cholesterol',60)]);
  for(const term of ['non-HDL cholesterol','non‑HDL cholesterol','VLDL cholesterol','LDL cholesterol ratio','LDL/HDL']){
    const question='What was my '+term+'?';
    const state=await query(question);
    assert.ok(state.data.hits.length>0,term);
    assert.deepEqual(ids(state),[],term);
    assert.match(AskView.summary(state),/No confirmed match/);
    assert.equal(AskView.form(state,question,true),'');
  }
  assert.deepEqual(ids(await query('What was my HDL cholesterol?')),['Observation/hdl']);
});

const visit={resourceType:'Encounter',id:'lab',subject,period:{start:day},status:'finished',type:[{text:'Lab visit'}]};
const otherVisit={...visit,id:'other',type:[{text:'Office visit'}]};
const encounter={reference:'Encounter/lab'};
const visitQuestion='Which visit explains my LDL cholesterol test result?';

test('visit questions follow direct and report references and cite a shared encounter once',async()=>{
  for(const records of [
    [{...ldl,encounter}],
    [ldl,{...report,encounter}],
    [{...ldl,encounter},{...report,encounter}]
  ]){
    const {query}=await setup([visit,otherVisit,...records]);
    const state=await query(visitQuestion);
    assert.deepEqual(ids(state),['Observation/ldl','Encounter/lab']);
    const target=state.targets[state.evidence[1].index];
    assert.equal(target.id,'Encounter/lab');
    const html=AskView.summary(state);
    assert.match(html,/Result and linked visit/);
    assert.ok(html.includes('data-a="evidence" data-id="'+target.index+'"'));
    assert.doesNotMatch(html,/Office visit/);
  }
});

test('a visit needs one matching result and an unambiguous, available encounter',async()=>{
  for(const records of [
    [ldl,visit],
    [{...ldl,encounter},{...visit,status:'cancelled'}],
    [ldl,visit,{...report,encounter,status:'cancelled'}],
    [{...ldl,encounter},visit,otherVisit,{...report,encounter:{reference:'Encounter/other'}}]
  ]){
    const {query}=await setup(records);
    const state=await query(visitQuestion);
    assert.ok(state.notice);
    assert.deepEqual(ids(state),[]);
    assert.equal(AskView.form(state,visitQuestion,true),'');
  }
  const {query}=await setup([{...ldl,encounter},visit,obs('prior','LDL cholesterol',92,'2018-05-21')]);
  assert.deepEqual(ids(await query(visitQuestion)),[]);
  const dated=await query('Which encounter was linked to my LDL cholesterol on November 23, 2018?');
  assert.deepEqual(ids(dated),['Observation/ldl','Encounter/lab']);
});

test('an empty filter keeps the unrelated results selector available to reset',async()=>{
  const {query}=await setup([obs('ldl','LDL cholesterol',84)]);
  const state=await query('What was my HDL cholesterol?');
  assert.ok(state.notice);
  const filtered=AskView.listHTML(state,'chunk');
  assert.match(filtered,/<details[^>]* open>/);
  assert.match(filtered,/id="record-filter"/);
  assert.match(filtered,/No matching records in this selection/);
  assert.match(AskView.listHTML(state,''),/LDL cholesterol/);
});

test('only the local service receives source identifiers for link verification',async t=>{
  const {index,query}=await setup();
  const state=await query(q);
  const claims={claims:[]};
  const rows=Ledger.ingest([],[patient,...fixture]).rows;
  const mock=t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(url.includes('openrouter.ai')){
      assert.doesNotMatch(opts.body,/Observation\/|DiagnosticReport\/|Example chart/);
      return Response.json({choices:[{message:{content:JSON.stringify(claims)}}]});
    }
    switch(url){
      case '/api/patient/open':return Response.json({pid,session:'local-test'});
      case '/api/patient/chart':return Response.json({pid,rows});
      case '/api/patient/search':return Response.json({hits:state.data.hits});
      case '/api/patient/ask':
        assert.deepEqual(JSON.parse(opts.body).panel,expected);
        return Response.json(claims);
      default:throw Error('Unexpected URL');
    }
  });
  await index.answer(q,state,'test-key');
  const local=new PatientIndex(true);
  const {chart}=await local.sync([patient,...fixture]);
  const result=await local.search(q,chart);
  await local.answer(q,{...result,localModel:true},'');
  assert.equal(mock.mock.callCount(),5);
});

test('the local SQLite session verifies every result against the report before passing evidence to inference',async t=>{
  const {PatientSessions}=require('../backend/patient.cjs');
  const model=require('../backend/local-model.cjs');
  const service=new PatientSessions({localModel:true,workers:()=>({close(){}})});
  t.after(()=>service.shutdown());
  const call=t.mock.method(model,'patient',async(question,rows,panel)=>{
    assert.equal(question,q);
    assert.equal(rows.length,5);
    assert.equal(panel,true);
    assert.doesNotMatch(JSON.stringify(rows),/Observation\/|DiagnosticReport\/|Example chart/);
    return {claims:[]};
  });
  const {session}=await service.request('open',{list:[patient,...fixture]});
  const {query}=await setup();
  const state=await query(q);
  const body={question:q,scope:'chart',panel:ids(state),evidence:state.evidence.map(WikiAnswers.excerpt)};
  await service.request('ask',body,session);
  // The unrelated reading exists in this same chart on this same date.
  // It cannot be linked by replacing either a source id or the corresponding fact.
  const other=structuredClone(body);
  other.panel[2]='Observation/other';
  other.evidence[2].text='Glucose — 92 mg/dL (final)';
  await assert.rejects(service.request('ask',other,session),/request/);
  const swapped=structuredClone(body);
  swapped.evidence.reverse();
  await assert.rejects(service.request('ask',swapped,session),/request/);
  assert.equal(call.mock.callCount(),1);
});
