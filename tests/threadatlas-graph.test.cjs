'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const {Store}=require('../backend/store.cjs');
for(const file of ['patient-scope','wiki-search','icons','views','answers','ask-view','patient-index','ranking','portal'])
  require('../dist/'+file+'.js');

// Test the projection boundary independently of remote inference. Only the
// generated rows and cross-encoder scores are fixtures. All SQLite writes,
// FTS5 matches, graph operations and citation checks are production code.
const pid='Patient/fixture',packageId='a'.repeat(64),prefix='ta:'+packageId+':';
const ids=['fact','cell','abstract'].map(k=>prefix+k);
const keys=['DocumentReference/early','DocumentReference/late'];
const first='Bright sunlight made the rash worse.',second='She stayed indoors and it cleared.';
const note=(i,date,text)=>({
  resourceType:'DocumentReference',id:keys[i].split('/')[1],subject:{reference:pid},date,status:'current',
  content:[{attachment:{contentType:'text/plain',data:Buffer.from(text).toString('base64')}}]
});
const input=[{resourceType:'Patient',id:'fixture'},note(0,'2025-10-03','Patient Name: Hidden Header\nIntake 🌞. '+first),
  note(1,'2026-02-05',second)];
function projected(rows){
  const quotes=keys.map((key,i)=>{
    const row=rows.find(r=>r.key===key),d=ChartGraph.describe(Ledger.raw(row));
    const text=[first,second][i],start=d.body.indexOf(text);
    return {source:key,version:row.current,text,start,end:start+text.length,date:d.date,kind:d.kind};
  });
  const records=[
    {id:ids[0],kind:'fact',type:'fact',text:'The rash worsened outdoors.',entity:'Photosensitivity',
      aliases:['Photodermatitis'],date:quotes[0].date,evidence:[quotes[0]],links:[ids[1]],provenance:'exact_quote'},
    {id:ids[1],kind:'cell',type:'cell',text:'Sun exposure preceded the flare.',entity:'Exposure',
      date:quotes[0].date,evidence:[quotes[0]],links:[],provenance:'source_units'},
    {id:ids[2],kind:'abstract',type:'entity_abstract',text:'Symptoms improved after photoprotection.',
      entity:'Skin history',date:'',evidence:quotes,links:ids.slice(0,2),provenance:'source_units'}
  ];
  return rows.map(row=>keys.includes(row.key)?{...row,extraction:{state:'complete',count:row.key===keys[0]?1:0,
    models:['fixture'],atlas:{packageId,records:row.key===keys[0]?records:[]}}}:row);
}
function fixture(t){
  const db=new Store(':memory:');
  t.after(()=>db.close());
  db.input(input);
  db.extraction.attach=projected;
  db.index(pid,db.rows(pid));
  const g=ChartGraph.build(db.chart(pid),pid);
  const search=q=>db.hits(db.stmt('SELECT r.pid,r.rid,r.kind FROM search JOIN record r ON r.id=search.rowid WHERE search MATCH ?').all(q));
  return {db,g,search};
}
test('one index record per ThreadAtlas entry, bidirectional edges, FTS5, embedding queue and published highlights',t=>{
  const {db,g,search}=fixture(t);
  const {atlas}=g;
  assert.equal(atlas.size,3);
  assert.equal(g.records.filter(r=>r.atlas).length,3);
  assert.equal(g.facts.length,0);
  assert.equal(g.nodes.get(keys[0]).atlas.length,3);
  assert.equal(g.nodes.get(keys[1]).atlas.length,0);
  assert.deepEqual(atlas.get(ids[2]).edges.evidence,keys);
  assert.deepEqual(atlas.get(ids[2]).edges.from,ids.slice(0,2));
  assert.ok(atlas.get(ids[0]).edges.usedBy.includes(ids[2]));
  assert.ok(g.nodes.get(keys[1]).record.edges.derived.includes(ids[2]));
  assert.deepEqual(search('photodermatitis').map(h=>h.rid),[ids[0]]);
  assert.deepEqual(search('flare').map(h=>h.rid),[ids[1]]);
  assert.deepEqual(search('photoprotection').map(h=>h.rid),[ids[2]]);
  assert.equal(db.stmt("SELECT count(*) AS n FROM embedding_queue q JOIN record r ON q.record_id=r.id WHERE r.rid LIKE 'ta:%'").get().n,3);
  assert.deepEqual(search('Hidden'),[]);
  const wiki=Portal.hydrate({graph:db.projection(pid),rows:db.chart(pid)});
  assert.equal(wiki.atlas.size,3);
  assert.equal(wiki.facts.length,0);
  assert.deepEqual(wiki.atlas.get(ids[2]).items.map(i=>i.source.key),keys);
  for(const graph of [g,wiki]){
    const quote=graph.atlas.get(ids[0]).items[0];
    const html=Views.main({smart:true,query:'',pid,chart:graph,page:'overview',patient:graph.patient.r},graph);
    assert.match(html,/The rash worsened outdoors/);
    assert.match(html,/Symptoms improved after photoprotection/);
    assert.ok(html.includes('data-id="'+quote.id+'"'));
    const detail=Views.evidence(quote.source,quote.id.split('#')[1],quote.version);
    assert.ok(detail.includes('<mark>'+first+'</mark>'));
    assert.doesNotMatch(detail,/could not be verified|resourceType/);
  }
});
test('derived entity alone reaches reranker and original dated source, with no generated prose in RAG',async t=>{
  const {g,search}=fixture(t);
  const q='Photosensitivity';
  const hits=PatientIndex.shortlist([...search('indoors'),...search(q)],g);
  assert.equal(hits.length,2);
  assert.ok(WikiSearch.keyword(q,g.records).every(r=>r.id===ids[0]));
  const saved=globalThis.PatientReranker;
  t.after(()=>{globalThis.PatientReranker=saved;});
  let seen;
  globalThis.PatientReranker={score:async (query,pairs)=>{seen={query,pairs};return [0,1];}};
  const ranked=await PatientIndex.rerank(q,hits);
  assert.equal(seen.query,q);
  assert.ok(seen.pairs[1].includes(q)&&seen.pairs[1].includes(first));
  assert.equal(ranked.hits[0].rid,ids[0]);
  assert.equal(ranked.hits[0].priorRank,2);
  for(const scope of [pid,null]){
    const state=AskView.build(ranked,scope,q,scope?g:null);
    assert.equal(state.evidence.length,1);
    const x=state.evidence[0];
    assert.equal(x.text,first);
    assert.equal(x.date,'2025-10-03');
    assert.equal(x.source,keys[0]);
    assert.doesNotMatch(JSON.stringify(state.evidence.map(WikiAnswers.excerpt)),/outdoors|Photosensitivity|Hidden Header/);
    assert.match(AskView.listHTML(state),/ThreadAtlas · Extracted fact/);
    assert.ok(Views.evidence(g.nodes.get(x.source),x.id.split('#')[1],x.version,x).includes('<mark>'+first+'</mark>'));
  }
});
test('cross-note summaries respect the date of each source and current version, even when anchor date differs',t=>{
  const {g,search}=fixture(t);
  const hits=search('photoprotection');
  const state=AskView.build({hits},pid,'photoprotection in 2026',g);
  assert.deepEqual(state.evidence.map(x=>x.text),[second]);
  const stale=structuredClone(hits);
  stale[0].evidence[1].version++;
  assert.equal(PatientIndex.shortlist(stale,g).length,0);
  assert.equal(AskView.build({hits:stale},pid,'photoprotection',g).evidence.length,0);
  hits[0].body='stale summary';
  assert.equal(PatientIndex.shortlist(hits,g).length,0);
});
test('a ranked source can reach a matching claim after deduplication by document',t=>{
  const {g,search}=fixture(t);
  const hits=search('sunlight').filter(h=>h.kind==='chunk');
  const state=AskView.build({hits},pid,'Photodermatitis',g);
  assert.deepEqual(state.evidence.map(x=>x.text),[first]);
  assert.equal(state.evidence[0].extra,true);
  assert.match(state.evidence[0].origin,/ThreadAtlas/);
  assert.match(AskView.summary(state),/Generated search match[\s\S]+Photodermatitis/);
  assert.doesNotMatch(JSON.stringify(state.evidence),/Photodermatitis/);
  assert.equal(AskView.build({hits},pid,'Photodermatitis',g,{expand:false}).evidence.length,0);
});
test('workspace reranks only within a selected chart and offers a one-time key without a ranked list',async t=>{
  const {db,search}=fixture(t);
  const load=file=>readFileSync(require.resolve('../dist/'+file),'utf8');
  const scripts=load('workspace.html');
  for(const file of ['vendor/ort.wasm.min','reranker','ranking','patient-index']){
    assert.ok(scripts.includes('src="'+file+'.js"'));
  }
  const saved=globalThis.PatientReranker,calls=[];
  t.after(()=>{globalThis.PatientReranker=saved;});
  globalThis.PatientReranker={score:async(q,pairs)=>{calls.push({q,pairs});return [0,1];}};
  const element=()=>({events:{},addEventListener(event,fn){this.events[event]=fn;},querySelector(){return null;}});
  const app=element(),output={},panel={...element(),close(){},showModal(){}},key={value:''},generated={},sent=[];
  const form={id:'generate',isConnected:true,querySelector:q=>({'#answer-key':key,button:{},'.error':{}}[q])};
  const document={...element(),querySelector:q=>({'#app':app,'#matches':output,'#panel':panel,'#toast':{},
    '#generated':generated,'#generate':form}[q]||null)};
  const ctx={document,window:{...element(),scrollTo(){}},location:{hash:'',search:''},URLSearchParams,AbortController,
    setTimeout(){},clearTimeout(){},ChartGraph,Views:{...Views,main:()=>''},AskView,PatientIndex,Measurements,icon,
    WikiAnswers:{...WikiAnswers,ask:async(q,rows,oneTimeKey)=>{
      sent.push({q,rows,oneTimeKey});
      return [{text:first,sources:[1]}];
    }},
    Portal:{...Portal,api:async(route,body)=>{
      if(route==='wiki')return {ready:true,graph:db.projection(pid),rows:db.chart(pid)};
      if(route==='status')return {keySaved:false};
      if(route==='directory')return {items:[]};
      assert.equal(route,'search');
      const hits=[...search('indoors'),...search('photodermatitis')];
      if(body.pid===null)hits[0].pid='Patient/unrelated';
      return {hits};
    }}};
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  runInNewContext(load('app.js'),ctx);
  await tick();
  document.events.submit({target:{id:'population',question:{value:'Photodermatitis'}},preventDefault(){}});
  await tick();
  assert.match(output.innerHTML,/Across the directory/);
  assert.equal(calls.length,0);
  document.events.click({target:{closest:()=>({dataset:{a:'patient',id:pid}})}});
  await tick();
  document.events.submit({target:{id:'search',query:{value:'Photodermatitis'}},preventDefault(){}});
  await tick();
  assert.equal(calls.length,1);
  assert.match(output.innerHTML,/id="answer-key"/);
  assert.doesNotMatch(output.innerHTML,/id="ranked"|Retrieved records|Matching evidence/);
  assert.equal(sent.length,0);
  key.value='placeholder';
  document.events.submit({target:form,preventDefault(){}});
  await tick();
  assert.equal(key.value,'');
  assert.equal(sent.length,1);
  assert.equal(sent[0].q,'Photodermatitis');
  assert.equal(sent[0].rows[0].text,first);
  assert.equal(sent[0].oneTimeKey,'placeholder');
  assert.match(generated.innerHTML,/data-a="evidence"/);
});
test('reject stale offsets, identity headers, inactive sources, other owners, stale publication and dangling links',t=>{
  const {db}=fixture(t);
  for(const mutate of [
    x=>x.start++, x=>x.version++, x=>x.text='Fabricated.', x=>x.date='2021-01-01',
    x=>Object.assign(x,{start:0,end:12,text:'Patient Name'}),
    (_,r,rows)=>{Ledger.raw(rows.find(y=>y.key===keys[1])).subject.reference='Patient/other';},
    (_,r,rows)=>{Ledger.raw(rows.find(y=>y.key===keys[1])).status='entered-in-error';},
    (_,r)=>r.links.push('ta:missing')
  ]){
    const rows=structuredClone(db.chart(pid)),record=rows.find(y=>y.key===keys[0]).extraction.atlas.records[0];
    mutate(record.evidence[0],record,rows);
    assert.throws(()=>ChartGraph.build(rows,pid),/ThreadAtlas/,String(mutate));
  }
  const graph=db.projection(pid);
  graph.records.find(r=>r.id===ids[0]).items[0].text='Altered';
  assert.throws(()=>Portal.hydrate({graph,rows:db.chart(pid)}),/ThreadAtlas/);
});
