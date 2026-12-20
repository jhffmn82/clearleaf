'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Store}=require('../backend/store.cjs');
const {AutoExtract}=require('../backend/autostart.cjs');
const model=require('../backend/local-model.cjs');

// Exercise real SQLite and the JSON schemas. Only the model transport is mocked.
function local(t,handler){
  return t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(url,'http://127.0.0.1:47907/v1/chat/completions');
    assert.equal(init.redirect,'error');
    assert(!init.headers.Authorization);
    const req=JSON.parse(init.body);
    assert.equal(req.model,model.model);
    const value=await handler(JSON.parse(req.messages[1].content),req.response_format.json_schema.schema);
    if(value instanceof Response)return value;
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
  });
}
function setup(t,file=':memory:'){
  const db=new Store(file);
  db.extraction.localModel=true;
  t.after(()=>{if(!db.extraction.closed)db.close()});
  const auto=new AutoExtract(db,null);
  const add=async rec=>{
    const result=await auto.imported(db.input([rec]));
    await db.extraction.done;
    return result;
  };
  return {db,auto,add};
}
const note=(id,conclusion,versionId='1')=>({resourceType:'DiagnosticReport',id,conclusion,meta:{versionId},
  effectiveDateTime:'2026-01-15',subject:{reference:'Patient/demo'}});
const item=(focus,assertion='reported',category='conditions',subject='patient')=>({focus,assertion,category,subject});
const single={S1:item('cough')};
const first=note('n1','Patient reported cough.');
test('one synthetic note makes one local request with separate exact foci, qualifiers and source dates',async t=>{
  const {db,add}=setup(t);
  const record=note('clinical','Patient reported pain but denied fever. Family history of diabetes.');
  const spy=local(t,({excerpts},schema)=>{
    assert.deepEqual(excerpts,{S1:'Patient reported pain',S2:'denied fever.',S3:'Family history of diabetes.'});
    assert(!JSON.stringify(excerpts).includes('Patient/demo'));
    assert.deepEqual(schema.required,['S1','S2','S3']);
    assert.deepEqual(schema.properties.S2.properties.assertion.enum,['negated']);
    assert.deepEqual(schema.properties.S3.properties.subject.enum,['family']);
    return {S1:item('pain'),S2:item('fever','negated'),S3:item('diabetes','historical','conditions','family')};
  });
  const result=await add(record);
  assert.equal(result.autoQueued,1);
  assert.equal(result.keySaved,false);
  assert.equal(result.localModel,true);
  assert.equal(spy.mock.callCount(),1);
  assert.equal((await add(record)).autoQueued,0);
  const job=db.chart('Patient/demo').find(r=>r.key==='DiagnosticReport/clinical').extraction;
  assert.equal(job.count,3);
  assert.equal(job.state,'complete');
  assert.equal(job.attempts,1);
  assert.equal(job.requests,1);
  for(const e of job.entries){
    assert.equal(e.quote,record.conclusion.slice(e.start,e.end));
    assert.equal(e.date,'2026-01-15');
    assert.equal(e.model,model.model);
  }
  assert.equal(db.stmt('SELECT prompt FROM extraction_attempt').get().prompt,model.prompts.extraction);
  assert.equal(spy.mock.callCount(),1);
});
test('explicit zero facts, invalid replies and real retries have separate outcomes and counts',async t=>{
  const {db,auto,add}=setup(t);
  const replies=[{S1:item('[skip]')},{S1:item('forged')},{},single];
  const spy=local(t,()=>replies.shift());
  await add(note('blank','Page printed at reception.'));
  await add(first);
  assert.deepEqual(db.stats().extractionOutcomes,{withFacts:0,zeroFacts:1});
  assert.equal(db.stats().extractions.failed,1);
  assert.equal(db.stats().modelFacts,0);
  assert.equal(db.extraction.list().items.at(-1).requests,2);
  assert.match(db.extraction.list().items.at(-1).error,/source or format/);
  assert.equal((await auto.all()).accepted,1);await db.extraction.done;
  assert.equal((await auto.all()).accepted,0);
  assert.equal(spy.mock.callCount(),4);
  assert.deepEqual(db.stats().extractionOutcomes,{withFacts:1,zeroFacts:1});
  assert.deepEqual(db.stmt('SELECT state,requests,count FROM extraction_attempt ORDER BY job,attempt').all().map(Object.values),[
    ['complete',1,0],['failed',2,0],['complete',1,1]
  ]);
  assert.equal(db.stats().modelFacts,1);
});
test('an interrupted local request, a provider failure and restart preserve history without partial or duplicate facts',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clearleaf-restart-'));
  const file=path.join(dir,'test.sqlite');
  const blocked=Promise.withResolvers();
  let calls=0;
  local(t,()=>[blocked.promise,new Response('sensitive failure detail',{status:503}),single][calls++]);
  const original=setup(t,file);
  await original.auto.imported(original.db.input([first]));
  assert.equal(original.db.stats().extractions.running,1);
  original.db.close();
  const {db,auto}=setup(t,file);
  t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir)});
  blocked.resolve(single);await original.db.extraction.done;
  assert.equal(db.stats().extractions.failed,1);
  assert.equal(db.stats().modelFacts,0);
  assert.equal(db.extraction.list().items[0].requests,1);
  assert.match(db.extraction.list().items[0].error,/Interrupted/);
  for(const state of ['failed','complete']){
    assert.equal((await auto.all()).accepted,1);
    await db.extraction.done;
    assert.equal(db.stats().extractions[state],1);
    assert.equal(db.stats().modelFacts,state==='failed'?0:1);
  }
  const history=db.stmt('SELECT * FROM extraction_attempt ORDER BY attempt').all();
  assert.deepEqual(history.map(r=>r.state),['interrupted','failed','complete']);
  assert(history.every(r=>r.requests===1&&r.finished));
  assert.doesNotMatch(JSON.stringify(history),/sensitive failure|reported cough/);
  assert.equal(db.extraction.list().items[0].requests,3);
  assert.equal((await auto.all()).accepted,0);
  assert.equal(calls,3);
});
test('a revised source arriving during local inference retires its original evidence',async t=>{
  const {db,auto}=setup(t);
  const blocked=Promise.withResolvers();
  local(t,({excerpts})=>excerpts.S1.includes('cough')?blocked.promise:{S1:item('swelling')});
  await auto.imported(db.input([first]));
  await auto.imported(db.input([note('n1','Patient reported swelling.','2')]));
  blocked.resolve(single);await db.extraction.done;
  assert.deepEqual(db.stmt('SELECT state FROM extraction_attempt ORDER BY job').all().map(r=>r.state),['superseded','complete']);
  assert.equal(db.stats().modelFacts,1);
  assert.equal(db.stmt("SELECT count(*) n FROM search WHERE search MATCH 'cough'").get().n,0);
  assert.equal(db.stmt("SELECT count(*) n FROM search WHERE search MATCH 'swelling'").get().n>0,true);
});
test('local generation preserves chronological context and citation ordinals, including an explicit abstention',async t=>{
  const entries=[{alias:'P1',kind:'Note',date:'2026-05-01',text:'The nurse observed no drainage.'},
    {alias:'P1',kind:'Note',date:'2026-04-30',text:'Patient reported a wet dressing.'}];
  const output=[{source:2,text:'Patient reported a wet dressing.'},{source:1,text:'The nurse observed no drainage.'}];
  let response={claims:output};
  local(t,({excerpts})=>{
    assert.deepEqual(excerpts.map(x=>x.source),[2,1]);return response;
  });
  const ask=()=>model.patient('What changed?',entries);
  assert.deepEqual((await ask()).claims,output.map(x=>({text:x.text,sources:[x.source]})));
  response={claims:[{source:0,text:''}]};
  assert.deepEqual(await ask(),{claims:[]});
  for(const c of [{...output[1],source:2},{source:1,text:'The nurse observed drainage.'},
    {source:1,text:'Her sister had no drainage.'},{source:1,text:'No drainage on the left.'},
    {source:1,text:'2026-05-01'},{source:2,text:'The dressing was wet for 12 days.'},
    {source:3,text:'Patient reported a wet dressing.'}]){
    response={claims:[c]};await assert.rejects(ask());
  }
});

test('the same side and anatomical site alone cannot substantiate an observation',()=>{
  const claim={text:'The patient describes swelling in the right palm under the wrap.',sources:[1]};
  assert.throws(()=>model.checkCitations([claim],[{text:'Right carpal tunnel released through a palmar incision.'}]),/validation/);
  assert.doesNotThrow(()=>model.checkCitations([claim],[{text:'I have swelling in my right palm under the wrap.'}]));
});

