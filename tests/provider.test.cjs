'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {DatabaseSync} = require('node:sqlite');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {createProviderServer} = require('../provider.cjs');
const {fragments,createDemo,patientRouter} = require('../dist/provider.js');
const {openReadOnly} = require('../backend/note-store.cjs');
const histories = require('../dist/histories.js');
const local = globalThis.fetch;
const pid = 'Patient/first', other = 'Patient/second';
const question = 'Who reported dizziness?';
const credentials = {saved:() => true,read:async () => 'fixture-key'};

function fixture() {
  const charts = [pid,other].map((id,i) => ({
    pid:id,name:i ? 'Second' : 'First',
    documents:[{pid:id,id:'DocumentReference/'+i,version:0,date:'2025-01-0'+(i+1),
      title:'Visit',kind:'Document',body:'Follow-up. '+(i ? 'Denied dizziness.' : 'Reported dizziness.')}]
  }));
  const graph = key => charts.find(g => g.pid === key);
  const store = {
    graph,close() { store.closed = true; },
    directory:() => ({total:charts.length,items:charts.map(g => ({pid:g.pid,name:g.name,documents:1}))}),
    async search(q,scope) {
      const evidence = charts.filter(g => !scope || g.pid === scope).map(({documents:[d]},i) => {
        const start = 11, end = d.body.length;
        return {id:d.id,source:d.id,version:d.version,patient:d.pid,alias:'P'+(i+1),date:d.date,
          kind:d.kind,text:d.body,start,end,matches:[{start,end}],via:'Keyword + semantic'};
      });
      return {evidence,reranked:true,omitted:0};
    }
  };
  return store;
}
async function withServer(options,run) {
  const server = createProviderServer({credentials,...options});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base = 'http://127.0.0.1:'+server.address().port;
  const post = (action,body={},headers={}) => local(base+'/api/provider/'+action,{
    method:'POST',headers:{'Content-Type':'application/json',Origin:base,...headers},body:JSON.stringify(body)
  });
  try { await run(post,url => local(base+url)); }
  finally {
    const closed = once(server,'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
}
const response = claims => new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({claims})}}]}));

test('provider is loopback only, rejects SMART credentials and exposes only its own static files and APIs',async () => {
  const store = fixture();
  await withServer({store},async (post,get) => {
    const page = await get('/');
    assert.equal(page.headers.get('cache-control'),'no-store');
    assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    const html = await page.text();
    assert.match(html,/<body data-local>/);
    for (const pattern of [/Provider view/,/Find evidence/,/Ask an AI Agent/,/in-house LLM/,/no-training agreement/,/structured records/]) assert.match(html,pattern);
    for (const url of ['/provider.js','/provider.js?v=f61bdfe','/provider.css','/style.css','/leaf.svg','/landscape.svg','/vendor/manrope.woff2']) {
      const file = await get(url);
      assert.equal(file.status,200);
      await file.arrayBuffer();
    }
    for (const url of ['/api/patient/open','/api/ingest','/workspace.html','/index.html','/data/openrouter.dpapi','/provider.cjs']) {
      assert.equal((await get(url)).status,404);
    }
    assert.equal((await get('/api/provider/chart')).status,405);
    for (const headers of [{Origin:'http://127.0.0.1:4176'},{Authorization:'Bearer other'},{'X-Clearleaf-Session':'token'}]) {
      assert.equal((await post('directory',{},headers)).status,403);
    }
    assert.equal((await post('directory',{offset:-1})).status,400);
    assert.equal((await post('chart',{pid:'Patient/missing'})).status,404);
    for (const body of [{pid,question,evidence:[]},{pid,question,key:'unsafe'},{question},{pid:'../',question},{pid,question:' '}]) {
      assert.equal((await post('ask',body)).status,400);
    }
  });
  assert.equal(store.closed,true);
});

test('read-only temporary SQLite source supports scoped records, local semantic search and no disk writes',async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'clearleaf-provider-'));
  const file = path.join(dir,'source.sqlite');
  t.after(() => fs.rmSync(dir,{recursive:true,force:true,maxRetries:5}));
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE patient(pid TEXT,name TEXT); CREATE TABLE resource(pid TEXT,key TEXT,snapshot TEXT)');
    for (const {patient,resources} of [histories.patient,histories.infection]) {
      const id = 'Patient/'+patient.id;
      db.prepare('INSERT INTO patient VALUES (?,?)').run(id,patient.name[0].text);
      for (const raw of [patient,...resources]) db.prepare('INSERT INTO resource VALUES (?,?,?)')
        .run(id,raw.resourceType+'/'+raw.id,JSON.stringify({current:0,versions:[{raw}]}));
    }
  } finally { db.close(); }
  const before = fs.readFileSync(file);
  const reads = t.mock.fn(), fetch = t.mock.method(globalThis,'fetch',async () => { throw Error('Unexpected request'); });
  await withServer({store:openReadOnly(file),credentials:{saved:() => true,read:reads}},async post => {
    const page = await (await post('directory',{q:'June',offset:0})).json();
    assert.equal(page.total,1);
    const key = page.items[0].pid;
    const data = await (await post('chart',{pid:key})).json();
    assert.ok(data.documents.some(d => d.body.includes('lightheaded')));
    assert.ok(data.documents.every(d => d.pid === key));
    assert.doesNotMatch(JSON.stringify(data),/Devon Park|incision/);
    const result = await post('search',{pid:key,question:'Why did I stop taking propranolol?'});
    assert.equal(result.status,200);
    const {evidence,reranked} = await result.json();
    assert.ok(evidence.some(r => r.text.includes('propranolol')));
    assert.ok(evidence.every(r => r.patient === key && r.alias === 'P1' && r.matches.length));
    assert.equal(reranked,true);
    const named = await (await post('search',{pid:'',question:'tell me about june ellis'})).json();
    assert.equal(named.scope,key);
    assert.ok(named.evidence.length);
    assert.ok(named.evidence.every(r => r.patient === key && r.name === 'June Ellis'));
    assert.doesNotMatch(JSON.stringify(named),/Devon Park|incision/);
  });
  assert.equal(reads.mock.callCount(),0);
  assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual(fs.readdirSync(dir),['source.sqlite']);
  assert.ok(before.equals(fs.readFileSync(file)));
});

test('name resolution precedes local retrieval and inference, even for a patient on a later page',async t => {
  const store = fixture();
  store.graph(pid).name = 'Devon Park';
  store.graph(other).name = 'Abdul Koepp';
  const page = store.directory();
  store.directory = (_q,offset) => ({...page,items:page.items.slice(offset,offset+1)});
  const search = t.mock.method(store,'search');
  const read = t.mock.fn(credentials.read);
  const fetch = t.mock.method(globalThis,'fetch',async () => response([{text:'Denied dizziness.',sources:[1]}]));
  await withServer({store,credentials:{saved:() => true,read}},async post => {
    for (const text of ['tell me about abdul koepp','What did Abdul Koepp report about dizziness?']) {
      const result = await (await post('ask',{pid:'',question:text})).json();
      assert.equal(result.scope,other);
      assert.equal(result.scopeName,'Abdul Koepp');
      assert.deepEqual(result.evidence.map(row => row.patient),[other]);
      assert.deepEqual(result.claims[0].sources,[1]);
      const [query,scope] = search.mock.calls.at(-1).arguments;
      assert.equal(scope,other);
      assert.doesNotMatch(query,/abdul|koepp/i);
      const sent = JSON.parse(JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).messages[1].content);
      assert.equal(sent.question,query);
      assert.deepEqual(sent.evidence.map(row => row.text),['Follow-up. Denied dizziness.']);
    }
    assert.match(search.mock.calls[0].arguments[0],/clinical history/);
    assert.match(search.mock.calls[1].arguments[0],/dizziness/);
    for (const [selected,text] of [[pid,'Tell me about Abdul Koepp'],['','Tell me about Abdul Kop'],
      ['','Compare Abdul Koepp and Devon Park'],['','How does Abdul Koepp compare with other patients?']]) {
      const result = await (await post('ask',{pid:selected,question:text})).json();
      assert.ok(result.error);
      assert.deepEqual(result.evidence,[]);
      assert.equal(result.claims,undefined);
    }
    assert.equal(search.mock.callCount(),2);
    assert.equal(fetch.mock.callCount(),2);
    assert.equal(read.mock.callCount(),2);
    const cohort = await (await post('search',{pid:'',question:'Which patients reported dizziness?'})).json();
    assert.equal(cohort.scope,'');
    assert.equal(cohort.evidence.length,2);
  });
});

test('ambiguous full names, partial matches and mixed scope cannot fall through to an arbitrary patient',() => {
  const resolve = patientRouter([{pid,name:'Abdul Koepp'},{pid:other,name:'Abdúl Koepp'}]);
  for (const text of ['Tell me about Abdul Koepp','Abdúl Koepp’s visits','How is ABDUL   KOEPP doing?'])
    assert.equal(resolve(text).error,'ambiguous_patient');
  for (const text of ['tell me about abdul','tell me about Abdul Koeppsen','Who is Avery Stone?',
    'Tell  me   about Abdul Koep and other patients'])
    assert.equal(resolve(text).error,'unknown_patient');
  for (const text of ['Which patients reported problems getting to follow-up?','Tell me about patients with diabetes.',
    'Who reported dizziness?','Who has a history of hypertension?','Who is taking propranolol?',
    'Describe the reasons for missed appointments across the cohort.'])
    assert.deepEqual(resolve(text),{pid:'',question:text});
});

test('hosted mode scopes by full name before scoring and rejects unknown people without a model request',async t => {
  const score = t.mock.fn(async (_q,rows) => rows.map(() => .95));
  const fetch = t.mock.method(globalThis,'fetch',async () => response([]));
  const demo = createDemo(histories,score,async (_q,rows) => rows.map(() => 1));
  const signal = new AbortController().signal;
  for (const question of ['Tell me about Abdul Koepp','Tell me about June Ellis and Mara Lake',
    'What did June Ellis have in common with the other patients?']) {
    const data = await demo('ask',{pid:'',question},signal,'fixture-key');
    assert.ok(data.error);
    assert.deepEqual(data.evidence,[]);
  }
  assert.equal(score.mock.callCount()+fetch.mock.callCount(),0);
  const result = await demo('ask',{pid:'',question:'Tell me about JUNE ELLIS'},signal,'fixture-key');
  assert.equal(result.scopeName,'June Ellis');
  assert.ok(result.evidence.length);
  assert.ok(result.evidence.every(row => row.name === 'June Ellis' && row.alias === 'P1'));
  assert.ok(score.mock.calls[0].arguments[1].every(row => row.pid === result.scope));
  assert.equal(fetch.mock.callCount(),1);
});

test('asking uses the exact full bodies, trusted aliases and the saved free route only on explicit request',async t => {
  const claims = [{text:'Reported dizziness.',sources:[1]},{text:'Denied dizziness.',sources:[2]}];
  const fetch = t.mock.method(globalThis,'fetch',async () => response(claims));
  const read = t.mock.fn(credentials.read);
  await withServer({store:fixture(),credentials:{saved:() => true,read}},async post => {
    const search = await (await post('search',{pid:'',question})).json();
    assert.equal(search.evidence.length,2);
    assert.equal(read.mock.callCount(),0);
    assert.equal(fetch.mock.callCount(),0);
    const answer = await (await post('ask',{pid:'',question})).json();
    assert.deepEqual(answer.evidence,search.evidence);
    assert.deepEqual(answer.claims,claims);
    assert.doesNotMatch(JSON.stringify(answer),/fixture-key/);
    assert.equal(read.mock.callCount(),1);
    assert.equal(fetch.mock.callCount(),1);
    const [url,options] = fetch.mock.calls[0].arguments;
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer fixture-key');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model,'openrouter/free');
    assert.deepEqual(JSON.parse(payload.messages[1].content),{question,
      evidence:search.evidence.map(({alias,date,kind,text},i) => ({number:i+1,alias,date,kind,text}))});
  });
});

test('server rejects changed records, cross-patient search results and alias collisions before sending anything',async t => {
  const fetch = t.mock.method(globalThis,'fetch',async () => response([]));
  for (const issue of ['foreign','alias','body','bounds','unlock']) {
    const store = fixture(), search = store.search;
    store.search = async q => {
      const result = await search(q,'');
      if (issue === 'alias') result.evidence[1].alias = 'P1';
      if (issue === 'body') result.evidence[0].text += ' altered';
      if (issue === 'bounds') result.evidence[0].matches[0].end += 1;
      return result;
    };
    const keys = {saved:() => true,read:async () => {
      if (issue === 'unlock') store.graph(pid).documents[0].body += ' revised';
      return 'fixture-key';
    }};
    await withServer({store,credentials:keys},async post => {
      assert.equal((await post('ask',{pid:issue === 'foreign' ? pid : '',question})).status,409,issue);
    });
  }
  assert.equal(fetch.mock.callCount(),0);
});

test('model failures preserve evidence without exposing upstream errors or merging claims across people',async t => {
  const fetch = t.mock.method(globalThis,'fetch',async () => response([{text:'Reported.',sources:[1,2]}]));
  await withServer({store:fixture()},async post => {
    const result = await (await post('ask',{pid:'',question})).json();
    assert.equal(result.error,'answer');
    assert.equal(result.claims,undefined);
    assert.equal(result.evidence.length,2);
    fetch.mock.mockImplementation(async () => new Response('upstream secret',{status:429}));
    const limited = await (await post('ask',{pid,question})).json();
    assert.equal(limited.error,'rate_limit');
    assert.equal(limited.evidence.length,1);
    assert.doesNotMatch(JSON.stringify(limited),/upstream secret/);
  });
  await withServer({store:fixture(),credentials:{saved:() => false}},async post => {
    const missing = await (await post('ask',{pid,question})).json();
    assert.equal(missing.error,'credentials');
    assert.equal(missing.evidence.length,1);
  });
  assert.equal(fetch.mock.callCount(),2);
});

test('source highlights preserve exact Unicode text with unsorted matches and long previews',() => {
  const text = '🫧 '.repeat(250)+'<b>Denied dizziness.</b> Later improved.';
  const spans = ['Later improved.','Denied dizziness.'].map(phrase => ({start:text.indexOf(phrase),end:text.indexOf(phrase)+phrase.length}));
  const parts = fragments(text,spans);
  assert.equal(parts.map(p => p.text).join(''),text);
  assert.deepEqual(parts.filter(p => p.mark).map(p => p.text),['Denied dizziness.','Later improved.']);
  assert.deepEqual(fragments(text,spans,true).filter(p => p.mark),parts.filter(p => p.mark));
  assert.deepEqual(fragments(text,[]),[{text}]);
});

test('static Pages entry uses relative assets, a portal link and a one-use prompt without storage',() => {
  for (const ext of ['html','js','css']) {
    const read = name => fs.readFileSync(path.join(__dirname,'..',name,'provider.'+ext),'utf8');
    assert.equal(read('docs'),read('dist'));
    if (ext === 'html') {
      assert.doesNotMatch(read('docs'),/data-local|(?:src|href)="\//);
      assert.match(read('docs'),/<a id="home" href="\.\/">Patient portal/);
      assert.match(read('docs'),/type="password" autocomplete="off"/);
    } else if (ext === 'js') {
      assert.doesNotMatch(read('docs'),/localStorage|sessionStorage|indexedDB|document\.cookie|wiki-smart|fhir-client/);
      assert.match(read('docs'),/\$\('token'\)\.value = ''/);
    }
  }
});

test('explicit provider fixtures rank notes and structured sources and support an optional one-time key',async t => {
  const fetch = t.mock.method(globalThis,'fetch',async () => response([{text:'The records describe follow-up.',sources:[1]}]));
  const score = t.mock.fn(async (_q,rows) => rows.map(r => /ride|transportation|taxi/i.test(r.text) ? 0.95 : 0));
  const rerank = t.mock.fn(async (_q,passages) => passages.map(t => /ride|transportation|taxi/i.test(t) ? 1 : 0));
  const demo = createDemo(histories,score,rerank);
  const signal = new AbortController().signal;
  const {items,total} = await demo('directory',{},signal);
  assert.equal(total,11);
  assert.equal(items.length,11);
  assert.equal((await demo('directory',{q:'Devon'},signal)).total,1);
  const owner = items.find(i => i.name === 'Devon Park').pid;
  const chart = await demo('chart',{pid:owner},signal);
  assert.ok(chart.documents.some(d => d.structured && d.kind === 'Procedure'));
  assert.ok(chart.documents.some(d => d.hasNote));
  const args = {pid:'',question:'Whose follow-up was affected by transportation?'};
  const found = await demo('search',args,signal);
  assert.ok(found.evidence.some(row => row.name === 'Lia Wu'));
  assert.ok(found.evidence.some(row => row.name === 'Ivy Day'));
  assert.equal(found.reranked,true);
  assert.equal(score.mock.callCount(),1);
  assert.equal(rerank.mock.callCount(),1);
  const specific = await demo('search',{pid:owner,question:'How did the right knee incision change?'},signal);
  assert.ok(specific.evidence.length && specific.evidence.every(r => r.patient === owner && r.alias === 'P1'));
  await assert.rejects(demo('ask',{pid:'Patient/from-outside',question},signal,'fixture-key'));
  assert.equal(fetch.mock.callCount(),0);
  const answer = await demo('ask',args,signal,'fixture-key');
  assert.deepEqual(answer.claims,[{text:'The records describe follow-up.',sources:[1]}]);
  const [url,init] = fetch.mock.calls[0].arguments;
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
  const data = JSON.parse(JSON.parse(init.body).messages[1].content);
  assert.deepEqual(data.evidence,answer.evidence.map(({alias,date,kind,text},i) => ({number:i+1,alias,date,kind,text})));
  assert.equal((await demo('ask',args,signal)).error,'credentials');
  assert.equal(fetch.mock.callCount(),1);
});

test('directory and AI use the same name, note, date, literal text and patient filters', async t=>{
  const score=t.mock.fn(async(q,rows)=>rows.map(()=>.9));
  const rerank=t.mock.fn(async(q,rows)=>rows.map(()=>1));
  const ask=t.mock.fn(async(q,rows)=>[{text:rows[0].text,sources:[1]}]);
  const saved=globalThis.ProviderAI;
  t.after(()=>{globalThis.ProviderAI=saved;});
  globalThis.ProviderAI={enabled:()=>true,ask};
  const demo=createDemo([histories.patient,histories.infection,histories.atlas],score,rerank);
  const signal=new AbortController().signal;
  const all=await demo('directory',{sort:'latest',desc:true},signal);
  assert.equal(all.items.at(-1).name,'June Ellis');
  assert.equal(all.items[0].name,'Mara Lake');
  const june=all.items.at(-1).pid;
  const filters={name:'ellis',kind:'Document',from:'2025-05-29',to:'2025-05-29',contains:'LIGHTHEADED',selected:[june]};
  const data=await demo('directory',{filters},signal);
  assert.equal(data.total,1);
  assert.equal(data.patients,1);
  assert.equal(data.records,1);
  assert.equal(data.items[0].visits,1);
  assert.equal(data.items[0].notes,1);
  assert.equal(data.items[0].latest,filters.from);
  const query={pid:'',question:'Why was propranolol stopped?',filters};
  const result=await demo('ask',query,signal);
  assert.equal(result.evidence.length,1);
  assert.equal(result.evidence[0].patient,june);
  assert.match(result.evidence[0].text,/nine days/);
  assert.match(result.evidence[0].text,/lightheaded/);
  assert.deepEqual(ask.mock.calls[0].arguments[1],result.evidence);
  assert.equal(result.claims[0].text,result.evidence[0].text);
  assert.ok(score.mock.calls[0].arguments[1].every(r=>r.source===result.evidence[0].source));
  assert.equal(rerank.mock.calls[0].arguments[1].length,1);
  for(const filters of [{excluded:[june]},{selected:[]},{name:'Devon'},{from:'2030-01-01'}]){
    const args={pid:'',filters,question:'Tell me about June Ellis'};
    for(const action of ['search','ask']){
      const result=await demo(action,args,signal);
      assert.equal(result.error,'empty_scope');
      assert.deepEqual(result.evidence,[]);
    }
  }
  assert.equal(ask.mock.callCount(),1);
  assert.equal(score.mock.callCount(),1);
  assert.equal(rerank.mock.callCount(),1);
  const selected=await demo('directory',{filters:{excluded:[june]}},signal);
  assert.equal(selected.patients,2);
  assert.equal(selected.total,3);
  assert.equal(selected.items.find(x=>x.pid===june).enabled,false);
  await assert.rejects(demo('directory',{filters:{from:'2025-02-30'}},signal));
  await assert.rejects(demo('directory',{filters:{selected:[],excluded:[]}},signal));
});

test('the panel stays limited to indexed notes after opening a more complete chart', async t=>{
  const base=histories.infection;
  const panel=[{...base,resources:base.resources.filter(r=>r.resourceType!=='Procedure')},
    {...histories.patient,resources:[]}];
  const score=t.mock.fn(async(q,rows)=>rows.map(()=>.9));
  const fetchChart=t.mock.fn(async()=>base);
  const demo=createDemo(panel,score,async(q,items)=>items.map(()=>1),fetchChart);
  const signal=new AbortController().signal;
  const directory=await demo('directory',{},signal);
  assert.equal(directory.total,2);
  assert.equal(directory.items.find(x=>x.name==='June Ellis').documents,0);
  const pid=directory.items.find(x=>x.name==='Devon Park').pid;
  const chart=await demo('chart',{pid},signal);
  assert.ok(chart.documents.some(d=>d.kind==='Procedure'));
  const filters={kind:'Procedure'};
  const q={pid,question:'Which knee procedure was done?',filters};
  const result=await demo('search',q,signal);
  assert.equal(result.evidence.length,1);
  assert.equal(result.evidence[0].kind,'Procedure');
  assert.equal((await demo('search',{...q,pid:''},signal)).evidence.length,0);
  const index=await demo('chart',{pid,indexOnly:true},signal);
  assert.ok(!index.documents.some(d=>d.kind==='Procedure'));
  assert.equal(fetchChart.mock.callCount(),1);
  const wrong=createDemo(panel,score,null,async()=>histories.patient);
  await assert.rejects(wrong('chart',{pid},signal),/stale/);
});

test('local service refuses invalid filters and out-of-scope results before model access',async t=>{
  const read=t.mock.fn(credentials.read);
  const store=fixture();
  await withServer({store,credentials:{saved:()=>true,read}},async (post,get)=>{
    const response=await post('directory',{filters:{kind:'Document',from:'2025-01-02'},sort:'latest'});
    const data=await response.json();
    assert.equal(data.total,1);
    assert.equal(data.items[0].pid,other);
    for (const filters of [{from:'2025-03-01',to:'2025-02-15'},{selected:'escape'},{ids:[pid]},{name:3}])
      assert.equal((await post('ask',{pid:'',question,filters})).status,400);
    // The fixture search ignores filters. The server still checks every line.
    for (const filters of [{name:'First'},{selected:[pid]},{excluded:[other]},{kind:'Encounter'},{from:'2025-01-02'}])
      assert.equal((await post('ask',{pid:'',question,filters})).status,409);
    assert.equal(read.mock.callCount(),0);
    const html=await (await get('/')).text();
    assert.doesNotMatch(html,/panel\.js|provider-ai\.js|demo-endpoint/);
  });
});

test('large panels retain full lexical scope with a bounded semantic comparison',()=>{
  const {semanticBatch}=require('../dist/provider.js');
  const rows=Array.from({length:400},(_,n)=>({id:'x'+n,text:'clinical example '+n}));
  rows.push({id:'last',text:'Postoperative drainage.'});
  const {batch,limited,expand}=semanticBatch('drainage',rows,32);
  assert.equal(batch.length,32);
  assert.ok(limited);
  assert.equal(batch[0].id,'last');
  const values=expand(batch.map(r=>r.id==='last'?.85:.3));
  assert.equal(values.length,401);
  assert.equal(values.at(-1),.85);
  assert.equal(values.filter(v=>v===-1).length,369);
});

test('AI citations find each claim in the exact original document without changing retrieval offsets',()=>{
  const {claimMatches}=require('../dist/provider.js');
  const text='📄 Initial assessment\r\nHistory: fever and productive cough.\n  Oxygen saturation was 87% on room air. Later it improved to 93% with support.';
  const fallback=Object.freeze([{start:0,end:21}]);
  const first=claimMatches(text,'Cough was productive with fever.',fallback);
  const oxygen=claimMatches(text,'Oxygen saturation improved from 87% on room air to 93% with support.',fallback);
  assert.deepEqual(first.map(s=>text.slice(s.start,s.end)),['History: fever and productive cough.']);
  assert.deepEqual(oxygen.map(s=>text.slice(s.start,s.end)),['Oxygen saturation was 87% on room air.','Later it improved to 93% with support.']);
  assert.equal(fragments(text,oxygen).map(f=>f.text).join(''),text);
  assert.equal(oxygen[0].start,text.indexOf('Oxygen'));
  assert.deepEqual(fallback,[{start:0,end:21}]);
});

test('date and local negation prioritize the passage for the specific claim',()=>{
  const {claimMatches}=require('../dist/provider.js');
  const text='2026-01-09: There was clear drainage.\n2026-01-10: No clear drainage was seen.\n2026-01-11: Clear drainage was seen.';
  for(const [date,term] of [['2026-01-10','No clear drainage'],['2026-01-11','Clear drainage']]){
    const marks=claimMatches(text,term+' on '+date+'.',[]);
    assert.deepEqual(marks.map(s=>text.slice(s.start,s.end)),[text.split('\n').find(line=>line.startsWith(date))]);
  }
  const marks=claimMatches(text,'There was no clear drainage.',[]);
  assert.equal(marks.length,1);
  assert.match(text.slice(marks[0].start,marks[0].end),/2026-01-10/);
});

test('weak matches, contradictory wording and missing segmenter retain original search highlights',t=>{
  const {claimMatches}=require('../dist/provider.js');
  const text='Denies nausea or dizziness. The patient reported a headache.';
  const original=[{start:0,end:27}];
  for(const claim of ['', 'No mention of temperature.', 'The patient reported ankle pain.', 'Nausea and dizziness were present.']){
    assert.equal(claimMatches(text,claim,original),original);
  }
  const prior=Intl.Segmenter;
  t.after(()=>{Intl.Segmenter=prior;});
  Intl.Segmenter=undefined;
  assert.equal(claimMatches(text,'Denies nausea or dizziness.',original),original);
});
