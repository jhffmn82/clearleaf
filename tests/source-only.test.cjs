'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const key of ['patient-scope','icons','measurements','graph','views','source-only'])require('../dist/'+key+'.js');
const profile={resourceType:'Patient',id:'sample',name:[{text:'Alex <Sample>'}],birthDate:'1982-06-10'};
const subject={reference:'Patient/sample'};
const data=Buffer.from('No longer taking this medicine.\nQuestions & follow-up.').toString('base64');
const document={resourceType:'DocumentReference',id:'note',subject,status:'current',date:'2026-01-20',
  content:[{attachment:{title:'Phone call',contentType:'text/plain',data}}]};
const observation={resourceType:'Observation',id:'pulse',subject,status:'final',code:{text:'Pulse'},
  effectiveDateTime:'2026-01-19',valueQuantity:{value:76,unit:'bpm'}};

test('reads originals in date order with no graph, indexing, model, login storage or network',t=>{
  const blocked=()=>assert.fail('unexpected data processing');
  for(const fn of ['build','describe'])t.mock.method(ChartGraph,fn,blocked);
  t.mock.method(globalThis,'fetch',blocked);
  const list=[profile,observation,document],original=structuredClone(list);
  const html=SourceOnly.html(list);
  assert.deepEqual(list,original);
  assert.match(html,/Alex &lt;Sample&gt;/);
  assert.match(html,/prepared chart is unavailable/);
  assert.match(html,/No saved summary is shown/);
  assert.match(html,/data-a="leave"/);
  assert.match(html,/data-a="refresh"/);
  assert.equal(html.match(/<details>/g).length,3);
  assert.match(html,/Date of birth[\s\S]*Jun 10, 1982/);
  assert.ok(html.indexOf('Phone call')<html.indexOf('Pulse'));
  assert.match(html,/No longer taking this medicine\.\nQuestions &amp; follow-up\./);
  assert.match(html,/76 bpm/);
  assert.ok(!html.includes(data));
  assert.doesNotMatch(html,/resourceType|Patient\/sample|<script|<pre|data-a="ask"|API key|Ask an AI Agent/i);
});

test('renders all authorized types and strips untrusted markup without loading linked attachments',()=>{
  const others=['Encounter','Condition','DiagnosticReport','Procedure','MedicationRequest',
    'MedicationStatement','CarePlan','ClinicalImpression','Composition'].map((resourceType,i)=>({
    resourceType,id:'case'+i,subject,title:'Record '+i,status:'final'
  }));
  const records=[profile,...others,observation,document,
    {resourceType:'AllergyIntolerance',id:'allergy',patient:subject,code:{text:'Latex'}},
    {resourceType:'Immunization',id:'shot',patient:subject,vaccineCode:{text:'Vaccine'}},
    {...document,id:'linked',content:[{attachment:{url:'https://untrusted.invalid',contentType:'application/pdf'}}]}];
  others[2].conclusion='Report <img src="test"> excerpt';
  others[6].text={status:'generated',div:'<div>Some text<script>untrusted()</script>.</div>'};
  const html=SourceOnly.html(records);
  assert.equal(html.match(/<details>/g).length,records.length);
  assert.match(html,/Report &lt;img src=&quot;test&quot;&gt; excerpt/);
  assert.match(html,/Some text\./);
  assert.match(html,/no readable text/);
  assert.doesNotMatch(html,/untrusted|<script|<img|<iframe|href=|resourceType/);
});

test('rejects mixed ownership and handles a patient-only grant without stale records',()=>{
  assert.throws(()=>SourceOnly.html([profile,{...document,subject:{reference:'Patient/another'}}]),/context/);
  assert.throws(()=>SourceOnly.html([profile,document,document]),/context/);
  const html=SourceOnly.html([profile]);
  assert.match(html,/No other records were returned/);
  assert.doesNotMatch(html,/Phone call|Pulse/);
});
