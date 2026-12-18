'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const file of ['ledger','wiki-text','measurements','graph','icons','views','answers','ask-view']){
  require('../dist/'+file+'.js');
}
const pid='Patient/unit';
function fromRecord(type,fields){
  const r={resourceType:type,id:'source-example',subject:{reference:pid},...fields};
  const rows=Ledger.ingest([],[{resourceType:'Patient',id:'unit'},r]).rows;
  return ChartGraph.build(rows,pid).nodes.get(type+'/'+r.id);
}
test('chart, direct record and cited answer display readable values with report precision and no JSON',()=>{
  const n=fromRecord('Observation',{status:'final',effectiveDateTime:'2018-11-23',code:{text:'Total Cholesterol'},
    category:[{coding:[{code:'laboratory'}]}],valueQuantity:{value:173.81209086671706,unit:'mg/dL'}});
  for(const html of [Views.evidence(n),Views.evidence(n,0),Views.evidence(n,0,0,{
    id:n.key+'#0',version:0,source:n.key,text:n.facts[0].text
  },true)]){
    assert.match(html,/Nov 23, 2018/);
    assert.match(html,/<h2>Total Cholesterol<\/h2>/);
    assert.match(html,/<mark>≈ 173\.81 mg\/dL<\/mark>/);
    assert.match(html,/As recorded · 173\.81209086671706 mg\/dL/);
    assert.match(html,/Status<\/dt><dd><mark>final<\/mark>/);
    assert.match(html,/Category<\/dt><dd><mark>laboratory<\/mark>/);
    assert.doesNotMatch(html,/<pre|<details|FHIR source|resourceType|valueQuantity|&quot;subject&quot;/);
  }
  for(const bad of [{version:45},{text:'wrong'},{source:'Observation/different'}]){
    const html=Views.evidence(n,0,0,{...bad,id:n.key+'#0'});
    assert.match(html,/could not be verified/);
    assert.doesNotMatch(html,/<mark>/);
  }
});
test('measurements retain comparators, zero, components, false and reasons for a missing result',()=>{
  const render=fields=>Views.evidence(fromRecord('Observation',{code:{text:'Test'},...fields}),0);
  assert.match(render({valueQuantity:{comparator:'<',value:0.000123456,unit:'mg'}}),/<mark>&lt;0\.000123456 mg<\/mark>/);
  assert.match(render({valueBoolean:false}),/<mark>No<\/mark>/);
  assert.match(render({dataAbsentReason:{text:'Not performed'}}),/<mark>Unavailable · Not performed<\/mark>/);
  const parts=render({component:[{code:{text:'First'},valueInteger:0},{code:{text:'Second'},valueString:'<script>text'}]});
  assert.match(parts,/First<\/dt><dd><mark>0<\/mark>.*Second<\/dt><dd><mark>&lt;script&gt;text/);
  assert.doesNotMatch(parts,/<script|<pre/);
});
test('report narrative is readable, repeated structured entries highlight only the selected row',()=>{
  const report=fromRecord('DiagnosticReport',{status:'final',text:{status:'generated',div:'<div><p>Written narrative.</p><script>hidden()</script></div>'}});
  const html=Views.evidence(report);
  assert.match(html,/Record narrative[\s\S]*Written narrative\./);
  assert.doesNotMatch(html,/hidden\(\)|<script|<pre|resourceType/);
  const risk=fromRecord('RiskAssessment',{status:'final',prediction:[{outcome:{coding:[{display:'First event'}]}},{outcome:{coding:[{display:'Second event'}]}}]});
  const selected=Views.evidence(risk,1);
  assert.match(selected,/<mark>[^<]*Second event<\/mark>/);
  assert.doesNotMatch(selected,/<mark>[^<]*First event|<pre/);
});
const quote='The family denies cough and fever.';
const text='Patient ID: unit\r\n🩺 '+quote+'\r\nFollow-up.\r\n'+quote;
const source='Note/synthetic';
function item(index,focus,start=text.lastIndexOf(quote)){
  return {source,version:0,id:source+'#'+index,kind:'Note',text:quote,start,end:start+quote.length,
    ai:true,subject:'family',assertion:'negated',category:'conditions',focus,date:'2026-12-13',model:'openrouter/free'};
}
const cough=item(8,'cough'),fever=item(9,'fever');
function node(){
  const raw={resourceType:'Note',id:'synthetic',title:'Report',text,subject:{reference:pid}};
  const rows=Ledger.ingest([],[{resourceType:'Patient',id:'unit'},raw]).rows;
  const n=ChartGraph.build(rows,pid).nodes.get(source);
  n.extraction={state:'complete',count:2,models:['openrouter/free']};
  n.facts=[cough,fever].map(x=>({...x,source:n}));
  return n;
}
function hit(kind,evidence,owner=pid){
  return {pid:owner,kind,via:'Keyword',evidence,name:'Demo'};
}
test('same sentence, separate mention IDs, exact original UTF-16 occurrence and qualifiers',()=>{
  const n=node();
  const html=Views.evidence(n,'9');
  assert.match(html,/Extraction complete · 2 AI mentions/);
  assert.match(html,/Subject family.*Assertion negated/);
  assert.match(html,/openrouter\/free/);
  assert.match(html,/🩺 The family denies cough and fever\.[\s\S]*Follow-up\.\s*<mark>The family denies cough and <b><u>fever<\/u><\/b>\.<\/mark>/);
  assert.match(html,/data-id="Note\/synthetic#8"/);
  assert.match(html,/data-id="Note\/synthetic#9" data-version="0" aria-current="true"/);
  assert.match(Views.evidence(n,8,0,cough),/<mark>The family denies <b><u>cough<\/u><\/b> and fever\.<\/mark>/);
  assert.match(Views.fact(n.facts[1]),/fever.*<\/strong>[\s\S]*family.*negated/);
});
test('a stale, mismatched or foreign citation does not mark unrelated text',()=>{
  const n=node();
  const first=text.indexOf(quote);
  for(const bad of [{start:0},{source:'Note/wrong'},{id:source+'#2'},{version:2},{text:'unrelated'},{focus:'invented'},
    {start:first,end:first+quote.length},{focus:'fever'}]){
    const html=Views.evidence(n,8,0,{...cough,...bad});
    assert.match(html,/could not be verified/);
    assert.doesNotMatch(html,/<mark>/);
  }
});
test('pending, failed and empty extraction show source text without manufacturing facts',()=>{
  const n=node();
  n.facts=[];
  for(const state of ['pending','failed','complete']){
    n.extraction={state,count:0,models:['<img src=x>']};
    assert.ok(Views.doc(n,true).includes('Extraction '+state));
    const html=Views.evidence(n);
    assert.ok(html.includes('Extraction '+state));
    assert.ok(html.includes(quote));
    assert.doesNotMatch(html,/Source entries|Selected mention|<img/);
  }
});
test('an extracted FHIR mention points back to the right field in decoded source text',()=>{
  const raw={resourceType:'DiagnosticReport',id:'mixed',subject:{reference:pid},status:'final',
    conclusion:quote,presentedForm:[{contentType:'text/html',data:Buffer.from('<p>'+quote+'</p>').toString('base64')}]};
  const rows=Ledger.ingest([],[{resourceType:'Patient',id:'unit'},raw]).rows;
  const start=ChartGraph.describe(raw).body.lastIndexOf(quote);
  rows.find(x=>x.key==='DiagnosticReport/mixed').extraction={state:'complete',models:['model/test'],count:1,
    entries:[{quote,start,end:start+quote.length,focus:'cough',category:'conditions',subject:'family',assertion:'negated',date:''}]};
  const n=ChartGraph.build(rows,pid).nodes.get('DiagnosticReport/mixed');
  const html=Views.evidence(n,0);
  assert.match(html,/HTML formatting has been removed/);
  assert.match(html,/The family denies cough and fever\.\s*<mark>The family denies <b><u>cough/);
  assert.match(html,/Report conclusion/);
  assert.doesNotMatch(html,/<pre|&quot;conclusion&quot;|FHIR source|presentedForm\.0/);
  assert.match(html,/model\/test/);
});
test('AI review and claims keep distinct mentions, qualifiers and citation indices',async t=>{
  const hits=[hit('fact',[cough]),hit('fact',[fever]),hit('cell',[cough,fever]),hit('fact',[cough],'')];
  const state=AskView.build({hits},null,'fever');
  assert.deepEqual(state.targets.map(x=>x.id),[cough.id,fever.id]);
  assert.deepEqual(state.evidence.map(x=>x.index),[1,0]);
  assert.equal(state.targets[1].text,quote);
  assert.match(AskView.listHTML(state),/AI mention[\s\S]*Subject family.*Assertion negated/);
  assert.match(AskView.form(state,'fever'),/data-id="1"[^>]*>[\s\S]*1\. fever/);
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const sent=JSON.parse(JSON.parse(options.body).messages[1].content);
    assert.equal(sent.evidence.length,2);
    assert.match(sent.evidence[0].text,/subject family · assertion negated · focus “fever”/);
    assert.ok(sent.evidence[0].text.endsWith(quote));
    assert.doesNotMatch(options.body,/Note\/synthetic|Patient\/unit|openrouter\/free.*openrouter\/free/);
    const claims=[{text:'The family denies fever.',sources:[1]}];
    return Response.json({choices:[{message:{content:JSON.stringify({claims})}}]});
  });
  const claims=await WikiAnswers.ask('fever',state.evidence,'dummy-key');
  assert.match(AskView.answer(state,claims),/data-a="evidence" data-id="1"[^>]*>\[1\]/);
});
test('unextracted passages keep separate source offsets and never use a title as evidence',()=>{
  const n=node();
  n.facts=[];
  const first=text.indexOf(quote),second=text.lastIndexOf(quote);
  const passage=start=>({source,id:source,version:0,text:quote,start,end:start+quote.length,kind:'Note'});
  const hits=[hit('chunk',[passage(first)]),hit('chunk',[passage(second)]),
    hit('chunk',[{source,id:source,version:0,text:'Consult title',kind:'Note'}])];
  const state=AskView.build({hits},pid,'fever');
  assert.deepEqual(state.evidence.map(x=>x.start),[first,second]);
  assert.doesNotMatch(AskView.listHTML(state,'chunk'),/Structured fact|AI mention/);
  assert.match(Views.evidence(n,undefined,0,state.targets[1]),/Follow-up\.\s*<mark>The family denies cough and fever\.<\/mark>/);
});
test('matching structured allergy evidence survives a result set dominated by visit titles',()=>{
  const hits=Array.from({length:12},(_,i)=>{
    const source='Encounter/'+i;
    return hit('cell',[{source,id:source,text:'Annual review',kind:'Encounter'}]);
  });
  hits.push(hit('fact',[{source:'AllergyIntolerance/a',id:'AllergyIntolerance/a#0',kind:'Allergy record',
    text:'Penicillin — rash',category:'allergies'}]));
  const state=AskView.build({hits},null,'Which patients have a documented allergy?');
  assert.deepEqual(state.evidence.map(x=>x.text),['Penicillin — rash']);
});
test('an unrelated vector neighbor is visible in search but excluded from a direct-match answer',()=>{
  const hits=[hit('chunk',[{source,id:source,version:0,start:0,end:12,text:'No fracture.',kind:'Report'}]),
    hit('fact',[{source:'Observation/b',id:'Observation/b#0',kind:'Observation',text:'Body mass index 23.6'}],'Patient/b')];
  const state=AskView.build({hits},null,'Which patients have a fracture?');
  assert.deepEqual(state.evidence.map(x=>x.text),['No fracture.']);
  assert.equal(state.list.length,2);
  assert.equal(AskView.build({hits},null,'skeletal injury').evidence.length,2);
});
