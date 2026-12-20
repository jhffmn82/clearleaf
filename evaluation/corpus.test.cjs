'use strict';
// Grader-side only. This module reads the key. Do not import from application code.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
for(const file of ['patient-scope','ledger','source-body','wiki-text','wiki-sample'])require('../dist/'+file+'.js');
const histories=require('../dist/histories.js');
const demo=[...WikiExamples,histories.patient,histories.infection,...histories.population];
const fixture=file=>JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures',file+'.json'),'utf8'));
const [charts,population,development,inputs,gold,manifest,updates]=
  ['charts','population','development','inputs','gold','manifest','updates'].map(fixture);
const pid=t=>'Patient/'+t.patient.id;
const key=r=>r.resourceType+'/'+r.id;
const docs=t=>t.resources.filter(r=>r.resourceType==='DocumentReference');
const byPatient=new Map([...charts,...population].map(t=>[pid(t),t]));
const factsBySource=Map.groupBy(gold.facts,f=>f.source);
const sameMembers=(a,b)=>assert.deepEqual([...a].sort(),[...b].sort());
const unique=a=>assert.equal(a.length,new Set(a).size);
const sourceAt=(p,s)=>byPatient.get(p)?.resources.find(r=>key(r)===s);
const all=t=>[t.patient,...t.resources];
const body=r=>Buffer.from(r.content[0].attachment.data,'base64').toString('utf8');
const compareSpans=(a,b)=>a.start-b.start||a.end-b.end;
function checkSpan(item){
  const d=sourceAt(item.pid,item.source);
  assert.equal(d?.resourceType,'DocumentReference',item.source);
  assert.equal(d.meta.versionId,item.versionId);
  assert.equal(item.version,0);
  assert.equal(d.date.slice(0,10),item.date);
  assert.ok(Number.isInteger(item.start)&&Number.isInteger(item.end)&&item.start>=0&&item.end>item.start);
  assert.equal(body(d).slice(item.start,item.end),item.quote);
}
function checkRefs(node,allowed){
  if(typeof node!=='object'||node===null)return;
  if(node.reference)assert.ok(allowed.has(node.reference),'External or broken reference: '+node.reference);
  for(const value of Object.values(node))checkRefs(value,allowed);
}
function denominator(list){
  // Deliberately load only encounter fields. The reference ledger must not select patients.
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE stays(pid TEXT,source TEXT PRIMARY KEY,status TEXT,class TEXT,admitted TEXT,discharged TEXT)');
    const insert=db.prepare('INSERT INTO stays VALUES (?,?,?,?,?,?)');
    for(const t of list)for(const r of t.resources)if(r.resourceType==='Encounter'){
      insert.run(pid(t),key(r),r.status,r.class.code,r.period.start,r.period.end);
    }
    const sql=fs.readFileSync(path.join(__dirname,'corpus-eligibility.sql'),'utf8');
    return db.prepare(sql).all().map(x=>({...x}));
  }finally{db.close()}
}

test('Frozen file digests, holdout size and scoring-only separation',()=>{
  assert.deepEqual(manifest.scoringOnly,['gold.json']);
  for(const [file,expected] of Object.entries(manifest.sha256)){
    const current=fixture(path.basename(file,'.json'));
    assert.equal(createHash('sha256').update(JSON.stringify(current)).digest('hex'),expected,file);
  }
  const noLabels=new Set(['caseId','claim','forbidden','speaker','required','alternatives','uncertainty','answer','eligible','classification','peers','gold']);
  for(const t of [...charts,...population,...development]){
    assert.deepEqual(Object.keys(t).sort(),['patient','resources']);
    JSON.stringify(t,(k,v)=>{assert.ok(!noLabels.has(k),'Label in input '+k);return v});
    assert.ok(all(t).every(r=>r.meta.tag.some(t=>t.code==='synthetic')));
  }
  assert.equal(byPatient.size,64);
  assert.equal(charts.length,24);
  assert.equal(population.length,40);
  assert.equal(gold.facts.length,206);
  assert.equal([...byPatient.values()].flatMap(docs).length,170);
});

test('PatientScope, same-patient references, distinct splits and no cross-split copied note bodies',()=>{
  const stories=new Map(),names=[],ids=[],resources=[];
  for(const [split,list] of Object.entries({development,demonstration:demo,longitudinal:charts,population})){
    const m=manifest.splits[split];
    sameMembers(list.map(pid),m.patientIds);
    assert.equal(list.length,m.patients);
    // The demo may evolve after the freeze. Check its live IDs and all current
    // text for overlap, but only pin resource counts for versioned fixtures.
    if(split!=='demonstration'){
      assert.equal(list.flatMap(docs).length,m.documents);
      assert.equal(list.flatMap(all).length,m.resources);
    }
    for(const t of list){
      assert.equal(PatientScope.validate(all(t)),pid(t));
      names.push(t.patient.name[0].text);ids.push(pid(t));
      const allowed=new Set(all(t).map(key));
      resources.push(...allowed);
      for(const r of all(t))checkRefs(r,allowed);
      for(const d of docs(t)){
        const text=body(d);
        assert.ok(text.trim());
        assert.equal(SourceBody.read(d),text);
        const normalized=text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
        if(stories.has(normalized))assert.equal(stories.get(normalized),split,'Note copied across splits');
        stories.set(normalized,split);
        if(split==='demonstration')continue;
        assert.ok(d.author[0].display&&d.status==='current');
        assert.equal(d.content[0].attachment.contentType,'text/plain');
        assert.ok(Number.isFinite(Date.parse(d.date)));
        const encounter=t.resources.find(r=>key(r)===d.context.encounter[0].reference);
        assert.ok(encounter.period.start<=d.date&&d.date<=encounter.period.end);
      }
    }
  }
  unique(names);unique(ids);unique(resources);
});

test('Every current sentence has a source, an independently entered proposition and exact UTF-16 offsets',()=>{
  const mentions=[];
  for(const t of byPatient.values())for(const doc of docs(t)){
    const facts=factsBySource.get(key(doc));
    assert.ok(facts?.length,key(doc));
    const parsed=WikiText.extract(body(doc),doc.date.slice(0,10));
    assert.deepEqual(parsed.map(x=>[x.start,x.end]),[...facts].sort(compareSpans).map(x=>[x.start,x.end]),key(doc));
    for(const f of facts){
      checkSpan(f);
      assert.equal(f.pid,pid(t));
      assert.equal(doc.author[0].display,f.authorRole);
      assert.ok(f.claim&&f.speaker&&f.quote);
      assert.ok(f.eventDate===null||f.eventDate===f.date);
      assert.ok(['patient','other','family','unclear'].includes(f.subject));
      assert.ok(['reported','negated','planned','historical','documented','uncertain'].includes(f.assertion));
      assert.ok(['care','medications','conditions','results','procedures','notes','allergies'].includes(f.category));
      mentions.push(f.source+':'+f.start);
    }
  }
  unique(mentions);
  assert.equal(mentions.length,gold.facts.length);
});

test('Twelve cases per role, two independent prompts and balanced challenge strata',()=>{
  assert.equal(inputs.cases.length,24);
  assert.equal(gold.cases.length,24);
  unique(inputs.cases.map(i=>i.caseId));
  unique(inputs.cases.flatMap(i=>i.questions));
  sameMembers(inputs.cases.map(i=>i.pid),charts.map(pid));
  for(const role of ['patient','infection']){
    const rows=gold.cases.filter(c=>c.role===role);
    assert.equal(rows.length,12);
    for(const kind of ['answerable','conflict','insufficient'])assert.equal(rows.filter(x=>x.category===kind).length,4);
    assert.equal(rows.flatMap(x=>x.required).length,55);
  }
  const features=new Set(gold.cases.flatMap(x=>x.features));
  for(const f of ['negation','family-history','plan-without-result','copied-text','corrected-note','wrong-site','prescribed-vs-taken'])assert.ok(features.has(f),f);
  for(const i of inputs.cases){
    assert.equal(i.questions.length,2);
    assert.ok(i.questions.every(q=>q.trim().length>30));
    const g=gold.cases.find(c=>c.caseId===i.caseId);
    assert.ok(g&&g.pid===i.pid&&g.role===i.role);
    assert.ok(g.uncertainty&&g.forbidden.every(s=>s.length));
    const t=byPatient.get(i.pid);
    sameMembers(g.documents,docs(t).map(key));
    assert.ok(new Set(g.required.map(f=>f.source)).size>=3);
    assert.ok(new Set(g.required.map(f=>f.date)).size>=2);
    for(const f of g.required){
      checkSpan(f);
      assert.equal(f.pid,i.pid);
      assert.deepEqual(f,factsBySource.get(f.source).find(x=>x.start===f.start));
    }
    if(i.role==='patient'){assert.equal(i.anchor,null);continue}
    const anchor=sourceAt(i.pid,i.anchor);
    assert.ok(anchor?.resourceType==='Procedure'&&anchor.status==='completed'&&anchor.bodySite[0].text);
    assert.ok(docs(t).some(d=>d.context.encounter[0].reference===anchor.encounter.reference));
    assert.ok(t.resources.some(r=>r.reasonReference?.some(x=>x.reference===i.anchor)));
  }
});

test('Independent SQLite cohort matches every index and return, including controls, duplicates and charts without text',()=>{
  const expected=gold.population.filter(x=>x.eligible);
  assert.equal(expected.length,32);
  sameMembers(gold.population.map(t=>t.pid),population.map(pid));
  const rows=denominator(population);
  const stripped=population.map(t=>({...t,resources:t.resources.filter(r=>r.resourceType==='Encounter')}));
  assert.deepEqual(rows,denominator(stripped.reverse()));
  assert.equal(rows.length,32);
  unique(rows.map(x=>x.pid));
  assert.ok(rows.some(x=>Date.parse(x.readmitted)-Date.parse(x.discharged)===30*86400000));
  sameMembers(rows.map(x=>x.pid),expected.map(x=>x.pid));
  for(const label of ['supported','negative','conflict','unknown'])assert.equal(expected.filter(x=>x.category===label).length,8);
  assert.equal(expected.filter(x=>!x.notesAvailable).length,4);
  for(const r of gold.population){
    const t=byPatient.get(r.pid);
    assert.equal(r.notesAvailable,!!docs(t).length);
    sameMembers(r.reviewedDocuments,docs(t).map(key));
    if(!r.eligible){
      assert.equal(r.category,null);
      assert.ok(r.reason);
      assert.equal(rows.some(x=>x.pid===r.pid),false);
      continue;
    }
    assert.deepEqual(rows.find(x=>x.pid===r.pid),{
      pid:r.pid,index_source:r.index,discharged:r.discharge,readmission:r.readmission,readmitted:r.readmitted
    });
    if(!r.notesAvailable)assert.equal(r.category,'unknown');
    assert.equal(r.evidence.length,r.category==='conflict'?2:r.notesAvailable?1:0);
    for(const e of r.evidence){
      assert.equal(e.pid,r.pid);
      checkSpan(e);
      const time=sourceAt(e.pid,e.source).date;
      assert.ok(time>=r.discharge&&time<=r.readmitted);
      assert.ok(factsBySource.get(e.source).some(f=>f.quote===e.quote));
    }
  }
});

test('Four distinct similarity seeds each have six annotated peers and a complete set of nonmatches',()=>{
  assert.equal(inputs.similarity.length,4);assert.equal(gold.similarity.length,4);
  unique(inputs.similarity.map(x=>x.pid));
  const eligible=gold.population.filter(r=>r.eligible).map(r=>r.pid);
  for(const q of inputs.similarity){
    const g=gold.similarity.find(r=>r.pid===q.pid);
    assert.ok(g&&q.question);
    assert.equal(g.peers.length,6);
    assert.equal(g.seed.pid,g.pid);
    sameMembers([g.pid,...g.peers.map(p=>p.pid),...g.excluded],eligible);
    for(const f of [g.seed,...g.peers]){checkSpan(f);assert.ok(f.reason)}
  }
});

test('Development identity challenge, version history, independent mutations and population update inputs',()=>{
  const {orphan,duplicate,linked}=updates.intake;
  assert.ok(!orphan.subject&&!orphan.context);
  assert.deepEqual(orphan,duplicate);assert.equal(key(linked),key(orphan));
  assert.ok(development.some(t=>pid(t)===linked.subject.reference));
  const {prior,current,pid:owner}=updates.history[0];
  assert.deepEqual(sourceAt(owner,key(current)),current);
  assert.equal(key(prior),key(current));
  assert.notEqual(body(prior),body(current));
  for(const history of [[prior,current],[current,prior]]){
    const row=Ledger.ingest([],history).rows[0];
    assert.equal(row.versions.length,2);
    assert.deepEqual(Ledger.raw(row),current);
  }
  assert.equal(updates.mutations.length,3);
  for(const [i,m] of updates.mutations.entries()){
    const scored=gold.mutations.find(x=>x.index===i);
    const base=sourceAt(m.pid,m.source);
    assert.ok(body(base).includes(scored.original));
    for(const r of [m.removed,m.corrected,m.decoy]){
      assert.ok(PatientScope.matches(r,m.pid.slice('Patient/'.length)));
      assert.ok(!body(r).includes(scored.original));
      assert.ok(body(r).trim().length);
    }
    assert.notEqual(key(m.decoy),m.source);
    assert.equal(key(m.removed),m.source);assert.equal(key(m.corrected),m.source);
    assert.notEqual(body(m.removed),body(m.corrected));
  }
  const [added,repeated,corrected]=updates.population;
  assert.equal(PatientScope.validate(all(added)),gold.populationUpdate.pid);
  assert.equal(denominator([...population,added]).length,33);
  assert.ok(!byPatient.has(pid(added)));
  assert.deepEqual(repeated,docs(added)[0]);
  assert.equal(key(repeated),key(corrected));
  assert.notEqual(body(repeated),body(corrected));
  assert.deepEqual(Ledger.raw(Ledger.ingest([],[repeated,repeated,corrected]).rows[0]),corrected);
});
