'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const previous=globalThis.WikiVectors;
globalThis.WikiVectors={score:async()=>null,clear(){}};
test.after(()=>{if(previous)globalThis.WikiVectors=previous;else delete globalThis.WikiVectors;});
for(const name of ['wiki-text','ledger','source-body','measurements','graph','wiki-search','icons','views',
  'answers','ask-view','patient-scope','patient-index'])require('../dist/'+name+'.js');
const ClearleafHistories=require('../dist/histories.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const event=target=>({target,preventDefault(){}});

// Exercise the real graph, in-browser keyword search and evidence assembly.
// The mock answer never contacts a model provider.
async function story(hash){
  const el={},attempts=[],events={},searches=[];
  const node=()=>({setAttribute(){},close(){},replaceChildren(){this.innerHTML='';}});
  for(const id of ['atlas','treatment','infection','title','context','intro','ask','search','question','alternate',
    'original','source','history','who','status','mode','results'])el[id]=node();
  el.ask.insertAdjacentHTML=()=>{
    el.scope={value:'linked'};el['scope-note']=node();
    el['visit-scope']={remove(){delete el.scope;delete el['scope-note'];delete el['visit-scope'];}};
  };
  Object.defineProperty(el.results,'innerHTML',{get(){return this.html||'';},set(html){
    this.html=html;
    delete el.generate;delete el.answer;delete el.key;
    if(html.includes('id="generate"')){
      const button={};
      el.generate={querySelector:()=>button};el.key={value:''};el.answer=node();
    }
  }});
  class Index extends PatientIndex{
    constructor(local){assert.equal(local,false);super(false);}
    async search(...args){searches.push(args[3]);return super.search(...args);}
    async answer(question,state,key,signal){
      attempts.push({question,signal});
      await tick();return [{text:'Test draft',sources:[1]}];
    }
  }
  const location={hash,hostname:'example.invalid'};
  const context={Views,ChartGraph,ClearleafHistories,PatientIndex:Index,AbortController,location,
    document:{getElementById:id=>el[id],addEventListener(){}},
    window:{addEventListener:(name,fn)=>{events[name]=fn;}},setTimeout(){},clearTimeout(){}};
  runInNewContext(readFileSync(require.resolve('../dist/stories.js'),'utf8'),context);
  await tick();
  return {el,attempts,searches,events,location,search:()=>el.ask.onsubmit(event(el.ask))};
}
test('hosted Mara demo matches the OpenRouter notes and returns both original passages without a key',async()=>{
  const {el,search,attempts}=await story('#atlas');
  const {notes}=require('../evaluation/atlas-fixture.cjs');
  assert.equal(el.who.textContent,'Mara Lake');
  await search();
  for(const [date,label,body] of notes){
    assert.ok(el.history.innerHTML.includes(label));
    assert.ok(el.results.innerHTML.includes(date)&&el.results.innerHTML.includes(body));
  }
  assert.equal(attempts.length,0);
});
test('linked and whole-chart selection identify the visit boundary on the same operation',async()=>{
  const {el,search,location,events}=await story('#infection');
  assert.match(el.history.innerHTML,/Outside selected visits<\/span><b>Preoperative exam/);
  assert.equal(el.history.innerHTML.match(/Linked visit/g).length,4);
  await search();
  assert.match(el.results.innerHTML,/Visit linked to procedure/);
  assert.doesNotMatch(el.results.innerHTML,/skin over the right knee was intact/);
  el.scope.value='chart';el.scope.onchange();
  assert.equal(el.results.innerHTML,'');
  assert.doesNotMatch(el.history.innerHTML,/Outside selected visits/);
  el.question.value='What did the preoperative exam say about the left shin and right knee?';
  await search();
  assert.match(el.results.innerHTML,/skin over the right knee was intact/);
  location.hash='#treatment';await events.hashchange();
  assert.equal(el.scope,undefined);assert.equal(el.results.innerHTML,'');
});
test('editing a question clears the old key, aborts pending work and prevents stale form reuse',async()=>{
  const {el,search,attempts,searches}=await story('#treatment');
  const pending=search();
  el.question.value='What did June stop taking?';el.question.oninput();
  assert.equal(searches[0].aborted,true);
  await pending;
  assert.equal(el.results.innerHTML,'');
  assert.equal(el.search.disabled,false);
  await search();
  const old=el.generate,key=el.key;
  key.value='placeholder';
  el.question.value='What did June never pick up?';el.question.oninput();
  assert.equal(key.value,'');
  await search();
  await old.onsubmit(event(old));
  assert.equal(attempts.length,0);
  const draft=el.generate.onsubmit(event(el.generate));
  assert.equal(attempts.length,1);
  assert.equal(attempts[0].question,el.question.value);
  el.question.value='';el.question.oninput();
  assert.equal(attempts[0].signal.aborted,true);
  await draft;
  assert.equal(el.results.innerHTML,'');
});
test('generation rechecks the current text even if a scripted edit skipped the input event',async()=>{
  const {el,search,attempts}=await story('#treatment');
  await search();
  el.question.value='Replaced';
  await el.generate.onsubmit(event(el.generate));
  assert.equal(attempts.length,0);
  assert.equal(el.results.innerHTML,'');
});
