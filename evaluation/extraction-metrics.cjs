'use strict';
// Offline scorer only. Never feeds the reference ledger or reviewer decisions
// into ingestion, model calls, embeddings, retrieval or answer generation.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const {parseArgs}=require('node:util');
require('../dist/source-body.js');

const ratio=(n,d)=>d?n/d:null;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const anchor=x=>JSON.stringify([x.pid,x.source,x.versionId,x.start,x.end,x.quote]);
const key=x=>JSON.stringify([x.pid,x.source]);
function snapshot(files){
  const jobs=[],observed=[],patients=new Set();
  for(const file of files){
    const db=new DatabaseSync(file,{readOnly:true});
    try{
      db.exec('PRAGMA query_only=ON; BEGIN');
      for(const {pid} of db.prepare('SELECT pid FROM patient ORDER BY pid').all()){
        assert(!patients.has(pid),'Patient appears in multiple input databases');
        patients.add(pid);
      }
      const sql='SELECT e.*,r.snapshot,r.pid AS owner FROM extraction e JOIN resource r USING(key) WHERE e.active=1 ORDER BY e.pid,e.key';
      for(const job of db.prepare(sql).iterate()){
        const row=JSON.parse(job.snapshot);
        assert.equal(job.pid,job.owner,'Wrong-patient source');
        assert.equal(job.version,row.current,'Superseded source');
        const resource=row.versions[row.current].raw;
        const body=SourceBody.read(resource);
        const base={pid:job.pid,source:job.key,version:job.version,versionId:resource.meta?.versionId||null};
        jobs.push({...base,state:job.state,count:job.count,attempts:job.attempts,requests:job.requests,
          models:JSON.parse(job.models),error:job.error});
        if(job.state!=='complete')continue;
        const entries=JSON.parse(job.entries);
        assert.equal(entries.length,job.count);
        for(const e of entries){
          assert.equal(body.slice(e.start,e.end),e.quote,'Broken source offsets');
          assert(e.focus&&e.quote.includes(e.focus),'Unanchored mention');
          observed.push({...base,start:e.start,end:e.end,quote:e.quote,date:e.date,category:e.category,
            subject:e.subject,assertion:e.assertion,focus:e.focus,model:e.model});
        }
      }
    }finally{db.close()}
  }
  return {jobs,observed,patients:[...patients].sort()};
}
function metrics(tp,total,reference){
  return {truePositives:tp,falsePositives:total-tp,falseNegatives:reference-tp,
    precision:ratio(tp,total),recall:ratio(tp,reference)};
}
// This frozen pilot has at most one reference per exact sentence. Different
// mentions of one sentence can therefore earn at most one true positive.
function score(gold,snap,adjudication){
  const {jobs,observed,patients}=snap;
  const bySource=new Map(jobs.map(j=>[key(j),j]));
  const groups=new Map(gold.cases.map(c=>[c.pid,c.role]));
  for(const c of gold.population)groups.set(c.pid,'population');
  const expected=gold.facts.map((r,i)=>({...r,ref:i+1}));
  assert.equal(new Set(expected.map(anchor)).size,expected.length,'Ambiguous reference spans');
  assert(expected.every(r=>groups.has(r.pid)&&!r.alternatives?.length));
  assert([...jobs,...observed].every(r=>groups.has(r.pid)),'Non-pilot inputs');
  const rows=observed.map((r,i)=>({...r,observed:i+1}));
  const spans=Map.groupBy(rows,anchor);
  const digest=hash([expected,rows]);
  const reviewed=new Map();
  if(adjudication){
    assert.equal(adjudication.digest,digest,'Adjudication uses a different source or build');
    assert(typeof adjudication.reviewer==='string'&&adjudication.reviewer.trim());
    for(const d of adjudication.decisions){
      assert(Number.isSafeInteger(d.observed)&&rows[d.observed-1]&&!reviewed.has(d.observed));
      assert(typeof d.eventSupported==='boolean'&&typeof d.eventDateCorrect==='boolean');
      reviewed.set(d.observed,d);
    }
  }
  const decisions=[];
  const ledger=expected.map(r=>{
    const job=bySource.get(key(r));
    const exact=spans.get(anchor(r))||[];
    const candidates=exact.filter(o=>o.date===r.date&&o.subject===r.subject&&o.assertion===r.assertion);
    const accepted=[];
    for(const o of candidates){
      const decision=reviewed.get(o.observed);
      if(decision){
        assert.equal(decision.ref,r.ref);
        if(decision.eventSupported&&decision.eventDateCorrect)accepted.push(o.observed);
        reviewed.delete(o.observed);
      }
      decisions.push({ref:r.ref,observed:o.observed,eventSupported:decision?.eventSupported??null,
        eventDateCorrect:decision?.eventDateCorrect??null});
    }
    assert(accepted.length<=1,'Review can accept at most one mention per reference');
    const unmatchedFields=exact.length?['date','subject','assertion'].filter(k=>exact.every(o=>o[k]!==r[k])):[];
    return {reference:r,role:groups.get(r.pid),job:job?.state||'missing',unmatchedFields,
      zeroFacts:job?.state==='complete'&&job.count===0,exact:exact.map(x=>x.observed),
      candidates:candidates.map(x=>x.observed),accepted};
  });
  assert(!reviewed.size,'Unexpected adjudication for an ineligible match');
  const complete=!!adjudication&&decisions.every(d=>d.eventSupported!==null&&d.eventDateCorrect!==null);
  function summarize(role){
    const refs=ledger.filter(r=>!role||r.role===role);
    const outputs=rows.filter(r=>!role||groups.get(r.pid)===role);
    const aligned=refs.filter(r=>r.candidates.length).length;
    const bound=metrics(aligned,outputs.length,refs.length);
    const verified=complete?metrics(refs.filter(r=>r.accepted.length).length,outputs.length,refs.length):null;
    const possible=bound.recall===null?null:bound.recall>=0.9&&bound.precision!==null&&bound.precision>=0.95;
    const status=possible===false?'below target even before event review':
      possible===null||!complete?'untested':verified.precision>=0.95&&verified.recall>=0.9?'passes metric':'below target';
    // A reference may have the wrong subject and assertion, so field counts
    // can overlap. An extra phrase cannot earn a second true positive.
    const diagnostics={withoutExactSpan:0,extraPhrasesOnExactSpans:0,splitAcrossPhrases:0,
      mismatched:{subject:0,assertion:0,date:0}};
    for(const x of refs){
      if(!x.exact.length){diagnostics.withoutExactSpan++;continue;}
      diagnostics.extraPhrasesOnExactSpans+=x.exact.length-1;
      if(x.candidates.length)continue;
      for(const k of x.unmatchedFields)diagnostics.mismatched[k]++;
      if(!x.unmatchedFields.length)diagnostics.splitAcrossPhrases++;
    }
    return {reference:refs.length,extracted:outputs.length,exactSourceSpans:refs.filter(r=>r.exact.length).length,
      qualifiedSpans:aligned,diagnostics,upperBound:bound,adjudicated:verified,status};
  }
  const counts={pending:0,running:0,failed:0,withFacts:0,zeroFacts:0};
  for(const j of jobs)counts[j.state==='complete'?(j.count?'withFacts':'zeroFacts'):j.state]++;
  const missingSources=[...new Set(ledger.filter(x=>x.job==='missing').map(x=>x.reference.source))];
  const summary={jobs:counts,missingSources,missingPatients:[...groups.keys()].filter(id=>!patients.includes(id)),
    all:summarize(),byRole:Object.fromEntries([...new Set(groups.values())].map(role=>[role,summarize(role)]))};
  return {summary,method:'Upper bounds require one-to-one exact patient, source, FHIR version, quotation, offsets, documentation date, subject and assertion. Current array ordinals may vary with arrival order. Correct event meaning and event date or unknown require separate review. No semantic pass is inferred from matching labels.',
    adjudication:{digest,reviewer:adjudication?.reviewer||'',decisions},ledger,observed:rows,jobs};
}
module.exports={score,snapshot};
if(require.main===module){
  const {positionals,values}=parseArgs({allowPositionals:true,options:{review:{type:'string'}}});
  const [out,...files]=positionals;
  const gold=path.join(__dirname,'fixtures','gold.json');
  if(!out||!files.length||!out.endsWith('.json'))throw Error('Usage: node evaluation/extraction-metrics.cjs output.json clinical.sqlite cohort.sqlite [--review decisions.json]');
  const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
  assert([gold,values.review,...files].filter(Boolean).every(f=>path.resolve(f)!==path.resolve(out)));
  const result=score(read(gold),snapshot(files),values.review?read(values.review):null);
  fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result.summary,null,2));
}
