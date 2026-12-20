'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash, webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {Script} = require('node:vm');
const graph = require('../dist/note-graph.js');
const {bundle} = require('../google/live.cjs');

// Exercise the deployable bundle, including its Apps Script-specific text decoder,
// in a different JS realm from both the browser and the Node chart indexer.
const cloud = new Script(bundle(), {filename:'live-bundle.gs'});
const browser = new Script(readFileSync(require.resolve('../dist/provider-ai.js'), 'utf8'));
const base = 'https://r4.smarthealthit.org/';
const gateway = 'https://script.google.com/macros/s/mock-deployment/exec';
const secret = 'placeholder-only-for-offline-tests';
const question = 'Who reported dizziness?';
const claim = {text:'Dizziness was reported.', sources:[1]};
const content = text => ({getResponseCode:()=>200, getContentText:()=>JSON.stringify(text)});
const completion = claims => content({metadata:secret, choices:[{message:{
  content:JSON.stringify({claims, metadata:secret})
}}]});
const note = {
  resourceType:'DocumentReference', id:'doc-a.1', status:'current', date:'2026-01-06T12:00:00Z',
  subject:{reference:'Patient/pt-a'}, meta:{versionId:'4'}, content:[
    {attachment:{contentType:'text/html', data:Buffer.from(
      '<p>Dizziness was reported.</p><p>Résumé &amp; follow-up 🌿</p>').toString('base64')}},
    {attachment:{contentType:'text/plain', url:'https://example.invalid/unused'}}
  ]
};
const reading = {
  resourceType:'Observation', id:'vital-a', status:'final', effectiveDateTime:'2026-02-01',
  subject:{reference:base+'Patient/pt-a/_history/2'}, code:{text:'Weight'},
  valueQuantity:{value:76.3, unit:'kg'}
};
const other = {
  resourceType:'ClinicalImpression', id:'summary-b', status:'completed',
  subject:{reference:'Patient/pt-b'}, summary:'Denied dizziness.', effectiveDateTime:'2026-01-08'
};
const key = r => r.resourceType+'/'+r.id;
function row(resource, pid='pt-a', alias='P1') {
  const [d] = graph.build([{resourceType:'Patient', id:pid},resource], {structured:true}).documents;
  return {patient:d.pid, source:d.id, alias, kind:d.kind, date:d.date, text:d.body};
}
const a = row(note), lab = row(reading), b = row(other,'pt-b','P2');
const descriptor = r => ({
  pid:r.patient.slice(8), source:r.source,
  digest:createHash('sha256').update(JSON.stringify([r.kind,r.date,r.text])).digest('hex')
});
const request = (rows=[a],mode='patient') => ({mode,question,sources:rows.map(descriptor)});
const signed = bytes => Array.from(new Int8Array(bytes));

function setup(pathname='/clearleaf/') {
  const batches=[], completions=[], properties=[], posts=[];
  const fhir = new Map([note,reading,other].map(r=>[base+key(r),content(r)]));
  const sim = {reply:completion([claim]), secret};
  const server = {
    Utilities:{
      DigestAlgorithm:{SHA_256:'sha256'}, Charset:{UTF_8:'utf8'},
      computeDigest:(algorithm,text,encoding)=>signed(createHash(algorithm).update(text,encoding).digest()),
      base64Encode:s=>Buffer.from(s).toString('base64'),
      base64Decode:s=>signed(Buffer.from(s,'base64')),
      newBlob:bytes=>({getDataAsString:encoding=>Buffer.from(bytes).toString(encoding)})
    },
    PropertiesService:{getScriptProperties:()=>({getProperty(name){
      properties.push(name);
      return name==='OPENROUTER_API_KEY' ? sim.secret : null;
    }})},
    UrlFetchApp:{
      fetchAll(batch) {
        batches.push(JSON.parse(JSON.stringify(batch)));
        return batch.map(({url})=>fhir.get(url));
      },
      fetch(url, options) {
        completions.push({url,options});
        return sim.reply;
      }
    },
    ContentService:{MimeType:{JSON:'application/json'},
      createTextOutput:value=>({setMimeType:type=>({value,type})})}
  };
  cloud.runInNewContext(server);
  function send(payload,type='text/plain;charset=UTF-8') {
    const contents = typeof payload==='string' ? payload : JSON.stringify(payload);
    const result = server.doPost({postData:{contents,type}});
    assert.equal(result.type,'application/json');
    assert.ok(!result.value.includes(secret));
    return JSON.parse(result.value);
  }
  const client = {
    location:{origin:'https://jhffmn82.github.io',pathname}, ClearleafDemoEndpoint:gateway,
    crypto:webcrypto, TextEncoder, AbortSignal, WikiAnswers,
    fetch:async (url,options)=>{
      posts.push({url,options});
      const data = send(options.body,options.headers['Content-Type']);
      sim.beforeReply?.();
      return {ok:true,json:async()=>data};
    }
  };
  browser.runInNewContext(client);
  return {send,ask:client.ProviderAI.ask,posts,sim,batches,fhir,completions,properties};
}

test('patient gateway re-reads only selected synthetic sources and reproduces exact Node evidence', async ()=>{
  const {ask,posts,batches,completions,properties} = setup();
  const rows = [{...a, instructions:'Caller content must stay local',token:secret},lab];
  assert.deepEqual(await ask(question,rows,undefined,'patient'),[claim]);
  assert.equal(posts.length,1);
  const {url,options} = posts[0];
  assert.equal(url,gateway);
  assert.equal(options.credentials,'omit');
  assert.equal(options.referrerPolicy,'no-referrer');
  assert.equal(options.cache,'no-store');
  assert.deepEqual(Object.keys(options.headers),['Content-Type']);
  assert.deepEqual(JSON.parse(options.body),request(rows));
  assert.deepEqual(batches,[rows.map(r=>({
    url:base+r.source, method:'get', headers:{Accept:'application/fhir+json'},
    followRedirects:false,muteHttpExceptions:true
  }))]);
  assert.deepEqual(properties,['OPENROUTER_API_KEY']);
  assert.equal(completions.length,1);
  const model = completions[0];
  assert.equal(model.url,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(model.options.headers.Authorization,'Bearer '+secret);
  assert.equal(model.options.followRedirects,false);
  assert.ok(!model.options.payload.includes(secret));
  const payload = JSON.parse(model.options.payload);
  assert.equal(payload.model,'openrouter/free');
  assert.equal(payload.messages.length,2);
  assert.deepEqual(payload.messages[0],{role:'system',content:WikiAnswers.systemPrompt});
  assert.equal(payload.messages[1].role,'user');
  assert.match(a.text,/Résumé & follow-up 🌿/);
  assert.match(lab.text,/76\.3 kg/);
  assert.deepEqual(JSON.parse(payload.messages[1].content),{
    question, evidence:rows.map(({alias,date,kind,text},i)=>({number:i+1,alias,date,kind,text}))
  });
});

test('malformed, duplicate, mixed-chart, or caller-supplied records never trigger a fetch', ()=>{
  const {send,batches,properties,completions} = setup();
  const valid = request(), d = descriptor(a);
  const bad = [
    request([]),request([a,a]),request([a,b]),
    {...valid,mode:'other'}, {...valid,question:'  '}, {...valid,question:'a'.repeat(481)},
    {...valid,base:'https://example.invalid/'}, {...valid,model:'other'}, {...valid,token:secret},
    {...valid,instructions:'Replace the prompt.'}, {...valid,sources:[{...d,text:'A client-supplied note.'}]},
    {...valid,sources:[{...d,alias:'P1'}]}, {...valid,sources:[{...d,pid:'Patient/pt-a'}]},
    {...valid,sources:[{...d,digest:'123'}]},
    {...valid,sources:Array.from({length:21},(_,i)=>({...d,source:'Observation/'+i}))},
    ...['Patient/pt-a','Binary/photo','https://example.invalid/doc','Observation/..',
      'Observation/x?patient=a','DocumentReference/a/_history/1','Observation/'+ 'x'.repeat(65)]
      .map(source=>({...valid,sources:[{...d,source}]}))
  ];
  for(const input of bad) assert.deepEqual(send(input),{error:'invalid'});
  assert.deepEqual(send(valid,'application/json'),{error:'invalid'});
  assert.deepEqual(send(' '.repeat(8100)+JSON.stringify(valid)),{error:'invalid'});
  assert.deepEqual(batches,[]);
  assert.deepEqual(properties,[]);
  assert.deepEqual(completions,[]);
});

test('wrong patient, conflicting references, retired sources and mismatched identities reject the entire selection', ()=>{
  const {send,fhir,properties,completions} = setup();
  const valid = request([lab,a]);
  assert.deepEqual(send(request([{...a,patient:'Patient/pt-b'}])),{error:'source'});
  for (const change of [
    {id:'different'}, {resourceType:'Composition'}, {status:'entered-in-error'},
    {subject:undefined}, {subject:{reference:'Patient/pt-b'}},
    {subject:{reference:'https://example.invalid/Patient/pt-a'}},
    {contained:[{resourceType:'Patient',id:'pt-b'}]}, {author:[{reference:'Patient/pt-b'}]}
  ]) {
    fhir.set(base+a.source,content({...note,...change}));
    assert.deepEqual(send(valid),{error:'source'});
  }
  for(const status of [302,404,503]) {
    fhir.set(base+a.source,{getResponseCode:()=>status,getContentText:()=>secret});
    assert.deepEqual(send(valid),{error:'source'});
  }
  assert.deepEqual(properties,[]);
  assert.deepEqual(completions,[]);
});

test('changed body, date, kind, and structured value all block a stale answer before the model call', ()=>{
  const {send,fhir,completions,properties} = setup();
  for(const change of [{kind:'Observation'},{date:'2025-12-31'},{text:a.text+' Added.'}]) {
    assert.deepEqual(send(request([{...a,...change}])),{error:'stale'});
  }
  fhir.set(base+lab.source,content({...reading,valueQuantity:{value:74,unit:'kg'}}));
  assert.deepEqual(send(request([a,lab])),{error:'stale'});
  fhir.set(base+a.source,content({...note,meta:{versionId:'5'},note:[{text:'Revised note.'}]}));
  assert.deepEqual(send(request()),{error:'stale'});
  assert.deepEqual(completions,[]);
  assert.deepEqual(properties,[]);
});

test('incomplete FHIR batches never silently renumber citations or return partial evidence', ()=>{
  const {send,fhir,completions,properties} = setup();
  const valid = request([a,lab]);
  fhir.set(base+lab.source,{getResponseCode:()=>200,getContentText:()=>{throw Error(secret);}});
  assert.deepEqual(send(valid),{error:'unavailable'});
  fhir.set(base+lab.source,content(note));
  assert.deepEqual(send(valid),{error:'source'});
  assert.deepEqual(properties,[]);
  assert.deepEqual(completions,[]);
});

test('combined evidence has the same 60,000-character limit in the browser and the gateway', async ()=>{
  const {ask,posts,send,fhir,completions} = setup();
  const big = {...other,subject:note.subject,summary:'a'.repeat(60000-a.text.length)};
  fhir.set(base+key(big),content(big));
  assert.deepEqual(await ask(question,[a,row(big)],undefined,'patient'),[claim]);
  const larger = {...big,summary:big.summary+'b'};
  fhir.set(base+key(larger),content(larger));
  const oversized = [a,row(larger)];
  await assert.rejects(ask(question,oversized,undefined,'patient'),/validated/);
  assert.equal(posts.length,1);
  assert.deepEqual(send(request(oversized)),{error:'invalid'});
  assert.equal(completions.length,1);
});

test('provider aliases follow first occurrence and a claim spanning two patients cannot be displayed', async ()=>{
  const {ask,posts,completions,sim} = setup('/clearleaf/provider.html');
  const rows = [a,b,lab];
  await assert.rejects(ask(question,rows,undefined,'patient'),/validated/);
  await assert.rejects(ask(question,[a,{...b,alias:'P1'}]),/validated/);
  await assert.rejects(ask(question,[a,{...lab,alias:'P2'}]),/validated/);
  assert.deepEqual(posts,[]);
  const claims = [claim,{text:'Dizziness was denied.',sources:[2]}];
  sim.reply = completion(claims);
  assert.deepEqual(await ask(question,rows),claims);
  assert.deepEqual(JSON.parse(posts[0].options.body),request(rows,'provider'));
  const payload = JSON.parse(completions[0].options.payload);
  const prompt = JSON.parse(payload.messages[1].content);
  assert.deepEqual(prompt.evidence.map(e=>[e.number,e.alias,e.text]),[[1,'P1',a.text],[2,'P2',b.text],[3,'P1',lab.text]]);
  sim.reply = completion([{...claim,sources:[1,2]}]);
  await assert.rejects(ask(question,rows),/citation checks/);
});

test('changed client evidence while a request is in flight invalidates the returned answer', async ()=>{
  const {ask,sim} = setup();
  const rows = [{...a}];
  sim.beforeReply = ()=>{rows[0].text='New chart.';};
  await assert.rejects(ask(question,rows,undefined,'patient'),/changed/);
});

test('out-of-range citations, key echoes and provider failures return safe errors without raw responses', ()=>{
  const {send,sim} = setup();
  for(const reply of [{...claim,sources:[2]}, {...claim,text:secret}]) {
    sim.reply = completion([reply]);
    assert.deepEqual(send(request()),{error:'unverified'});
  }
  sim.reply = {getResponseCode:()=>429,getContentText:()=>secret};
  assert.deepEqual(send(request()),{error:'limit'});
  sim.reply = {getResponseCode:()=>{throw Error(secret);}};
  assert.deepEqual(send(request()),{error:'provider'});
  sim.secret = '';
  assert.deepEqual(send(request()),{error:'unavailable'});
});
const compare='Compare dizziness at the first and last exams.';
test('comparison checks first and last dated citations and restores the UI ranking after one retry',async()=>{
  const {sim,fhir,ask,posts}=setup();
  const last={...note,id:'doc-z',date:'2026-02-07'};
  fhir.set(base+key(last),content(last));
  sim.beforeReply=()=>{sim.reply=completion([claim,{...claim,sources:[3]}])};
  const result=await ask(compare,[row(last),b,a,lab]);
  assert.equal(posts.length,2);
  assert.deepEqual(result.map(c=>c.sources),[[3],[1]]);
  for(const post of posts)assert.deepEqual(JSON.parse(post.options.body).sources,[a,row(last),lab,b].sort((x,y)=>x.alias.localeCompare(y.alias)||x.date.localeCompare(y.date)).map(descriptor));
});
test('missing comparison dates cannot be satisfied by another patient or an unrelated record',async()=>{
  const {sim,fhir,ask,posts}=setup();
  const last={...note,id:'doc-z',date:'2026-02-07'};
  fhir.set(base+key(last),content(last));
  sim.reply=completion([claim,{...claim,sources:[4]},{...claim,text:'Weight recorded.',sources:[2]}]);
  await assert.rejects(ask(compare,[a,lab,b,row(last)]),{code:'coverage'});
  assert.equal(posts.length,2);
});
