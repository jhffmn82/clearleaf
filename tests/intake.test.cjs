'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
function setup({saved=false,active=false,eligible=23389,staticMode=false}={}){
  const calls=[],elements=new Map();
  const get=id=>{
    if(!elements.has(id))elements.set(id,{hidden:false,value:'',focus(){}});
    return elements.get(id);
  };
  const form={isConnected:true,querySelector:get};
  const env={document:{querySelector:()=>form},setTimeout(){},clearTimeout(){},
    Views:{e:x=>x},Portal:{staticMode,api:async(route,data={})=>{
      calls.push({route,data:JSON.parse(JSON.stringify(data))});
      if(route==='extractions')return {eligible,through:25000,counts:{pending:eligible,running:0,complete:2,failed:0},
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
