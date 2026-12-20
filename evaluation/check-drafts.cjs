'use strict';
// Re-evaluate only archived accepted claims. No generation or model-grade substitution.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {checkCitations}=require('../backend/local-model.cjs');
const [request,responses,file]=process.argv.slice(2);
const cases=JSON.parse(fs.readFileSync(request));
const {answers}=JSON.parse(fs.readFileSync(responses));
assert.equal(cases.length,answers.length);
const decisions=[];
for(const [i,x] of answers.entries()){
 const trial=cases[i];
 assert.equal(x.caseId,trial.caseId);assert.equal(x.index,trial.index);
 if(x.status!=='draft')continue;
 try{checkCitations(x.claims,trial.evidence);decisions.push({ordinal:i+1,kept:true})}
 catch(e){assert.equal(e.code,'validation');decisions.push({ordinal:i+1,kept:false})}
}
const summary={tested:decisions.length,rejected:decisions.filter(x=>!x.kept).length,decisions};
fs.writeFileSync(file,JSON.stringify(summary,null,2));
console.log('Post-pilot citation screen',summary.tested,summary.rejected);
