'use strict';
// Grader-side only. No model, embedding runtime or live patient service.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
for(const name of ['patient-scope','wiki-text','source-body','wiki-sample'])require('../../dist/'+name+'.js');
const demo=require('../../dist/histories.js');
const read=name=>JSON.parse(fs.readFileSync(path.join(__dirname,name+'.json'),'utf8'));
const list=read('population'),inputs=read('inputs'),gold=read('gold');
const key=r=>r.resourceType+'/'+r.id;
const pid=t=>key(t.patient);
const all=t=>[t.patient,...t.resources];
const docs=t=>t.resources.filter(r=>r.resourceType==='DocumentReference');
const norm=s=>s.toLowerCase().replace(/[^\p{N}\p{L}]/gu,'');
const unique=items=>assert.equal(items.length,new Set(items).size);
const same=(a,b)=>assert.deepEqual([...a].sort(),[...b].sort());
const name=t=>norm(t.patient.name[0].text);
const byPatient=new Map(list.map(t=>[pid(t),t]));
const source=ref=>docs(byPatient.get(ref.pid)).find(r=>key(r)===ref.source);
const eligible=gold.population.filter(r=>r.eligible);
const factAt=(r)=>gold.facts.find(x=>x.source===r.source&&x.start===r.start);

test('all resources and patient names are distinct and disjoint from earlier inputs',()=>{
  const prior=[...WikiExamples,demo.patient,demo.infection,...demo.population,
    ...['development','charts','population'].flatMap(f=>read('../fixtures/'+f))];
  const previous=new Set(prior.flatMap(all).map(key));
  const names=new Set(prior.map(name));
  const oldNotes=new Set(prior.flatMap(docs).map(d=>norm(SourceBody.read(d))));
  const oldQuestions=new Set(read('../fixtures/inputs').similarity.map(q=>norm(q.question)));
  const fresh=list.flatMap(all).map(key),bodies=list.flatMap(docs).map(d=>norm(SourceBody.read(d)));
  unique(fresh);unique(list.map(name));unique(bodies);
  assert.ok(fresh.every(k=>!previous.has(k)));
  assert.ok(list.every(t=>!names.has(name(t))));
  assert.ok(bodies.every(b=>b&&!oldNotes.has(b)));
  assert.ok(inputs.similarity.every(q=>!oldQuestions.has(norm(q.question))));
  const oldSentences=new Set();
  for(const d of prior.flatMap(docs)){
    const text=SourceBody.read(d);
    for(const span of WikiText.extract(text))oldSentences.add(norm(text.slice(span.start,span.end)));
  }
  assert.ok(gold.facts.every(f=>!oldSentences.has(norm(f.quote))));
});

test('each fictional R4 resource belongs to its patient and contains no scoring-only fields',()=>{
  assert.equal(list.length,40);
  for(const t of list){
    assert.equal(PatientScope.validate(all(t)),pid(t));
    const keys=new Set(all(t).map(key));
    for(const r of all(t)){
      assert.ok(r.meta.tag.some(tag=>tag.code==='synthetic'));
      JSON.stringify(r,(field,v)=>{
        if(field==='reference')assert.ok(keys.has(v));
        assert.ok(!['eligible','answer','classification','peers','claim','category','evidence','reason','gold','speaker'].includes(field));
        return v;
      });
    }
    for(const d of docs(t)){
      const enc=t.resources.find(x=>key(x)===d.context.encounter[0].reference);
      assert.ok(enc.period.start<=d.date&&d.date<=enc.period.end);
      assert.equal(d.content[0].attachment.contentType,'text/plain');
      assert.equal(Buffer.from(d.content[0].attachment.data,'base64').toString('utf8'),SourceBody.read(d));
    }
  }
});

test('encounters alone reproduce the reference cohort, cutoff and first readmissions',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE stays(pid TEXT,source TEXT PRIMARY KEY,status TEXT,class TEXT,admitted TEXT,discharged TEXT)');
    const put=db.prepare('INSERT INTO stays VALUES (?,?,?,?,?,?)');
    for(const t of list)for(const r of t.resources)if(r.resourceType==='Encounter'){
      put.run(pid(t),key(r),r.status,r.class.code,r.period.start,r.period.end);
    }
    const actual=db.prepare(fs.readFileSync(path.join(__dirname,'../corpus-eligibility.sql'),'utf8')).all();
    assert.equal(actual.length,32);
    assert.ok(actual.some(row=>Date.parse(row.readmitted)-Date.parse(row.discharged)===720*3600000));
    same(actual.map(x=>x.pid),eligible.map(x=>x.pid));
    for(const {pid,index,discharge,readmission,readmitted} of eligible){
      assert.deepEqual({...actual.find(r=>r.pid===pid)},{pid,index_source:index,discharged:discharge,readmission,readmitted});
    }
  }finally{db.close();}
});

test('versioned propositions cover every sentence at the exact UTF-16 offsets',()=>{
  const spans=[];
  for(const t of list)for(const doc of docs(t)){
    const body=SourceBody.read(doc);
    for(const {start,end} of WikiText.extract(body)){
      const f=factAt({source:key(doc),start});
      assert.ok(f&&f.claim&&f.speaker);
      assert.equal(f.end,end);assert.equal(f.pid,pid(t));
      assert.equal(f.quote,body.slice(start,end));
      assert.equal(f.version,0);assert.equal(f.versionId,doc.meta.versionId);
      assert.equal(f.authorRole,doc.author[0].display);
      assert.equal(f.date,doc.date.slice(0,10));
      spans.push(key(doc)+'#'+start);
    }
  }
  unique(spans);assert.equal(spans.length,gold.facts.length);
});

test('balanced current-interval evidence, two eligible people without notes and eight controls',()=>{
  same(list.map(pid),gold.population.map(r=>r.pid));
  for(const label of ['supported','negative','conflict','unknown'])assert.equal(eligible.filter(r=>r.category===label).length,8);
  assert.equal(eligible.filter(r=>!r.notesAvailable).length,2);
  assert.equal(gold.population.filter(r=>!r.eligible).length,8);
  for(const r of gold.population){
    const records=docs(byPatient.get(r.pid));
    same(records.map(key),r.reviewedDocuments);
    assert.equal(r.notesAvailable,records.length>0);
    if(!r.eligible){assert.ok(r.reason&&r.category===null);continue;}
    assert.equal(r.evidence.length,r.category==='conflict'?2:r.notesAvailable?1:0);
    if(!r.notesAvailable)assert.equal(r.category,'unknown');
    for(const fact of r.evidence){
      assert.equal(fact.pid,r.pid);
      assert.deepEqual(factAt(fact),fact);
      assert.ok(source(fact).date>=r.discharge&&source(fact).date<=r.readmitted);
    }
  }
});

test('each independent peer query defines one seed, six matches and 25 other eligible candidates',()=>{
  assert.equal(inputs.similarity.length,4);
  assert.equal(gold.similarity.length,4);
  unique(inputs.similarity.map(x=>x.pid));
  unique(inputs.similarity.map(x=>x.question));
  for(const q of inputs.similarity){
    const g=gold.similarity.find(r=>r.pid===q.pid);
    assert.equal(g.seed.pid,q.pid);assert.equal(g.peers.length,6);assert.equal(g.excluded.length,25);
    same([g.pid,...g.peers.map(f=>f.pid),...g.excluded],eligible.map(x=>x.pid));
    for(const {reason,...f} of [g.seed,...g.peers]){
      const owner=eligible.find(x=>x.pid===f.pid);
      assert.ok(reason&&source(f).date>=owner.discharge&&source(f).date<=owner.readmitted);
      assert.deepEqual(factAt(f),f);
    }
  }
});

test('freeze preserves every input and scoring digest, count and patient identifier',()=>{
  const m=read('manifest');
  assert.deepEqual(m.scoringOnly,['gold.json']);
  assert.deepEqual(m.readOnlyInputs,['population.json','inputs.json']);
  same(Object.keys(m.sha256),[...m.readOnlyInputs,...m.scoringOnly]);
  for(const [file,hash] of Object.entries(m.sha256)){
    assert.equal(createHash('sha256').update(JSON.stringify(read(file.slice(0,-5)))).digest('hex'),hash,file);
  }
  same(m.splits.population.patientIds,list.map(pid));
  assert.equal(m.splits.population.patients,list.length);
  assert.equal(m.splits.population.documents,list.flatMap(docs).length);
  assert.equal(m.splits.population.resources,list.flatMap(all).length);
  assert.equal(m.counts.referenceFacts,gold.facts.length);
});
