'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
for (const file of ['ledger','wiki-text','measurements','graph','icons','views','directory']) require('../dist/'+file+'.js');

const pid='Patient/a', patient={resourceType:'Patient',id:'a',name:[{text:'Sam Example'}]};
const record=(resourceType,id,data)=>({resourceType,id,subject:{reference:pid},...data});
const rows=Ledger.ingest([],[
  patient,
  record('RiskAssessment','r',{status:'final',occurrenceDateTime:'2026-12-06',prediction:[
    {outcome:{coding:[{display:'Example event'}]},probabilityDecimal:0.12}
  ]}),
  record('ServiceRequest','s',{status:'revoked',intent:'order',doNotPerform:true,
    authoredOn:'2026-12-08',code:{coding:[{display:'Request <example>'}]}}),
  record('MedicationRequest','m',{status:'active',authoredOn:'2026-12-10',medicationCodeableConcept:{text:'Example medication'}}),
  record('Device','unrecorded',{status:'inactive',type:{coding:[{display:'Example device'}]}}),
  record('ServiceRequest','other',{subject:{reference:'Patient/b'},status:'draft'}),
  ...Array.from({length:26},(_,i)=>record('Observation','lab'+i,{
    effectiveDateTime:'2026-01-'+String(i+1).padStart(2,'0'),code:{text:'Reading '+i},valueInteger:i,status:'final'
  }))
]).rows;
const chart=ChartGraph.build(rows,pid);
const root={patient,pid,chart,rows,query:'',page:'overview'};

test('overview shortcuts and source selector count each local resource exactly once',()=>{
  const html=Views.main(root,chart);
  assert.match(html,/data-id="sources"[^>]*>[\s\S]*?All sources<span>30<\/span>/);
  assert.match(html,/data-a="source-kind" data-id="RiskAssessment"[^>]*>[\s\S]*?Risk assessments<\/span><b>1<\/b>/);
  assert.match(html,/data-a="source-kind" data-id="requests"[^>]*>[\s\S]*?Requests<\/span><b>2<\/b>/);
  const list=Views.main({...root,page:'sources'},chart);
  for(const type of new Set(chart.sources.map(n=>n.type))) assert.ok(list.includes('value="'+type+'"'));
  assert.doesNotMatch(list,/ServiceRequest\/other|<example>/);
  assert.match(list,/Request &lt;example&gt;/);
  assert.match(list,/data-a="source-page" data-id="1"/);
});

test('type and text filters intersect, group headers are unique and page boundaries retain order',()=>{
  const risks=Views.sourceResults({sourceKind:'RiskAssessment'},chart);
  assert.match(risks,/Example event.*probability 0\.12/);
  assert.match(risks,/estimates recorded/);
  assert.match(risks,/data-id="RiskAssessment\/r"/);
  const requests=Views.sourceResults({sourceKind:'requests',sourceOrder:'type'},chart);
  assert.match(requests,/Do not perform.*revoked/);
  assert.match(requests,/MedicationRequest\/m/);
  assert.doesNotMatch(requests,/RiskAssessment\/r/);
  assert.equal(requests.match(/class="source-section"/g).length,2);
  assert.doesNotMatch(Views.sourceResults({sourceKind:'requests',sourceFilter:'ReVoked'},chart),/MedicationRequest/);
  assert.match(Views.sourceResults({sourceKind:'Device',sourceFilter:'Revoked'},chart),/No matching sources/);
  const list=Views.sourceResults({sourceKind:'Observation',sourceOrder:'oldest',sourcePage:1},chart);
  assert.match(list,/25–26 of 26 sources/);
  assert.deepEqual([...list.matchAll(/data-id="Observation\/([^"]+)"/g)].map(m=>m[1]),['lab24','lab25']);
});

test('provisional status belongs to the active local chart only',()=>{
  const g={...chart,provisional:true};
  assert.match(Views.main({...root,chart:g},g),/data-a="check-index"/);
  assert.doesNotMatch(Views.main({...root,chart:g,smart:true},g),/check-index/);
  assert.doesNotMatch(Views.main({...root,chart:g,page:'patients'},g),/check-index/);
});

// Execute real event listeners without a browser, network requests or credentials.
async function appHarness(staticMode=false){
  function target(){
    const events={};
    return {events,addEventListener(name,fn){events[name]=fn;},querySelector(){return null;}};
  }
  const app=target(),window={...target(),scrollTo(){}};
  const panel={...target(),showModal(){this.open=true;},close(){this.open=false;}};
  const field={focus(){this.focused=true;},scrollIntoView(){}};
  const output={focus(){},innerHTML:''};
  const location={protocol:'https:',pathname:'/project/',search:'?workspace=synthea',hash:'#openrouter'};
  const history={replaceState(a,b,path){this.url=path;location.hash='';}};
  const document={...target(),querySelector(selector){
    return {'#app':app,'#panel':panel,'#toast':{},'#job-key':field,'#source-results':output,
      '.source-browser':{scrollIntoView(){}}}[selector]||null;
  }};
  let opened=0,pending=true;
  const Portal={staticMode,hydrate:page=>page.localGraph,async api(endpoint){
    if(endpoint==='directory')return {items:[],total:1};
    if(endpoint==='wiki')return {ready:true,localGraph:chart,rows,provisional:pending};
    return {patients:1,library:0};
  }};
  const context={window,document,history,location,icon,Views,ChartGraph,Portal,Ledger,URLSearchParams,
    WikiSmart:{active:()=>false},WikiVectors:{clear(){}},Intake:{dialog:()=>'',open:()=>opened++},
    setInterval(){},setTimeout(){},clearTimeout(){}};
  vm.runInNewContext(readFileSync(require.resolve('../dist/app.js'),'utf8'),context);
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  await flush();
  async function click(a,id=''){
    document.events.click({target:{closest:()=>({dataset:{a,id},isConnected:true})}});
    await flush();
  }
  return {app,history,field,output,click,opened:()=>opened,ready(){pending=false;},
    openLink(){location.hash='#openrouter';window.events.hashchange();}};
}
test('source navigation works after switching pages and a status check preserves the selected view',async()=>{
  const ui=await appHarness();
  await ui.click('patient',pid);
  assert.match(ui.app.innerHTML,/check-index/);
  await ui.click('source-kind','requests');
  assert.match(ui.app.innerHTML,/value="requests" selected/);
  ui.app.events.input({target:{id:'source-filter',value:'revoked'}});
  assert.match(ui.output.innerHTML,/ServiceRequest\/s/);
  assert.doesNotMatch(ui.output.innerHTML,/MedicationRequest\/m/);
  ui.ready();
  await ui.click('check-index');
  assert.doesNotMatch(ui.app.innerHTML,/check-index/);
  assert.match(ui.app.innerHTML,/value="revoked"/);
});
test('OpenRouter links focus the local queue on first load and hash changes, preserving workspace',async()=>{
  const ui=await appHarness();
  assert.equal(ui.opened(),1);
  assert.ok(ui.field.focused);
  assert.equal(ui.history.url,'/project/?workspace=synthea');
  await ui.click('patient',pid);
  ui.openLink();
  assert.equal(ui.opened(),2);
  const web=await appHarness(true);
  web.openLink();
  assert.equal(web.opened(),0);
});
