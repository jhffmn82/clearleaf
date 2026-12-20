'use strict';
// The review engine knows neither the eligibility ledger nor the gold classifications.
// Predictions are saved before the separate scoring pass imports the reference.
const fs=require('node:fs'),path=require('node:path');
const {Store}=require('../backend/store.cjs');
const review=require('../backend/review.cjs');
const {generate}=require('../backend/local-model.cjs');
const write=(file,v)=>fs.writeFileSync(file,JSON.stringify(v,null,2));
async function run(file,prefix,only=false,folder='fixtures',model=generate){
 const inputs=require('./'+folder+'/inputs.json');
 const db=new Store(file,{recover:false});
 try{
  const spec={month:'2026-01',question:inputs.populationQuestion};
  const before=review.overview(db,spec);
  const similar=[];
  for(const q of inputs.similarity){
   const report=review.overview(db,{month:spec.month,question:q.question});
   const x=report.rows.find(r=>r.pid===q.pid);if(!x)throw Error('Missing index case');
   const results=await review.similar(db,{month:spec.month,question:q.question,pid:q.pid,id:x.id});
   similar.push({pid:q.pid,question:q.question,...results});
  }
  write(prefix+'.similarity.json',similar);
  if(only)return;
  for(const [n,x] of before.rows.entries()){
   if(x.automatic)continue;
   const start=performance.now();
   const result=await review.assess(db,{...spec,pid:x.pid,id:x.id},model);
   console.log(n+1,'of',before.total,result.category,result.issue||'',Math.round(performance.now()-start)+'ms');
   if(result.issue==='Rate limit reached')break;
  }
  const final=review.overview(db,spec);
  write(prefix+'.predictions.json',final);
  const gold=require('./'+folder+'/gold.json');
  const expected=gold.population.filter(x=>x.eligible);
  const correct=expected.filter(x=>final.rows.some(y=>x.pid===y.pid&&x.category===y.category)).length;
  const matrix={};
  for(const x of expected){
   const label=final.rows.find(y=>x.pid===y.pid)?.category||'absent';
   const r=matrix[x.category]??={supported:0,negative:0,conflict:0,unknown:0};
   r[label]=(r[label]||0)+1;
  }
  const peerHits=similar.map(s=>s.matches.filter(x=>gold.similarity.find(g=>g.pid===s.pid)?.peers.some(p=>p.pid===x.pid)).length);
  const summary={eligible:final.total,expected:expected.length,exact:expected.length===final.total&&expected.every(x=>final.rows.some(y=>y.pid===x.pid)),correct,matrix,counts:final.counts,issues:final.problems,peerHits,peers:peerHits.reduce((a,b)=>a+b,0)};
  summary.denseHits=similar.map(s=>s.baseline.filter(x=>gold.similarity.find(g=>g.pid===s.pid)?.peers.some(p=>p.pid===x.pid)).length);
  summary.processed=final.rows.filter(r=>r.automatic).length;
  write(prefix+'.metrics.json',summary);console.log(summary);return summary;
 }finally{db.close()}
}
if(require.main===module)run(path.resolve(process.argv[2]),process.argv[3],process.argv.includes('--peers')).catch(e=>{console.error(e);process.exitCode=1});
module.exports={run};
