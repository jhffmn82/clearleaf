'use strict';
// Isolate ingestion-order effects by replaying completed local model responses
// against their exact version digests. No fresh inference or exported labels.
// Every run starts with an empty SQLite database. Patient and cohort charts
// are separate from the one supplemental intake challenge.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const {Store}=require('../backend/store.cjs');
const {AutoExtract}=require('../backend/autostart.cjs');
const model=require('../backend/local-model.cjs');
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const key=x=>x.resourceType+'/'+x.id;
const digest=r=>hash([r,ChartGraph.describe(r).body]);
const fixture=name=>JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures',name+'.json'),'utf8'));
function captures(files){
  const seen=new Map();
  for(const file of files){
    const db=new DatabaseSync(file,{readOnly:true});
    try{
      db.exec('PRAGMA query_only=ON; BEGIN');
      for(const job of db.prepare("SELECT e.*,a.prompt FROM extraction e JOIN extraction_attempt a ON a.job=e.id AND a.attempt=e.attempts WHERE e.state='complete' AND a.state='complete'").iterate()){
        assert.equal(job.prompt,model.prompts.extraction,'Mismatched prompt version');
        const entry={entries:JSON.parse(job.entries),models:JSON.parse(job.models),requests:job.requests};
        assert.deepEqual(entry.models,[model.model]);
        assert(job.requests>0);
        assert(!seen.has(job.digest),'Ambiguous model capture');
        seen.set(job.digest,entry);
      }
    }finally{db.close()}
  }
  return seen;
}
function order(list,seed){
  const a=list.slice();
  for(let n=a.length-1;n>0;n--){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const i=seed%(n+1);
    [a[i],a[n]]=[a[n],a[i]];
  }
  return a;
}
function verify(db){
  const rows=new Map(),resources=[];
  for(const item of db.stmt('SELECT pid,key,snapshot FROM resource ORDER BY key').all()){
    const row=JSON.parse(item.snapshot);
    const raw=Ledger.raw(row);
    rows.set(item.key,{pid:item.pid,version:row.current,body:SourceBody.read(raw)});
    resources.push([item.pid,item.key,hash(raw),row.versions.map(v=>hash(v.raw)).sort()]);
  }
  // A linked document can introduce its own patient ID before the Patient
  // resource exists. Generated identities live in patient, outside resource.
  const generated=[];
  for(const {pid,raw} of db.stmt('SELECT pid,raw FROM patient WHERE generated=1 ORDER BY pid').iterate()){
    const placeholder=JSON.parse(raw);
    assert(!rows.has(pid)&&placeholder.generated&&key(placeholder)===pid,'Unverified placeholder patient');
    rows.set(pid,{pid,version:0,body:SourceBody.read(placeholder)});
    generated.push(pid);
  }
  const graph=[];
  let links=0;
  for(const {key,pid,data} of db.stmt('SELECT key,pid,data FROM graph_node ORDER BY pid,key').iterate()){
    const node=JSON.parse(data),source=rows.get(key);
    assert(source&&source.pid===pid&&node.body===source.body,'Graph node differs from the current source');
    const resolved={};
    for(const type of ['visits','linked','reports','results']){
      resolved[type]=[...node[type]].sort();
      for(const target of resolved[type]){
        assert.equal(rows.get(target)?.pid,pid,'Dangling or foreign source link');
        links++;
      }
    }
    graph.push([pid,key,resolved,node.requested,node.narrative]);
  }
  assert.equal(graph.length,rows.size,'Unrepresented source nodes');
  const records=db.stmt('SELECT pid,rid,kind,body,bundle,edges,evidence FROM record ORDER BY pid,rid').all();
  const ids=new Set(records.map(r=>JSON.stringify([r.pid,r.rid])));
  let references=0,edges=0;
  for(const r of records){
    for(const target of Object.values(JSON.parse(r.edges)).flat()){
      assert(ids.has(JSON.stringify([r.pid,target])),'Dangling or cross-chart edge');
      edges++;
    }
    r.evidence=JSON.parse(r.evidence);
    for(const e of r.evidence){
      const source=rows.get(e.source);
      assert(source,'Missing source');
      assert.equal(r.pid,source.pid,'Cross-patient evidence');
      assert.equal(e.version,source.version,'Stale citation');
      if(e.start!=null)assert.equal(source.body.slice(e.start,e.end),e.text,'Stale source quote');
      // Arrival ordinals are intentionally different. We verified them
      // above, and compare the actual current content digest in resources.
      delete e.version;
      references++;
    }
  }
  assert.equal(db.stmt('SELECT count(*) n FROM search').get().n,records.length);
  assert(!db.stmt('SELECT 1 FROM record r LEFT JOIN search s ON s.rowid=r.id WHERE s.body IS NULL OR s.body!=r.body OR s.pid!=r.pid LIMIT 1').get(),'Stale FTS row');
  const jobs=db.stmt('SELECT pid,key,digest,state,entries FROM extraction WHERE active=1 ORDER BY key').all();
  assert(jobs.every(j=>j.state==='complete'));
  return {resources:resources.length,placeholders:generated.length,graphNodes:graph.length,sourceLinks:links,graph:hash(graph),
    records:records.length,edges,references,currentJobs:jobs.length,
    modelFacts:db.stats().modelFacts,versions:hash(resources),index:hash(records),facts:hash(jobs)};
}
async function replay(input,updates,responses){
  const db=new Store(':memory:'),auto=new AutoExtract(db,null);
  db.extraction.localModel=true;
  const local=model.extract;
  const {prior,current}=updates.history[0];
  const checkKey=key(current);
  const oldBody=SourceBody.read(prior),newBody=SourceBody.read(current);
  const result={orderedInputs:hash(input.map(digest)),correctionFirst:input.indexOf(current)<input.indexOf(prior),
    added:0,revised:0,ignored:0,unassignedInputs:0,replayedResponses:0,correctionTrace:[]};
  model.extract=async text=>{
    const active=db.stmt("SELECT digest FROM extraction WHERE state='running'").get();
    const batch=responses.get(active.digest);
    assert(batch,'Missing extraction capture');
    assert(batch.entries.every(e=>text.slice(e.start,e.end)===e.quote));
    result.replayedResponses++;
    return structuredClone(batch);
  };
  try{
    for(const resource of input){
      const status=await auto.imported(db.input([resource]));
      await db.extraction.done;
      for(const k of ['added','revised','ignored'])result[k]+=status[k];
      if(status.unassigned)result.unassignedInputs++;
      assert.equal(db.stats().extractions.failed,0,'A captured response failed validation');
      if(resource===current||resource===prior){
        const body=db.stmt('SELECT body FROM record WHERE kind=? AND bundle=? ORDER BY rid').get('chunk',checkKey)?.body;
        if(resource===current||result.correctionFirst){
          assert(body?.includes(newBody)&&!body.includes(oldBody),'Correction did not replace the former passage');
        }else assert(body?.includes(oldBody),'Previous version absent from current index');
        const active=resource===current||result.correctionFirst?current:prior;
        const currentBody=SourceBody.read(active);
        const trace={received:resource.meta.versionId,active:active.meta.versionId,sourceText:hash(currentBody),
          citations:{fact:0,cell:0,chunk:0,abstract:0}};
        for(const row of db.stmt('SELECT kind,evidence FROM record').iterate()){
          for(const evidence of JSON.parse(row.evidence)){
            if(evidence.source!==checkKey||evidence.start==null)continue;
            assert.equal(currentBody.slice(evidence.start,evidence.end),evidence.text,'A derived record cites superseded text');
            trace.citations[row.kind]++;
          }
        }
        assert(trace.citations.chunk,'The active source has no indexed passage');
        result.correctionTrace.push(trace);
      }
    }
    assert.equal(result.ignored,1);
    assert.equal(result.revised,2);
    assert.equal(db.stats().library,0,'Expected the orphan to have a verified final owner');
    for(const item of [current,updates.intake.linked]){
      const row=JSON.parse(db.stmt('SELECT snapshot FROM resource WHERE key=?').get(key(item)).snapshot);
      assert.equal(row.versions.length,2,'Missing source history');
      assert.deepEqual(Ledger.raw(row),item);
    }
    result.verified=verify(db);
    return result;
  }finally{model.extract=local;db.close()}
}
async function run(files,partial=false){
  const captured=captures(files);
  const updates=fixture('updates');
  const {prior}=updates.history[0];
  const all=[...fixture('charts'),...fixture('population')];
  const complete=all.filter(t=>t.resources.every(r=>!ChartGraph.describe(r).excerpts.length||captured.has(digest(r))));
  if(!partial)assert.equal(complete.length,all.length,'Missing or incomplete pilot histories');
  const list=complete.flatMap(t=>[t.patient,...t.resources]);
  // Use separate in-memory objects from updates for change tracking.
  const corrected=list.findIndex(r=>key(r)===key(prior));
  assert(corrected>=0,'No capture for the current correction');
  assert.deepEqual(list[corrected],updates.history[0].current);
  list[corrected]=updates.history[0].current;
  list.splice(corrected,0,prior);
  list.push(updates.intake.orphan,updates.intake.duplicate,updates.intake.linked);
  for(const r of list)if(ChartGraph.describe(r).excerpts.length)assert(captured.has(digest(r)),'Missing a required capture');
  // Sort by chart date while preserving the prior-to-current order on ties.
  list.sort((a,b)=>ChartGraph.describe(a).date.localeCompare(ChartGraph.describe(b).date));
  function priorFirst(a,b){
    const i=list.indexOf(a),j=list.indexOf(b);
    if(i>j)[list[i],list[j]]=[list[j],list[i]];
  }
  priorFirst(prior,updates.history[0].current);
  priorFirst(updates.intake.orphan,updates.intake.linked);
  const cases=[];
  for(const seed of [0,7,19,42]){
    const arranged=seed?order(list,seed):list.slice();
    if(seed===7){
      const i=arranged.indexOf(updates.history[0].current);
      arranged.unshift(...arranged.splice(i,1));
    }
    const result=await replay(arranged,updates,captured);
    if(cases.length)assert.deepEqual(result.verified,cases[0].verified,'Ingestion order changed the final result');
    cases.push({seed:seed||null,correctionForcedFirst:seed===7,...result});
  }
  assert(!cases[0].correctionFirst&&cases[1].correctionFirst);
  return {prompt:model.prompts.extraction,model:model.model,method:'Replayed previously captured model outputs, keyed by exact raw source and decoded body. No new inference. Verified SQLite records, FTS, graph links, versions, original text and derived evidence. No vector or browser QA in this run.',
    charts:complete.length,remaining:all.length-complete.length,additionalIntakeChallenge:1,inputs:list.length,runs:cases};
}
module.exports={run,verify,replay,order};
if(require.main===module){
  const {positionals:[out,...files],values}=require('node:util').parseArgs({allowPositionals:true,options:{partial:{type:'boolean'}}});
  if(!out?.endsWith('.json')||!files.length||!files.every(f=>f.endsWith('.sqlite')))
    throw Error('Usage: node evaluation/extraction-replay.cjs output.json clinical.sqlite cohort.sqlite recovery.sqlite [--partial]');
  run(files,values.partial).then(result=>{
    fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify({charts:result.charts,remaining:result.remaining,inputs:result.inputs,identicalRuns:result.runs.length,verified:result.runs[0].verified}));
  }).catch(error=>{console.error(error);process.exitCode=1});
}
