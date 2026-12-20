'use strict';
// Model-only evaluation over the EXACT selected excerpts. Neither prompts nor replies use reference answers.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const model=require('../backend/local-model.cjs');
async function run(input,output){
 const raw=fs.readFileSync(input,'utf8'),trials=JSON.parse(raw);
 const fingerprint=createHash('sha256').update(raw).update(model.prompts.patient).digest('hex');
 const result=fs.existsSync(output)?JSON.parse(fs.readFileSync(output,'utf8')):{model:model.model,prompt:model.prompts.patient,fingerprint,answers:[]};
 assert.equal(result.fingerprint,fingerprint);
 for(const [i,t] of trials.entries()){
  if(i<result.answers.length)continue;
  assert.ok(t.evidence.length<=20&&t.evidence.every(e=>e.pid===t.pid&&e.alias==='P1'));
  const row={caseId:t.caseId,index:t.index,role:t.role,question:t.question,modelCalled:!!t.evidence.length};
  const start=performance.now();
  try{
   const response=await model.patient(t.question,t.evidence.map(WikiAnswers.excerpt));
   row.claims=response.claims;
   row.status=!row.modelCalled?'no evidence':row.claims.length?'draft':'abstained';
  }catch(err){
   row.status=['network','provider'].includes(err.code)?err.code:'rejected';
   row.claims=[];
  }
  row.ms=Math.round(performance.now()-start);
  result.answers.push(row);
  fs.writeFileSync(output,JSON.stringify(result,null,2));
  console.log(i+1,trials.length,row.status,row.claims.length,row.ms);
 }
}
if(require.main===module)run(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
module.exports={run};
