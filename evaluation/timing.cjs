'use strict';
// Standalone task allocation, integrity checks and future reviewer scoring.
// There are no observations in the distribution. No chart data or timings are sent anywhere.
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {parseArgs}=require('node:util');
const seed=7429231,version='clearleaf-timing-1';
const methods=['portal','fulltext','excerpts','synthesis'];
const seconds={patient:300,infection:300,population:600};
const fixture=s=>JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures',s+'.json'),'utf8'));
const hash=s=>createHash('sha256').update(s).digest('hex');
const equalSet=(a,b)=>assert.deepEqual([...a].sort(),[...b].sort());
const by=(a,k)=>Map.groupBy(a,x=>x[k]);
const csv=(head,rows)=>[head,...rows].map(row=>row.join(',')).join('\n')+'\n';
const obsHeader=['trial','elapsedSeconds','status','reviewerResponseId','packetHash'];
const scoreHeader=['trial','task','fullyCorrect','covered','required','materialError','adjudicationId'];
function schedule(){
  const manifest=fixture('manifest'),inputs=fixture('inputs'),population=fixture('population');
  for(const [name,data] of Object.entries({inputs,population})){
    assert.equal(hash(JSON.stringify(data)),manifest.sha256[name+'.json']);
  }
  let s=seed;
  function integer(n){
    s=(Math.imul(s,1664525)+1013904223)>>>0;
    return Math.floor(n*s/4294967296);
  }
  function permute(a){
    a=[...a];
    for(let i=a.length-1;i>0;i--){const j=integer(i+1);[a[i],a[j]]=[a[j],a[i]]}
    return a;
  }
  const assignments=[],tasks=[];
  for(const role of Object.keys(seconds)){
    let list=[];
    if(role!=='population'){
      const set=permute(inputs.cases.filter(t=>t.role===role));
      const wording=permute(set.map((t,i)=>i%2));
      list=set.map(({caseId,pid,anchor,questions},i)=>({
        task:caseId,role,pids:[pid],anchor,wording:wording[i]+1,question:questions[wording[i]]
      }));
    }else{
      // These batches are drawn without opening answers or eligibility labels.
      const pool=permute(population.map(t=>'Patient/'+t.patient.id));
      for(let i=0;i<pool.length;i+=5)list.push({
        task:'batch-'+(i/5+1),role,pids:pool.slice(i,i+5),month:'2026-01',question:inputs.populationQuestion
      });
    }
    assert.equal(list.length,role==='population'?8:12);
    tasks.push(...list);
    const order=Array.from({length:4},()=>[]);
    // Two orthogonal Latin squares per block, with randomized labels and randomized tasks.
    // Each task occurs once per reviewer, once under each method, and in four positions.
    for(let j=0;j<list.length;j+=4){
      const block=permute(list.slice(j,j+4));
      const methodOrder=permute(methods);
      const offsets=permute([0,1,2,3]);
      // Independent assignment and exposure positions avoid coupling a task to a method.
      const target=permute([0,1,2,3]);
      for(const [row,offset] of offsets.entries()){
        for(let pos=0;pos<4;pos++){
          const task=block[target[pos^[0,2,3,1][offset]]];
          const method=methodOrder[pos^offset];
          order[row].push({task:task.task,method});
        }
      }
    }
    for(const [r,queue] of order.entries())for(const [j,t] of queue.entries()){
      const reviewer=role.slice(0,2).toUpperCase()+'-'+(r+1);
      assignments.push({trial:'t-'+hash([version,seed,role,reviewer,j,t.task,t.method].join('|')).slice(0,14),
        role,reviewer,position:j+1,task:t.task,method:t.method,timeoutSeconds:seconds[role]});
    }
  }
  assert.equal(assignments.length,128);
  assert.equal(new Set(assignments.map(t=>t.trial)).size,assignments.length);
  for(const rows of by(assignments,'task').values()){
    equalSet(rows.map(r=>r.method),methods);
    assert.equal(new Set(rows.map(r=>r.reviewer)).size,4);
    assert.equal(new Set(rows.map(r=>r.position)).size,4);
  }
  for(const rows of by(assignments,'reviewer').values()){
    const role=rows[0].role;
    equalSet(rows.map(r=>r.task),tasks.filter(t=>t.role===role).map(x=>x.task));
    for(let i=0;i<rows.length;i+=4)equalSet(rows.slice(i,i+4).map(t=>t.method),methods);
  }
  for(const rows of by(assignments,'role').values())for(const batch of by(rows,'position').values()){
    equalSet(batch.map(t=>t.method),methods);
  }
  equalSet(tasks.filter(t=>t.role==='population').flatMap(t=>t.pids),population.map(t=>'Patient/'+t.patient.id));
  const blind=permute(assignments);
  return {
    'tasks.json':JSON.stringify({version,seed,corpusVersion:manifest.corpusVersion,tasks},null,2)+'\n',
    'allocation.csv':csv(Object.keys(assignments[0]),assignments.map(t=>Object.values(t))),
    'observations.csv':csv(obsHeader,assignments.map(t=>[t.trial,'','','',''])),
    'ratings.csv':csv(scoreHeader,blind.map(t=>[t.trial,t.task,'','','','',''])),
    assignments,tasks
  };
}
function readSheet(body,head,keys){
  const lines=body.replace(/^\uFEFF/,'').replaceAll('\r\n','\n').trimEnd().split('\n');
  assert.deepEqual(lines.shift().split(','),head);
  assert.equal(lines.length,keys.length);
  const records=new Map();
  for(const line of lines){
    const values=line.split(',');
    assert.equal(values.length,head.length,'Expected one unquoted machine-readable value in each column');
    assert.ok(!records.has(values[0]),'Duplicate trial ID');
    records.set(values[0],Object.fromEntries(head.map((k,i)=>[k,values[i]])));
  }
  equalSet(records.keys(),keys);
  return records;
}
function median(x){
  const a=x.slice().sort((v,w)=>v-w);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}
function analyze(plan,observations,ratings){
  const keys=plan.assignments.map(t=>t.trial);
  const obs=readSheet(observations,obsHeader,keys),scores=readSheet(ratings,scoreHeader,keys);
  const incomplete=plan.assignments.filter(t=>{
    const r=obs.get(t.trial),g=scores.get(t.trial);
    assert.equal(g.task,t.task,'Task changed');
    return [...Object.values(r),...Object.values(g)].some(x=>!x.trim());
  });
  if(incomplete.length)return {status:'untested',unfilledTrials:incomplete.length,planned:keys.length};
  const evidence=new Map(),packets=new Map(),responses=new Set();
  const rows=plan.assignments.map(t=>{
    const raw=obs.get(t.trial),grade=scores.get(t.trial);
    const yes=s=>{assert.match(s,/^[01]$/);return s==='1'};
    assert.match(raw.status,/^(submitted|timeout|unfinished|tool_failure)$/);
    assert.match(raw.reviewerResponseId,/^[A-Za-z0-9_-]+$/);
    assert.match(grade.adjudicationId,/^[A-Za-z0-9_-]+$/);
    assert.ok(!responses.has(raw.reviewerResponseId),'Repeated response receipt');
    responses.add(raw.reviewerResponseId);
    assert.match(raw.elapsedSeconds,/^\d+(?:\.\d+)?$/);
    const elapsed=Number(raw.elapsedSeconds);
    assert.ok(Number.isFinite(elapsed)&&elapsed>0);
    if(['excerpts','synthesis'].includes(t.method)){
      assert.match(raw.packetHash,/^[a-f0-9]{64}$/);
      if(packets.has(t.task))assert.equal(raw.packetHash,packets.get(t.task),'Mismatched evidence packets');
      packets.set(t.task,raw.packetHash);
    }else assert.equal(raw.packetHash,'na');
    const covered=Number(grade.covered),required=Number(grade.required);
    assert.ok(Number.isSafeInteger(covered)&&Number.isSafeInteger(required)&&required>0&&covered>=0&&covered<=required);
    if(evidence.has(t.task))assert.equal(required,evidence.get(t.task),'Different rubric for the same task');
    evidence.set(t.task,required);
    const materialError=yes(grade.materialError);
    const fullyCorrect=yes(grade.fullyCorrect);
    assert.ok(!fullyCorrect||(!materialError&&covered===required),'Inconsistent adjudication');
    const success=fullyCorrect&&raw.status==='submitted'&&elapsed<=t.timeoutSeconds;
    return {...t,raw,grade,materialError,covered,required,success,charged:success?elapsed:t.timeoutSeconds};
  });
  const results={};
  for(const [role,subset] of by(rows,'role')){
    const stats=Object.fromEntries(methods.map(m=>{
      const arm=subset.filter(r=>r.method===m);
      return [m,{n:arm.length,correct:arm.filter(r=>r.success).length,
        medianSeconds:median(arm.map(r=>r.charged)),
        taskMeanCoverage:arm.reduce((s,r)=>s+r.covered/r.required,0)/arm.length,
        materialErrors:arm.filter(r=>r.materialError).length}];
    }));
    const candidate=stats.synthesis;
    const baselines=methods.slice(0,3).map(k=>stats[k]);
    const best=Math.min(...baselines.map(r=>r.medianSeconds));
    const quality=baselines.every(r=>r.correct<=candidate.correct&&r.taskMeanCoverage<=candidate.taskMeanCoverage);
    const reduction=1-candidate.medianSeconds/best;
    const stop=Object.values(stats).some(x=>x.materialErrors>0);
    results[role]={stats,fastestSimplerSeconds:best,reduction,quality,stop,
      thresholdsMet:quality&&!stop&&candidate.medianSeconds<=0.8*best&&candidate.correct>0};
  }
  return {status:'recorded',results,rows};
}
module.exports={schedule,analyze};
if(require.main===module){
  const {values}=parseArgs({options:{initialize:{type:'boolean'},score:{type:'string'}}});
  const plan=schedule(),root=path.resolve(values.score||path.join(__dirname,'timing'));
  const names=['tasks.json','allocation.csv','observations.csv','ratings.csv'];
  if(values.initialize){
    assert.ok(!values.score);
    fs.mkdirSync(root,{recursive:true});
    for(const name of names)fs.writeFileSync(path.join(root,name),plan[name],{flag:'wx'});
  }
  const read=name=>fs.readFileSync(path.join(root,name),'utf8').replaceAll('\r\n','\n');
  for(const name of values.score?names.slice(0,2):names)assert.equal(read(name),plan[name],name+' disagrees with frozen schedule');
  console.log(JSON.stringify(analyze(plan,read('observations.csv'),read('ratings.csv')),null,2));
}
