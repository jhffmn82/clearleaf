'use strict';
// Run after retrieval. This process reads the gold file but never ranks,
// consults an answer model, or writes back to a chart or a replay.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {parseArgs}=require('node:util');

function covers(item,ref){
  if(item.pid!==ref.pid||item.source!==ref.source||item.date!==ref.date||
     item.version!==ref.version||item.versionId!==ref.versionId)return false;
  const text=item.text.replace(/^AI labels · [^\n]*\nSource quote · /,'');
  if(!Number.isInteger(item.start)||!Number.isInteger(item.end)||item.start>ref.start||item.end<ref.end)return false;
  return text.length===item.end-item.start&&text.slice(ref.start-item.start,ref.end-item.start)===ref.quote;
}

function measure(stage,required,pid){
  const {evidence,ranked}=stage;
  assert.ok(evidence.length<=20&&evidence.every(e=>e.pid===pid),'Out-of-scope evidence');
  const contains=e=>required.some(ref=>covers(e,ref));
  const hits=required.filter(ref=>evidence.some(e=>covers(e,ref))).length;
  const top=new Set(ranked.slice(0,5).map(x=>x.bundle));
  const sources=new Set(required.map(ref=>ref.source));
  return {queries:1,required:required.length,found:hits,complete:Number(hits===required.length),
    excerpts:evidence.length,relevantExcerpts:evidence.filter(contains).length,
    requiredSources:sources.size,top5Sources:[...sources].filter(k=>top.has(k)).length};
}

function summary(rows){
  const totals={};
  for(const row of rows)for(const [key,n] of Object.entries(row))totals[key]=(totals[key]||0)+n;
  const ratio=(a,b)=>b?Number((a/b).toFixed(6)):null;
  // Each case has equal weight within its role × wording stratum. Omit
  // undefined fractions instead of treating an empty reference as a hit.
  const defined=rows.filter(r=>r.required>0);
  const macroPassageRecall=ratio(defined.reduce((sum,r)=>sum+r.found/r.required,0),defined.length);
  return {...totals,macroPassageRecall,macroCases:defined.length,
    passageRecall:ratio(totals.found,totals.required),completeRate:ratio(totals.complete,totals.queries),
    excerptPrecision:ratio(totals.relevantExcerpts,totals.excerpts),sourceRecallAt5:ratio(totals.top5Sources,totals.requiredSources)};
}

function score(replay,gold,inputs){
  const references=new Map(gold.cases.map(c=>[c.caseId,c]));
  const questions=new Map(inputs.cases.map(c=>[c.caseId,c]));
  const seen=new Set(),rows=[];
  assert.ok(replay.length);
  const names=['full',...Object.keys(replay[0].ablations||{})];
  for(const trial of replay){
    const {pid,caseId,index,role,question}=trial;
    const ref=references.get(caseId),source=questions.get(caseId);
    assert.ok(ref&&source&&ref.pid===pid&&source.pid===pid&&ref.role===role&&source.role===role);
    assert.equal(source.questions[index],question,'Question changed after freeze');
    assert.ok(!seen.has(caseId+'#'+index),'Repeated question');
    seen.add(caseId+'#'+index);
    assert.ok(ref.required.every(r=>r.pid===pid&&r.end-r.start===r.quote.length&&!r.alternatives?.length));
    const methods={full:trial,...trial.ablations};
    assert.deepEqual(Object.keys(methods),names);
    const metrics=Object.fromEntries(names.map(k=>[k,measure(methods[k],ref.required,pid)]));
    rows.push({caseId,role,wording:index+1,metrics});
  }
  assert.equal(rows.length,inputs.cases.reduce((n,c)=>n+c.questions.length,0),'Incomplete replay');
  const groups={all:rows};
  for(const row of rows){
    for(const key of [row.role,'wording'+row.wording,row.role+'.wording'+row.wording])(groups[key]??=[]).push(row);
  }
  const byGroup={};
  for(const [key,group] of Object.entries(groups)){
    byGroup[key]=Object.fromEntries(names.map(k=>[k,summary(group.map(row=>row.metrics[k]))]));
  }
  const paired={};
  for(const name of names.slice(1)){
    const changes=rows.map(({metrics})=>metrics.full.found-metrics[name].found);
    paired[name]={improved:changes.filter(x=>x>0).length,tied:changes.filter(x=>x===0).length,declined:changes.filter(x=>x<0).length};
  }
  return {byGroup,paired,rows};
}
module.exports={covers,measure,score};
if(require.main===module){
  const {positionals,values}=parseArgs({allowPositionals:true,options:{inputs:{type:'string'},gold:{type:'string'}}});
  if(positionals.length<1||positionals.length>2)throw Error('Usage: node evaluation/retrieval-metrics.cjs replay.json [output.json] [--gold gold.json] [--inputs inputs.json]');
  const [file,out]=positionals;
  const gold=values.gold||path.join(__dirname,'fixtures','gold.json');
  const inputs=values.inputs||path.join(__dirname,'fixtures','inputs.json');
  const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
  const result=score(read(file),read(gold),read(inputs));
  if(out){
    assert.ok(/\.json$/i.test(out)&&[file,gold,inputs].every(f=>path.resolve(f)!==path.resolve(out)));
    fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');
  }
  console.log(JSON.stringify(result.byGroup,null,2));
}
