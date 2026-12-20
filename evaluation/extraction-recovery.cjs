'use strict';
// Dedicated synthetic challenge database only. Two injected transport faults
// (stalled and HTTP 503), then a real local model retry, orphan and revision.
// Run once per fresh file. Never reuse an existing store or contact a provider.
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const fs=require('node:fs');
const {Store}=require('../backend/store.cjs');
const {AutoExtract}=require('../backend/autostart.cjs');
const model=require('../backend/local-model.cjs');
const {history:[{prior}],intake:{orphan,duplicate,linked}}=require('./fixtures/updates.json');

async function run(file){
  assert(file.endsWith('.sqlite')&&!fs.existsSync(file+'.trace.json'));
  fs.closeSync(fs.openSync(file,'wx'));
  const original=globalThis.fetch;
  let db,auto,liveRequests=0;
  const trace=[];
  function open(){
    db=new Store(file);
    db.extraction.localModel=true;
    auto=new AutoExtract(db,null);
  }
  function record(step,result){
    const {extractions,modelFacts,extractionOutcomes,library}=db.stats();
    trace.push({step,extractions,modelFacts,extractionOutcomes,library,
      accepted:result?.autoQueued??result?.accepted,ignored:result?.ignored,liveRequests});
    console.log(JSON.stringify(trace.at(-1)));
  }
  try{
    open();
    const delayed=Promise.withResolvers();
    globalThis.fetch=()=>delayed.promise;
    const started=await auto.imported(db.input([prior]));
    assert.equal(db.stats().extractions.running,1);
    record('Simulated interruption during first request',started);
    db.close();
    delayed.resolve(new Response('',{status:503}));
    await db.extraction.done;
    open();
    record('Reopened database');
    assert.equal(db.stats().extractions.failed,1);
    assert.equal(db.stats().modelFacts,0);
    globalThis.fetch=async()=>new Response('',{status:503});
    const retry=await auto.all();
    await db.extraction.done;
    record('Injected unavailable model response',retry);
    assert.equal(db.stats().extractions.failed,1);
    assert.equal(db.stats().modelFacts,0);
    globalThis.fetch=(url,init)=>{
      assert.equal(url,'http://127.0.0.1:47907/v1/chat/completions');
      assert(liveRequests<3,'Three-request limit');
      liveRequests++;
      return original(url,init);
    };
    const real=await auto.all();
    await db.extraction.done;
    record('Actual loopback model retry',real);
    assert.equal(db.stats().extractions.complete,1);
    assert.equal((await auto.all()).accepted,0);
    for(const [name,input,library] of [['Unassigned',orphan,1],['Duplicate',duplicate,1],['Linked version',linked,0]]){
      const previous=liveRequests;
      const result=await auto.imported(db.input([input]));
      await db.extraction.done;
      record(name,result);
      assert.equal(result.autoQueued,input===duplicate?0:1);
      assert.equal(liveRequests-previous,result.autoQueued);
      assert.equal(db.stats().library,library);
      assert.equal(db.stats().extractions.failed,0);
    }
    assert.equal(db.stats().extractions.complete,2);
    const attempts=db.stmt('SELECT * FROM extraction_attempt ORDER BY job,attempt').all();
    assert.deepEqual(attempts.map(row=>row.state),['interrupted','failed','complete','complete','complete']);
    assert.equal(db.stmt('SELECT pid FROM resource WHERE key=?').get('DocumentReference/'+linked.id).pid,linked.subject.reference);
    assert.equal(db.stmt("SELECT count(*) AS n FROM record WHERE pid=''").get().n,0);
    const jobs=db.stmt('SELECT pid,key,active,state,count,requests,attempts,version FROM extraction ORDER BY id').all();
    return {prompt:model.prompts.extraction,model:model.model,trace,liveRequests,injectedFaults:2,attempts,jobs};
  }finally{
    globalThis.fetch=original;
    if(db&&!db.extraction.closed)db.close();
  }
}
if(require.main===module){
  const filename=process.argv[2];
  if(!filename)throw Error('Usage: node evaluation/extraction-recovery.cjs new-test-file.sqlite');
  const file=resolve(filename);
  run(file).then(report=>fs.writeFileSync(file+'.trace.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'}))
    .catch(error=>{console.error(error.message);process.exitCode=1});
}
