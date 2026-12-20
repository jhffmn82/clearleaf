'use strict';
// Run the pinned extractor and the production queue, index, search and reranker.
// Only model *responses* are frozen. No graph, answer, embeddings or ranks are inputs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Store}=require('../backend/store.cjs');
const {AutoExtract}=require('../backend/autostart.cjs');
const {openQueue}=require('../backend/embed.cjs');
const {pool}=require('../backend/pool.cjs');
const {patient,subject,visit}=require('./atlas-fixture.cjs');
const replies=require('./atlas-evidence/responses.json');
for(const script of ['ledger','wiki-text','measurements','graph','patient-scope','icons','views','portal',
  'answers','ask-view','patient-index','ranking','reranker'])require('../dist/'+script+'.js');
const pid=subject.reference;
const question='What did I actually try for my headaches, why did I stop, and what kept me from trying the other medicine?';
const mode='threadatlas-ingestor 1.14/free';

function prepare(file){
  // Cache mode is part of prompt identity. Use only a fresh throwaway database
  // and remove the cache again before opening an optional local preview.
  assert(!fs.existsSync(file));
  const db=new Store(file,{threadatlas:true});
  for(const [hash,{text,model}] of Object.entries(replies)){
    assert.match(hash,/^[a-f0-9]{64}$/);
    db.stmt('INSERT INTO atlas_cache VALUES(?,?,?,?)').run(pid,mode,hash,JSON.stringify({text,model}));
  }
  return db;
}
async function publish(db,file){
  const pkg=db.extraction.package(pid);
  if(!pkg)throw Error('No current package '+JSON.stringify(db.stmt('SELECT key,state,error FROM extraction').all()));
  assert.equal(pkg.requests,0);
  for(const t of pkg.trace)if(t.promptHash){
    assert(t.cached&&t.accepted);
    assert.equal(t.model,replies[t.promptHash].model);
    assert.equal(t.stage,replies[t.promptHash].stage);
  }
  const queue=openQueue(file);
  try{while(await queue.drain()){}}
  finally{queue.close()}
  assert.equal(db.stats().pending,0);
  db.publish();
  const chart=Portal.hydrate(db.readPage(pid));
  const counts=db.stmt("SELECT kind,count(*) total,sum(exists(SELECT 1 FROM vec_row v WHERE v.record_id=r.id)) vectors,"+
    "sum(exists(SELECT 1 FROM search s WHERE s.rowid=r.id AND s.body=r.body AND s.pid=r.pid)) fts "+
    "FROM record r WHERE rid GLOB 'ta:*' GROUP BY kind ORDER BY kind").all();
  assert.equal(counts.reduce((sum,row)=>sum+row.total,0),pkg.records.length);
  assert.equal(chart.atlas.size,pkg.records.length);
  for(const c of counts){assert.equal(c.total,c.vectors);assert.equal(c.total,c.fts)}
  for(const {id,evidence} of pkg.records){
    assert(chart.atlas.has(id));
    for(const x of evidence){
      const n=chart.nodes.get(x.source);
      assert(n.owner===pid&&x.version===n.row.current);
      assert.equal(n.body.slice(x.start,x.end),x.text);
    }
  }
  const projectedFacts=pkg.records.filter(r=>r.type==='fact').map(r=>({
    claim:r.text,source:r.evidence[0].source,quote:r.evidence[0].text
  }));
  const raw=pkg.package.filter(r=>r.record==='fact'&&r.unit_id);
  const withheld=raw.filter(f=>!pkg.records.some(r=>r.factId===f.fact_id)).map(f=>({predicate:f.predicate,quote:f.quote}));
  const summary={packageId:pkg.packageId,sourceCount:pkg.sources.length,
    trace:pkg.trace.map(({ms,...rest})=>rest),storedRaw:raw.length,withheld,projectedFacts,
    counts,rejected:pkg.package.filter(r=>r.record==='rejection'),completion:pkg.package.at(-1).counts};
  return {chart,summary,pkg};
}

async function search(file,db,chart){
  const workers=pool(file,db);
  try{
    const data=await workers.search(AskView.searchText(question),pid);
    assert(data.semantic&&!data.fallback&&!data.approximate);
    assert(data.hits.every(h=>h.pid===pid));
    const hits=PatientIndex.shortlist(data.hits,chart);
    const order=await PatientIndex.rerank(question,hits);
    assert(order.reranked&&order.hits.length<=20&&order.hits.every(h=>Number.isFinite(h.relevance)));
    const state=AskView.build({...data,...order},pid,question,chart,{});
    assert(state.evidence.length&&state.evidence.length<=20);
    for(const e of state.evidence){
      const n=chart.nodes.get(e.source);
      assert(n.owner===pid&&e.patient===pid&&e.version===n.row.current&&e.alias==='P1');
      if(e.start!=null)assert.equal(n.body.slice(e.start,e.end),e.text);
    }
    return {question,semantic:data.semantic,reranker:'MS MARCO MiniLM-L6-v2',tiered:!!order.tiered,
      candidates:data.hits.map(({rid,via,kind,bundle})=>({rid,via,kind,bundle})),
      bundles:order.hits.map(({rid,via,bundle,priorRank,relevance},i)=>({rid,via,bundle,priorRank,rank:i+1,relevance})),
      promptEvidence:state.evidence.map(WikiAnswers.excerpt)};
  }finally{workers.close()}
}
async function passagesOnly(file){
  // Same input, BM25, BGE, graph traversal, MiniLM and preview selection.
  // Leave the notes in the queue so no language-model extraction takes place.
  const db=new Store(file,{threadatlas:true});
  try{
    db.input([patient,...visit(0),...visit(1)]);
    const queue=openQueue(file);
    try{while(await queue.drain()){}}
    finally{queue.close()}
    const chart=ChartGraph.build(db.chart(pid),pid);
    assert(!chart.atlas?.size);
    return await search(file,db,chart);
  }finally{db.close()}
}
async function run(file,reverse){
  const db=prepare(file);
  const auto=new AutoExtract(db,{saved:()=>true,read:async()=>'offline-disabled-credential'});
  try{
    const steps=[];
    const arrive=async rows=>{
      await Promise.all(rows.map(row=>auto.imported(db.input([row]))));
      await db.extraction.done;
      const result=await publish(db,file);
      steps.push(result.summary);
      return result;
    };
    if(!reverse)await arrive([patient,...visit(0)]);
    const {chart,pkg}=await arrive(reverse?[patient,...visit(0),...visit(1)].reverse():visit(1));
    const retrieval=reverse?null:await search(file,db,chart);
    return {steps,retrieval,records:pkg.records};
  }finally{db.stmt('DELETE FROM atlas_cache').run();db.close()}
}
async function replay({write=false,serve=false,answer=false}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-replay-'));
  const file=path.join(dir,'fixture.sqlite');
  const oldFetch=globalThis.fetch;
  let blocked=0,keep=false;
  globalThis.fetch=async()=>{blocked++;throw Error('Offline replay forbids network calls')};
  try{
    const forward=await run(file,false);
    const reverse=await run(path.join(dir,'reversed.sqlite'),true);
    const baseline=await passagesOnly(path.join(dir,'passages.sqlite'));
    assert.equal(blocked,0);
    assert.deepEqual(reverse.records,forward.records);
    assert.equal(forward.steps[0].completion.facts_dumped,1);
    assert.equal(forward.steps[1].storedRaw,7);
    assert.equal(forward.steps[1].projectedFacts.length,6);
    assert.deepEqual(forward.steps[1].withheld.map(x=>x.predicate),['planned_to_start']);
    assert.deepEqual(forward.retrieval.promptEvidence.map(r=>r.date).sort(),['2026-04-02','2026-04-19']);
    const report={
      scenario:'Two fictional notes. Captured model replies only. The second run uses eight saved OpenRouter replies and two local Qwen replies.',
      freshExtractionCalls:0,modelRequestsBlocked:blocked,uniqueCaptures:Object.keys(replies).length,
      steps:forward.steps,reverseBurstIdentical:true,retrieval:forward.retrieval,
      withoutExtraction:baseline
    };
    if(answer){
      const model=require('../backend/local-model.cjs');
      const {question,promptEvidence}=report.retrieval;
      const denied=globalThis.fetch;
      globalThis.fetch=(url,opts)=>{
        assert.equal(url,'http://127.0.0.1:47907/v1/chat/completions');
        return oldFetch(url,opts);
      };
      try{
        report.generation={model:model.model,mode:'fresh, loopback',...await model.patient(question,promptEvidence)};
      }finally{globalThis.fetch=denied}
    }
    if(write)fs.writeFileSync(path.join(__dirname,'atlas-evidence','run.json'),JSON.stringify(report,null,2)+'\n');
    if(require.main===module)console.log(JSON.stringify(report,null,2));
    if(serve){
      const {createServer}=require('../serve.cjs');
      const credentials={saved:()=>false,supported:false,read:async()=>''};
      if(answer){
        globalThis.fetch=(url,opts)=>{
          assert.equal(url,'http://127.0.0.1:47907/v1/chat/completions');
          return oldFetch(url,opts);
        };
      }
      const server=createServer({file,threadatlas:true,credentials,localModel:answer});
      await new Promise((ok,no)=>server.once('error',no).listen(4187,'127.0.0.1',ok));
      keep=true;
      console.log('Synthetic replay at http://127.0.0.1:4187/ '+(answer?'with local Qwen':'without generation'));
      server.on('close',()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
      process.once('SIGINT',()=>server.close());
    }
    return report;
  }finally{
    if(!keep){globalThis.fetch=oldFetch;fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})}
  }
}
if(require.main===module)replay({write:process.argv.includes('--write'),serve:process.argv.includes('--serve'),
  answer:process.argv.includes('--answer')}).catch(error=>{console.error(error);process.exitCode=1});
module.exports={replay};

