'use strict';
// Queue integration uses real SQLite, indexes, chart hydration and patient
// lifecycle. The upstream call alone is replaced by controlled packages.
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../backend/store.cjs');
const {AutoExtract}=require('../backend/autostart.cjs');
const {PatientSessions}=require('../backend/patient.cjs');
const {api}=require('../serve.cjs');
const atlas=require('../backend/atlas.cjs');
const secret='sk-or-test-not-a-real-provider-key';
const credentials={saved:()=>true,read:async()=>secret};
const person=(id='one')=>({resourceType:'Patient',id});
const note=(id,conclusion='History described.',date='2026-02-02',owner='one',version=1)=>({
  resourceType:'DiagnosticReport',id,conclusion,status:'final',effectiveDateTime:date,
  meta:{versionId:String(version)},...(owner?{subject:{reference:'Patient/'+owner}}:{})
});
const pid='Patient/one',key=id=>'DiagnosticReport/'+id;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function makeResult(sources,options,requests=1){
  const packageId=digest(sources),records=[];
  if(requests)options.onProgress(requests);
  for(const [i,s] of sources.entries()){
    const {start,end}=s.ranges[0];
    const e={source:s.source,version:s.version,start,end,date:s.date,kind:s.kind,text:s.body.slice(start,end)};
    records.push({kind:'fact',id:'ta:'+packageId+':f'+i,type:'fact',text:'Stored relation '+e.text,
      date:s.date,entity:'Example',links:[],evidence:[e]});
  }
  return {packageId,records,models:['test-engine'],requests,
    package:[{record:'document',doc_id:packageId},{record:'completion',doc_id:packageId}],
    trace:[{stage:'test-only',accepted:true}]};
}
function open(t,file=':memory:'){
  const db=new Store(file,{threadatlas:true}),auto=new AutoExtract(db,credentials);
  t.after(()=>{if(!db.extraction.closed)db.close()});
  return {db,auto,add:(...input)=>auto.imported(db.input(input)),
    link:(id,patient)=>auto.imported(db.ingest([],{key:key(id),patient}))};
}
function temp(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-jobs-'));
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}));
  return dir;
}
function projected(db,pid){
  return db.stmt("SELECT rid,body,evidence FROM record WHERE pid=? AND rid LIKE 'ta:%' ORDER BY rid").all(pid);
}
test('one document per chart, ordered coalesced notes, second import invalidation, corrections and stable restart',async t=>{
  const file=path.join(temp(t),'work.sqlite');
  const {db,add}=open(t,file);
  const calls=[],mock=t.mock.method(atlas,'extract',async (sources,opts)=>{
    calls.push(sources.map(x=>x.source));assert.equal(opts.key,secret);
    return makeResult(sources,opts,3);
  });
  const a=note('a','First sentence.','2026-03-15'),b=note('b','Earlier history.','2026-01-10');
  await add(person(),a);await add(b);
  assert.equal(db.extraction.active,true);
  await db.extraction.done;
  assert.deepEqual(calls,[[key('b'),key('a')]]);
  assert.equal(db.stats().atlasPackages,1);
  assert.equal(db.stats().modelFacts,2);
  assert.equal(db.stmt('SELECT sum(requests) n FROM extraction').get().n,3);
  const saved=db.extraction.package(pid);
  assert.equal(saved.trace[0].stage,'test-only');
  assert.deepEqual(saved.sources.map(x=>x.source),calls[0]);
  assert.equal(saved.package.at(-1).record,'completion');
  assert.equal(saved.models[0],'test-engine');
  const rows=db.chart(pid).filter(x=>x.extraction);
  assert.equal(rows.length,2);
  assert(rows.every(x=>x.extraction.entries.length===0&&x.extraction.atlas.packageId===saved.packageId));
  assert(!JSON.stringify(rows).includes('test-only'));
  assert.equal(projected(db,pid).length,2);
  assert.equal((await add(a)).autoQueued,0);
  assert.equal(mock.mock.callCount(),1);
  const c=note('c','Third sentence.','2026-06-11');
  const incoming=await add(c);
  assert.equal(incoming.autoQueued,3);
  assert.equal(db.extraction.package(pid),null);
  assert.equal(projected(db,pid).length,0);
  assert.equal(db.stats().extractions.pending,3);
  assert(!db.stmt("SELECT 1 FROM search WHERE search MATCH 'relation'").get());
  await db.extraction.done;
  const next=db.extraction.package(pid);
  assert.notEqual(next.packageId,saved.packageId);
  assert.deepEqual(calls[1],[key('b'),key('a'),key('c')]);
  const correction=note('a','Corrected history.','2026-03-15','one',2);
  await add(correction);await db.extraction.done;
  assert.equal(projected(db,pid).length,3);
  assert(!JSON.stringify(db.chart(pid).map(x=>x.extraction)).includes('First sentence.'));
  assert.equal(db.extraction.package(pid).records[1].evidence[0].version,1);
  assert.equal((await add(a)).autoQueued,0);
  assert.equal(mock.mock.callCount(),3);
  assert.equal(db.stmt('SELECT count(*) n FROM atlas_package').get().n,3);
  assert.equal(db.stmt("SELECT count(*) n FROM extraction_attempt WHERE prompt='threadatlas-ingestor 1.14' AND state='complete'").get().n,8);
  db.close();
  assert.throws(()=>new Store(file),/mode mismatch/);
  const {db:again}=open(t,file);
  assert.equal(again.stats().extractions.complete,3);
  assert.equal(again.chart(pid).filter(x=>x.extraction?.atlas).length,3);
  assert.equal(projected(again,pid).length,3);
  assert(!JSON.stringify(again.extraction.package(pid)).includes(secret));
  again.close();
});
test('a legacy completed mention cannot masquerade as a ThreadAtlas package',t=>{
  const file=path.join(temp(t),'old.sqlite'),plain=new Store(file);
  plain.input([note('l')]);
  plain.stmt("UPDATE extraction SET state='complete'").run();plain.close();
  assert.throws(()=>new Store(file,{threadatlas:true}),/mode mismatch/);
});
test('unassigned documents stay isolated across first assignment, reassignment and removal',async t=>{
  const {db,add,link}=open(t);
  const seen=[];
  t.mock.method(atlas,'extract',async (sources,opts)=>{
    seen.push(sources.map(s=>[s.pid,s.source]));
    assert.equal(new Set(sources.map(s=>s.pid)).size,1);
    if(!sources[0].pid)assert.equal(sources.length,1);
    return makeResult(sources,opts);
  });
  const unassigned=id=>note(id,'Unlinked '+id,'2026-02-14','');
  await add(person(),person('two'),note('assigned'),unassigned('x'),unassigned('y'));
  await db.extraction.done;
  assert.equal(seen.length,3);
  assert.equal(db.stats().atlasPackages,3);
  assert.equal(projected(db,'').length,2);
  const x=db.extraction.package('',key('x')),y=db.extraction.package('',key('y'));
  assert.notEqual(x.packageId,y.packageId);
  await link('x',pid);
  assert.equal(db.extraction.package('',key('x')),null);
  assert.equal(db.extraction.package(pid),null);
  assert.equal(projected(db,'').length,1);
  await db.extraction.done;
  assert.equal(projected(db,pid).length,2);
  assert.equal(projected(db,'').length,1);
  assert.equal(db.extraction.package('',key('y')).packageId,y.packageId);
  await link('x','Patient/two');
  await db.extraction.done;
  assert.equal(projected(db,pid).length,1);
  assert.equal(projected(db,'Patient/two').length,1);
  assert(!JSON.stringify(db.extraction.package(pid)).includes('Unlinked x'));
  await link('x','');await db.extraction.done;
  assert.equal(db.extraction.package('Patient/two'),null);
  assert.equal(projected(db,'Patient/two').length,0);
  assert.equal(projected(db,'').length,2);
});
test('an in-flight response cannot resurrect an obsolete chart or supersede its replacement',async t=>{
  const {db,add}=open(t),started=Promise.withResolvers(),hold=Promise.withResolvers();
  const calls=[];
  t.mock.method(atlas,'extract',async(sources,opts)=>{
    const result=makeResult(sources,opts);
    calls.push(sources);
    if(calls.length===1){started.resolve();await hold.promise;}
    return result;
  });
  await add(note('old','Outdated.'),note('keep'));await started.promise;
  await add(note('old','Revised.','2026-02-02','one',2));
  assert.equal(db.extraction.package(pid),null);
  hold.resolve();await db.extraction.done;
  assert.equal(calls.length,2);
  assert.equal(db.stats().extractions.complete,2);
  assert.equal(db.stmt("SELECT count(*) n FROM extraction_attempt WHERE state='superseded'").get().n,2);
  assert(!JSON.stringify(db.extraction.package(pid)).includes('Outdated.'));
  assert(JSON.stringify(db.extraction.package(pid)).includes('Revised.'));
});
test('wrong quote, failure and refusal do not publish a partial chart, retry honors cache and stop',async t=>{
  const {db,add,auto}=open(t);
  const calls=[];
  t.mock.method(atlas,'extract',async(sources,opts)=>{
    calls.push(sources);
    const data=makeResult(sources,opts);
    if(calls.length===1){
      opts.cache.set('h',{text:'verified input',model:'test'});
      data.records[1].evidence[0].text='wrong quote';
    }
    if(calls.length===2)throw Object.assign(Error(secret),{status:429});
    if(calls.length===3)assert.equal(opts.cache.get('h').text,'verified input');
    return data;
  });
  await add(note('n1'),note('n2'));await db.extraction.done;
  assert.equal(db.stats().extractions.failed,2);
  assert.equal(projected(db,pid).length,0);
  assert.equal(db.extraction.package(pid),null);
  assert.throws(()=>db.extraction.start([1],secret),/stale/);
  await auto.all();await db.extraction.done;
  assert.equal(db.stats().extractions.failed,2);
  assert(db.extraction.list().items.every(x=>/Rate limited/.test(x.error)));
  assert(!JSON.stringify(db.extraction.list()).includes(secret));
  await auto.all();await db.extraction.done;
  assert.equal(db.stats().extractions.complete,2);
  await add(note('third'));
  db.extraction.stop();await db.extraction.done;
  assert.equal(db.stats().extractions.pending,3);
  assert.equal(db.extraction.package(pid),null);
});
test('a correction withdrawing an eligible source rebuilds the remaining package',async t=>{
  const {db,add}=open(t);
  t.mock.method(atlas,'extract',async(sources,opts)=>makeResult(sources,opts));
  await add(note('n1'),note('n2'));await db.extraction.done;
  const result=await add({...note('n1','Withdrawn.','2026-02-02','one',2),status:'entered-in-error'});
  assert.equal(result.autoQueued,1);
  await db.extraction.done;
  assert.deepEqual(db.extraction.package(pid).sources.map(x=>x.source),[key('n2')]);
  assert.equal(projected(db,pid).length,1);
});
test('patient sessions auto-extract with local mode, replace snapshots on sync and keep trace private',async t=>{
  const tempRoot=temp(t),stores=[],calls=[];
  t.mock.method(atlas,'extract',async(sources,opts)=>{
    assert.equal(opts.localModel,true);
    calls.push(sources);return makeResult(sources,opts);
  });
  const sessions=new PatientSessions({credentials,tempRoot,threadatlas:true,localModel:true,workers:(file,db)=>{
    stores.push(db);return {close(){},search:async()=>({hits:[]})};
  }});
  t.after(()=>sessions.shutdown());
  const first=await sessions.request('open',{list:[person(),note('a')]});
  assert.equal(first.threadatlas,true);assert.equal(first.localModel,true);assert.equal(first.keySaved,false);
  await stores[0].extraction.done;
  const snap=await sessions.request('chart',{},first.session);
  assert.equal(snap.stats.atlasPackages,1);
  assert.equal(snap.rows.filter(r=>r.extraction?.atlas).length,1);
  assert(!JSON.stringify(snap).includes('test-only'));
  await sessions.request('sync',{list:[person(),note('a'),note('b')]},first.session);
  await stores[1].extraction.done;
  assert.equal(calls.length,2);
  assert.equal(stores[1].extraction.package(pid).sources.length,2);
  await sessions.request('close',{},first.session);
  await assert.rejects(sessions.request('chart',{},first.session),e=>e.status===401);
});

test('a stopped process cannot leave partially completed notes or double-bill requests after a restart',async t=>{
  const file=path.join(temp(t),'interruption.sqlite'),start=Promise.withResolvers();
  const {db,add}=open(t,file);
  let attempts=0;
  t.mock.method(atlas,'extract',async(sources,opts)=>{
    if(attempts++===0){
      opts.onProgress(2);
      opts.cache.set('saved',{text:'verified response',model:'test'});
      start.resolve();
      return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('closed'))));
    }
    assert.equal(opts.cache.get('saved').text,'verified response');
    return makeResult(sources,opts);
  });
  await add(note('n1'),note('n2'));await start.promise;
  const interrupted=db.extraction.done;
  db.close();await interrupted;
  const {db:resumed,auto}=open(t,file);
  try{
    assert.equal(resumed.stats().extractions.failed,2);
    assert.equal(resumed.stats().atlasPackages,0);
    assert.equal(resumed.stmt("SELECT count(*) n FROM extraction_attempt WHERE state='interrupted'").get().n,2);
    await auto.all();await resumed.extraction.done;
    assert.equal(resumed.stats().extractions.complete,2);
    assert.equal(resumed.stats().atlasPackages,1);
    assert.equal(resumed.stmt('SELECT sum(requests) n FROM extraction').get().n,3);
    assert.equal(resumed.stmt('SELECT sum(requests) n FROM extraction_attempt').get().n,3);
  }finally{resumed.close()}
});

test('the workspace API signals the extraction mode, supports scoped cache and suppresses secrets on failure',async t=>{
  const {db,auto}=open(t),calls=[];
  const call=(route,body={})=>api(db,{python:true},'/api/'+route,body);
  t.mock.method(atlas,'extract',async(sources,opts)=>{
    const result=makeResult(sources,opts);
    calls.push(opts.cache.get('same'));
    opts.cache.set('same',{text:'x',model:'test'});
    if(sources[0].pid==='Patient/two')result.trace.push({response:secret});
    return result;
  });
  assert.equal(call('status').threadatlas,true);
  const uploaded=await auto.imported(call('ingest',{list:[note('n1'),note('n2','Second.','2026-01-05','two')]}));
  assert.equal(uploaded.threadatlas,true);
  await db.extraction.done;
  assert.deepEqual(calls,[undefined,undefined]);
  assert.equal(call('extractions').threadatlas,true);
  assert.equal(call('extractions').counts.failed,1);
  assert.equal(call('status').atlasPackages,1);
  assert(call('chart',{pid}).rows.some(x=>x.extraction?.atlas));
  assert(!JSON.stringify(call('extractions')).includes(secret));
  assert(!JSON.stringify(db.stmt('SELECT * FROM atlas_package').all()).includes(secret));
});

test('a delayed credential read does not expand the earlier import or roll back the newer one',async t=>{
  const {db}=open(t);
  const wait=Promise.withResolvers();
  let unlocks=0;
  const auto=new AutoExtract(db,{saved:()=>true,read:async()=>unlocks++===0?wait.promise:secret});
  const extract=t.mock.method(atlas,'extract',async(sources,opts)=>makeResult(sources,opts));
  const first=auto.imported(db.input([note('n1')]));
  const second=await auto.imported(db.input([note('n2')]));
  wait.resolve(secret);
  assert.equal((await first).autoQueued,0);
  assert.equal(second.autoQueued,2);
  await db.extraction.done;
  assert.equal(extract.mock.callCount(),1);
  assert.equal(db.extraction.package(pid).sources.length,2);
});

