'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const run=(file,ctx)=>runInNewContext(readFileSync(require.resolve('../dist/'+file+'.js'),'utf8'),ctx);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const local={localModel:true,keySaved:false,canSaveKey:false};
const cloud={keySaved:false,canSaveKey:true};
function node(){
  return {events:{},isConnected:true,addEventListener(name,fn){this.events[name]=fn;},querySelector(){return null;}};
}

// Run the controllers with synthetic DOM events. No browser, credentials or network.
async function workspace(start){
  let status=start;
  const calls=[],answers=[],hint={},options={},output={},button={},error={},key={value:''};
  const app={...node(),querySelector:q=>q==='.askHome small'?hint:null};
  const panel={...node(),close(){this.open=false;},showModal(){this.open=true;}};
  const form={id:'generate',isConnected:true,querySelector:q=>({'#answer-key':key,button,'.error':error})[q],closest:()=>options};
  const document={...node(),querySelector:q=>({'#app':app,'#panel':panel,'#toast':{},'#matches':output,'#generated':options,'#cohortAsk':{}})[q]||null};
  const context={window:{...node(),scrollTo(){}},document,location:{search:'',hash:''},URLSearchParams,AbortController,
    setTimeout(){},clearTimeout(){},icon:()=>'',ChartGraph:{},Views:{main:()=>'',button:()=>'',e:x=>x},
    Portal:{async api(route){
      calls.push(route);
      if(route==='status'){if(!status)throw Error('offline');return {...status};}
      if(route==='search'||route==='directory')return {};
      throw Error('unexpected route');
    }},
    WikiAnswers:{ask:()=>answers.push('ask'),askSaved:()=>answers.push('askSaved')},
    AskView:{home:()=>'',build:(data,scope)=>({scope,evidence:[{}]}),form:()=>'<form id="generate"></form>',
      listHTML:()=>'Ranked records',answer:()=>'Answer'}};
  run('intake',context);run('app',context);await tick();
  async function submit(target){document.events.submit({target,preventDefault(){}});await tick();}
  return {answers,calls,hint,output,panel,options,key,setStatus:s=>{status=s;},
    click:async a=>{document.events.click({target:{closest:()=>({dataset:{a}})}});await tick();},
    search:()=>submit({id:'population',question:{value:'Which notes mention transport?'}}),answer:()=>submit(form)};
}
test('local workspace keeps ranked records, disables both external answer paths and hides key prompts',async()=>{
  const ui=await workspace(local);
  assert.match(ui.hint.textContent,/Free-form answers are unavailable/);
  await ui.click('settings');
  assert.doesNotMatch(ui.panel.innerHTML,/OpenRouter|password/);
  ui.panel.close();
  await ui.click('importpatient');
  assert.match(ui.panel.innerHTML,/Local note extraction[\s\S]+Import and extract/);
  assert.doesNotMatch(ui.panel.innerHTML,/OpenRouter|password/);
  await ui.search();
  assert.match(ui.output.innerHTML,/Ranked records/);
  assert.doesNotMatch(ui.output.innerHTML,/generate/);
  await ui.answer();assert.deepEqual(ui.answers,[]);
});
test('ThreadAtlas import and settings describe chart rebuilds, retries and provider scope',async()=>{
  for(const config of [local,cloud,{...cloud,keySaved:true}]){
    const ui=await workspace({...config,threadatlas:true});
    for(const action of ['settings','importpatient']){
      await ui.click(action);
      const html=ui.panel.innerHTML;
      assert.match(html,/ThreadAtlas processes each patient’s eligible notes together/);
      assert.match(html,/each unassigned note separately/);
      if(config.localModel){
        assert.match(html,/earlier notes on this computer/);
        assert.doesNotMatch(html,/OpenRouter|password/);
      }else{
        assert.match(html,/including earlier notes, to OpenRouter and its model providers/);
        if(!config.keySaved)assert.match(html,/all queued and failed notes here, including Library/);
      }
      ui.panel.close();
    }
  }
});
test('both external answer paths recheck service mode and fail closed if status changes or goes missing',async()=>{
  for(const keySaved of [true,false]){
    for(const status of [local,null,{...cloud,keySaved:!keySaved}]){
      const ui=await workspace({...cloud,keySaved});
      await ui.search();
      assert.match(ui.output.innerHTML,/generate/);
      ui.key.value='placeholder';
      ui.setStatus(status);
      await ui.answer();
      assert.deepEqual(ui.answers,[]);
      assert.equal(ui.key.value,'');
      assert.match(ui.options.textContent,/unavailable|verify model|settings changed/);
    }
    const ui=await workspace({...cloud,keySaved});
    await ui.search();await ui.answer();
    assert.deepEqual(ui.answers,[keySaved?'askSaved':'ask']);
  }
  const ui=await workspace(cloud);
  ui.setStatus(null);
  await ui.search();await ui.answer();
  assert.match(ui.hint.textContent,/verify model/);
  assert.doesNotMatch(ui.output.innerHTML,/generate/);
  assert.deepEqual(ui.answers,[]);
});
test('local queue submits all eligible notes without a key and blocks mismatched modes',async()=>{
  for(const status of [local,cloud]){
    const calls=[],elements={};
    const form={isConnected:true,querySelector:q=>['#job-key','#job-forget','.job-storage','.job-saved'].includes(q)?null:elements[q]??={}};
    const ctx={document:{querySelector:()=>form},setTimeout(){},clearTimeout(){},Views:{e:x=>x},
      Portal:{async api(route,body){
        if(route==='extractions')return {...status,counts:{pending:1},through:10,eligible:1,items:[]};
        calls.push({route,body:{...body}});return {accepted:1};
      }}};
    run('intake',ctx);
    assert.doesNotMatch(ctx.Intake.dialog('',true),/OpenRouter|password|Forget key/);
    ctx.Intake.open(()=>{},true);await tick();
    assert.equal(elements['#job-run'].disabled,status!==local);
    form.onsubmit({preventDefault(){}});await tick();
    assert.deepEqual(calls,status===local?[{route:'run-extraction',body:{all:true,expected:1,through:10}}]:[]);
  }
});
