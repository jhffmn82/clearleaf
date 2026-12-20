'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {project}=require('../backend/atlas-projection.cjs');
const {extract}=require('../backend/atlas.cjs');

const sha=text=>createHash('sha256').update(text).digest('hex');
const cp=text=>[...text].length;
const id=sha('synthetic-test'),tag=id.slice(0,8);
const doc=tag+':doc',person=tag+':n0',med=tag+':n1';
const unit=n=>id+':u'+n, fact=n=>tag+':u'+n+':f1';
const first='Rowan picked up medicine A.';
const second='Rowan denied taking medicine A.';
function fixture({one=first,two=second,drug='medicine A'}={}){
  const sources=['🌳 Call. '+one,'Fax from 🏥.\r\n'+two].map((body,i)=>({
    body,pid:'Patient/test',source:'DocumentReference/test-'+i,version:1,digest:sha(body),date:'2026-01-0'+(i+1)
  }));
  const text=sources.map(x=>x.body).join('\n\n');
  const offsets=[0,cp(sources[0].body)+2];
  const rows=[
    {record:'document',doc_id:id,text_length:cp(text),sha256:sha(text)},
    ...sources.map((s,i)=>({record:'unit',doc_id:id,unit_id:unit(i+1),position:i+1,
      start:offsets[i],end:offsets[i]+cp(s.body),source:s.source,version:s.version,digest:s.digest,occurred_at:s.date})),
    ...[[doc,'Clinical record','document'],[person,'Rowan','person'],[med,drug,'drug']]
      .map(([node_id,name,kind])=>({record:'node',node_id,kind,name,created_from_unit:unit(1)})),
    {record:'alias',node_id:person,alias:'Rowan',first_seen_unit:unit(1)},
    ...[person,med].map(subject=>({record:'edge',predicate:'appears_in',subject,object:doc,units:[unit(1),unit(2)]})),
    ...[1,2].map(position=>({record:'edge',subject:doc,object:unit(position),predicate:'has_unit',position})),
    ...[1,2].flatMap(i=>[person,doc,med].map(node_id=>({record:'cell',node_id,unit_id:unit(i),text:i===1?'The medication was collected.':'A denial of use.'}))),
    {record:'adjudicated_fact',node_id:person,predicate:'reported_use_of',object:'medicine A at different times',
      qualifiers:'inconsistent accounts',from_facts:[fact(1),fact(2)]},
    {record:'attribute',node_id:person,attribute:'pickup_reported',value:null,from_facts:[fact(1)]},
    {record:'contradiction',node_id:person,note:'Collection and use are distinct.',from_facts:[fact(1),fact(2)],holds:null},
    ...[person,doc,med].map(node_id=>({record:'abstract',node_id,text:'Collection reported. Use denied.'})),
    {record:'fact',fact_id:tag+':doc:f1',subject:doc,object:'Clinical record',unit_id:null,quote:null,provenance:{from:'document record'}},
    ...[one,two].map((quote,i)=>{
      const start=offsets[i]+cp(sources[i].body.slice(0,sources[i].body.indexOf(quote)));
      return {record:'fact',fact_id:fact(i+1),unit_id:unit(i+1),subject:person,object:med,object_is_node:true,
        direction:'forward',quote,quote_start:start,quote_end:start+cp(quote),
        predicate:i===0?'picked_up':'denied_taking',qualifiers:i===0?'at pharmacy':null,rank:'active'};
    }),
    {record:'rejection',stage:'facts',unit_id:unit(2),subject:'Invented subject',object:'discarded'},
    {record:'completion',doc_id:id,counts:{facts_stored:2,cells:6,adjudicated_facts:1,contradictions:1,attributes:1}}
  ];
  return {sources,rows};
}

test('the real Python ingestor and projection use original UTF-16 offsets even with masked fields and emoji',async()=>{
  const header='Patient Name: Hidden 💊\r\n',body=header+'🌳 '+first;
  const source={pid:'',source:'DocumentReference/isolated',body,version:3,digest:sha(body),date:'2026-01-10',
    ranges:[{start:header.length,end:body.length}]};
  const replies={
    entities:{entities:[{name:'Rowan',named:true,kind:'person',salience:'major',surface_forms:['Rowan']}]},
    facts:{facts:[
      {subject:'Rowan',predicate:'picked_up',object:'medicine A',quote:first},
      {subject:'Rowan',predicate:'began_taking',object:'medicine A',quote:'A sentence absent from the record.'}
    ]},
    cells:{summary:'Rowan collected a medicine.',cells:[{entity:'Rowan',text:'Rowan collected medicine A.'}]},
    support:{unsupported:[]}
  };
  // Only the model is scripted. Real Python code gates facts and builds the
  // package, then JS verifies every document, unit, node and source span.
  const calls=[];
  const result=await extract([source],{send:async({stage,prompt})=>{
    assert.doesNotMatch(prompt,/Hidden|Patient Name/);
    calls.push(stage);
    assert.ok(Object.hasOwn(replies,stage),stage);
    return {model:'scripted',text:JSON.stringify(replies[stage])};
  }});
  assert.deepEqual(calls,['entities','facts','cells','support']);
  assert.equal(result.package.at(-1).counts.facts_rejected,1);
  assert.deepEqual(result.records.map(r=>r.type).sort(),['cell','document_abstract','entity_abstract','fact','unit_summary']);
  const f=result.records.find(r=>r.type==='fact');
  assert.equal(f.text,'Rowan picked up medicine A');
  assert.equal(f.evidence[0].start,body.indexOf(first));
  for(const r of result.records){
    assert.ok(r.id.startsWith('ta:'+result.packageId+':'));
    for(const e of r.evidence){
      assert.equal(body.slice(e.start,e.end),e.text);
      assert.equal(e.source,source.source);
      assert.equal(e.version,3);
      assert.equal(e.date,source.date);
      assert.ok(e.start>=header.length);
    }
  }
  assert.doesNotMatch(JSON.stringify(result.records),/Hidden|absent from the record|began.taking/i);
});

test('directed links, multi-note source offsets, facts and derived records keep different forms of provenance',()=>{
  const {rows,sources}=fixture(),out=project(sources,rows,id);
  const get=type=>out.find(r=>r.type===type);
  assert.equal(out.length,14);
  assert.equal(new Set(out.map(r=>r.id)).size,out.length);
  assert.ok(out.every(r=>r.links.every(k=>out.some(other=>other.id===k))));
  const facts=out.filter(r=>r.type==='fact');
  assert.deepEqual(facts.map(f=>f.text),['Rowan picked up medicine A [at pharmacy]','Rowan denied taking medicine A']);
  assert.deepEqual(facts.map(f=>f.evidence[0].start),sources.map((s,i)=>s.body.indexOf([first,second][i])));
  assert.deepEqual(facts.map(f=>f.date),sources.map(s=>s.date));
  assert.ok(facts.every(f=>f.provenance==='exact_quote'));
  assert.deepEqual(get('adjudicated_fact').links,facts.map(f=>f.id));
  assert.equal(get('adjudicated_fact').provenance,'from_facts');
  assert.equal(get('contradiction').date,'');
  assert.equal(get('contradiction').holds,null);
  assert.deepEqual(get('contradiction').evidence.map(x=>x.text),[first,second]);
  assert.deepEqual(get('attribute').evidence,[facts[0].evidence[0]]);
  for(const type of ['document_abstract','entity_abstract']){
    const r=get(type);
    assert.deepEqual(r.evidence.map(x=>x.text),sources.map(s=>s.body));
    assert.equal(r.provenance,'source_units');
    assert.ok(r.evidence.every(e=>r.text!==e.text));
  }
  assert.doesNotMatch(JSON.stringify(out),/Invented subject|discarded/);
});

test('inverse facts restore the original direction and a resolution retains both accounts',()=>{
  const {rows,sources}=fixture();
  Object.assign(rows.find(x=>x.fact_id===fact(1)),{
    direction:'inverse',object_is_node:false,object:'The pharmacist',predicate:'spoke_with',qualifiers:null
  });
  Object.assign(rows.find(x=>x.record==='contradiction'),{holds:fact(2),because:'Subsequent clarification'});
  const out=project(sources,rows,id);
  assert.equal(out.find(r=>r.factId===fact(1)).text,'The pharmacist spoke with Rowan');
  const c=out.find(r=>r.type==='contradiction');
  assert.equal(c.evidence.length,2);
  assert.equal(c.holds,fact(2));
  assert.match(c.text,/Rowan denied taking medicine A/);
});

test('a corrected inverse landing without its revised target cannot revive the original relation',()=>{
  const {rows,sources}=fixture();
  Object.assign(rows.find(x=>x.fact_id===fact(1)),{
    direction:'inverse',object_is_node:false,object:'The pharmacist',predicate:'spoke_with',qualifiers:null,
    provenance:{corrected_from:{object:'Rowan',predicate:'called'}}
  });
  assert.throws(()=>project(sources,rows,id),/adjudication references/);
  const clean=rows.filter(x=>!x.from_facts);
  Object.assign(clean.at(-1).counts,{adjudicated_facts:0,contradictions:0,attributes:0});
  const out=project(sources,clean,id);
  assert.deepEqual(out.filter(r=>r.type==='fact').map(r=>r.factId),[fact(2)]);
  assert.doesNotMatch(JSON.stringify(out),/pharmacist/);
});

test('a multi-note narrative matching a rejected relation remains source context only',()=>{
  const {rows,sources}=fixture();
  const narrative='Rowan planned to start this treatment.';
  rows.find(r=>r.record==='cell'&&r.node_id===person).text=narrative;
  rows.find(r=>r.record==='abstract'&&r.node_id===person).text=narrative;
  rows.splice(-1,0,{record:'rejection',stage:'verify',subject:'Rowan',unit_id:unit(1),
    predicate:'planned_to_start',object:'treatment'});
  const out=project(sources,rows,id);
  const mentioning=out.filter(r=>r.text.includes('planned'));
  assert.equal(mentioning.length,1);
  assert.equal(mentioning[0].kind,'cell');
  assert.equal(mentioning[0].provenance,'source_units');
  assert.equal(mentioning[0].evidence[0].text,sources[0].body);
  assert.ok(out.every(r=>r.evidence.every(e=>!e.text.includes('planned'))));
  assert.ok(out.filter(r=>r.kind==='fact').every(r=>r.provenance!=='source_units'));
  assert.ok(out.every(r=>r.links.every(k=>out.some(other=>other.id===k))));
});

test('a named target in an adjacent sentence cannot ground a plan when adjudication misses it',()=>{
  const plan='Mara Lake planned to start after her trip.';
  const one='Mara Lake received a prescription for propranolol. '+plan;
  const two='Mara Lake stopped propranolol because she felt lightheaded.';
  const {rows,sources}=fixture({one,two,drug:'propranolol'});
  rows.find(r=>r.node_id===person&&r.record==='node').name='Mara Lake';
  const f=rows.find(r=>r.fact_id===fact(1));
  Object.assign(f,{predicate:'planned_to_start',qualifiers:'after her trip',quote:plan,
    quote_start:f.quote_end-cp(plan)});
  rows.find(r=>r.fact_id===fact(2)).predicate='stopped';
  rows.find(r=>r.node_id===person&&r.record==='abstract').text='Mara Lake planned to start propranolol.';
  // First replay the empty adjudication, then add a consolidation, an
  // attribute and a contradiction that each draw on the unsupported fact.
  const empty=structuredClone(rows.filter(r=>!r.from_facts));
  Object.assign(empty.at(-1).counts,{adjudicated_facts:0,contradictions:0,attributes:0});
  const saved=structuredClone(rows);
  const out=project(sources,rows,id);
  assert.deepEqual(out,project(sources,empty,id));
  assert.deepEqual(rows,saved);
  assert.deepEqual(out.filter(r=>r.kind==='fact').map(r=>r.text),['Mara Lake stopped propranolol']);
  assert.ok(out.every(r=>r.nodeId!==person||r.kind!=='abstract'));
  assert.ok(out.every(r=>r.links.every(k=>out.some(other=>other.id===k))));
  assert.equal(out.find(r=>r.type==='fact').evidence[0].text,two);
  // A literal spelling of the same named target cannot bypass the guard.
  Object.assign(f,{object:'Propranolol',object_is_node:false});
  assert.deepEqual(project(sources,rows,id),out);
  rows.find(r=>r.record==='contradiction').from_facts[1]='foreign';
  assert.throws(()=>project(sources,rows,id),/adjudication references/);
});

test('a named object needs whole words or a distinct alias in its exact quote',()=>{
  const {rows,sources}=fixture({one:'Rowan picked up MEDIcine\u00a0Ａ.',two:'Rowan denied taking medicine ABC.'});
  const facts=()=>project(sources,rows,id).filter(r=>r.type==='fact').map(r=>r.factId);
  assert.deepEqual(facts(),[fact(1)]);
  const out=project(sources,rows,id);
  assert.ok(out.some(r=>r.type==='attribute')); // independently supported by fact 1
  assert.equal(out.find(r=>r.type==='fact').evidence[0].text,'Rowan picked up MEDIcine\u00a0Ａ.');
  rows.splice(-1,0,{record:'alias',alias:'medicine ABC',node_id:med,first_seen_unit:unit(2)});
  assert.deepEqual(facts(),[fact(1),fact(2)]);
  rows.splice(-1,0,{record:'alias',alias:'medicine ABC',node_id:person,first_seen_unit:unit(2)});
  assert.deepEqual(facts(),[fact(1)]);
});

test('inverse targets and known entities introduced only at adjudication require a source mention',()=>{
  const {rows,sources}=fixture({one:'The pharmacist spoke with a caller.'});
  Object.assign(rows.find(r=>r.fact_id===fact(1)),{
    direction:'inverse',object_is_node:false,object:'The pharmacist',predicate:'spoke_with',qualifiers:null
  });
  const out=project(sources,rows,id);
  assert.deepEqual(out.filter(r=>r.kind==='fact').map(r=>r.factId),[fact(2)]);
  // An unlinked ordinary literal is allowed but does not support a new
  // entity relation fabricated in a later pass.
  rows.find(r=>r.node_id===person&&r.record==='node').name='The pharmacist';
  Object.assign(rows.find(r=>r.fact_id===fact(1)),{
    direction:'forward',object:'a caller',predicate:'spoke_with'
  });
  Object.assign(rows.find(r=>r.record==='adjudicated_fact'),{from_facts:[fact(1)],object:'medicine A'});
  rows.find(r=>r.record==='attribute').value='medicine A';
  const checked=project(sources,rows,id);
  assert.equal(checked.filter(r=>r.type==='fact').length,2);
  assert.ok(!checked.some(r=>['adjudicated_fact','attribute'].includes(r.type)));
});

test('corrected facts survive without rejected values leaking through their folded entity summaries',()=>{
  const {rows,sources}=fixture();
  const f=rows.find(x=>x.fact_id===fact(1));
  f.provenance={corrected_from:{object:'stale-object',predicate:'discarded'}};
  rows.find(x=>x.record==='abstract'&&x.node_id===person).text='A stale-object was discarded.';
  assert.throws(()=>project(sources,rows,id),/pre-correction/);
  const clean=rows.filter(x=>!x.from_facts);
  Object.assign(clean.at(-1).counts,{adjudicated_facts:0,contradictions:0,attributes:0});
  const out=project(sources,clean,id);
  assert.ok(out.find(r=>r.factId===fact(1)).corrected);
  assert.equal(out.filter(r=>r.type==='entity_abstract').length,1);
  assert.doesNotMatch(JSON.stringify(out),/stale-object|discarded/);
  delete f.provenance;
  clean.splice(-1,0,{record:'rejection',stage:'verify',subject:'Rowan',unit_id:unit(1),quote:first});
  assert.doesNotMatch(JSON.stringify(project(sources,clean,id)),/stale-object|discarded/);
});

test('foreign, stale, truncated and ungrounded packages fail closed',()=>{
  const cases=[
    ({sources:s})=>s[0].pid='Patient/other',
    ({sources:s})=>s[0].version++,
    ({sources:s})=>s[0].body+='.',
    ({sources:s})=>s[1].source=s[0].source,
    ({rows:r})=>r.pop(),
    ({rows:r})=>r.at(-1).counts.adjudications_rejected=1,
    ({rows:r})=>r[0].doc_id='other',
    ({rows:r})=>r[1].start++,
    ({rows:r})=>r[2].digest='other',
    ({rows:r})=>r.find(x=>x.record==='edge').object='other',
    ({rows:r})=>r.find(x=>x.record==='cell').unit_id='elsewhere',
    ({rows:r})=>r.find(x=>x.record==='alias').first_seen_unit='elsewhere',
    ({rows:r})=>r.find(x=>x.fact_id===fact(1)).quote_end+=3,
    ({rows:r})=>r.find(x=>x.fact_id===fact(1)).quote='Invented.',
    ({rows:r})=>r.find(x=>x.fact_id===fact(1)).object='other',
    ({rows:r})=>r.find(x=>x.fact_id===fact(1)).object=doc,
    ({rows:r})=>r.find(x=>x.fact_id===fact(1)).fact_id='foreign',
    ({rows:r})=>r.find(x=>x.record==='attribute').from_facts=['absent'],
    ({rows:r})=>r.find(x=>x.record==='adjudicated_fact').node_id=med,
    ({rows:r})=>r.find(x=>x.record==='contradiction').holds='other',
    ({rows:r})=>r.find(x=>x.record==='contradiction').from_facts=[fact(1),fact(1)]
  ];
  for(const mutate of cases){
    const data=fixture();
    mutate(data);
    assert.throws(()=>project(data.sources,data.rows,id),/ThreadAtlas/,String(mutate));
  }
});

test('quotations cannot cross the gap left by a masked identity line',()=>{
  const {rows,sources}=fixture();
  const i=sources[0].body.indexOf(' picked ');
  sources[0].ranges=[{start:0,end:i},{start:i+1,end:sources[0].body.length}];
  assert.throws(()=>project(sources,rows,id),/excluded text/);
});
