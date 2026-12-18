'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readFileSync } = require('node:fs');
const { webcrypto, createHash } = require('node:crypto');
for (const file of ['wiki-text','ledger','measurements','source-body','graph','identity','read-note','wiki-search','icons','views','answers','ask-view']) {
  require('../dist/' + file + '.js');
}
const driver = readFileSync(require.resolve('../dist/static-portal.js'), 'utf8');
const pid = 'Patient/a';
const patient = (id, text) => ({ resourceType:'Patient', id, name:[{text}] });
const note = (id, text, owner = pid) => ({ resourceType:'Note', id, text, subject:{ reference:owner } });
const sample = () => ({
  'index.json': {patients:[
    {pid:'Patient/b', name:'Bea', file:'0002.json', visits:0, documents:1},
    {pid, name:'Ána', file:'0001.json', visits:0, documents:1}
  ]},
  '0001.json': [patient('a','Ána'), note('text','Patient ID: a\r\n🩺 No prior fracture.'),
    {resourceType:'AllergyIntolerance',id:'allergy',patient:{reference:pid},code:{text:'Penicillin'}}],
  '0002.json': [patient('b','Bea'),note('other','Ankle sprain.','Patient/b')],
  'answers.json': [[pid, 'fracture allergy penicillin'], ['Patient/b','ankle sprain']]
});
function browser(files = sample(), WikiVectors) {
  const reads = [];
  const location = {href:'https://example.invalid/repository/?state=never-forward-this'};
  const context = vm.createContext({
    ChartGraph, WikiSearch, WikiVectors, Identity, Ledger, ReadNote, crypto:webcrypto, TextEncoder, URL, location,
    async fetch(url, options) {
      assert.equal(options.credentials,'omit');
      assert.equal(options.mode,'same-origin');
      assert.equal(options.redirect,'error');
      assert.equal(options.referrerPolicy,'no-referrer');
      assert.equal(options.body,undefined);
      assert.match(url.href,/^https:\/\/example\.invalid\/repository\/cohort\/[a-z0-9]+\.json$/);
      const file = url.pathname.split('/').at(-1);
      reads.push(file);
      return {ok:Object.hasOwn(files,file),json:async()=>structuredClone(files[file])};
    }
  });
  vm.runInContext(driver,context);
  return {api:context.StaticPortal.api,reads,checkedExtraction:context.StaticPortal.checkedExtraction};
}

function withMentions() {
  const files=sample(), quote='No prior fracture.';
  const source={resourceType:'DiagnosticReport',id:'r',status:'final',subject:{reference:pid},
    effectiveDateTime:'2026-12-12',conclusion:quote};
  files['0001.json'].push(source);
  const model='nvidia/nemotron-3.5-lightning:free';
  const digest=createHash('sha256').update(JSON.stringify([source,quote])).digest('hex');
  const job={key:'DiagnosticReport/r',pid,digest,models:[model],
    entries:[{start:0,end:quote.length,quote,focus:'fracture',assertion:'negated',
      subject:'patient',category:'results',date:'2026-12-12',model}]};
  files['index.json'].mentions=[job];
  files['answers.json'][0][1]+=' negated';
  return {files,source,job};
}

test('verified mentions become citable chart facts and searchable cross-chart evidence',async()=>{
  const {files,job}=withMentions();
  const {api}=browser(files);
  const directory=await api('directory');
  assert.doesNotMatch(JSON.stringify(directory),/negated|fracture/);
  const graph=(await api('wiki',{pid})).localGraph;
  const item=graph.facts.find(x=>x.ai);
  assert.equal(item.source.key,job.key);
  assert.equal(item.text,job.entries[0].quote);
  assert.equal(item.source.body.slice(item.start,item.end),item.text);
  assert.equal(item.model,job.models[0]);
  assert.equal(item.assertion,'negated');
  assert.equal((await api('wiki',{pid:'Patient/b'})).localGraph.facts.some(x=>x.ai),false);
  for(const scope of [pid,null]) {
    const hits=(await api('search',{pid:scope,question:'fracture'})).hits;
    const hit=hits.find(h=>h.kind==='fact'&&h.evidence.some(e=>e.ai));
    assert.equal(hit.pid,pid);
    assert.equal(hit.evidence[0].source,job.key);
    const data=AskView.build({hits},scope,'fracture');
    assert.ok(data.evidence.some(x=>x.ai&&x.focus==='fracture'));
  }
});

test('duplicate imports retain annotations, metadata edits discard them even with unchanged prose',async()=>{
  const {files,source}=withMentions();
  const {api}=browser(files);
  const facts=async()=> (await api('wiki',{pid})).localGraph.facts.filter(x=>x.ai);
  await api('ingest',{list:[source]});
  assert.equal((await facts()).length,1);
  await api('ingest',{list:[{...source,status:'amended'}]});
  assert.equal((await facts()).length,0);
  for(const scope of [pid,null]) {
    const {hits}=await api('search',{pid:scope,question:'fracture'});
    assert.equal(hits.some(h=>h.evidence.some(x=>x.ai)),false);
  }
});

test('unmatched, duplicated or tampered annotations are skipped without losing the chart',async()=>{
  for (const change of [
    j=>{j.pid='Patient/b';},j=>{j.digest='a'.repeat(64);},j=>{j.key='Note/text';},
    j=>{j.entries[0].quote='Fracture.';},j=>{j.entries[0].focus='ractur';},
    j=>{j.entries[0].subject='unknown';},j=>{j.entries[0].assertion='fabricated';},
    j=>{j.entries[0].model='unlisted';},j=>{j.entries[0].end--;},
    (j,f)=>{f['index.json'].mentions.push(structuredClone(j));}
  ]){
    const {files,job}=withMentions();
    change(job,files);
    const {api}=browser(files);
    const graph=(await api('wiki',{pid})).localGraph;
    assert.ok(graph.nodes.has('DiagnosticReport/r'));
    assert.equal(graph.facts.some(x=>x.ai),false);
  }
});

test('the shared export validator drops extra fields, restricts attribution and reconstructs dates',()=>{
  const {source,job}=withMentions();
  const {checkedExtraction}=browser();
  const input=job.entries[0];
  input.privateField='never-publish';
  input.date='1900-01-01';
  job.models[0]=input.model='other/never-publish:free';
  const checked=checkedExtraction(source,job);
  assert.equal(checked.entries[0].date,source.effectiveDateTime);
  assert.equal(checked.entries[0].model,'openrouter/free');
  assert.doesNotMatch(JSON.stringify(checked),/never-publish|privateField|1900/);
  job.models[0]=input.model='do not publish';
  assert.equal(checkedExtraction(source,job),null);
});

test('lazy directory, chart switching and name filtering stay under the Pages base path', async () => {
  const {api,reads} = browser();
  const [status,first] = await Promise.all([api('status'),api('directory',{limit:1})]);
  assert.equal(status.patients,2);
  assert.equal(first.items[0].pid,pid);
  assert.equal((await api('directory',{after:first.next,limit:1})).items[0].pid,'Patient/b');
  assert.equal((await api('directory',{q:'ana'})).items.length,1);
  assert.deepEqual(reads,['index.json']);
  const firstPage = await api('wiki',{pid});
  assert.ok(firstPage.ready);
  assert.equal(firstPage.localGraph.patient.title,'Ána');
  assert.equal((await api('wiki',{pid:'Patient/b'})).localGraph.patient.title,'Bea');
  assert.equal((await api('wiki',{pid})).localGraph,firstPage.localGraph);
  assert.equal((await api('wiki',{pid:'Patient/nope'})).ready,false);
  assert.deepEqual(reads,['index.json','0001.json','0002.json']);
});

test('cohort keyword candidates resolve to real chart evidence with exact offsets', async () => {
  const {api,reads} = browser();
  const question = 'Which patients mention fracture?';
  const result = await api('search',{question,pid:null});
  assert.equal(result.shortlisted,1);
  assert.equal(result.matchedCharts,1);
  assert.ok(!reads.includes('0002.json'));
  const state = AskView.build(result,null,question);
  const x = state.evidence[0];
  assert.equal(x.patient,pid);
  assert.equal(x.text,'🩺 No prior fracture.');
  const n = (await api('wiki',{pid})).localGraph.nodes.get(x.source);
  assert.equal(n.body.slice(x.start,x.end),x.text);
  assert.match(Views.evidence(n,undefined,x.version,x),/<mark>🩺 No prior fracture\.<\/mark>/);
  const allergy = await api('search',{question:'Which patients have a documented allergy?',pid:null});
  assert.ok(allergy.hits.some(h=>h.evidence[0].source==='AllergyIntolerance/allergy'));
});

test('patient vectors are bounded, fail back to full keyword search, and exclude other charts', async () => {
  const files = sample();
  for (let i=0;i<105;i++) files['0001.json'].push(note('n'+i,'Supplement '+i+'.'));
  let fail = false, calls = 0;
  const vectors = { clear(){}, async score(q,records){
    calls++;
    assert.ok(records.length<=96);
    if (fail) throw Error('Model unavailable');
    return records.map(r=>r.text.includes(q)?1:0);
  }};
  const {api} = browser(files,vectors);
  const semantic = await api('search',{pid,question:'fracture'});
  assert.equal(semantic.semantic,true);
  assert.equal(semantic.approximate,true);
  assert.ok(semantic.hits.every(h=>h.pid===pid));
  fail = true;
  const literal = await api('search',{pid,question:'105'});
  assert.equal(literal.semantic,false);
  assert.equal(literal.approximate,false);
  assert.equal((await api('search',{pid,question:'ankle'})).hits.length,0);
  assert.ok((await api('search',{pid,question:'104'})).hits.length);
  assert.equal(calls,4);
});

test('imports, generated charts and manual links are confined to this session', async () => {
  const files = sample(), {api} = browser(files);
  const list = [{resourceType:'Note',text:'Patient ID: new\nPatient name: Nia\nBronze marker.'},
    {resourceType:'Note',text:'Library amethyst marker.'}];
  assert.equal((await api('ingest',{list})).added,2);
  assert.equal((await api('ingest',{list})).ignored,2);
  assert.equal((await api('status')).patients,3);
  assert.equal((await api('status')).library,1);
  assert.equal((await api('wiki',{pid:'Patient/new'})).localGraph.patient.title,'Nia');
  const search = (question,pid=null)=>api('search',{question,pid});
  assert.equal((await search('bronze')).hits[0].pid,'Patient/new');
  assert.equal((await search('amethyst')).hits.length,0);
  const key = (await search('amethyst','')).hits[0].bundle;
  await assert.rejects(api('link',{key,patient:'Patient/missing'}),/owner/);
  await api('link',{key,patient:pid});
  assert.equal((await search('amethyst')).hits[0].pid,pid);
  assert.equal((await search('amethyst','')).hits.length,0);
  await api('link',{key,patient:''});
  assert.equal((await search('amethyst')).hits.length,0);
  assert.equal((await browser(files).api('status')).patients,2);
  assert.equal((await browser(files).api('status')).library,0);
});

test('invalid snapshots, mixed ownership and extraction requests fail closed', async () => {
  const files = sample();
  files['index.json'].patients[0].file = '../0002.json';
  const {api,reads} = browser(files);
  await assert.rejects(api('directory'));
  assert.deepEqual(reads,['index.json']);
  files['index.json'].patients[0].file = '0002.json';
  files['0002.json'].push(note('foreign','Wrong patient.'));
  await assert.rejects(api('wiki',{pid:'Patient/b'}),/owner/);
  await assert.rejects(api('search',{question:'unknown'}),/owner/);
  const item = {resourceType:'Observation',id:'same',subject:{reference:pid}};
  await assert.rejects(api('ingest',{list:[item,{...item,subject:{reference:'Patient/b'}}]}),/conflict/);
  assert.ok(!(await api('wiki',{pid})).localGraph.nodes.has('Observation/same'));
  await assert.rejects(api('run-extraction',{ids:[1],key:'mock'}),/unavailable/);
  assert.equal(reads.filter(x=>x==='0002.json').length,1);
});
