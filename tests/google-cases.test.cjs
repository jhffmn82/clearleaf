'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm');
const {bundle}=require('../google/fixtures.cjs');
const histories=require('../dist/histories.js');
for(const moduleName of ['wiki-search','icons','views','ask-view','source-only','note-rag','runtime-notes'])
  require('../dist/'+moduleName+'.js');
globalThis.WikiVectors={score:async()=>null,clear(){}};
const script={};
vm.runInNewContext(bundle(),script);
const sources=script.demoCases_();
test('deployed data includes exactly the three public histories and the same prompt',()=>{
  assert.equal(script.demoSystem_(),WikiAnswers.systemPrompt);
  assert.deepEqual(Object.keys(sources),['atlas','treatment','infection']);
  assert.doesNotMatch(bundle(),/installOnce_|DEMO_CALL_TIMES|sk-or-v1-/);
});
for(const [id,history,question,opts] of [
  ['atlas',histories.atlas,'Why did I stop propranolol and whose nausea was reported?'],
  ['treatment',histories.patient,'Which medicines did I try and why did I stop?'],
  ['infection',histories.infection,'What changed at the incision after surgery?',{anchor:'Procedure/cldemo-op'}],
  ['infection',histories.infection,'What did the exams say about my left shin and right knee?']
]){
  test('same ranked evidence in the portal and Google for '+id+' '+(opts?'linked visits':'whole chart'),async()=>{
    const index=new NoteIndex();
    try{
      const {chart}=await index.sync([history.patient,...history.resources]);
      const {evidence}=await index.search(question,chart,undefined,undefined,opts);
      assert.ok(evidence.length>=2);
      const ids=evidence.map(row=>row.id);
      const prompt=script.demoPrompt_({type:'text/plain;charset=UTF-8',
        contents:JSON.stringify({caseId:id,question,sources:ids})});
      assert.ok(prompt);
      assert.deepEqual(JSON.parse(JSON.stringify(prompt.evidence)),
        evidence.map((row,i)=>({number:i+1,...WikiAnswers.excerpt(row)})));
      for(const other of Object.keys(sources).filter(key=>key!==id)){
        assert.equal(script.demoPrompt_({type:'text/plain',
          contents:JSON.stringify({caseId:other,question,sources:ids})}),null);
      }
    }finally{index.close();}
  });
}
