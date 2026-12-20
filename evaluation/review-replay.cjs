'use strict';
// Local workflow replay. No grading key, model, embedding service or persistent store.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {Store}=require('../backend/store.cjs');
const review=require('../backend/review.cjs');
const population=require('./fixtures/population.json');
const [added,duplicate,correction]=require('./fixtures/updates.json').population;
const archive=require('./review-drafts.json');
const scope={month:archive.month,question:archive.question};
const pid='Patient/'+added.patient.id;
const resources=chart=>[chart.patient,...chart.resources];

// Recreate an existing database of predictions. Calling save() here would incorrectly
// identify historical predictions as having used the current classification prompt.
function restore(db){
  db.ingest(population.flatMap(resources));
  const empty=review.overview(db,scope);
  assert.equal(empty.total,32);
  assert.deepEqual(archive.rows.map(({pid,id})=>({pid,id})),empty.rows.map(({pid,id})=>({pid,id})));
  const insert=db.stmt('INSERT INTO case_review(id,pid,month,question,automatic) VALUES(?,?,?,?,?)');
  for(const {id,pid,automatic} of archive.rows){
    const row=empty.rows.find(x=>x.id===id);
    for(const s of automatic.sources)assert.ok(Number.isSafeInteger(s)&&s>=1&&s<=row.passages.length);
    insert.run(id,pid,scope.month,scope.question,JSON.stringify(automatic));
  }
}
const scripted=label=>Object.assign(async(_prompt,{notes})=>{
  assert.deepEqual(Object.keys(notes),['E1']);
  return {E1:label};
},{provider:'scripted-test-data'});

async function replay(){
  const db=new Store(':memory:');
  try{
    restore(db);
    const stages=[];
    const original=review.overview(db,scope).rows;
    function snapshot(stage,event){
      const {rows,total,counts,drafts,confirmed,reviewed,noNotes,failures,excluded,problems}=review.overview(db,scope);
      assert.deepEqual(rows.filter(r=>r.pid!==pid),original,'An original review changed during '+stage);
      const changed=rows.find(r=>r.pid===pid)??null;
      const ingest=event?{added:event.added,revised:event.revised,ignored:event.ignored}:undefined;
      stages.push({stage,...(ingest?{ingest}:{}),total,counts,drafts,confirmed,reviewed,noNotes,failures,excluded,problems,changed});
      return changed&&{...scope,pid,id:changed.id};
    }
    snapshot('archived');
    const initial=snapshot('added',db.ingest(resources(added)));
    await review.assess(db,initial,scripted('yes'));
    snapshot('draft');
    review.save(db,initial,{category:'supported',sources:[1],reason:'Scripted test approval. The ride did not arrive.'},true);
    snapshot('approved');
    snapshot('duplicate',db.ingest([duplicate]));
    const current=snapshot('corrected',db.ingest([correction]));
    assert.throws(()=>review.save(db,initial,{category:'supported',sources:[1],reason:'Obsolete test approval.'},true),/stale/);
    // Deliberately inconclusive to make the effect of an override visible.
    await review.assess(db,current,scripted('unclear'));
    snapshot('correctedDraft');
    review.save(db,current,{category:'negative',sources:[1],reason:'Scripted test override. The corrected note explicitly denies a transportation problem.'},true);
    snapshot('correctedOverride');
    return {
      purpose:'Workflow test only. Original draft predictions are archived. Every model label and manual decision on the added patient is scripted test data.',
      archive:{file:'review-drafts.json',source:archive.source,sourceSha256:archive.sourceSha256},
      ...scope,
      ledger:'Each stage retains the original 32 rows unchanged. Append changed when present. Counts prefer manual over provisional decisions. Drafts and confirmed are separate and can overlap.',
      original:original.map(({pid,id,dischargeVisit,returnVisit,discharge,readmission,automatic,category})=>
        ({pid,id,dischargeVisit,returnVisit,discharge,readmission,automatic,category})),
      staleApprovalRejected:true,stages
    };
  }finally{db.close();}
}
module.exports={replay};
if(require.main===module){
  replay().then(report=>{
    const json=JSON.stringify(report,null,2)+'\n';
    if(process.argv.length===2)process.stdout.write(json);
    else{
      assert.ok(process.argv[2]==='--out'&&process.argv.length===4,'Usage: node evaluation/review-replay.cjs [--out fresh-file.json]');
      fs.writeFileSync(process.argv[3],json,{flag:'wx'});
      console.table(report.stages.map(s=>({stage:s.stage,total:s.total,reviewed:s.reviewed,...s.counts})));
    }
  }).catch(err=>{console.error(err);process.exitCode=1;});
}
