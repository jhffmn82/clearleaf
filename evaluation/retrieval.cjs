'use strict';
// Frozen-database replay of the patient search path. No embedding queue,
// extraction, answer model, network calls or answer key during retrieval.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {DatabaseSync}=require('node:sqlite');
const {parseArgs}=require('node:util');
const {encode}=require('../backend/embed.cjs');
const {PROMPT}=require('../dist/wiki-vectors.js');
for(const name of ['ledger','wiki-text','measurements','graph','patient-scope','icons','views',
  'answers','ask-view','patient-index','ranking','reranker'])require('../dist/'+name+'.js');

function worker(python,file,batch,hops,lexical=false){
  // pool() also starts a writable indexing process. Use the same JSONL search
  // reader directly with its read-only SQLite connection and fixed hop count.
  const input=batch.map(({pid,question,vector},id)=>JSON.stringify({
    id,pid,question,vector:lexical?null:vector
  })).join('\n')+'\n';
  const result=spawnSync(python,['-B','-u',path.resolve(__dirname,'../backend/search.py'),file],{
    input,encoding:'utf8',maxBuffer:128*1024*1024,windowsHide:true,
    env:{...process.env,PYTHONUTF8:'1',THREADATLAS_HOPS:String(hops)}
  });
  if(result.error)throw result.error;
  if(result.status!==0)throw Error(result.stderr||'Search reader exited');
  const records=result.stdout.trimEnd().split('\n').map(line=>JSON.parse(line));
  assert.equal(records.length,batch.length);
  return records.map(({id,rows,approximate},i)=>{
    assert.equal(id,i);
    assert.equal(approximate,false,'Expected an exact single-chart search');
    assert.ok(Array.isArray(rows)&&rows.every(r=>r.pid===batch[i].pid));
    if(!hops)assert.ok(rows.every(r=>!r.via.includes('hop')));
    return rows;
  });
}

function chart(db,pid){
  const job=db.prepare('SELECT state,count,models,entries FROM extraction WHERE pid=? AND key=? AND active=1 AND version=?');
  const rows=db.prepare('SELECT snapshot FROM resource WHERE pid=? ORDER BY key').all(pid).map(({snapshot})=>{
    const row=JSON.parse(snapshot);
    const found=job.get(pid,row.key,row.current);
    if(found)row.extraction={...found,entries:JSON.parse(found.entries),models:JSON.parse(found.models)};
    return row;
  });
  const patient=rows.find(r=>r.key===pid);
  assert.ok(patient,'Patient missing from isolated chart');
  const resources=[patient,...rows.filter(r=>r!==patient)].map(r=>Ledger.raw(r));
  assert.equal(PatientScope.validate(resources),pid);
  const graph=ChartGraph.build(rows,pid);
  assert.equal(graph.nodes.size,rows.length);
  return graph;
}

function hydrate(db,graph,records){
  const entry=db.prepare('SELECT bundle,evidence,body FROM record WHERE pid=? AND rid=?');
  const distinct=new Map();
  for(const row of records){
    assert.equal(row.pid,graph.patient.key);
    const {bundle,evidence,body}=entry.get(row.pid,row.rid);
    if(!distinct.has(bundle))distinct.set(bundle,{...row,bundle,evidence:JSON.parse(evidence),body});
    if(distinct.size===20)break;
  }
  return PatientIndex.shortlist([...distinct.values()],graph);
}

function preview(graph,trial,hits,options={}){
  const {question,pid,anchor}=trial;
  const state=AskView.build({hits,reranked:hits.some(h=>!!h.priorRank),semantic:!options.lexical},
    pid,question,graph,{...options,anchor:options.legacy?null:anchor});
  assert.ok(state.evidence.length<=20);
  const evidence=state.evidence.map(item=>{
    const {source,version,start,end,kind,text,date,origin,extra}=item;
    const n=graph.nodes.get(source);
    assert.ok(n&&n.owner===pid&&item.patient===pid&&item.alias==='P1');
    assert.equal(n.row.current,version);
    assert.ok(!n.inactive&&n.r.status!=='cancelled');
    if(start!=null)assert.equal(n.body.slice(start,end),state.targets[item.index].text);
    return {pid,source,version,versionId:n.r.meta?.versionId,date:date||'',kind,text,alias:item.alias,
      start,end,origin,extra};
  });
  const ranked=hits.map(({bundle,priorRank,kind,via,rid})=>({bundle,priorRank,kind,via,rid}));
  return {evidence,ranked,metrics:state.retrieval,notice:state.notice};
}

async function rerank(question,hits,pilot){
  if(hits.length<2)return hits;
  const order=pilot?await ChartRanking.apply(question,hits):await PatientIndex.rerank(question,hits);
  assert.ok(order.reranked,'MiniLM unavailable, cannot compare rankings');
  assert.deepEqual(new Set(order.hits.map(h=>h.bundle)),new Set(hits.map(h=>h.bundle)));
  if(order.tiered)assert.deepEqual(new Set(order.hits.slice(0,5).map(h=>h.bundle)),new Set(hits.slice(0,5).map(h=>h.bundle)));
  return order.hits;
}

async function compare(file,cases,{quick=false,pilot=false,python=process.env.CLEARLEAF_PYTHON||'python',limit=Infinity}={}){
  const trials=cases.flatMap(({caseId,pid,role,anchor,questions})=>questions.map((question,index)=>
    ({caseId,pid,role,anchor,question,index}))).slice(0,limit);
  assert.ok(trials.length&&trials.every(t=>t.pid?.startsWith('Patient/')&&t.question?.trim()));
  const db=new DatabaseSync(file,{readOnly:true});
  const version=()=>db.prepare('PRAGMA data_version').get().data_version;
  try{
    db.exec('PRAGMA query_only=ON');
    const first=version();
    assert.ok(!db.prepare('SELECT 1 FROM embedding_queue LIMIT 1').get(),'Finish indexing before comparing retrieval');
    const queries=trials.map(t=>AskView.searchText(t.question));
    const vectors=await encode(queries.map(q=>PROMPT+q.trim()));
    const batch=trials.map(({pid},i)=>({pid,question:queries[i],vector:Array.from(vectors[i])}));
    const two=worker(python,file,batch,2);
    const zero=quick?null:worker(python,file,batch,0);
    const lexical=quick?null:worker(python,file,batch,0,true);
    const results=[];
    let graph;
    for(const [i,trial] of trials.entries()){
      if(graph?.patient.key!==trial.pid)graph=chart(db,trial.pid);
      const seed=hydrate(db,graph,two[i]);
      const ranked=await rerank(trial.question,seed,pilot);
      const select=(hits,options)=>preview(graph,trial,hits,{pilot,...options});
      const result={...trial,...(!pilot&&{retrievalVersion:'narrative-tiers-2'}),...select(ranked)};
      if(!quick){
        const baseline=hydrate(db,graph,zero[i]);
        const text=hydrate(db,graph,lexical[i]);
        const same=JSON.stringify(seed.map(h=>h.rid))===JSON.stringify(baseline.map(h=>h.rid));
        const noWalk=same?ranked:await rerank(trial.question,baseline,pilot);
        result.ablations={
          fulltext:select(text,{lexical:true,legacy:true}),
          keyword:select(text,{lexical:true,expand:false}),
          hybrid:select(baseline,{expand:false}),
          noWalk:select(noWalk),
          noRerank:select(seed),
          noExpansion:select(ranked,{expand:false}),
          legacy:select(ranked,{legacy:true})
        };
      }
      results.push(result);
      console.error('Retrieved',i+1,'of',trials.length,trial.caseId,trial.index+1,result.evidence.length,'excerpts');
    }
    assert.equal(version(),first,'Database changed during replay');
    return results;
  }finally{db.close();}
}
module.exports={compare,chart,hydrate,preview};

if(require.main===module)(async()=>{
  const {positionals,values}=parseArgs({allowPositionals:true,options:{
    quick:{type:'boolean'},pilot:{type:'boolean'},python:{type:'string'},inputs:{type:'string'},limit:{type:'string'}
  }});
  if(positionals.length!==2)throw Error('Usage: node evaluation/retrieval.cjs input.sqlite output.json [--pilot] [--quick] [--inputs inputs.json] [--python python]');
  const [file,out]=positionals.map(p=>path.resolve(p));
  const inputs=values.inputs||path.join(__dirname,'fixtures','inputs.json');
  if(!/\.json$/i.test(out)||out===path.resolve(inputs)||out===file)throw Error('Use a separate JSON output path');
  const {cases}=JSON.parse(fs.readFileSync(inputs,'utf8'));
  const result=await compare(file,cases,{...values,limit:values.limit?Number(values.limit):Infinity});
  fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');
})().catch(error=>{console.error(error);process.exitCode=1;});
