'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {panel}=require('../backend/research-panels.cjs');
const {study,verify,resultsHTML,sourceHTML,answerHTML,localAnswer}=require('../dist/research-panels.js');
require('../dist/research-panel-data.js');
const data=globalThis.ClearleafPanels;
const plan={kind:'panels',pattern:'opposite',offset:0};
const trial=study(plan,data);

test('panel exporter validates both directions of each report reference and exact chart identity',()=>{
  const pid='Patient/example',key='DiagnosticReport/one';
  const resource=(resourceType,id,code)=>({
    resourceType,id,status:'final',subject:{reference:pid},effectiveDateTime:'2018-11-23T12:00:00Z',
    meta:{tag:[{system:'https://smarthealthit.org/tags',code:'synthea-5-2019'}]},
    code:{coding:[{code,system:'http://loinc.org'}]},
    note:'NEVER EXPORT'
  });
  const obs=new Map(['2093-3','18262-6','2085-9','2571-8'].map((c,i)=>['Observation/'+i,{
    ...resource('Observation',String(i),c),
    valueQuantity:{value:i+1,system:'http://unitsofmeasure.org',unit:'mg/dL',code:'mg/dL'}
  }]));
  const links=[...obs.keys()];
  const r={...resource('DiagnosticReport','one','57698-3'),result:links.map(reference=>({reference}))};
  const lookup=(owner,id)=>({resource:obs.get(id),reports:[key]});
  assert.deepEqual(panel(pid,key,r,links.toReversed(),lookup),['2018-11-23',1,2,3,4]);
  assert.equal(panel(pid,key,r,links.slice(0,3),lookup),undefined);
  assert.equal(panel(pid,key,r,links,(_,k)=>({resource:obs.get(k),reports:[]})),undefined);
  assert.equal(panel(pid,key,{...r,status:'cancelled'},links,lookup),undefined);
  for(const field of [{subject:{reference:'Patient/unrelated'}},{status:'entered-in-error'},
    {meta:{}},{effectiveDateTime:'2024-06-11T10:00:00Z'},{valueQuantity:{value:99,unit:'mmol/L'}}]){
    assert.equal(panel(pid,key,r,links,(_,k)=>({resource:{...obs.get(k),...field},reports:[key]})),undefined);
  }
});

test('published result tuples contain only report dates and four synthetic numeric measurements',()=>{
  for(const file of ['research-panel-data.js','research-panels.js','research-ask.js','research.html','research.css']){
    const read=dir=>fs.readFileSync(path.resolve(__dirname,'../',dir,file),'utf8').replaceAll('\r\n','\n');
    assert.equal(read('docs'),read('dist'));
  }
  assert.deepEqual(Object.keys(data).sort(),['charts','population']);
  assert.equal(data.population,625);
  assert.equal(data.charts.length,433);
  assert.equal(data.charts.flat().length,2828);
  for(const chart of data.charts){
    assert.ok(Array.isArray(chart));
    for(const [i,row] of chart.entries()){
      assert.equal(row.length,5);
      assert.match(row[0],/^\d{4}-\d\d-\d\d$/);
      assert.ok(row.slice(1).every(Number.isFinite));
      if(i>0)assert.ok(chart[i-1][0]<=row[0]);
    }
  }
});

test('comparison uses the two most recent complete panels without mixing charts or choosing an ambiguous date',()=>{
  assert.equal(trial.eligible,408);
  assert.equal(trial.total,216);
  assert.equal(study({...plan,pattern:'same'},data).total,192);
  assert.equal(study({...plan,pattern:'falling'},data).total,116);
  assert.equal(study({...plan,pattern:'rising'},data).total,100);
  const examples=[];
  for(let offset=0;offset<trial.total;offset+=2){
    examples.push(...study({...plan,offset},data).examples);
  }
  assert.equal(new Set(examples.map(ex=>ex.id)).size,trial.total);
  for(const ex of examples)assert.equal(ex.ldl*ex.tg,-1);
  const {first,second}=trial.examples[0];
  const ambiguous={charts:[[first],[first,first,second],[first,second,second]]};
  assert.equal(study(plan,ambiguous).eligible,0);
  assert.match(sourceHTML(trial.examples[0],1),/173\.81209086671706 mg\/dL/);
  assert.match(resultsHTML(trial,false),/OpenRouter API key/);
  assert.doesNotMatch(resultsHTML(trial,true),/password/);
});

test('local generator receives only dated-order trend inputs and rejects invented or transposed results',async()=>{
  const response=[
    {comparison:'LDL fell from 105.12 to 84.99 while triglycerides rose from 125.49 to 139.29'},
    {comparison:'LDL rose from 135.07 to 135.97 while triglycerides fell from 194.75 to 153.79.'}];
  let calls=0;
  const output=await localAnswer(plan,async(_,input)=>{
    assert.doesNotMatch(input,/name|Patient\/|Observation\/|\d{4}-|Chart/);
    assert.equal(input,trial.examples[calls].input);
    return response[calls++];
  });
  assert.equal(calls,2);
  assert.deepEqual(output.claims.map(c=>c.sources),[[1,2],[3,4]]);
  assert.match(answerHTML(trial,output),/Open report 4/);
  const ex=trial.examples[0],valid=response[0].comparison;
  for(const comparison of [valid.replace('fell','rose'),valid.replace('105.12','84.99'),
    valid+' Try this drug.',valid.replace('139.29','149.29'),response[1].comparison,
    valid.replace('LDL','HDL'),'<script>Untrusted</script>'])assert.equal(verify({comparison},ex),null);
  for(const x of [null,{...plan,question:'arbitrary prose'},{...plan,offset:-1},
    {...plan,offset:1},{...plan,offset:9999},{...plan,pattern:'toString'}]){
    await assert.rejects(localAnswer(x,async()=>{calls++;}));
  }
  assert.equal(calls,2);
});

test('counting medication facts for all patients selects rows regardless of preposition',()=>{
  require('../dist/cohort-counts.js');
  const api=require('../dist/research.js').service(ClearleafCounts);
  const {interpret}=require('../dist/research-ask.js');
  for(const preposition of ['for','across']){
    assert.equal(interpret('How many medication facts are there '+preposition+' all patients?',api).metric,'rows');
  }
  assert.equal(interpret('How many patients have medication facts?',api).metric,'patients');
});
