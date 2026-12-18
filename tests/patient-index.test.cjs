'use strict';
const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const original={fetch:globalThis.fetch, vectors:globalThis.WikiVectors};
globalThis.fetch=async()=>{throw Error('Network access is disabled for this suite');};
globalThis.WikiVectors={score:async()=>{throw Error('Model unavailable');},clear(){}};
after(()=>{
  globalThis.fetch=original.fetch;
  if(original.vectors)globalThis.WikiVectors=original.vectors;
  else delete globalThis.WikiVectors;
});
for(const module of ['wiki-text','ledger','source-body','measurements','graph','wiki-search','icons','views',
  'answers','ask-view','read-note','patient-scope','patient-index'])require('../dist/'+module+'.js');

const id='fixture-a',pid='Patient/'+id,foreign='fixture-b',other='Patient/'+foreign;
const question='wheezing',token='session-only-test-token',dummy='dummy-provider-key';
const owner=who=>({reference:'Patient/'+who});
const patient=(who=id)=>({resourceType:'Patient',id:who,name:[{text:'Local display '+who}]});
const report=(i=0,who=id)=>({resourceType:'DiagnosticReport',id:'report-'+i,status:'final',
  subject:owner(who),effectiveDateTime:'2026-12-16',conclusion:'Patient denies wheezing in example '+i+'.'});
const list=(count=1,who=id)=>[patient(who),...Array.from({length:count},(_,i)=>report(i,who))];
const signal=()=>new AbortController().signal;
const answer={text:'The report denies wheezing.',sources:[1]};
const response=content=>Response.json({model:'test/fixture',choices:[{finish_reason:'stop',message:{content:JSON.stringify(content)}}]});
const stateFor=(index,g)=>index.search(question,g,()=>{},signal());

test('PatientScope verifies supported ownership, rejects duplicate resources and catches nested chart conflicts',()=>{
  assert.equal(PatientScope.validate(list()),pid);
  for(const reference of [pid,'/'+pid,'https://r4.smarthealthit.org/'+pid+'/_history/3']){
    assert.ok(PatientScope.matches({...report(),subject:{reference}},id));
  }
  for(const type of ['Immunization','AllergyIntolerance']){
    const r={resourceType:type,id:'x',patient:owner(id)};
    assert.ok(PatientScope.matches(r,id));
    assert.equal(PatientScope.matches({...r,patient:undefined,subject:owner(id)},id),false);
  }
  for(const r of [
    patient(foreign),report(1,foreign),{...report(),subject:undefined},
    {...report(),id:'..'},{...report(),resourceType:'Note'},
    {...report(),subject:{reference:'https://other.invalid/'+pid}},
    {...report(),patient:owner(foreign)},
    {...report(),contained:[patient(foreign)]},
    {...report(),extension:[{valueReference:owner(foreign)}]},
    {...report(),contained:[{resourceType:'Observation',subject:owner(foreign)}]}
  ])assert.equal(PatientScope.matches(r,id),false);
  for(const input of [null,[],[report(),patient()],list().concat(patient()),list().concat(report()),
    [patient(),report(1,foreign)], [patient(),patient(foreign)], [patient('..')]])
    assert.throws(()=>PatientScope.validate(input),/context/);
});

test('an invalid or changed patient cannot reach local transport or replace a browser chart',async t=>{
  const transport=t.mock.method(globalThis,'fetch');
  const remote=new PatientIndex(true);
  await assert.rejects(remote.sync([patient(),report(1,foreign)]),/context/);
  const browser=new PatientIndex();
  const {chart}=await browser.sync(list());
  await assert.rejects(browser.sync(list(1,foreign)),/context/);
  await assert.rejects(browser.sync([patient(),{...report(),contained:[patient(foreign)]}]),/context/);
  const wrong=ChartGraph.build(Ledger.ingest([],list(1,foreign)).rows,other);
  await assert.rejects(stateFor(browser,wrong),/context/);
  assert.equal((await browser.chart()).chart.patient.key,chart.patient.key);
  assert.equal(transport.mock.callCount(),0);
  browser.close();
});

test('browser retrieval caps distinct sources and answer evidence at 20, preserving exact excerpts',async t=>{
  const index=new PatientIndex();
  const {chart}=await index.sync(list(29));
  const s=await stateFor(index,chart);
  assert.equal(s.scope,pid);
  assert.equal(s.data.semantic,false);
  assert.equal(s.data.hits.length,20);
  assert.equal(new Set(s.data.hits.map(h=>h.bundle)).size,20);
  assert.equal(s.evidence.length,20);
  for(const item of s.evidence){
    assert.equal(item.patient,pid);
    assert.equal(item.alias,'P1');
    const n=chart.nodes.get(item.source);
    assert.equal(item.version,n.row.current);
    assert.equal(n.body.slice(item.start,item.end),item.text);
  }
  const request=t.mock.method(globalThis,'fetch',async()=>response({claims:[answer]}));
  for(const bad of [
    {...s,scope:other},{...s,scope:null},{...s,evidence:s.evidence.concat(s.evidence[0])},
    {...s,evidence:[{...s.evidence[0],patient:other}]},
    {...s,evidence:[{...s.evidence[0],alias:'P2'}]}
  ])await assert.rejects(index.answer(question,bad,dummy,signal()),/context/);
  assert.equal(request.mock.callCount(),0);
  assert.deepEqual(await index.answer(question,s,dummy,signal()),[answer]);
  const [url,opts]=request.mock.calls[0].arguments;
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(opts.headers.Authorization,'Bearer '+dummy);
  assert.equal(opts.redirect,'error');
  assert.equal(opts.credentials,'omit');
  assert.doesNotMatch(opts.body,/fixture-[ab]|report-\d|Local display|dummy-provider-key|session-only-test-token|Patient\/|DiagnosticReport\//);
  const payload=JSON.parse(opts.body);
  assert.equal(payload.model,'openrouter/free');
  assert.deepEqual(JSON.parse(payload.messages[1].content),{question,evidence:s.evidence.map(
    ({alias,date,kind,text},i)=>({number:i+1,alias,date,kind,text}))});
  index.close();
});

test('separate browser indexes rank only their own passages and reject evidence from each other',async t=>{
  const first=new PatientIndex(),second=new PatientIndex();
  const a=await first.sync(list());
  const b=await second.sync([patient(foreign),{...report(0,foreign),conclusion:'A separate marker.'}]);
  const seen=[];
  t.mock.method(WikiVectors,'score',async(q,records)=>{
    seen.push(new Set(records.map(r=>r.source.owner)));
    return records.map(r=>Number(r.text.includes(q)));
  });
  const result=await stateFor(first,a.chart);
  assert.ok(result.data.semantic);
  assert.deepEqual(seen,[new Set([pid])]);
  await assert.rejects(second.answer(question,result,dummy,signal()),/context/);
  const otherResult=await second.search('marker',b.chart,null,signal());
  assert.ok(otherResult.evidence.every(x=>x.patient===other&&!x.text.includes('wheezing')));
  assert.deepEqual(seen[1],new Set([other]));
  first.close();second.close();
});

test('browser extraction sends only source sentences and reuses labels only for an unchanged report',async t=>{
  const index=new PatientIndex(),raw=list();
  const mock=t.mock.method(globalThis,'fetch',async()=>response({
    entries:[{sentence:1,quote:raw[1].conclusion,focus:'wheezing',subject:'patient',assertion:'negated',category:'conditions'}]
  }));
  const initial=await index.sync(raw);
  assert.equal(initial.stats.extractions.pending,1);
  assert.equal(mock.mock.callCount(),0);
  await index.extract(dummy);
  assert.equal(index.browserAI,true);
  const view=await index.chart();
  assert.equal(view.stats.extractions.complete,1);
  assert.equal(view.stats.modelFacts,1);
  const fact=view.chart.facts.find(f=>f.ai);
  assert.equal(fact.text,raw[1].conclusion);
  assert.equal(fact.assertion,'negated');
  const opts=mock.mock.calls[0].arguments[1];
  const body=JSON.parse(opts.body);
  assert.doesNotMatch(opts.body,/fixture-a|Local display|report-0|dummy-provider-key/);
  assert.deepEqual(JSON.parse(body.messages[1].content),{sentences:[{sentence:1,quote:raw[1].conclusion}]});
  assert.equal((await index.sync(structuredClone(raw))).stats.modelFacts,1);
  assert.equal(mock.mock.callCount(),1);
  const changed=await index.sync([patient(),{...report(),conclusion:''}]);
  assert.equal(changed.stats.modelFacts,0);
  assert.equal(changed.chart.facts.some(f=>f.ai),false);
  index.close();
  assert.equal(index.browserAI,false);
  await assert.rejects(index.chart(),/expired/);
});

test('signing out cancels extraction and prevents another document request or a late chart',async t=>{
  const index=new PatientIndex();
  await index.sync(list(3));
  const started=Promise.withResolvers();
  const mock=t.mock.method(globalThis,'fetch',async(_,opts)=>{
    started.resolve(opts.signal);
    return new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true}));
  });
  const running=index.extract(dummy);
  const pending=await started.promise;
  index.close();
  assert.equal(pending.aborted,true);
  await running;
  assert.equal(mock.mock.callCount(),1);
  assert.equal(index.browserAI,false);
  await assert.rejects(index.chart(),/expired/);
  await assert.rejects(index.sync(list()),/context|expired/);
});

test('late browser vector results are discarded on sign out',async t=>{
  const index=new PatientIndex(),{chart}=await index.sync(list());
  const scoring=Promise.withResolvers();
  t.mock.method(WikiVectors,'score',()=>scoring.promise);
  const search=stateFor(index,chart);
  index.close();
  scoring.resolve(chart.records.map(()=>1));
  await assert.rejects(search,/expired|context/);
});

test('a browser answer is cancelled at sign out even if the provider replies successfully',async t=>{
  const index=new PatientIndex();
  const {chart}=await index.sync(list());
  const state=await stateFor(index,chart);
  const deferred=Promise.withResolvers();
  const mock=t.mock.method(globalThis,'fetch',()=>deferred.promise);
  const work=index.answer(question,state,dummy,signal());
  assert.equal(mock.mock.callCount(),1);
  const request=mock.mock.calls[0].arguments[1];
  index.close();
  assert.equal(request.signal.aborted,true);
  deferred.resolve(response({claims:[answer]}));
  await assert.rejects(work,/expired|context|abort/i);
});

test('refresh invalidates a pending search even when the patient ID is unchanged',async t=>{
  const index=new PatientIndex();
  const {chart}=await index.sync(list());
  const scoring=Promise.withResolvers();
  t.mock.method(WikiVectors,'score',()=>scoring.promise);
  const pending=stateFor(index,chart);
  const next=await index.sync([patient(),{...report(),conclusion:'Revised note.'}]);
  scoring.resolve(chart.records.map(()=>1));
  await assert.rejects(pending,/expired|context/);
  assert.equal(next.chart.nodes.get('DiagnosticReport/report-0').body,'Revised note.');
  index.close();
});

const localRows=()=>Ledger.ingest([],list()).rows;
const localHit=()=>({pid,name:'Test',bundle:'DiagnosticReport/report-0',kind:'chunk',via:'Keyword',
  rid:'DiagnosticReport/report-0',evidence:[{source:'DiagnosticReport/report-0',id:'DiagnosticReport/report-0',
    version:0,kind:'Report',text:report().conclusion,start:0,end:report().conclusion.length,date:'2026-12-16'}]});
function transport(t,overrides={}){
  const calls=[];
  const handlers={open:()=>({pid,session:token}),chart:()=>({pid,rows:localRows(),keySaved:true}),
    search:()=>({hits:[localHit()]}),ask:()=>({claims:[answer]}),close:()=>({}),...overrides};
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.match(url,/^\/api\/patient\/(open|chart|sync|search|ask|close)$/);
    const action=url.split('/').at(-1),body=JSON.parse(opts.body);
    calls.push({action,body,opts});
    assert.equal(opts.headers['X-Clearleaf-Session'],action==='open'?undefined:token);
    assert.equal(opts.cache,'no-store');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.referrerPolicy,'no-referrer');
    assert.ok(!opts.body.includes(token));
    return Response.json(await handlers[action](body));
  });
  return calls;
}

test('local retrieval ignores stale evidence, rejects foreign bundles, and sends only a scoped saved-key prompt',async t=>{
  let hits=[localHit(),localHit()];
  const calls=transport(t,{search:()=>({hits})});
  const index=new PatientIndex(true);
  const {chart,keySaved}=await index.sync(list());
  const s=await stateFor(index,chart);
  assert.equal(s.data.hits.length,1);
  const q=calls.find(c=>c.action==='search');
  assert.deepEqual(q.body,{question});
  assert.deepEqual(await index.answer(question,{...s,keySaved},'',signal()),[answer]);
  const ask=calls.find(c=>c.action==='ask').body;
  assert.deepEqual(ask,{question,scope:'chart',evidence:s.evidence.map(WikiAnswers.excerpt)});
  assert.doesNotMatch(JSON.stringify(ask),/fixture-a|Local display|report-0|session-only-test-token/);
  hits=[localHit()];
  hits[0].evidence[0].version=9;
  assert.equal((await stateFor(index,chart)).evidence.length,0);
  hits=[{...localHit(),pid:other}];
  await assert.rejects(stateFor(index,chart),/context/);
  hits=[{...localHit(),bundle:'DiagnosticReport/foreign'}];
  await assert.rejects(stateFor(index,chart),/context/);
  index.close();
  assert.equal(calls.at(-1).action,'close');
  assert.equal(calls.at(-1).opts.keepalive,true);
});

test('local chart reads reject mixed owners, historical versions, manually linked or relabeled rows',async t=>{
  let rows=localRows();
  transport(t,{chart:()=>({pid,rows})});
  const index=new PatientIndex(true);
  await index.sync(list());
  for(const corrupt of [
    r=>{r[1].versions[0].raw.subject=owner(foreign);},
    r=>{r[1].versions.push(r[1].versions[0]);},
    r=>{r[1].link={patient:pid};},
    r=>{r[1].key='DiagnosticReport/not-this-source';}
  ]){
    rows=structuredClone(localRows());
    corrupt(rows);
    await assert.rejects(index.chart(),/context/);
  }
  index.close();
});

test('a late open after sign-out immediately closes the returned handle without reading the chart',async t=>{
  const pending=Promise.withResolvers();
  const calls=transport(t,{open:()=>pending.promise});
  const index=new PatientIndex(true);
  const opening=index.sync(list());
  index.close();
  pending.resolve({pid,session:token});
  await assert.rejects(opening,/expired/);
  assert.deepEqual(calls.map(c=>c.action),['open','close']);
});

for(const action of ['search','ask']){
  test('sign out discards a late local '+action+' response even when transport ignores cancellation',async t=>{
    const deferred=Promise.withResolvers();
    transport(t,{[action]:()=>deferred.promise});
    const index=new PatientIndex(true);
    const {chart}=await index.sync(list());
    const work=action==='search'?stateFor(index,chart):
      index.answer(question,{...await stateFor(index,chart),keySaved:true},'',signal());
    index.close();
    deferred.resolve(action==='search'?{hits:[localHit()]}:{claims:[answer]});
    await assert.rejects(work,/context|expired|abort/i);
  });
}
