'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {schedule,analyze}=require('./timing.cjs');
const fs=require('node:fs'),path=require('node:path');
const plan=schedule();
test('Task allocation is reproducible, counterbalanced and independent of grading',()=>{
  const repeat=schedule();
  assert.deepEqual(plan.assignments,repeat.assignments);
  assert.equal(plan.tasks.length,32);
  assert.equal(plan.assignments.length,128);
  for(const [role,tasks] of Map.groupBy(plan.tasks,t=>t.role)){
    assert.equal(tasks.length,role==='population'?8:12);
    const scope=tasks.flatMap(t=>t.pids);
    assert.equal(new Set(scope).size,scope.length);
    if(role!=='population')for(const choice of [1,2])assert.equal(tasks.filter(t=>t.wording===choice).length,6);
    else assert.ok(tasks.every(t=>t.pids.length===5));
  }
  for(const name of ['tasks.json','allocation.csv','observations.csv','ratings.csv']){
    const stable=fs.readFileSync(path.join(__dirname,'timing',name),'utf8').replaceAll('\r\n','\n');
    assert.equal(stable,plan[name]);
  }
});
test('Blank forms stay untested and blind scoring sheets omit reviewer, method and duration',()=>{
  const observations=plan['observations.csv'],ratings=plan['ratings.csv'];
  assert.deepEqual(analyze(plan,observations,ratings),{status:'untested',planned:128,unfilledTrials:128});
  assert.doesNotMatch(ratings,/reviewer|method|duration|portal|fulltext|synthesis|excerpts/i);
  const rows=observations.split('\n');
  rows[2]=rows[1];
  assert.throws(()=>analyze(plan,rows.join('\n'),ratings),/Duplicate trial/);
  const changed=ratings.replace(/^(t-\w+,)[^,\n]+/m,'$1changed');
  assert.throws(()=>analyze(plan,observations,changed),/Task changed/);
});
