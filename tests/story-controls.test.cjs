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
async function story(hash,{config,error}={}){
  const el={},attempts=[],events={},searches=[],requests=[],localModes=[];
  const node=()=>({value:'',textContent:'',setAttribute(){},close(){this.open=false;},showModal(){this.open=true;},
    focus(){this.focused=true;},replaceChildren(){this.innerHTML='';}});
  for(const id of ['atlas','treatment','infection','title','context','intro','ask','search','question','access','key','privacy',
    'original','source','history','who','status','mode','results'])el[id]=node();
  el.privacy.textContent='OpenRouter';
  el.ask.insertAdjacentHTML=()=>{
    el.scope={value:'linked'};el['scope-note']=node();
    el['visit-scope']={remove(){delete el.scope;delete el['scope-note'];delete el['visit-scope'];}};
  };
  class Index extends PatientIndex{
    constructor(local){super(false);this.loopback=local;localModes.push(local);}
    async sync(records){return {...await super.sync(records),localModel:this.loopback};}
    async search(...args){searches.push(args[3]);return super.search(...args);}
    async answer(question,state,key,signal){
      attempts.push({question,signal,key,state});
      await tick();
      if(error)throw error;
      return [{text:'Test draft',sources:[1]}];
    }
  }
  const location={hash,hostname:config?'127.0.0.1':'example.invalid'};
  const context={Views,ChartGraph,ClearleafHistories,PatientIndex:Index,AbortController,location,
    fetch:async url=>{requests.push(url);return {ok:true,json:async()=>config};},
    document:{getElementById:id=>el[id],addEventListener:(name,fn)=>{events[name]=fn;}},
    window:{addEventListener:(name,fn)=>{events[name]=fn;}},setTimeout(){},clearTimeout(){}};
  runInNewContext(readFileSync(require.resolve('../dist/stories.js'),'utf8'),context);
  await tick();
  assert.equal(el.question.value,'');
  el.question.value=hash==='#atlas'?'After I was prescribed propranolol for headaches, what did I actually take, what did I stop, and why?':
    hash==='#infection'?'What did the patient report about the right knee incision after surgery, and what did staff observe at later visits?':
    'What does my chart say about propranolol and topiramate, including what I took, stopped or never picked up?';
  return {el,attempts,searches,events,location,requests,localModes,search:()=>el.ask.onsubmit(event(el.ask))};
}
test('only one question action is shown beside a private one-time key and a transfer notice',()=>{
  const html=readFileSync(require.resolve('../dist/stories.html'),'utf8');
  const form=html.match(/<form id="ask"[\s\S]*?<\/form>/)[0];
  assert.equal(form.match(/<button/g).length,1);
  assert.match(form,/Ask an AI Agent/);
  assert.match(form,/question and relevant excerpts go to OpenRouter/);
  assert.match(form,/<details id="access" hidden>.*One-time OpenRouter key/);
  assert.match(form,/type="password" id="key" autocomplete="off"/);
  assert.doesNotMatch(form,/Find evidence|Try another|Generate answer/);
});
test('hosted Mara demo matches the OpenRouter notes and returns both original passages without a key',async()=>{
  const {el,search,attempts,requests,searches}=await story('#atlas');
  const {notes}=require('../evaluation/atlas-fixture.cjs');
  assert.equal(el.who.textContent,'Mara Lake');
  assert.equal(searches.length,0);
  await search();
  for(const [date,label,body] of notes){
    assert.ok(el.history.innerHTML.includes(label));
    assert.ok(el.results.innerHTML.includes(date)&&el.results.innerHTML.includes(body));
  }
  assert.match(el.results.innerHTML,/<details class="sub"><summary>Sources<\/summary>/);
  assert.doesNotMatch(el.results.innerHTML,/rank|selected excerpt|<h2>Answer|keyword|model draft/i);
  assert.equal(el.access.open,true);
  assert.equal(el.key.focused,true);
  assert.equal(attempts.length,0);
  assert.deepEqual(requests,[]);
  el.key.value='temporary-key';
  await search();
  assert.equal(searches.length,1);
  assert.equal(attempts.length,1);
  assert.equal(el.key.value,'');
  assert.equal(el.access.open,false);
});
test('one click with a key retrieves, answers once and opens the original highlighted source',async()=>{
  const {el,events,attempts,searches,search}=await story('');
  assert.equal(el.who.textContent,'June Ellis');
  el.key.value='temporary-key';
  await Promise.all([search(),search()]);
  assert.equal(attempts.length,1);
  assert.equal(searches.length,1);
  assert.equal(el.key.value,'');
  assert.equal(attempts[0].key,'temporary-key');
  assert.match(el.results.innerHTML,/Test draft.*data-evidence="0".*<summary>Sources/);
  assert.doesNotMatch(el.results.innerHTML,/temporary-key|Source rank|MiniLM|Review before/);
  events.click({target:{closest:()=>({dataset:{evidence:'0'}})}});
  assert.ok(el.source.open);
  assert.match(el.original.innerHTML,/<mark>/);
  assert.doesNotMatch(el.original.innerHTML,/resourceType|DocumentReference\//);
  await search();
  assert.equal(attempts.length,1);
});
test('linked and whole-chart selection identify the visit boundary on the same operation',async()=>{
  const {el,search,location,events}=await story('#infection');
  assert.match(el.history.innerHTML,/Outside selected visits<\/span><b>Preoperative exam/);
  assert.equal(el.history.innerHTML.match(/Linked visit/g).length,4);
  await search();
  assert.match(el.results.innerHTML,/The nurse documented intact wound edges/);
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
test('editing a question clears the old key, aborts pending work and prevents stale submission',async()=>{
  const {el,search,attempts,searches}=await story('#treatment');
  const pending=search();
  el.question.value='What did June stop taking?';el.question.oninput();
  assert.equal(searches[0].aborted,true);
  await pending;
  assert.equal(el.results.innerHTML,'');
  assert.equal(el.search.disabled,false);
  await search();
  el.key.value='placeholder';
  el.question.value='What did June never pick up?';el.question.oninput();
  assert.equal(el.key.value,'');
  await search();
  assert.equal(attempts.length,0);
  el.key.value='placeholder';
  const draft=search();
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
  el.key.value='temporary-key';
  await search();
  assert.equal(attempts.length,0);
  assert.equal(el.results.innerHTML,'');
  assert.equal(el.key.value,'');
});
test('a 429 displays a retry message and preserves collapsed sources without any draft',async()=>{
  const {el,search}=await story('#atlas',{error:Object.assign(Error('provider'),{status:429})});
  el.key.value='temporary-key';await search();
  assert.match(el.results.innerHTML,/rate limited.*429.*Try later.*<summary>Sources/);
  assert.doesNotMatch(el.results.innerHTML,/Test draft|temporary-key|<h2>Answer/);
  assert.equal(el.search.disabled,false);
  assert.equal(el.key.value,'');
});
test('loopback checks only on submit, hides a local key prompt and ignores saved cloud credentials',async()=>{
  for(const localModel of [true,false]){
    const config={localModel,keySaved:!localModel};
    const {el,attempts,requests,search,localModes}=await story('#atlas',{config});
    el.question.oninput();
    assert.deepEqual(requests,[]);
    assert.deepEqual(localModes,[false]);
    await search();
    assert.deepEqual(requests,['/api/patient/config']);
    assert.equal(el.access.hidden,localModel);
    assert.deepEqual(localModes,localModel?[false,true]:[false]);
    assert.equal(attempts.length,Number(localModel));
    if(localModel){
      assert.equal(attempts[0].key,'');
      assert.equal(attempts[0].state.localModel,true);
      assert.match(el.results.innerHTML,/Test draft/);
    }else{
      assert.equal(el.access.open,true);
      assert.match(el.privacy.textContent,/OpenRouter/);
    }
  }
});
