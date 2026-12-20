'use strict';
// Keep charts in process-local memory. Only aggregate counters leave the preview pass.
const {readFileSync}=require('node:fs');
const input=JSON.parse(readFileSync(0,'utf8'));

// Count source IDs, not terms or facts. Extra rows about one source cannot
// occupy multiple correct slots, and an absent anchor earns reciprocal rank 0.
function score(order,anchor,report,expected){
  const found=new Set(order),first=new Set(order.slice(0,5));
  const siblings=expected.filter(x=>found.has(x)).length;
  const top5=[anchor,report,...expected].filter(x=>first.has(x)).length;
  const rank=order.indexOf(anchor)+1;
  return {siblings,reports:Number(found.has(report)),complete:Number(siblings===expected.length),
    selected:order.length,top5_correct:top5,top5_complete:Number(top5===5),anchor_rr:rank?1/rank:0};
}

async function evaluate({pid,rows,question,zero,hits,anchor,report,expected}){
  const baseline=hits.map(h=>h.bundle);
  const pool=new Set(baseline);
  const ranked=await ChartRanking.apply(question,hits);
  // A fallback is useful in the app but would invalidate this paired comparison.
  if(!ranked.reranked)throw Error('Second-stage reranking unavailable. Check the local reranker assets.');
  const after=ranked.hits.map(h=>h.bundle);
  if(after.length!==baseline.length||new Set(after).size!==pool.size||
     ranked.hits.some(h=>h.pid!==pid||!pool.has(h.bundle)))throw Error('Reranking changed the candidate pool');

  const graph=ChartGraph.build(rows,pid);
  const state=AskView.build({semantic:true,...ranked},pid,question,graph);
  if(state.evidence.length>20||state.evidence.some(t=>t.patient!==pid))throw Error('Evidence boundary violation');
  const measure=order=>score(order,anchor,report,expected);
  const preview=measure(state.evidence.map(t=>t.source));
  const linked=new Set((state.panel?.others||[]).map(x=>x.source));
  preview.unrelated=[...linked].filter(x=>!expected.includes(x)).length;
  preview.additional=state.panel?.linkedOnly||0;
  return {zero_hops:measure(zero),two_hops:measure(baseline),reranked:measure(after),report_links:preview};
}

async function main(){
  if(process.argv[2]==='vectors'){
    const {encode}=require('./embed.cjs');
    const {PROMPT}=require('../dist/wiki-vectors.js');
    return (await encode(input.map(q=>PROMPT+q))).map(v=>Array.from(v));
  }
  if(process.argv[2]!=='preview')throw Error('Select vectors or preview');
  for(const part of ['wiki-text','ledger','source-body','measurements','graph','icons','views','answers','ask-view'])
    require('../dist/'+part+'.js');
  require('../dist/reranker.js');
  require('../dist/ranking.js');
  const results=[];
  for(const trial of input)results.push(await evaluate(trial));
  return results;
}
main().then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1;});
