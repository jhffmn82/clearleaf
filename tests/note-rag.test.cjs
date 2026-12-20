'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {rows,retrieve}=require('../dist/note-rag.js');
const {build}=require('../dist/note-graph.js');
const histories=require('../dist/histories.js');

function chart(patient,...notes){
  const pid='Patient/'+patient;
  return {pid,visits:[],documents:notes.map((sentences,i)=>{
    const body=sentences.join('\n\n');
    let start=0;
    return {pid,id:'DocumentReference/'+i,version:0,date:'2026-03-01',kind:'Document',
      title:'Note '+i,body,visits:['Encounter/shared'],links:['DocumentReference/2'],
      sentences:sentences.map(s=>{
        const part={start,end:start+s.length};
        start=part.end+2;
        return part;
      })};
  })};
}
const load=({patient,resources})=>build([patient,...resources]);
const question='How did my knee feel?';

test('exact UTF-16 sentence offsets, one MiniLM pair per matched document, whole parent text only',async()=>{
  const g=chart('one',['📝 Record of visit.','My knee hurt.','I used ice.'],['It felt better.'],['Unrelated record.']);
  const [a,b,c,d]=rows(g);
  assert.deepEqual(b,{id:'DocumentReference/0@21',kind:'chunk',pid:g.pid,
    source:'DocumentReference/0',text:'My knee hurt.',start:21,end:34});
  assert.equal(a.start,0);
  const signal=new AbortController().signal;
  const result=await retrieve({question,graphs:[g],scores:new Float32Array([.32,.93,.91,.72,.01]),signal,
    async rerank(q,passages,s){
      assert.equal(q,question);
      assert.equal(s,signal);
      assert.deepEqual(passages,['2026-03-01 · Document · Note 0\n'+b.text+' '+c.text,'2026-03-01 · Document · Note 1\n'+d.text]);
      return [-2,5];
    }});
  assert.equal(result.reranked,true);
  assert.equal(result.omitted,0);
  assert.deepEqual(result.evidence.map(r=>r.source),[d.source,b.source]);
  assert.deepEqual(result.evidence[1],{alias:'P1',patient:g.pid,source:b.source,id:b.source,version:0,
    date:'2026-03-01',kind:'Document',title:'Note 0',text:g.documents[0].body,start:b.start,end:b.end,
    matches:[b,c].map(({start,end})=>({start,end})),structured:false,via:'Keyword + semantic'});
});

test('procedure scope filters before ranking without shifting scores or admitting related neighbors',async()=>{
  const g=load(histories.infection),question='What signs of moisture were reported?';
  const scores=rows(g).map(r=>r.text.includes('abrasion on the left shin')?1:r.text.includes('wet patch')?.9:.01);
  const one=await retrieve({question,graphs:[g],scores,anchor:'Procedure/cldemo-op',
    async rerank(q,texts){
      assert.equal(texts.length,1);
      assert.match(texts[0],/wet patch/);
      return [4];
    }});
  assert.equal(one.reranked,true);
  assert.deepEqual(one.evidence.map(r=>r.date),['2026-01-09']);
  assert.match(one.evidence[0].text,/No wound examination was possible by phone/);
  const full=await retrieve({question,graphs:[g],scores});
  assert.deepEqual(full.evidence.map(r=>r.date),['2026-01-09','2026-01-04']);
  await assert.rejects(retrieve({question,graphs:[g],scores,anchor:'Procedure/unknown'}),/context/);
  await assert.rejects(retrieve({question,graphs:[g,load(histories.patient)],anchor:'Procedure/cldemo-op'}),/context/);
});

test('source IDs can repeat across patients without merging histories or citations',async()=>{
  const a=chart('A',['A note.'],['A second note.']),b=chart('B',['B note.']);
  const result=await retrieve({question,graphs:[a,b],scores:[.97,.81,.86]});
  assert.deepEqual(result.evidence.map(e=>[e.alias,e.patient,e.id,e.text]),[
    ['P1',a.pid,'DocumentReference/0','A note.'],
    ['P2',b.pid,'DocumentReference/0','B note.'],
    ['P1',a.pid,'DocumentReference/1','A second note.']
  ]);
  await assert.rejects(retrieve({question,graphs:[a,a]}),/context/);
  for(const change of [{pid:b.pid},{version:1},{id:a.documents[1].id},{sentences:[{start:0,end:999}]}]){
    const g=structuredClone(a);
    Object.assign(g.documents[0],change);
    assert.throws(()=>rows(g),/context/);
  }
});

test('fuse semantic and literal hits, preserving just keywords without usable similarities',async()=>{
  const g=chart('one',['My knee hurt.'],['I was sore.'],['I have an appointment.']);
  for(const scores of [null,[],[NaN,1,0]]){
    const result=await retrieve({question,graphs:[g],scores});
    assert.deepEqual(result.evidence.map(e=>[e.text,e.via]),[['My knee hurt.','Keyword']]);
  }
  for(const rerank of [null,async()=>[NaN],async()=>{throw Error('runtime offline');}]){
    const result=await retrieve({question,graphs:[g],scores:[0,.9,.01],rerank});
    assert.equal(result.reranked,false);
    assert.deepEqual(result.evidence.map(e=>[e.text,e.via]),[['My knee hurt.','Keyword'],['I was sore.','Semantic']]);
  }
  const empty=await retrieve({question:'How was my wrist?',graphs:[g],scores:[0,0,0]});
  assert.deepEqual(empty.evidence,[]);
  assert.deepEqual(await retrieve({question,graphs:[chart('empty')],scores:[]}),
    {evidence:[],reranked:false,omitted:0});
});

test('rank at most twenty distinct parent notes and count omitted documents once',async()=>{
  const g=chart('one',...Array.from({length:23},(_,i)=>['A'+i,'B'+i]));
  const scores=rows(g).map((r,i)=>.5+i/100);
  const result=await retrieve({question,graphs:[g],scores,rerank:async(q,passages)=>{
    assert.deepEqual(passages.map(t=>t.split('\n').at(-1)),Array.from({length:20},(_,i)=>'A'+(22-i)+' B'+(22-i)));
    return passages.map(()=>1);
  }});
  assert.equal(result.reranked,true);
  assert.equal(result.omitted,3);
  assert.equal(result.evidence.length,20);
  assert.equal(new Set(result.evidence.map(e=>e.id)).size,20);
  assert.equal(result.evidence[0].text,g.documents[22].body);
});

test('the budget leaves notes intact, skipping oversized notes and continuing to smaller ones',async()=>{
  const tooLarge='x'.repeat(60001);
  const g=chart('one',[tooLarge],['a'.repeat(45000)],['b'.repeat(18000)],['c'.repeat(15000)]);
  const result=await retrieve({question,graphs:[g],scores:[.99,.91,.85,.8]});
  assert.equal(result.omitted,2);
  assert.deepEqual(result.evidence.map(e=>e.text),[g.documents[1].body,g.documents[3].body]);
  assert.deepEqual(await retrieve({question,graphs:[chart('one',[tooLarge])],scores:[.99]}),
    {evidence:[],reranked:false,omitted:1});
});

function observations(){
  const subject={reference:'Patient/clinical'};
  const resource=(code,date,value,id)=>({resourceType:'Observation',status:'final',id,subject,
    code:{text:code},effectiveDateTime:date,valueQuantity:{value,unit:'mg/dL'}});
  const readings=Array.from({length:35},(_,i)=>
    resource('Glucose [Mass/volume] in Blood',new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),100+i,'g'+i));
  return build([{resourceType:'Patient',id:'clinical'},...readings,
    {...resource('Blood pressure','2026-02-12',null,'bp'),component:[
      {code:{text:'Systolic blood pressure'},valueQuantity:{value:121,unit:'mmHg'}},
      {code:{text:'Diastolic blood pressure'},valueQuantity:{value:75,unit:'mmHg'}}
    ]},
    {...resource('Hemoglobin A1c','2026-02-13',null,'a1c'),valueQuantity:{value:5.7,unit:'%'}},
    {resourceType:'AllergyIntolerance',id:'allergy',patient:subject,code:{text:'Latex'},recordedDate:'2026-02-17'},
    {resourceType:'MedicationRequest',id:'rx',subject,status:'active',authoredOn:'2026-02-19',
      medicationCodeableConcept:{text:'Metoprolol'},note:[{text:'We discussed the plan.'}]}
  ],{structured:true});
}

test('date and topic select the correct structured value even beyond twenty repeated observations',async()=>{
  const g=observations(),list=rows(g);
  const scores=list.map(r=>r.source.startsWith('Observation/g')?.65:.79);
  const ask=question=>retrieve({question,graphs:[g],scores,rerank:async(q,texts)=>texts.map((t,i)=>i)});
  const latest=await ask('What is my latest blood sugar?');
  assert.equal(latest.evidence[0].date,'2026-02-04');
  assert.match(latest.evidence[0].text,/134 mg\/dL/);
  assert.ok(latest.evidence[0].structured);
  assert.equal(latest.evidence[0].via,'Keyword + semantic');
  const jan=await ask('What was my most recent blood sugar in January 2026?');
  assert.equal(jan.evidence[0].date,'2026-01-31');
  assert.ok(jan.evidence.every(r=>r.date.startsWith('2026-01')));
  const day=await ask('Please show my glucose on 2026-01-12.');
  assert.equal(day.evidence.length,1);
  assert.match(day.evidence[0].text,/111 mg\/dL/);
  for(const [topic,re] of [['blood pressure',/121 mmHg[\s\S]*75 mmHg/],['HbA1c',/5.7 %/],
    ['prescribed medication',/Metoprolol/],['allergies',/Latex/]]){
    const result=await ask('What is my latest '+topic+'?');
    assert.match(result.evidence[0].text,re,topic);
  }
});

test('search the original structured fields and keep the accompanying prose in the model input',async()=>{
  const g=observations();
  const result=await retrieve({question:'What was prescribed?',graphs:[g],scores:null});
  assert.equal(result.evidence.length,1);
  const entry=result.evidence[0];
  assert.equal(entry.source,'MedicationRequest/rx');
  assert.match(entry.text,/We discussed the plan\.[\s\S]*Metoprolol/);
  assert.match(entry.text.slice(entry.start,entry.end),/^Prescription · Metoprolol/);
  const value=await retrieve({question:'134 mg',graphs:[g]});
  assert.match(value.evidence[0].text,/134 mg\/dL/);
});

test('mixed questions can retrieve both orders and symptom narratives from a chart with repeated prescriptions',async()=>{
  const g=chart('mixed',...Array.from({length:29},()=>['Prescription · cough medication']),
    ['Reported a cough during a respiratory infection.']);
  g.documents.forEach((d,i)=>{
    if(i===29)return;
    Object.assign(d,{structured:true,kind:'Prescription',id:'MedicationRequest/rx'+i});
  });
  const question='What symptoms were reported with the respiratory infection and what was prescribed?';
  const {evidence}=await retrieve({question,graphs:[g],scores:rows(g).map((_,i)=>i===29?.01:.92)});
  assert.equal(evidence.length,20);
  assert.ok(evidence.some(r=>r.text.includes('respiratory infection')));
  assert.ok(evidence.some(r=>r.text.includes('cough medication')));
});

test('an interrupted rerank never returns evidence to a later patient',async()=>{
  const g=chart('one',['A'],['B']);
  const controller=new AbortController();
  const args={question,graphs:[g],scores:[.9,.8],signal:controller.signal};
  await assert.rejects(retrieve({...args,rerank:async()=>{controller.abort();return [1,0];}}),{name:'AbortError'});
  await assert.rejects(retrieve(args),{name:'AbortError'});
});

test('runtime BGE, BM25 and MiniLM preserve the prescription, actual use and unfilled order',async()=>{
  const {encode}=require('../backend/embed.cjs');
  const {PROMPT}=require('../dist/wiki-vectors.js');
  const {score}=require('../dist/reranker.js');
  async function ask(graph,question){
    const vectors=await encode(rows(graph).map(r=>r.text));
    const [query]=await encode([PROMPT+question]);
    const scores=vectors.map(v=>v.reduce((sum,x,j)=>sum+x*query[j],0));
    const result=await retrieve({question,graphs:[graph],scores,rerank:score});
    assert.equal(result.reranked,true);
    return result.evidence;
  }
  for(const h of [histories.patient,histories.atlas]){
    const graph=load(h);
    const evidence=await ask(graph,'Which medicines did I try and why did I stop?');
    const text=evidence.map(e=>e.text).join('\n');
    assert.match(text,/prescribed propranolol|prescription for propranolol/);
    assert.match(text,/took propranolol for nine days.*felt lightheaded/);
    if(h===histories.patient)assert.match(text,/prescription for topiramate/);
    assert.match(text,/never picked up.*copay.*Her sister .*nausea/);
    assert.deepEqual(await ask(graph,'What is my blood pressure?'),[]);
  }
});

test('structured medication orders and administrative headers do not displace relevant patient reports',async()=>{
  const {encode}=require('../backend/embed.cjs');
  const {PROMPT}=require('../dist/wiki-vectors.js');
  const {score}=require('../dist/reranker.js');
  const graphs=[histories.patient,histories.infection,histories.atlas,...histories.population]
    .map(h=>build([h.patient,...h.resources],{structured:true}));
  const embeddings=await encode(graphs.flatMap(g=>NoteGraph.embeddingRows(g,rows(g))).map(r=>r.text));
  async function search(question,selected){
    const [query]=await encode([PROMPT+question]);
    const count=selected.reduce((n,g)=>n+rows(g).length,0);
    const scores=embeddings.slice(0,count).map(v=>v.reduce((sum,x,j)=>sum+x*query[j],0));
    const result=await retrieve({question,graphs:selected,scores,rerank:score});
    assert.equal(result.reranked,true);
    return result.evidence;
  }
  const meds=await search('Which headache medicines did I actually try, and why did I stop?',graphs.slice(0,1));
  assert.match(meds[0].text,/stopped it because I felt lightheaded/);
  assert.ok(meds[0].matches.some(x=>meds[0].text.slice(x.start,x.end).includes('stopped it')));
  assert.ok(meds.some(x=>x.kind==='Prescription'&&x.text.includes('Propranolol')));
  assert.ok(meds.some(x=>x.text.includes('never picked up')));
  const rides=await search('Which notes mention a problem getting a ride to follow-up?',graphs);
  assert.ok(!rides.some(x=>x.kind==='Encounter'));
  const top=rides.slice(0,8).map(x=>x.text).join(' ');
  for(const term of ['ride did not arrive','denied','taxi','bus','no way to get there']) assert.ok(top.includes(term),term);
});

test('visit chronology keeps dated notes despite weak similarity, and excludes planned visits',async()=>{
  const h=structuredClone(histories.patient);
  const appt=h.resources.find(x=>x.resourceType==='Encounter');
  h.resources.push({...appt,id:'future',status:'planned',period:{start:'2030-03-06'}});
  const graph=build([h.patient,...h.resources],{structured:true});
  for(const [phrasing,expected] of [['last visit','2025-08-03'],['first appointment','2025-05-07'],['most recent encounter','2025-08-03']]){
    const {evidence}=await retrieve({question:'What was I tracking at my '+phrasing+'?',graphs:[graph],
      scores:rows(graph).map(()=>.02),rerank:async(q,ps)=>ps.map(()=>-12)});
    assert.equal(evidence[0].date,expected);
    assert.equal(evidence[0].kind,'Document');
    assert.ok(evidence.every(e=>e.date!=='2030-03-06'));
  }
});
test('visit chronology respects the selected operation and never promotes outside exams',async()=>{
  const {patient,resources}=histories.infection;
  const graph=build([patient,...resources],{structured:true});
  const {evidence}=await retrieve({question:'What was recorded at the first visit?',graphs:[graph],anchor:'Procedure/cldemo-op'});
  assert.equal(evidence[0].date,'2026-01-06');
  assert.ok(!evidence.some(e=>e.date==='2026-01-04'));
});
