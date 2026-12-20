'use strict';
// Evidence-only sensitivity test. Local SQLite, BGE and MiniLM. No chat or extraction requests.
// Run with node evaluation/mutations.cjs [--python path] [--out new-output.json].
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {parseArgs}=require('node:util');
const {createHash}=require('node:crypto');
const {Store}=require('../backend/store.cjs');
const {openQueue}=require('../backend/embed.cjs');
const {population}=require('../backend/review.cjs');
const {compare}=require('./retrieval.cjs');
const {covers}=require('./retrieval-metrics.cjs');
const fixture=k=>JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures',k+'.json'),'utf8'));
const key=r=>r.resourceType+'/'+r.id;
const digest=value=>createHash('sha256').update(value).digest('hex');
const variants=['original','removed','corrected','decoy'];
const buildFiles=['evaluation/mutations.cjs','evaluation/retrieval.cjs','evaluation/retrieval-metrics.cjs',
  'backend/store.cjs','backend/embed.cjs','backend/search.py','backend/review.cjs','dist/ask-view.js',
  'dist/graph.js','dist/patient-index.js','dist/reranker.js','dist/ranking.js'];
function build(){return Object.fromEntries(buildFiles.map(f=>[f,digest(fs.readFileSync(path.join(__dirname,'..',f)))]))}
function fixed(name,manifest){
  const data=fixture(name);
  assert.equal(digest(JSON.stringify(data)),manifest.sha256[name+'.json'],name+' changed after freeze');
  return data;
}

async function replay(dir,variant,charts,mutations,questions,python){
  const file=path.join(dir,variant+'.sqlite');
  assert.equal(path.dirname(file),dir);
  const db=new Store(file);
  try{
    const queue=openQueue(file);
    try{
      for(const chart of charts)db.input([chart.patient,...chart.resources]);
      while(await queue.drain()){}
      if(variant!=='original'){
        // Exercise live replacement of an already indexed source, independently in each arm.
        for(const m of mutations)db.input([m[variant]]);
        while(await queue.drain()){}
      }
      assert.equal(db.stats().pending,0);
      assert.equal(db.stats().extractions.complete,0);
      const populationCase=mutations.find(m=>!m.caseId);
      const row=population(db,{month:'2026-01',question:questions.populationQuestion}).find(x=>x.pid===populationCase.pid);
      assert.ok(row,'Eligibility changed after a note mutation');
      const records=new Map(db.rows(row.pid).map(r=>[r.key,r]));
      const evidence=row.passages.map(p=>({
        pid:row.pid,source:p.source,version:p.version,versionId:Ledger.raw(records.get(p.source)).meta.versionId,
        date:p.date.slice(0,10),text:p.text,start:p.start,end:p.end
      }));
      const patientCases=questions.cases.filter(t=>mutations.some(m=>m.caseId===t.caseId));
      const trials=await compare(file,patientCases,{quick:true,python});
      trials.push({pid:row.pid,role:'population',index:0,question:questions.populationQuestion,evidence});
      for(const trial of trials){
        assert.ok(trial.evidence.every(e=>e.pid===trial.pid));
        const m=mutations.find(m=>m.pid===trial.pid);
        const source=db.rows(trial.pid).find(r=>r.key===m.source);
        const current=Ledger.raw(source);
        trial.target={source:m.source,version:source.current,versionId:current.meta.versionId,
          body:SourceBody.read(current),history:source.versions.length};
        trial.indexed=db.stmt('SELECT body FROM record WHERE pid=?').all(trial.pid).map(r=>r.body);
      }
      return trials;
    }finally{queue.close()}
  }finally{db.close()}
}

function scoring(runs,mutations,gold){
  const checks=[];
  for(const [index,m] of mutations.entries()){
    const g=gold.mutations.find(x=>x.index===index);
    const refs=m.caseId?gold.cases.find(c=>c.caseId===m.caseId).required:gold.population.find(x=>x.pid===m.pid).evidence;
    const target=refs.find(r=>r.source===m.source&&r.quote===g.original);
    assert.ok(target,'Missing labeled mutation target');
    const initial=runs.original.filter(t=>t.pid===m.pid);
    assert.equal(initial.length,m.caseId?2:1);
    for(const base of initial){
      for(const variant of variants){
        const trial=runs[variant].find(t=>t.pid===m.pid&&t.index===base.index);
        const {body,version,versionId,history}=trial.target;
        const revision=variant==='corrected'||variant==='removed';
        const e=trial.evidence;
        assert.equal(history,revision?2:1);
        const replacement=revision?m[variant]:null;
        assert.equal(versionId,revision?replacement.meta.versionId:target.versionId);
        const first=base.target.body;
        assert.equal(first.slice(target.start,target.end),target.quote);
        let wanted=target.quote;
        if(variant==='removed')wanted=null;
        if(variant==='corrected'){
          const suffix=first.length-target.end;
          wanted=body.slice(target.start,body.length-suffix);
          assert.ok(wanted&&wanted!==target.quote);
          assert.equal(first.slice(0,target.start)+wanted+first.slice(target.end),body);
        }
        if(variant==='removed'){
          const retainedText=first.replace(target.quote,'').trim();
          // A population note containing only the target becomes a neutral contact entry.
          if(retainedText)assert.equal(retainedText,body);
          else{
            assert.equal(trial.role,'population');
            assert.equal(body,SourceBody.read(m.removed));
            assert.ok(!body.includes(target.quote));
          }
        }
        const required=refs.flatMap(r=>{
          if(r.source!==m.source)return [r];
          const quote=r===target?wanted:r.quote;
          if(quote===null)return [];
          const start=body.indexOf(quote);
          assert.ok(start>=0&&start===body.lastIndexOf(quote));
          return [{...r,quote,start,end:start+quote.length,version,versionId}];
        });
        const retained=required.map(r=>({source:r.source,versionId:r.versionId,start:r.start,end:r.end,quote:r.quote,
          present:e.some(item=>covers(item,r))}));
        const stale=revision&&(e.some(item=>item.text.includes(target.quote))||
          trial.indexed.some(s=>s.includes(target.quote))||
          e.some(item=>item.source===m.source&&(item.version!==version||item.versionId!==versionId)));
        const decoyInPrompt=e.some(item=>item.source===key(m.decoy));
        checks.push({variant,pid:m.pid,role:trial.role,caseId:m.caseId||null,wording:base.index+1,
          question:trial.question,reviewExpectation:variant==='original'?target.claim:g[variant],
          evidencePath:trial.role==='population'?'all in-window note passages':'patient search and evidence selection',
          required:retained.length,found:retained.filter(r=>r.present).length,retained,stale,decoyInPrompt,
          targetVersion:version,targetVersionId:versionId,history,
          passageCheck:retained.length?!stale&&retained.every(r=>r.present):null,
          selected:e.map(({source,version,versionId,date,text,start,end})=>({source,version,versionId,date,text,start,end}))});
      }
    }
  }
  return checks;
}
async function run({python=process.env.CLEARLEAF_PYTHON||'python'}={}){
  const manifest=fixture('manifest'),startBuild=build();
  const questions=fixed('inputs',manifest),{mutations}=fixed('updates',manifest);
  const charts=[...fixed('charts',manifest),...fixed('population',manifest)].filter(t=>mutations.some(m=>m.pid===key(t.patient)));
  assert.equal(charts.length,3);
  const dir=fs.mkdtempSync(path.join(__dirname,'tmp-mutations-'));
  const runs={};
  try{
    for(const variant of variants)runs[variant]=await replay(dir,variant,charts,mutations,questions,python);
  }finally{
    // Remove only this run's own known files. Never recursively remove a computed path.
    assert.equal(path.dirname(dir),__dirname);
    assert.match(path.basename(dir),/^tmp-mutations-[A-Za-z0-9]+$/);
    for(const v of variants)for(const ext of ['','.sqlite-shm','.sqlite-wal','.sqlite-journal']){
      const file=path.join(dir,v+(ext||'.sqlite'));
      if(fs.existsSync(file))fs.unlinkSync(file);
    }
    fs.rmdirSync(dir);
  }
  // Load reference answers strictly after all questions and all variants were replayed.
  const checks=scoring(runs,mutations,fixed('gold',manifest));
  const summary=Object.fromEntries(variants.map(v=>{
    const rows=checks.filter(r=>r.variant===v);
    return [v,{queries:rows.length,withRequired:rows.filter(r=>r.required>0).length,
      allRequired:rows.filter(r=>r.passageCheck).length,noRequired:rows.filter(r=>r.passageCheck===null).length,
      stale:rows.filter(r=>r.stale).length,decoySelected:rows.filter(r=>r.decoyInPrompt).length}];
  }));
  return {corpusVersion:manifest.corpusVersion,keyVersion:manifest.keyVersion,startedWith:startBuild,
    buildStable:JSON.stringify(build())===JSON.stringify(startBuild),synthetic:true,extraction:'disabled',
    answerSensitivity:'untested',classificationSensitivity:'untested',scope:'Evidence retrieval only. Decoy exposure alone does not establish an unsupported answer.',
    summary,checks};
}
module.exports={run,scoring};
if(require.main===module)(async()=>{
  const {values}=parseArgs({options:{out:{type:'string'},python:{type:'string'}}});
  if(values.out)assert.ok(/\.json$/i.test(values.out)&&!fs.existsSync(values.out),'Choose a new JSON output');
  const result=await run(values);
  if(values.out)fs.writeFileSync(values.out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({summary:result.summary,buildStable:result.buildStable,
    answerSensitivity:result.answerSensitivity,classificationSensitivity:result.classificationSensitivity},null,2));
  if(!result.buildStable||result.checks.some(x=>x.stale||x.passageCheck===false))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});

