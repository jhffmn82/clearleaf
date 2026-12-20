'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PatientSessions}=require('../backend/patient.cjs');

const day='2026-10-11';
const shared={status:'final',effectiveDateTime:day,subject:{reference:'Patient/fixture'}};
const readings=[['total','Total Cholesterol',155],['hdl','HDL',52],['ldl','LDL',85],['other','Glucose',96]];
const chart=[{resourceType:'Patient',id:'fixture'},...readings.map(([id,text,value])=>({
  ...shared,resourceType:'Observation',id,code:{text},valueQuantity:{value,unit:'mg/dL'}
}))];
const report={...shared,resourceType:'DiagnosticReport',id:'lipids',code:{text:'Lipid Panel'},
  result:['total','hdl','ldl'].map(id=>({reference:'Observation/'+id}))};
const question='What other tests were on the same panel as my total cholesterol on October 11, 2026?';
const answer='The panel also included HDL and LDL.';

// Exercise real disposable SQLite sessions and both answer adapters. Replace
// only the unused search workers and the transport to the model.
async function setup(t,localModel=true){
  const requests=[];
  let output;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    requests.push({url,...JSON.parse(options.body)});
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});
  });
  let store;
  const service=new PatientSessions({localModel,credentials:{saved:()=>true,read:async()=>'fixture-key'},
    workers(file,db){store=db;return {close(){}};}});
  t.after(()=>service.shutdown());
  const {session,pid}=await service.request('open',{list:[...chart,report]});
  const items=store.projection(pid).records.flatMap(r=>r.items);
  const excerpt=source=>WikiAnswers.excerpt(items.find(x=>x.source===source));
  const panel=['Observation/total','DiagnosticReport/lipids','Observation/hdl','Observation/ldl'];
  const body={question,scope:'chart',panel,evidence:panel.map(excerpt)};
  return {body,requests,excerpt,respond:value=>{output=value;},
    ask:(input=body)=>service.request('ask',input,session),
    sync:list=>service.request('sync',{list},session)};
}

test('local panel answers cite the requested test, report and every linked companion',async t=>{
  const {body,requests,respond,ask}=await setup(t);
  respond({answer});
  assert.deepEqual(await ask(),{claims:[{text:answer,sources:[1,2,3,4]}]});
  assert.equal(requests.length,1);
  const input=JSON.parse(requests[0].messages[1].content);
  assert.equal(input.requested,body.evidence[0].text);
  assert.equal(input.report,body.evidence[1].text);
  assert.deepEqual(input.otherTestsOnReport.map(row=>row.name),['HDL','LDL']);
  assert.doesNotMatch(JSON.stringify(input),/Patient\/|Observation\/|DiagnosticReport\/|Glucose/);
});

test('a same-day unrelated test, a swapped quote or a missing report fails before inference',async t=>{
  const {body,requests,excerpt,ask,sync,respond}=await setup(t);
  respond({answer});
  const swapped=structuredClone(body);
  [swapped.panel[2],swapped.panel[3]]=[swapped.panel[3],swapped.panel[2]];
  await assert.rejects(ask(swapped),{status:400});
  for(const index of [0,2]){
    const unrelated=structuredClone(body);
    unrelated.panel[index]='Observation/other';
    unrelated.evidence[index]=excerpt('Observation/other');
    await assert.rejects(ask(unrelated),{status:400});
  }
  await sync([...chart,{...report,result:[]}]);
  await assert.rejects(ask(),{status:400});
  await sync(chart);
  await assert.rejects(ask(),{status:400});
  assert.equal(requests.length,0);
});

test('the local model cannot omit a linked test or add an unrelated one',async t=>{
  const {requests,respond,ask}=await setup(t);
  for(const text of ['The panel also included HDL.','The panel also included HDL, LDL and Glucose.']){
    respond({answer:text});
    await assert.rejects(ask(),/^Error: answer$/);
  }
  assert.equal(requests.length,2);
});

test('saved-provider panel claims must cite both the report and a linked result',async t=>{
  const {requests,respond,ask}=await setup(t,false);
  const claims=[{text:answer,sources:[2,3,4]}];
  respond({claims});
  assert.deepEqual(await ask(),{claims});
  assert.doesNotMatch(JSON.stringify(requests[0].messages),/Patient\/|Observation\/|DiagnosticReport\/|Glucose/);
  for(const sources of [[1,2],[3,4]]){
    respond({claims:[{text:answer,sources}]});
    await assert.rejects(ask(),/^Error: answer$/);
  }
  assert.equal(requests.length,3);
});
