'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const previous=globalThis.WikiVectors;
globalThis.WikiVectors={score:async()=>null,clear(){}};
test.after(()=>{if(previous)globalThis.WikiVectors=previous;else delete globalThis.WikiVectors;});
for(const name of ['wiki-text','ledger','source-body','measurements','graph','wiki-search','icons','views',
  'answers','ask-view','patient-scope','source-only','note-rag','runtime-notes'])require('../dist/'+name+'.js');
const ClearleafHistories=require('../dist/histories.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const event=target=>({target,preventDefault(){}});

// Exercise the real graph, in-browser keyword search and evidence assembly.
// The mock answer never contacts a model provider.
const pages='https://jhffmn82.github.io/clearleaf/stories.html';
const endpoint='https://script.google.com/macros/s/example_123/exec';
async function story(hash,{config,error,url=pages,deployment='',reply,online=true,status=200}={}){
  const el={},attempts=[],events={},searches=[],requests=[],localModes=[],calls=[];
  const node=()=>({value:'',textContent:'',setAttribute(){},close(){this.open=false;},showModal(){this.open=true;},
    focus(){this.focused=true;},replaceChildren(){this.innerHTML='';}});
  for(const id of ['atlas','treatment','infection','title','context','intro','ask','search','question','access','key','privacy',
    'original','source','history','who','status','mode','results'])el[id]=node();
  el.privacy.textContent='OpenRouter';
  el.ask.requestSubmit=()=>el.ask.onsubmit(event(el.ask));
  el.ask.insertAdjacentHTML=()=>{
    el.scope={value:'linked'};el['scope-note']=node();
    el['visit-scope']={remove(){delete el.scope;delete el['scope-note'];delete el['visit-scope'];}};
  };
  class Index extends NoteIndex{
    constructor(opts={}){super(opts);this.loopback=!!opts.localModel;localModes.push(this.loopback);}
    async sync(records){return {...await super.sync(records),localModel:this.loopback};}
    async search(...args){searches.push(args[3]);return super.search(...args);}
    async answer(question,state,key,signal){
      attempts.push({question,signal,key,state});
      await tick();
      if(error)throw error;
      return [{text:'Test draft',sources:[1]}];
    }
  }
  const location=new URL(config?'http://127.0.0.1:4186/stories.html':url);
  location.hash=hash;
  const context={Views,ChartGraph,ClearleafHistories,NoteIndex:Index,AbortController,AbortSignal,location,
    ClearleafDemoEndpoint:deployment,WikiAnswers,navigator:{onLine:online},
    fetch:async (url,options)=>{
      requests.push(url);calls.push(options);
      return {ok:status===200,status,json:async()=>reply?reply():config};
    },
    document:{getElementById:id=>el[id],addEventListener:(name,fn)=>{events[name]=fn;}},
    window:{addEventListener:(name,fn)=>{events[name]=fn;}},setTimeout(){},clearTimeout(){}};
  runInNewContext(readFileSync(require.resolve('../dist/stories.js'),'utf8'),context);
  await tick();
  assert.equal(el.question.value,'');
  el.question.value=hash==='#atlas'?'After I was prescribed propranolol for headaches, what did I actually take, what did I stop, and why?':
    hash==='#infection'?'What did the patient report about the right knee incision after surgery, and what did staff observe at later visits?':
    'What does my chart say about propranolol and topiramate, including what I took, stopped or never picked up?';
  return {el,attempts,searches,events,location,requests,calls,localModes,search:()=>el.ask.onsubmit(event(el.ask))};
}
test('only one question action is shown beside a private one-time key and a transfer notice',()=>{
  const html=readFileSync(require.resolve('../dist/stories.html'),'utf8');
  const form=html.match(/<form id="ask"[\s\S]*?<\/form>/)[0];
  assert.equal(form.match(/<button/g).length,1);
  assert.match(form,/Ask an AI Agent/);
  assert.match(form,/question and matched records, including complete notes, go to OpenRouter/);
  assert.match(form,/<details id="access" hidden>.*One-time OpenRouter key/);
  assert.match(form,/type="password" id="key" autocomplete="off"/);
  assert.doesNotMatch(form,/Find evidence|Try another|Generate answer/);
});
test('with no shared URL the hosted demo offers a one-time key and still shows both notes without one',async()=>{
  const {el,search,attempts,requests,searches}=await story('#atlas');
  assert.equal(el.access.hidden,false);
  assert.equal(el.key.disabled,false);
  assert.doesNotMatch(el.privacy.textContent,/Google Apps Script/);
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
    const {el,attempts,requests,search,localModes}=await story('#atlas',{config,deployment:endpoint});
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
const cited=(sources=[1],text='The note describes a follow-up.')=>({answer:JSON.stringify({claims:[{text,sources}]})});
test('hosted Enter submits ordered fictional IDs only once, validates citations and opens the matching passage',async()=>{
  const {el,events,attempts,searches,requests,calls,search}=await story('#atlas',{deployment:endpoint,reply:()=>cited([2,1])});
  assert.equal(el.access.hidden,true);
  assert.equal(el.key.disabled,true);
  assert.match(el.privacy.textContent,/fictional.*Google Apps Script.*OpenRouter/);
  el.key.value='ignored';
  const enter={key:'Enter',preventDefault(){this.prevented=true;}};
  el.question.onkeydown({...enter,shiftKey:true});
  el.question.onkeydown({...enter,isComposing:true});
  assert.equal(searches.length,0);
  assert.deepEqual(requests,[]);
  el.question.onkeydown(enter);
  assert.ok(enter.prevented);
  assert.equal(el.search.disabled,true);
  await search();await tick();
  assert.equal(searches.length,1);
  assert.deepEqual(requests,[endpoint]);
  assert.equal(attempts.length,0);
  const [call]=calls;
  assert.equal(call.method,'POST');
  assert.equal(call.credentials,'omit');
  assert.equal(call.referrerPolicy,'no-referrer');
  assert.deepEqual(Object.keys(call.headers),['Content-Type']);
  assert.match(call.headers['Content-Type'],/^text\/plain/);
  const body=JSON.parse(call.body);
  assert.deepEqual(Object.keys(body).sort(),['caseId','question','sources']);
  assert.equal(body.caseId,'atlas');
  assert.equal(body.question,el.question.value);
  assert.deepEqual([...body.sources].sort(),['DocumentReference/cldemo-atlas-2026-04-02','DocumentReference/cldemo-atlas-2026-04-19']);
  assert.doesNotMatch(call.body,/ignored|Patient\/|Mara|Lake/);
  assert.match(el.results.innerHTML,/The note describes a follow-up.*data-evidence="1".*data-evidence="0".*<summary>Sources/);
  assert.equal(el.search.disabled,false);
  events.click({target:{closest:()=>({dataset:{evidence:'1'}})}});
  assert.ok(el.source.open);
  assert.ok(el.original.innerHTML.includes(body.sources[1].slice(-10)));
  assert.match(el.original.innerHTML,/<mark>/);
});
test('hosted mode posts only the currently selected case and linked evidence',async()=>{
  const {el,events,location,calls,search}=await story('#infection',{deployment:endpoint,reply:cited});
  await search();
  const linked=JSON.parse(calls[0].body);
  assert.equal(linked.caseId,'infection');
  assert.ok(linked.sources.includes('Procedure/cldemo-op'));
  assert.ok(!linked.sources.some(id=>id.includes('2026-01-04')));
  el.scope.value='chart';el.scope.onchange();
  el.question.value='What did the preoperative exam say about the left shin and right knee?';
  await search();
  assert.ok(JSON.parse(calls[1].body).sources.includes('DocumentReference/cldemo-incision-2026-01-04'));
  location.hash='#treatment';await events.hashchange();
  assert.equal(el.results.innerHTML,'');
  el.question.value='Why did I stop propranolol?';
  await search();
  const next=JSON.parse(calls[2].body);
  assert.equal(next.caseId,'treatment');
  assert.ok(next.sources.every(id=>!id.includes('incision')&&!id.includes('op#')));
});
test('shared service errors and unsupported answers preserve collapsed sources without retrying or requesting keys',async()=>{
  for(const [data,message] of [
    [{error:'limit'},/OpenRouter is limiting free requests/],[{error:'invalid'},/Reload the page/],
    [{error:'provider'},/temporarily unavailable/],[{error:'unavailable'},/temporarily unavailable/],
    [{error:'unverified'},/could not be verified/],[cited([3]),/could not be verified/],
    [cited([1],'The patient took 531 tablets.'),/could not be verified/],
    [{error:'OpenRouter rejected a secret'},/temporarily unavailable/]
  ]){
    const {el,attempts,requests,search}=await story('#atlas',{deployment:endpoint,reply:()=>data});
    await search();
    assert.deepEqual(requests,[endpoint]);
    assert.equal(attempts.length,0);
    assert.match(el.results.innerHTML,message);
    assert.match(el.results.innerHTML,/<details class="sub"><summary>Sources/);
    assert.doesNotMatch(el.results.innerHTML,/secret|<h2>Answer|tablets/);
    assert.equal(el.access.hidden,true);
    assert.equal(el.access.open,false);
  }
});
test('a Google service error is distinct from an OpenRouter limit and does not prompt for a key',async()=>{
  const {el,search,requests}=await story('#atlas',{deployment:endpoint,status:429});
  await search();
  assert.deepEqual(requests,[endpoint]);
  assert.match(el.results.innerHTML,/temporarily unavailable/);
  assert.doesNotMatch(el.results.innerHTML,/OpenRouter|one-time key|request limit/);
  assert.equal(el.access.hidden,true);
  assert.equal(el.key.disabled,true);
});
test('the shared service stays off on another host, another path, an invalid endpoint or an offline device',async()=>{
  for(const opts of [{url:'https://other.example/clearleaf/stories.html'},{url:pages.replace('clearleaf','copy')},
    {deployment:'https://other.example/exec'},{deployment:endpoint+'?key=untrusted'},{online:false}]){
    const {el,requests,search}=await story('#atlas',{deployment:endpoint,...opts});
    await search();
    assert.deepEqual(requests,[]);
    assert.match(el.results.innerHTML,opts.online===false?/offline/:/one-time key/);
  }
});
test('a pending shared answer cannot populate another case after navigation',async()=>{
  let done;
  const {el,events,location,calls,search}=await story('#atlas',{deployment:endpoint,reply:()=>new Promise(r=>{done=r;})});
  const pending=search();await tick();
  location.hash='#infection';await events.hashchange();
  assert.ok(calls[0].signal.aborted);
  done(cited());await pending;
  assert.equal(el.results.innerHTML,'');
  assert.equal(el.who.textContent,'Devon Park');
});
