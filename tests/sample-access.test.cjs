'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {fixtures} = require('../google/fixtures.cjs');
const histories = require('../dist/histories.js');
for (const name of ['source-only','note-rag','runtime-notes']) require('../dist/'+name+'.js');
const script = fs.readFileSync(require.resolve('../dist/sample-access.js'),'utf8');
const root = 'https://jhffmn82.github.io/clearleaf/';
const deployment = 'https://script.google.com/macros/s/test_Id-123/exec';
const question = 'What happened at my follow-up?';
const claims = [{text:'The chart describes follow-up.',sources:[2,1]}];
const success = {answer:JSON.stringify({claims})};

function page({url=root,endpoint=deployment,reply=async () => success}={}) {
  const calls = [];
  const context = {
    location:new URL(url),ClearleafDemoEndpoint:endpoint,ClearleafHistories:structuredClone(histories),
    structuredClone,AbortSignal,NoteGraph,WikiAnswers,
    fetch:async (url,init) => {
      calls.push({url,init});
      const data = await reply();
      if (data instanceof Response) return data;
      return {ok:true,json:async () => data};
    }
  };
  vm.runInNewContext(script,context);
  return {api:context.SampleAccess,calls,context};
}

// Use the same browser search state the patient portal hands the adapter.
// Deterministic scores exercise every document, including structured rows.
async function search(api,id='atlas',q=question) {
  const data = api.get(id);
  const before = globalThis.WikiVectors;
  globalThis.WikiVectors = {clear(){},score:async (_q,rows) => rows.map(() => .9)};
  const index = new NoteIndex();
  try {
    const {chart} = await index.sync([data.patient,...data.resources]);
    return await index.search(q,chart);
  } finally {
    index.close();
    if (before === undefined) delete globalThis.WikiVectors;
    else globalThis.WikiVectors = before;
  }
}

test('only the three public cases are addressable and display copies never mutate the allowlist',() => {
  const {api,context,calls} = page();
  assert.equal(script,fs.readFileSync(require.resolve('../docs/sample-access.js'),'utf8'));
  for (const id of ['patient','population','constructor','__proto__','ATLAS',null,undefined,['atlas']])
    assert.equal(api.get(id),null);
  assert.deepEqual(api.get('treatment'),histories.patient);
  assert.deepEqual(api.get('infection'),histories.infection);
  api.get('atlas').resources.length = 0;
  context.ClearleafHistories.atlas.patient.id = 'foreign';
  assert.deepEqual(api.get('atlas'),histories.atlas);
  assert.equal(calls.length,0);
});

test('shared service requires the precise production portal origin, path and Apps Script URL',async () => {
  for (const suffix of ['','index.html','?sample=atlas','index.html#treatment'])
    assert.equal(page({url:root+suffix}).api.hosted(),true);
  for (const settings of [
    ...['http://jhffmn82.github.io/clearleaf/','https://jhffmn82.github.io.example/clearleaf/',
      'http://127.0.0.1:4176/','https://fork.github.io/clearleaf/',root+'stories.html',root+'provider.html',
      root+'index.html/','https://jhffmn82.github.io/other/'].map(url => ({url})),
    ...['',null,{},deployment+'?key=x',deployment+'#fragment',deployment+'/',deployment.replace('/exec','/dev'),
      deployment.replace('google.com','google.com.example'),deployment.replace('https:','http:')].map(endpoint => ({endpoint}))
  ]) {
    const {api,calls} = page(settings);
    assert.equal(api.hosted(),false);
    await assert.rejects(api.answer('atlas',question,await search(api)),/published Clearleaf portal/);
    assert.equal(calls.length,0);
  }
});

test('ordered source IDs match the generated Google cases and only the three allowed fields leave the tab',async () => {
  const allowed = fixtures();
  for (const id of ['atlas','infection','treatment']) {
    const {api,calls} = page();
    const state = await search(api,id);
    assert.equal(state.evidence.length,Object.keys(allowed[id]).length);
    const result = await api.answer(id,question,state,new AbortController().signal);
    assert.deepEqual(result,claims);
    assert.equal(calls.length,1);
    const [{url,init}] = calls;
    assert.equal(url,deployment);
    assert.equal(init.method,'POST');
    assert.equal(init.cache,'no-store');
    assert.equal(init.credentials,'omit');
    assert.equal(init.referrerPolicy,'no-referrer');
    assert.deepEqual(Object.keys(init.headers),['Content-Type']);
    assert.match(init.headers['Content-Type'],/^text\/plain/);
    assert.deepEqual(JSON.parse(init.body),{caseId:id,question,sources:state.evidence.map(x => x.id)});
    for (const x of state.evidence) {
      assert.deepEqual(allowed[id][x.id],{date:x.date,kind:x.kind,text:x.text});
      assert.ok(!init.body.includes(x.text));
    }
  }
});

test('invalid cases, mismatched questions, crossed chart ownership, duplicate IDs and altered text fail before fetch',async () => {
  const {api,calls} = page();
  const state = await search(api);
  const other = await search(api,'infection');
  for (const id of ['infection','unknown','__proto__']) await assert.rejects(api.answer(id,question,state));
  for (const text of [' ','a'.repeat(481),'A changed question',null]) await assert.rejects(api.answer('atlas',text,state));
  for (const alter of [
    s => {s.scope=other.scope;},s => {s.evidence=[];},s => {s.evidence=new Array(1);},
    s => {s.evidence=Array(21).fill(s.evidence[0]);},
    s => {s.evidence[1]={...s.evidence[0],index:1};},
    s => {s.evidence[0]=other.evidence[0];},
    s => {s.targets[0]=other.targets[0];},s => {s.targets[0].text='Different excerpt';},
    s => {s.targets[0].start++;},s => {s.evidence.reverse();}
  ]) {
    const changed = structuredClone(state);
    alter(changed);
    await assert.rejects(api.answer('atlas',question,changed),/sample chart/);
  }
  for (const change of [{patient:other.scope},{owner:other.scope},{alias:'P2'},{version:1},{kind:'Observation'},
    {type:'Procedure'},{source:'DocumentReference/unknown'},{id:'Patient/other'},{date:'1999-09-01'},{text:'Arbitrary text'}]) {
    const changed = structuredClone(state);
    Object.assign(changed.evidence[0],change);
    await assert.rejects(api.answer('atlas',question,changed),/sample chart/);
  }
  assert.equal(calls.length,0);
});

test('maps quota, service and citation failures without echoing upstream information or retrying',async () => {
  for (const [reply,expected] of [
    [() => ({error:'limit'}),/OpenRouter is limiting/],
    [() => ({error:'invalid'}),/sample chart/],
    [() => ({error:'unverified'}),/citation/],
    [() => ({error:'secret-provider-response'}),/temporarily unavailable/],
    [() => new Response('secret-provider-response',{status:429}),/temporarily unavailable/],
    [() => { throw Error('secret-provider-response'); },/temporarily unavailable/],
    [() => ({answer:'secret-provider-response'}),/citation/],
    [() => ({answer:JSON.stringify({claims:[{text:'Invalid.',sources:[21]}]})}),/citation/],
    [() => ({answer:JSON.stringify({claims:[{text:'It was 987 mg.',sources:[1]}]})}),/citation/]
  ]) {
    const {api,calls} = page({reply});
    await assert.rejects(api.answer('atlas',question,await search(api)),error => {
      assert.match(error.message,expected);
      assert.doesNotMatch(error.message,/secret-provider-response/);
      return true;
    });
    assert.equal(calls.length,1);
  }
});

test('a canceled, stale or reordered request cannot publish an answer for another chart',async () => {
  for (const mode of ['cancel','navigate','change']) {
    const controller = new AbortController();
    const {api,context,calls} = page({reply:async () => {
      if (mode === 'cancel') controller.abort();
      if (mode === 'navigate') context.location.pathname = '/elsewhere/';
      if (mode === 'change') state.evidence.reverse();
      return success;
    }});
    const state = await search(api);
    await assert.rejects(api.answer('atlas',question,state,controller.signal),mode === 'cancel' ? {name:'AbortError'} : /sample chart/);
    assert.equal(calls.length,1);
    if (mode === 'cancel') {
      assert.equal(calls[0].init.signal.aborted,true);
      await assert.rejects(api.answer('atlas',question,state,controller.signal),{name:'AbortError'});
      assert.equal(calls.length,1);
    }
  }
});
