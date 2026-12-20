'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
function setup({saved=false,active=false,eligible=23389,staticMode=false,threadatlas=false}={}){
  const calls=[],elements=new Map();
  const get=id=>{
    if(!elements.has(id))elements.set(id,{hidden:false,value:'',focus(){}});
    return elements.get(id);
  };
  const form={isConnected:true,querySelector:get};
  const env={document:{querySelector:()=>form},setTimeout(){},clearTimeout(){},
    icon:()=>'',Views:{e:x=>x,button:()=>''},Portal:{staticMode,api:async(route,data={})=>{
      calls.push({route,data:JSON.parse(JSON.stringify(data))});
      if(route==='extractions')return {eligible,through:25000,threadatlas,counts:{pending:eligible,running:0,complete:2,failed:0},
        items:[{key:'Note/one',title:'one',id:333,state:'pending',chars:25}],next:333,active,keySaved:saved,canSaveKey:true};
      if(route==='save-key')saved=true;
      if(route==='stop-extraction'){active=false;return {stopping:true};}
      active=true;return {accepted:eligible};
    }}};
  runInNewContext(readFileSync(require.resolve('../dist/intake.js'),'utf8'),env);
  return {ui:env.Intake,get,form,calls};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('no record selection or authorization checkbox, even with many pages',async()=>{
  const {ui,get,form,calls}=setup({saved:true});
  assert.doesNotMatch(ui.dialog()+ui.fields(true,true),/checkbox|job-select|job-consent|job-kind|Extract selected/);
  assert.match(ui.fields(true,true),/Automatic extraction is on/);
  ui.open(()=>{});await tick();
  assert.equal(get('.job-auth').hidden,true);
  assert.match(get('#job-run').textContent,/Extract all 23,389 notes/);
  assert.doesNotMatch(get('#job-list').innerHTML,/input/);
  form.onsubmit({preventDefault(){}});await tick();
  assert.deepEqual(calls.find(c=>c.route==='run-extraction').data,{all:true,through:25000,expected:23389});
  assert.equal(get('#job-stop').hidden,false);
  await get('#job-stop').onclick();
  assert.equal(calls.filter(c=>c.route==='stop-extraction').length,1);
});
test('one submission saves once, clears the input, and starts through save-key',async()=>{
  const {ui,get,form,calls}=setup();
  ui.open(()=>{});await tick();
  get('#job-key').value='placeholder';
  form.onsubmit({preventDefault(){}});await tick();
  assert.equal(get('#job-key').value,'');
  assert.equal(calls.filter(c=>c.route==='save-key').length,1);
  assert.equal(calls.filter(c=>c.route==='run-extraction').length,0);
  assert.equal(get('.job-auth').hidden,true);
});
test('saving before first upload works and hosted imports never ask for a saved key',async()=>{
  const {ui,get}=setup({eligible:0});
  ui.open(()=>{});await tick();
  assert.equal(get('#job-run').textContent,'Save key');
  assert.equal(get('#job-run').disabled,false);
  assert.doesNotMatch(setup({staticMode:true}).ui.fields(true),/password|checkbox/);
});
test('ThreadAtlas shows current package counts, transfer scope and the actual stop boundary',async()=>{
  const {ui,get}=setup({saved:true,active:true,threadatlas:true});
  const status=ui.status({threadatlas:true,atlasPackages:2,modelFacts:4});
  assert.match(status,/ThreadAtlas extraction/);
  assert.match(status,/2 current packages · 4 extracted facts/);
  assert.doesNotMatch(ui.status({modelFacts:1}),/ThreadAtlas|package/);
  assert.doesNotMatch(setup({staticMode:true}).ui.status({threadatlas:true}),/ThreadAtlas|package/);
  const dialog=ui.dialog('',false,true);
  assert.match(dialog,/earlier notes, to OpenRouter and its model providers/);
  assert.match(dialog,/each unassigned note separately/);
  assert.doesNotMatch(dialog,/Completed notes are skipped|Stop after this note/);
  assert.doesNotMatch(ui.dialog('',true,true),/OpenRouter|password|Forget key/);
  ui.open(()=>{},false,true);await tick();
  assert.equal(get('#job-stop').textContent,'Stop after this package');
});
test('an extraction mode switch closes the old submission path even if the same key is still saved',async()=>{
  for(const threadatlas of [true,false]){
    const {ui,get,form,calls}=setup({saved:true,threadatlas});
    ui.open(()=>{},false,!threadatlas);await tick();
    assert.equal(get('#job-run').disabled,true);
    assert.match(get('#job-progress').textContent,/settings changed/);
    form.onsubmit({preventDefault(){}});await tick();
    assert.deepEqual(calls.map(r=>r.route),['extractions']);
  }
});
