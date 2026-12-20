'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Store}=require('../backend/store.cjs');
const review=require('../backend/review.cjs');
const {replay}=require('../evaluation/review-replay.cjs');
const population=require('../evaluation/fixtures/population.json');
const [chart,note,correction]=require('../evaluation/fixtures/updates.json').population;
const resources=chart=>[chart.patient,...chart.resources];
const stays=resources(chart).filter(x=>x.resourceType!=='DocumentReference');
const total=counts=>Object.values(counts).reduce((n,x)=>n+x,0);
function open(t,docs=[note]){
  const db=new Store(':memory:');
  t.after(()=>db.close());
  db.ingest([...stays,...docs]);
  return db;
}
const now=db=>review.overview(db).rows[0];
const manual={category:'negative',sources:[1],reason:'Test decision'};
const fake=output=>Object.assign(async()=>output,{provider:'scripted-test-data'});

test('a partial encounter timestamp cannot establish the 720-hour boundary',t=>{
  for(const time of ['2026-01-09','2026-01-09T08:00:00']){
    const db=new Store(':memory:');t.after(()=>db.close());
    db.ingest(stays.map(x=>x.resourceType==='Encounter'?{...x,period:{...x.period,start:time}}:x));
    assert.equal(review.overview(db).total,0);
  }
});

test('partial source dates and erroneous notes never reach the reviewer model',async t=>{
  for(const change of [{date:'2026-01'},{status:'entered-in-error'}]){
    const db=open(t,[{...note,...change}]);
    let calls=0;
    const report=await review.assess(db,now(db),async()=>{calls++});
    assert.equal(calls,0);
    assert.equal(report.category,'unknown');
  }
});

test('SQL agrees with the encounter-only reference on all original admission pairs and controls',t=>{
  const db=open(t);
  const input=population.flatMap(resources);
  db.ingest(input);
  db.db.exec('CREATE TEMP TABLE stays(pid,source,status,class,admitted,discharged)');
  const insert=db.stmt('INSERT INTO stays VALUES(?,?,?,?,?,?)');
  for(const r of input.filter(x=>x.resourceType==='Encounter')){
    insert.run(r.subject.reference,'Encounter/'+r.id,r.status,r.class.code,r.period.start,r.period.end);
  }
  const ref=fs.readFileSync(path.join(__dirname,'../evaluation/corpus-eligibility.sql'),'utf8');
  const expected=db.stmt(ref).all().map(r=>({...r}));
  assert.equal(expected.length,32);
  const rows=review.overview(db).rows.filter(r=>r.pid!=='Patient/'+chart.patient.id);
  assert.equal(rows.filter(r=>r.passages.length===0).length,4);
  assert.deepEqual(rows.map(r=>({pid:r.pid,index_source:r.dischargeVisit,discharged:r.discharge,
    readmission:r.returnVisit,readmitted:r.readmission})),expected);
  assert.ok(rows.some(r=>Date.parse(r.readmission)-Date.parse(r.discharge)===720*3600000));
  assert.throws(()=>review.overview(db,{month:'2026-13'}),/Invalid/);
  assert.throws(()=>review.overview(db,{question:' '}),/Invalid/);
});

test('archived decisions and scripted update replay reconcile separately at every stage',async()=>{
  const report=await replay();
  assert.deepEqual(report,require('../evaluation/review-replay.observed.json'));
  assert.equal(report.original.length,32);
  assert.equal(report.staleApprovalRejected,true);
  const [baseline,added,draft,approved,duplicate,corrected,revised,override]=report.stages;
  assert.deepEqual(baseline.counts,{pending:0,supported:0,negative:8,conflict:20,unknown:4});
  assert.equal(baseline.total,32);
  for(const s of report.stages){
    assert.equal(total(s.counts),s.total);
    assert.equal(total(s.confirmed),s.reviewed);
    assert.equal(total(s.drafts),s.total-s.counts.pending);
    if(s!==baseline)assert.equal(s.total,33);
  }
  assert.equal(added.counts.pending,1);
  assert.equal(draft.drafts.supported,1);assert.equal(draft.reviewed,0);
  assert.equal(approved.confirmed.supported,1);assert.deepEqual(draft.counts,approved.counts);
  assert.deepEqual(duplicate.changed,approved.changed);assert.equal(duplicate.ingest.ignored,1);
  assert.equal(corrected.ingest.revised,1);
  assert.notEqual(duplicate.changed.id,corrected.changed.id);
  assert.equal(duplicate.changed.passages[0].version,0);
  assert.equal(corrected.changed.passages[0].version,1);
  assert.equal(corrected.changed.automatic,null);assert.equal(corrected.changed.reviewed,null);
  assert.equal(corrected.counts.pending,1);
  assert.equal(revised.drafts.unknown,5);assert.deepEqual(revised.drafts,override.drafts);
  assert.equal(override.confirmed.negative,1);
  assert.equal(override.counts.negative,9);assert.equal(override.counts.unknown,4);
});

test('closed interval preserves exact instants, excludes ambiguous or invalid dates and inactive records',t=>{
  const dates=['2026-01-16T12:00:00Z','2026-01-29T07:00:00-05:00','2026-01-17',
    '2026-01-16T11:59:59Z','2026-01-29T12:00:01Z',
    '2026-01-16','2026-01-29','2026-01-18T12:00:00','invalid',undefined];
  const docs=dates.map((date,i)=>({...note,id:'date-'+i,date,context:undefined,
    content:[{attachment:{...note.content[0].attachment,creation:undefined}}]}));
  docs.push({...note,id:'entered',status:'entered-in-error'});
  const db=open(t,docs),r=review.overview(db);
  assert.deepEqual(r.rows[0].passages.map(x=>x.source),[0,2,1].map(i=>'DocumentReference/date-'+i));
  assert.equal(r.rows[0].excluded,6); // five unusable dates and one inactive record
  assert.equal(r.excluded,1);assert.equal(r.problems,1);assert.equal(r.noNotes,0);
});

test('manual decisions require valid evidence and reasons and survive a conflicting draft',async t=>{
  const db=open(t),r=now(db);
  for(const patch of [{category:'other'},{sources:[]},{sources:[0]},{sources:[2]},{sources:['1']},{reason:' '},{reason:'x'.repeat(801)}]){
    assert.throws(()=>review.save(db,r,{...manual,...patch},true),/Invalid/);
  }
  assert.throws(()=>review.save(db,{...r,question:'Different question?'},manual,true),/stale/);
  assert.throws(()=>review.save(db,{...r,pid:'Patient/other'},manual,true),/stale/);
  assert.throws(()=>review.save(db,{...r,month:'2026-02'},manual,true),/stale/);
  assert.equal(now(db).reviewed,null);
  review.save(db,r,{...manual,sources:[1,1]},true);
  await review.assess(db,r,fake({E1:'yes'}));
  assert.deepEqual(now(db).reviewed,manual);
  assert.equal(now(db).automatic.category,'supported');assert.equal(now(db).category,'negative');
  assert.equal(review.overview(db,{question:'Different question?'}).counts.pending,1);
  assert.equal(review.overview(db).confirmed.negative,1);
});

test('a correction during generation rejects the stale save and late older data cannot roll it back',async t=>{
  const db=open(t),before=now(db);
  const callback=Object.assign(async()=>{db.ingest([correction]);return {E1:'yes'};},{provider:'scripted-test-data'});
  await assert.rejects(review.assess(db,before,callback),/stale/);
  const fresh=now(db);
  assert.equal(fresh.category,'pending');assert.notEqual(fresh.id,before.id);
  review.save(db,fresh,manual,true);
  db.ingest([note]);
  assert.equal(now(db).id,fresh.id);assert.equal(now(db).category,'negative');
  assert.throws(()=>review.save(db,before,manual,true),/stale/);
});

test('no notes, ambiguous dates, provider failures and legitimate uncertainty stay distinguishable',async t=>{
  for(const docs of [[],[{...note,date:'2026-01-16'}]]){
    const db=open(t,docs);
    let calls=0;
    const x=await review.assess(db,now(db),async()=>{calls++});
    assert.equal(calls,0);assert.equal(x.category,'unknown');
    assert.match(x.issue,docs.length?/ambiguous/:/No notes/);
    const info=review.overview(db);
    assert.equal(info.failures,0);assert.equal(info.noNotes,1);
    assert.equal(info.excluded,docs.length);
    review.save(db,now(db),{...manual,category:'unknown',sources:[]},true);
    assert.equal(review.overview(db).confirmed.unknown,1);
  }
  const db=open(t);
  await review.assess(db,now(db),fake({E1:'unexpected'}));
  assert.equal(review.overview(db).failures,1);
  assert.match(now(db).automatic.issue,/unavailable/);
  await review.assess(db,now(db),fake({E1:'unclear'}));
  assert.equal(review.overview(db).failures,0);
  assert.equal(now(db).automatic.category,'unknown');assert.equal(now(db).automatic.issue,undefined);
});
