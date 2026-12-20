'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Store}=require('../backend/store.cjs');
for(const name of ['patient-scope','wiki-search','icons','views','answers','ask-view','patient-index'])require('../dist/'+name+'.js');

// Materialize genuine SQLite passages. Supply a deterministic first hit per
// bundle so that these tests isolate selection from retrieval quality.
function replay(t,list){
  const store=new Store(':memory:');
  t.after(()=>store.close());
  const pid=PatientScope.validate(list);
  store.input(list);
  const graph=ChartGraph.build(store.chart(pid),pid);
  const rows=store.stmt('SELECT pid,rid,bundle,kind FROM record WHERE pid=? ORDER BY id').all(pid);
  const hits=PatientIndex.shortlist(store.hits(rows),graph);
  const allowed=store.hits(rows).flatMap(h=>h.evidence);
  return (question,keys=null,options={})=>{
    const ranked=keys?hits.filter(h=>keys.includes(h.bundle)):hits;
    const state=AskView.build({hits:ranked},pid,question,graph,options);
    for(const e of state.evidence){
      assert.equal(e.patient,pid);
      assert.equal(e.version,graph.nodes.get(e.source).row.current);
      assert.equal(state.targets[e.index].source,e.source);
      assert.ok(allowed.some(x=>x.source===e.source&&x.date===e.date&&x.kind===e.kind&&x.text===e.text));
      if(e.start!=null)assert.equal(graph.nodes.get(e.source).body.slice(e.start,e.end),e.text);
    }
    return state;
  };
}
const ids=s=>s.evidence.map(e=>e.source);
const patient={resourceType:'Patient',id:'history'};
const subject={reference:'Patient/history'};
const visit=(id,reasonReference=[])=>({resourceType:'Encounter',id,subject,status:'finished',reasonReference,
  type:[{text:'Clinic visit'}],period:{start:'2025-07-03'}});
const note=(id,text,encounter)=>({resourceType:'DocumentReference',id,status:'current',subject,date:'2025-07-03',
  context:encounter?{encounter:[{reference:'Encounter/'+encounter}]}:undefined,
  content:[{attachment:{contentType:'text/plain',data:Buffer.from(text).toString('base64')}}]});

test('a report title identifies a test while its exact negative conclusion and later notes remain citable',t=>{
  const {patient,resources}=WikiExamples[1];
  const query=replay(t,[patient,...resources]);
  const question='What did the X-ray show, and how did my wrist recover?';
  const s=query(question);
  const report=s.evidence.find(e=>e.source==='DiagnosticReport/wrist-imaging');
  assert.equal(report.text,'No acute fracture or dislocation was seen.');
  assert.ok(s.evidence.some(e=>e.text.includes('prolonged typing')));
  assert.ok(s.evidence.some(e=>e.text.includes('full wrist movement')));
  assert.ok(!ids(s).some(key=>key.startsWith('Observation/')));
  assert.ok(!ids(query(question,null,{legacy:true})).includes(report.source));
});

test('seasonal symptom and allergy wordings keep the consultation and the following spring note',t=>{
  const {patient,resources}=WikiExamples[0];
  const keys=['DocumentReference/allergy-consult','DocumentReference/spring26-review'];
  const list=resources.filter(r=>keys.includes('DocumentReference/'+r.id));
  const query=replay(t,[patient,...list]);
  for(const q of ['How did my itchy eyes change over the spring seasons?','What did my allergy test show and how were symptoms the following spring?']){
    const s=query(q);
    assert.deepEqual(new Set(ids(s)),new Set(keys));
    assert.ok(s.evidence.some(e=>e.text.includes('response to grass pollen')));
    assert.ok(s.evidence.some(e=>e.text.includes('using cetirizine during pollen season')));
  }
});

test('a long clinical note retains the later plan and an independent note does not leak in',t=>{
  const report={resourceType:'Composition',id:'soap',subject,status:'preliminary',date:'2025-07-03',
    section:[{title:'History',text:{div:'<div>Cough for several days. '+'History reviewed. '.repeat(53)+'</div>'}},
      {title:'Plan',text:{div:'<div>Discussed possible next steps while waiting for further evaluation. Imaging: Chest X-ray</div>'}}]};
  const query=replay(t,[patient,report,note('unrelated','An unrelated foot examination.')]);
  const s=query('What testing did my notes mention for my cough?');
  const extra=s.evidence.find(e=>e.text.includes('Imaging: Chest X-ray'));
  assert.ok(extra?.start>0);
  assert.deepEqual([...new Set(ids(s))],['Composition/soap']);
  assert.equal(s.retrieval.additionalPassages,1);
  assert.match(AskView.summary(s),/Additional passage/);
  assert.equal(query('What did the notes mention about LDL?').evidence.length,0);
});

test('a confirmed diagnosis recovers a directly linked care plan but not other same-day plans',t=>{
  const condition={resourceType:'Condition',id:'joint',subject,code:{text:'Joint injury'},onsetDateTime:'2025-07-03'};
  const plan={resourceType:'CarePlan',id:'therapy',subject,status:'completed',title:'Mobility rehabilitation',
    addresses:[{reference:'Condition/joint'}],period:{start:'2025-07-03'}};
  const query=replay(t,[patient,condition,plan,{...plan,id:'other',addresses:[],title:'Medication reconciliation'}]);
  const key=['Condition/joint'];
  assert.deepEqual(ids(query('What follow-up did I have for the joint injury?',key,{expand:false})),key);
  const s=query('What follow-up did I have for the joint injury?',key);
  assert.deepEqual(ids(s),[...key,'CarePlan/therapy']);
  assert.equal(s.retrieval.outsideRanked,1);
  assert.equal(s.retrieval.linked,1);
});

test('an exact medication title and date preserve distinct conflicting log entries',t=>{
  const row=(id,text,date)=>({resourceType:'MedicationStatement',id,subject,status:'active',
    medicationCodeableConcept:{text:'Metered dose inhaler'},effectiveDateTime:date+'T08:00:00Z',note:[{text}]});
  const query=replay(t,[patient,...['missed','taken','taken','taken'].map((text,i)=>row(String(i),text,'2025-07-03')),
    row('earlier','missed','2025-06-29')]);
  const s=query('What does the July 3, 2025 inhaler log say?');
  assert.equal(new Set(ids(s)).size,4);
  assert.deepEqual(s.evidence.map(x=>x.text).sort(),['missed','taken','taken','taken']);
});

test('a selected procedure includes explicitly related visits only and rejects an invalid anchor',t=>{
  const anchor='Procedure/operation';
  const surgery={resourceType:'Procedure',id:'operation',subject,status:'completed',performedDateTime:'2025-07-03',
    code:{text:'Procedure A'},encounter:{reference:'Encounter/primary'}};
  const query=replay(t,[patient,surgery,visit('primary'),visit('follow',[{reference:anchor}]),visit('unrelated'),
    note('first','The incision was closed.','primary'),note('second','A wound concern was reported.','follow'),
    note('third','An unrelated wound was checked.','unrelated')]);
  const s=query('Summarize the wound history.',[anchor],{anchor});
  assert.deepEqual(new Set(ids(s)),new Set([anchor,'DocumentReference/first','DocumentReference/second']));
  assert.throws(()=>query('Summarize the wound history.',null,{anchor:'Procedure/missing'}),/context/);
  assert.throws(()=>query('Summarize the wound history.',null,{anchor:'Encounter/follow'}),/context/);
});
