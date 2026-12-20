'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {runPackage}=require('../backend/atlas.cjs');

// Replace only the model response. Use the real Python ingestor, notebook
// schemas, BGE encoder, correction loop and package writer, with no API key.
const name='Riley';
const entities={entities:[{name,named:true,kind:'person',salience:'major',surface_forms:[name]}]};
const statement=(predicate,object,quote)=>({subject:name,predicate,object,quote});
const first=[
  statement('reports','no ride','Riley reports no ride.'),
  statement('requests','bus pass','Riley requests a bus pass.')
];
const later=[
  statement('reports','a ride','Riley now reports a ride.'),
  statement('receives','bus pass','Riley receives a bus pass.')
];
const stages=out=>out.trace.filter(t=>t.stage!=='reconciliation-vectors').map(t=>t.stage);
const facts=out=>out.package.filter(row=>row.record==='fact'&&row.unit_id);
const completion=out=>out.package.at(-1);

function scripted(notes,overrides={},cache){
  const sources=notes.map((statements,i)=>{
    const body=statements.map(x=>x.quote).join(' ');
    return {source:'Note/'+(i+1),pid:'Patient/example',version:1,date:'2026-01-0'+(i+1),
      body,digest:createHash('sha256').update(body).digest('hex')};
  });
  const calls=[];
  const replies={
    entities,
    facts:({unit})=>({facts:notes[unit-1]}),
    cells:({unit})=>({summary:sources[unit-1].body,cells:[{entity:name,text:sources[unit-1].body}]}),
    fold:{summary:'Riley requested and received a bus pass.'},
    entity_abstract:{kind:'person',summary:'Riley reported a ride after requesting a bus pass.'},
    support:{unsupported:[]},...overrides
  };
  const result=runPackage(sources,{localModel:true,cache,send:async(message,options)=>{
    calls.push({...message,localModel:options.localModel});
    const reply=replies[message.stage];
    const content=typeof reply==='function'?reply(message):reply;
    return {model:'scripted',text:typeof content==='string'?content:JSON.stringify(content)};
  }});
  return {calls,result};
}

test('the Python schema gate appends the failing field on its one retry and caches only accepted replies',async()=>{
  const cache=new Map();
  const {calls,result}=scripted([first],{
    facts:({attempt})=>({facts:attempt===1?[{...first[0],object:123}]:first})
  },cache);
  const out=await result;
  assert.deepEqual(stages(out),['entities','facts','facts','cells','support']);
  assert.ok(calls.every(x=>x.localModel===true));
  const [bad,retry]=calls.filter(x=>x.stage==='facts');
  assert.deepEqual([bad.attempt,retry.attempt],[1,2]);
  assert.ok(retry.prompt.startsWith(bad.prompt));
  assert.match(retry.prompt,/\$\.facts\[0\]\.object: expected string/);
  assert.deepEqual(out.trace.filter(x=>x.stage==='facts').map(x=>x.accepted),[false,true]);
  assert.equal(out.requests,5);
  assert.equal(cache.size,4);
  for(const event of out.trace.filter(t=>t.promptHash))assert.equal(cache.has(event.promptHash),event.accepted);
  assert.deepEqual(facts(out).map(x=>x.object),['no ride','bus pass']);
  assert.equal(completion(out).ingestor,'threadatlas-ingestor 1.14');
});

for(const stage of ['support','verify']){
  test('two broken '+stage+' replies fail the whole package instead of approving the existing claim',async()=>{
    const cache=new Map();
    const {calls,result}=scripted([[first[0]]],{
      support:{unsupported:[1]},correct:{corrections:[{number:1,verdict:'stands'}]},
      [stage]:({attempt})=>attempt===1?'{"unsupported":':{unsupported:'unreadable'}
    },cache);
    await assert.rejects(result,error=>{
      assert.equal(error.code,'validation');
      assert.equal(error.reason,'SchemaError');
      assert.equal(error.package,undefined);
      assert.equal(error.requests,calls.length);
      const attempts=error.trace.filter(t=>t.stage===stage);
      assert.deepEqual(attempts.map(t=>[t.attempt,t.accepted]),[[1,false],[2,false]]);
      assert.ok(attempts.every(t=>!cache.has(t.promptHash)));
      return true;
    });
    assert.match(calls.at(-1).prompt,/JSONDecodeError/);
    assert.equal(calls.at(-1).stage,stage);
  });
}

// A Python set enumerates flagged fact IDs. Match the printed statement
// numbers at each stage instead of assuming a process-specific ordering.
function numberOf(prompt,claim){
  const line=prompt.split('\n').find(line=>line.includes(claim));
  return Number(line?.match(/^(\d+)\./)?.[1]);
}
for(const rejected of [false,true]){
  test('a corrected object is rechecked, '+(rejected?'rejected':'preserved with provenance')+', and an upheld claim remains unchanged',async()=>{
    const wrong={...first[0],object:'a taxi'};
    const {calls,result}=scripted([[wrong,first[1]]],{
      support:{unsupported:[1,2]},
      correct:({prompt})=>({corrections:[
        {number:numberOf(prompt,'Riley reports a taxi'),verdict:'corrected',predicate:'reports',object:'no ride'},
        {number:numberOf(prompt,'Riley requests bus pass'),verdict:'stands'}
      ]}),
      verify:({prompt})=>({unsupported:rejected?[numberOf(prompt,'Riley reports no ride')]:[]})
    });
    const out=await result;
    assert.deepEqual(stages(out),['entities','facts','cells','support','correct','verify']);
    const second=calls.at(-1).prompt;
    assert.match(second,/Riley reports no ride +\("Riley reports no ride\."\)/);
    assert.match(second,/Riley requests bus pass/);
    assert.doesNotMatch(second,/taxi/);
    const {counts}=completion(out);
    assert.deepEqual([counts.facts_flagged,counts.facts_upheld,counts.facts_corrected,counts.facts_dumped],
      [2,1,rejected?0:1,rejected?1:0]);
    assert.equal(facts(out).find(f=>f.predicate==='requests').provenance.corrected_from,null);
    const kept=facts(out).find(f=>f.predicate==='reports');
    if(rejected){
      assert.equal(kept,undefined);
      assert.ok(out.package.some(x=>x.record==='rejection'&&x.stage==='verify'&&x.object==='a taxi'));
    }else{
      assert.equal(kept.object,'no ride');
      assert.equal(kept.quote,first[0].quote);
      assert.equal(kept.provenance.corrected_from.object,'a taxi');
    }
  });
}

test('three facts use support, while four across two units trigger reconciliation, folding and adjudication',async()=>{
  const small=await scripted([first,[later[0]]]).result;
  assert.deepEqual(stages(small).slice(-3),['fold','entity_abstract','support']);
  assert.equal(completion(small).counts.support_calls,1);
  const {calls,result}=scripted([first,later],{adjudicate:{
    facts:[{predicate:'receives',object:'bus pass',from:[2,4]},
      {predicate:'receives',object:'a car',from:[99]}],
    attributes:[{attribute:'requested_transport',value:'bus pass',from:[2]}],
    contradictions:[{note:'A ride was later reported.',from:[1,3],holds:3,because:'The second note reports a ride.'}],
    unsupported:[]
  }});
  const out=await result;
  assert.deepEqual(stages(out),['entities','facts','cells','entities','facts','cells','fold','entity_abstract','adjudicate']);
  assert.deepEqual(calls.slice(0,6).map(x=>x.unit),[1,1,1,2,2,2]);
  assert.equal(calls.at(-1).tier,'judge');
  assert.match(calls.at(-1).prompt,/1\. Riley reports no ride[\s\S]*4\. Riley receives bus pass/);
  assert.ok(out.trace.some(t=>t.stage==='reconciliation-vectors'&&t.model==='BAAI/bge-small-en-v1.5'&&t.count===2));
  assert.ok(out.package.some(x=>x.record==='ledger'&&x.how==='same_name'&&x.verdict==='same'));
  const {stats,counts}=completion(out);
  assert.equal(stats.one_reading,false);
  assert.deepEqual([counts.units,counts.entities,counts.facts_stored,counts.support_calls],[2,1,4,0]);
  assert.deepEqual([counts.adjudicated_facts,counts.attributes,counts.contradictions_resolved],[1,1,1]);
  const ids=facts(out).map(f=>f.fact_id);
  const merged=out.package.find(x=>x.record==='adjudicated_fact');
  assert.equal(merged.object,'bus pass');
  assert.deepEqual(merged.from_facts,[ids[1],ids[3]]);
  const conflict=out.package.find(x=>x.record==='contradiction');
  assert.deepEqual(conflict.from_facts,[ids[0],ids[2]]);
  assert.equal(conflict.holds,ids[2]);
});
