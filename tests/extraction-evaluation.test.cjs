'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {replay,order}=require('../evaluation/extraction-replay.cjs');
const {score}=require('../evaluation/extraction-metrics.cjs');
const {citation,vector}=require('../evaluation/extraction-coverage.cjs');
const model=require('../backend/local-model.cjs');
const pid='Patient/demo';
const source='DiagnosticReport/current';
const date='2026-01-03';
const quote='Patient reported swelling.';
const reference={pid,source,date,versionId:'2',version:0,quote,start:0,end:quote.length,
  subject:'patient',assertion:'reported',claim:'Swelling was reported.',eventDate:null};
const ledger={cases:[{pid,role:'patient'}],population:[],facts:[reference]};
const good={...reference,focus:'swelling',version:1};
const snapshot={patients:[pid],jobs:[{pid,source,state:'complete',count:1}],observed:[good]};
test('coverage checks reject corrupt vectors, missing fields and displaced source pointers',()=>{
  const x=new Float32Array(384);
  assert.throws(()=>vector(x),/unnormalized/);
  x[0]=1;
  assert.equal(vector(x)[0],1);
  assert.throws(()=>vector(x.slice(1)),/invalid/);
  x[1]=NaN;
  assert.throws(()=>vector(x),/Corrupt/);
  const fields={body:quote,spans:[{path:'conclusion',start:0,end:quote.length}],parts:[{text:'final',paths:['status']}]};
  const sources=new Map([[source,{pid,version:1,n:fields,raw:{status:'final',conclusion:quote}}]]);
  const item={source,version:1,start:0,end:quote.length,text:quote,paths:['conclusion'],ai:true,model:model.model,focus:'swelling'};
  assert.equal(citation({pid},item,sources),'quotes');
  for(const patch of [{version:0},{start:1},{focus:'headache'},{text:'Unrelated'},{paths:['status']}]){
    assert.throws(()=>citation({pid},{...item,...patch},sources));
  }
  assert.throws(()=>citation({pid:'Patient/another'},item,sources),/foreign/);
  const field={source,version:1,text:'final',paths:['status']};
  assert.equal(citation({pid},field,sources),'typedFields');
  assert.throws(()=>citation({pid},{...field,paths:['missing']},sources),/No readable/);
  assert.throws(()=>citation({pid},{...field,paths:['conclusion']},sources),/No readable/);
});
test('an exact span match is an upper bound only until event meaning and time are adjudicated',()=>{
  const result=score(ledger,snapshot);
  assert.equal(result.summary.all.status,'untested');
  assert.equal(result.summary.all.adjudicated,null);
  assert.equal(result.summary.all.upperBound.recall,1);
  const review=result.adjudication;
  review.reviewer='test';
  review.decisions[0].eventSupported=true;
  assert.throws(()=>score(ledger,snapshot,review));
  review.decisions[0].eventDateCorrect=false;
  assert.equal(score(ledger,snapshot,review).summary.all.adjudicated.truePositives,0);
  review.decisions[0].eventDateCorrect=true;
  assert.equal(score(ledger,snapshot,review).summary.all.status,'passes metric');
  assert.throws(()=>score(ledger,{...snapshot,observed:[{...good,focus:'reported'}]},review),/different source/);
});
test('one-to-one matching counts extra mentions, unmatched subjects and assistant failures',()=>{
  const result=score(ledger,{...snapshot,observed:[good,good]});
  assert.equal(result.summary.all.upperBound.truePositives,1);
  assert.equal(result.summary.all.upperBound.precision,0.5);
  assert.equal(result.summary.all.diagnostics.extraPhrasesOnExactSpans,1);
  assert.equal(result.summary.all.status,'below target even before event review');
  for(const change of [{subject:'family'},{assertion:'negated'},{start:1},{versionId:'1'},{quote:'Swelling.'},{date:'2026-01-04'}]){
    const r=score(ledger,{...snapshot,observed:[{...good,...change}]});
    assert.equal(r.summary.all.upperBound.falsePositives,1);
    assert.equal(r.summary.all.upperBound.falseNegatives,1);
  }
  const gap=score(ledger,{...snapshot,jobs:[{pid,source,state:'failed'}],observed:[]});
  assert.equal(gap.summary.jobs.failed,1);
  assert.equal(gap.summary.all.upperBound.precision,null);
  assert.equal(gap.summary.all.upperBound.recall,0);
  assert.equal(gap.summary.all.diagnostics.withoutExactSpan,1);
  const mismatch=score(ledger,{...snapshot,observed:[{...good,assertion:'negated',subject:'family'}]});
  assert.deepEqual(mismatch.summary.all.diagnostics.mismatched,{subject:1,assertion:1,date:0});
  const split=score(ledger,{...snapshot,observed:[{...good,assertion:'negated'},{...good,subject:'family'}]});
  assert.equal(split.summary.all.diagnostics.splitAcrossPhrases,1);
  assert.equal(split.summary.all.upperBound.truePositives,0);
});
test('chronological and shuffled fixture replays yield matching ownership, histories, graph edges, text and normalized mentions',async t=>{
  const spy=t.mock.method(globalThis,'fetch',async()=>{throw Error('No network in replay')});
  const patient={resourceType:'Patient',id:'demo'};
  const subject={reference:pid};
  const encounter={resourceType:'Encounter',id:'visit',subject,period:{start:date},status:'finished'};
  const doc={resourceType:'DiagnosticReport',id:'current',effectiveDateTime:date,meta:{versionId:'1'},
    conclusion:'Patient reported cough.'};
  const prior={...doc,subject,encounter:{reference:'Encounter/visit'}};
  const current={...prior,meta:{versionId:'2'},conclusion:quote};
  const orphan={...doc,id:'orphan'},duplicate=structuredClone(orphan);
  const linked={...orphan,subject:{reference:'Patient/awaiting-demographics'},meta:{versionId:'2'}};
  const updates={history:[{prior,current}],intake:{orphan,duplicate,linked}};
  const list=[patient,encounter,prior,current,orphan,duplicate,linked];
  const responses=new Map();
  for(const r of [prior,current,orphan,linked]){
    const text=r.conclusion;
    const entry={start:0,end:text.length,quote:text,focus:r===current?'swelling':'cough',
      subject:'patient',category:'conditions',assertion:'reported',date};
    const id=createHash('sha256').update(JSON.stringify([r,text])).digest('hex');
    responses.set(id,{entries:[entry],models:[model.model],requests:1});
  }
  const control=await replay(list,updates,responses);
  assert.equal(control.replayedResponses,4);
  assert.equal(control.verified.modelFacts,2);
  assert.equal(control.verified.placeholders,1);
  assert.equal(control.verified.sourceLinks,2);
  assert.deepEqual(control.correctionTrace.map(x=>x.active),['1','2']);
  for(const seed of [7,19,42]){
    const arranged=order(list,seed);
    if(seed===7){arranged.splice(arranged.indexOf(current),1);arranged.unshift(current)}
    const result=await replay(arranged,updates,responses);
    if(seed===7){
      assert(result.correctionFirst);
      assert.deepEqual(result.correctionTrace.map(x=>x.active),['2','2']);
    }
    assert.deepEqual(result.verified,control.verified);
  }
  assert.equal(spy.mock.callCount(),0);
});
