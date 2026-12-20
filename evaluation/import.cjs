'use strict';
// Single-document, resumable local run. Never opens the user's research store or sends data externally.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {Store}=require('../backend/store.cjs');
const {openQueue}=require('../backend/embed.cjs');
const {AutoExtract}=require('../backend/autostart.cjs');
const model=require('../backend/local-model.cjs');
const {setTimeout:sleep}=require('node:timers/promises');
const fixture=name=>JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures',name+'.json'),'utf8'));
const demo=require('../dist/histories.js');
function ordered(list,seed){
 const rows=[...list];if(seed)for(let i=rows.length-1;i>0;i--){
  seed=(1664525*seed+1013904223)>>>0; const j=seed%(i+1);[rows[i],rows[j]]=[rows[j],rows[i]];
 }return rows;
}
async function run(file,charts,{seed=0,local=true}={}){
 const start=Date.now();fs.mkdirSync(path.dirname(file),{recursive:true});
 const db=new Store(file), queue=openQueue(file);
 const auto=new AutoExtract(db,null);
 db.extraction.localModel=local;
 const inputs=ordered(charts.flatMap(c=>[c.patient,...c.resources]),seed);
 const m={started:new Date().toISOString(),seed,documents:inputs.length,charts:charts.length,local,prompts:model.prompts,added:0,revised:0,ignored:0,queued:0};
 try{
  const existing=db.stmt("SELECT value FROM metadata WHERE key='evaluation'").get();
  if(!existing&&db.stats().patients)throw Error('Refusing to revise an unrelated database');
  db.stmt("INSERT OR REPLACE INTO metadata VALUES('evaluation','1')").run();
  for(const row of inputs){
   const value=db.input([row]);for(const k of ['added','revised','ignored'])m[k]+=value[k];
   if(local){const info=await auto.imported(value);m.queued+=info.autoQueued;}
  }
  console.log('Imported',m);
  let last=-1;
  do{
   const stats=db.stats();
   if(last!==stats.extractions.complete+stats.extractions.failed){
    last=stats.extractions.complete+stats.extractions.failed;
    console.log(new Date().toISOString(),JSON.stringify(stats));
   }
   if(!await queue.drain())await sleep(350);
   if(Date.now()-start>3600000)throw Error('One-hour test limit');
  }while(db.extraction.active||db.stats().pending);
  await db.extraction.done;
  while(db.publish(16).built){}
  m.stats=db.stats();
  m.coverage=db.stmt('SELECT kind,count(*) total, sum(exists(SELECT 1 FROM vec_row v WHERE v.record_id=r.id)) embedded,sum(exists(select 1 from search s where s.rowid=r.id and s.body=r.body)) lexical from record r group by kind').all();
  m.calls=db.stmt('select state, count(*) documents,sum(requests) requests,sum(count=0) empty from extraction where active=1 group by state').all();
  m.errors=db.stmt("select key,error,attempts from extraction where active=1 and state='failed'").all();
  m.indexSeconds=(Date.now()-start)/1000;
  assert(m.coverage.every(v=>v.total===v.embedded&&v.total===v.lexical));
  console.log('Finished',JSON.stringify(m));return m;
 }finally{queue.close();db.close()}
}
module.exports={run,fixture,ordered};
if(require.main===module)(async()=>{
 const [file,which='all',seed='42',mode='local']=process.argv.slice(2);
 if(!file)throw Error('Pass a dedicated test .sqlite path');
 const charts=which==='demo'?[demo.patient,demo.infection,...demo.population]:which==='all'?[...fixture('charts'),...fixture('population')]:fixture(which);
 const result=await run(path.resolve(file),charts,{seed:Number(seed),local:mode!=='index'});
 result.bytes=fs.statSync(file).size;
 fs.writeFileSync(file+'.import.json',JSON.stringify(result,null,2));
})().catch(e=>{console.error(e);process.exitCode=1});
