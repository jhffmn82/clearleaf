'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {RuntimePatient} = require('../backend/runtime-patient.cjs');
for (const name of ['icons','measurements','graph','views','ask-view','source-only','note-rag','runtime-notes']) {
  require('../dist/'+name+'.js');
}

const patient = {resourceType:'Patient',id:'one',name:[{text:'Synthetic Name'}]};
const subject = {reference:'Patient/one'};
function note(id,body,day='2026-05-01') {
  return {resourceType:'DocumentReference',id,subject,status:'current',date:day,
    content:[{attachment:{contentType:'text/plain',data:Buffer.from(body).toString('base64')}}]};
}
const observation = {resourceType:'Observation',id:'lab',subject,status:'final',
  code:{text:'Glucose'},effectiveDateTime:'2026-05-02',valueQuantity:{value:112,unit:'mg/dL'}};
const question = 'What happened to the appointment?';
const hit = 'The appointment was missed because the bus never came.';
const original = '🚌 Follow-up call.\n'+'Prior history was reviewed. '.repeat(180)+hit+' A ride was requested.';
const chartRows = [patient,note('call',original),observation];

// Exercise the real browser index, ranking, display, relay and OpenRouter
// adapter together. Neither transport makes a network request in these tests.
function setup(t,{saved=true}={}) {
  const before = ['location','WikiVectors','PatientReranker'].map(key => [key,globalThis[key]]);
  const reads = t.mock.fn(async () => 'fixture-saved-key');
  const service = new RuntimePatient({credentials:{saved:() => true,read:reads}});
  const index = new NoteIndex({saved});
  const calls = {local:[],upstream:[],reads};
  globalThis.location = new URL('http://127.0.0.1:4176/');
  globalThis.WikiVectors = {clear(){},score:async (_q,rows) => rows.map(r => r.text === hit ? .99 : 0)};
  globalThis.PatientReranker = {score:async (_q,texts) => texts.map(t => t.includes(hit) ? 3 : 1)};
  let generate = async () => [{text:hit,sources:[1]}];
  t.mock.method(globalThis,'fetch',async (url,options) => {
    const body = JSON.parse(options.body);
    if (url === '/api/patient/notes') {
      calls.local.push({body,options});
      return Response.json(await service.request('notes',body));
    }
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    const payload = JSON.parse(body.messages[1].content);
    calls.upstream.push({body,payload,options});
    const claims = await generate(payload);
    return Response.json({choices:[{message:{content:JSON.stringify({claims})}}]});
  });
  t.after(async () => {
    index.close();
    await service.shutdown();
    for (const [key,value] of before) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  return {index,service,calls,respond:fn => { generate=fn; }};
}

test('patient views keep the resource key for ownership and navigation without printing it',async t => {
  const {index}=setup(t);
  const id='private-chart-42';
  const profile={...patient,id,birthDate:'1982-06-10',gender:'female'};
  const record={...observation,subject:{reference:'Patient/'+id}};
  const visible=html=>html.replace(/<[^>]+>/g,' ');
  const placeholders=[id,'Patient '+id,'Patient/'+id,'https://example.org/fhir/Patient/'+id+'/_history/3'];
  for(const name of [patient.name,undefined,...placeholders.map(text=>[{text}])]){
    const list=[{...profile,name},record];
    const {pid,chart}=await index.sync(list);
    assert.equal(pid,'Patient/'+id);
    assert.equal(chart.nodes.get('Observation/lab').owner,pid);
    assert.equal(chart.patient.r.id,id);
    const expected=name===patient.name?/Synthetic Name/:/Name unavailable/;
    const render=page=>Views.main({smart:true,page,pid,chart,query:'',series:0},chart);
    const home=render('overview');
    assert.match(home,/data-a="source" data-id="Patient\/private-chart-42"/);
    assert.match(visible(home),/Born Jun 10, 1982.*Female/);
    const panel=Views.evidence(chart.patient,undefined,undefined,undefined,true);
    for(const html of [home,render('sources'),render('documents'),render('results'),panel,SourceOnly.html(list)]){
      assert.match(visible(html),expected);
      assert.doesNotMatch(visible(html),/private-chart-42|Patient\//);
    }
  }
  assert.equal(ChartGraph.name({id}),'Patient '+id);
});

test('documents prioritize clinical records while attached instructions and structured reports remain in the chart',async t=>{
  const {index}=setup(t);
  const encounter={reference:'Encounter/check'};
  const visit={resourceType:'Encounter',id:'check',subject,status:'finished',period:{start:'2026-05-01'},
    type:[{text:'Encounter for symptom (procedure)'}],reasonCode:[{text:'Sore throat (finding)'}]};
  const linked={...note('history','Cough reported yesterday.'),type:{text:'History and physical note'},context:{encounter:[encounter]}};
  const order={resourceType:'MedicationRequest',id:'prescription',subject,encounter,status:'active',authoredOn:'2026-05-06',
    medicationCodeableConcept:{text:'Medication A'},dosageInstruction:[{text:'Follow the printed instructions.'}]};
  const report={resourceType:'DiagnosticReport',id:'structured',subject,encounter,code:{text:'Lab panel'},status:'final',
    result:[{reference:'Observation/lab'}],issued:'2026-05-04'};
  const narrative={...report,id:'letter',code:{text:'Imaging report'},conclusion:'Read by clinic staff.'};
  const {chart,pid}=await index.sync([patient,visit,linked,order,report,narrative,observation]);
  const render=page=>Views.main({smart:true,page,pid,chart,query:'',series:0},chart);
  assert.deepEqual(chart.docs.map(d=>d.key),['DocumentReference/history','DiagnosticReport/letter']);
  assert.match(render('overview'),/Medication orders/);
  assert.match(render('overview'),/Measurements/);
  assert.match(render('overview'),/Visit · Sore throat/);
  assert.doesNotMatch(render('overview'),/Encounter for symptom|Medication A/);
  assert.match(render('documents'),/Clinical notes[\s\S]*History and physical note[\s\S]*Reports[\s\S]*Imaging report/);
  assert.doesNotMatch(render('documents'),/Medication A|Lab panel/);
  assert.match(render('results'),/Lab panel/);
  for(const page of ['medications','notes','sources'])assert.match(render(page),/Medication A/);
  assert.match(Views.visitPanel(chart.visits[0],chart),/Medication A/);
  const state=await index.search('Where are the printed instructions?',chart);
  assert.ok(state.evidence.some(row=>row.source==='MedicationRequest/prescription'&&row.text.includes('printed instructions')));
  const noReason=await index.sync([patient,{...visit,reasonCode:[]},linked]);
  assert.equal(noReason.chart.visits[0].title,'Visit · History and physical note');
});

test('a matched sentence beyond 4096 characters cites the original span while the model reads the whole note',async t => {
  const {index,calls} = setup(t);
  const {chart} = await index.sync(chartRows);
  const result = await index.search(question,chart);
  assert.equal(result.reranked,true);
  assert.equal(result.evidence.length,1);
  assert.equal(result.evidence[0].text,original);
  assert.equal(calls.local.length+calls.upstream.length,0);
  const [target] = result.targets;
  assert.ok(target.start>4096);
  assert.equal(target.text,hit);
  assert.equal(original.slice(target.start,target.end),hit);
  const claims = await index.answer(question,result);
  assert.deepEqual(claims,[{text:hit,sources:[1]}]);
  assert.deepEqual(calls.local[0].body,{question,list:[{resourceType:'Patient',id:'one'},chartRows[1]]});
  assert.equal(calls.local[0].options.credentials,'omit');
  assert.equal(calls.local[0].options.headers.Authorization,undefined);
  assert.equal(calls.upstream[0].body.model,'openrouter/free');
  assert.deepEqual(calls.upstream[0].payload,{question,evidence:[
    {number:1,alias:'P1',kind:'Document',date:'2026-05-01',text:original}
  ]});
  assert.doesNotMatch(JSON.stringify(calls.upstream[0].body),/Patient\/one|Synthetic Name|DocumentReference|Glucose/);
  assert.match(AskView.agentAnswer(result,claims),/data-a="evidence" data-id="0"[^>]*>\[1\]/);
  const panel = Views.evidence(chart.nodes.get(target.source),undefined,0,target,true);
  assert.ok(panel.includes('<mark>'+hit+'</mark> A ride was requested.'));
});

test('ranked citation order survives the relay even when source dates and chart order disagree',async t => {
  const {index,calls,respond} = setup(t);
  const other = 'The appointment was confirmed by phone.';
  const {chart} = await index.sync([patient,note('prior',other,'2026-04-25'),...chartRows.slice(1)]);
  const state = await index.search(question,chart);
  assert.deepEqual(state.targets.map(x => x.source),['DocumentReference/call','DocumentReference/prior']);
  respond(async () => [{text:other,sources:[2]},{text:hit,sources:[1]}]);
  const claims = await index.answer(question,state);
  assert.deepEqual(calls.upstream[0].payload.evidence.map(x => x.text),[original,other]);
  const html = AskView.agentAnswer(state,claims);
  assert.match(html,/data-id="1"[^>]*>\[2\][\s\S]*data-id="0"[^>]*>\[1\]/);
  respond(async () => [{text:'No matching citation.',sources:[3]}]);
  await assert.rejects(index.answer(question,state),{status:502});
});

test('structured observations stay browsable, searchable and citable with the exact units',async t => {
  const {index,calls,respond} = setup(t);
  const {chart} = await index.sync(chartRows);
  assert.equal(chart.buckets.results[0].key,'Observation/lab');
  assert.deepEqual(chart.docs.map(d => d.key),['DocumentReference/call']);
  const q = 'What was my glucose on 2026-05-02?';
  const state = await index.search(q,chart);
  assert.equal(state.evidence.length,1);
  assert.equal(state.evidence[0].structured,true);
  const [target] = state.targets;
  assert.equal(target.source,'Observation/lab');
  assert.match(target.text,/112 mg\/dL/);
  respond(async () => [{text:'The glucose result was 112 mg/dL.',sources:[1]}]);
  const claims = await index.answer(q,state);
  assert.deepEqual(claims[0].sources,[1]);
  assert.equal(calls.upstream[0].payload.evidence[0].text,chart.nodes.get(target.source).body);
  assert.match(Views.evidence(chart.nodes.get(target.source),null,0,target,true),/<mark>[^<]*112 mg\/dL[^<]*<\/mark>/);
});

test('foreign records, aliases, altered excerpts, stale questions and supplied credentials fail before inference',async t => {
  const {index,service,calls} = setup(t);
  const {chart} = await index.sync(chartRows);
  const state = await index.search(question,chart);
  const foreign = {...observation,subject:{reference:'Patient/other'}};
  await assert.rejects(index.sync([patient,foreign]));
  await assert.rejects(index.sync([{...patient,id:'other'},foreign]));
  await assert.rejects(index.search(question,{...chart}));
  await assert.rejects(index.answer('A different question',state));
  for (const change of [{patient:'Patient/other'},{alias:'P2'},{source:'Observation/lab'},{text:hit},{version:1}]) {
    const forged = structuredClone(state);
    Object.assign(forged.evidence[0],change);
    await assert.rejects(index.answer(question,forged));
  }
  for (const list of [[patient,foreign],[patient,observation,observation],[patient,{...observation,access_token:'fixture'}],
    [patient,note('oversize','a'.repeat(60001))]]) {
    await assert.rejects(service.request('notes',{list,question}));
  }
  await assert.rejects(service.request('notes',{list:chartRows,question},'session'));
  await assert.rejects(service.request('notes',{list:chartRows,question,evidence:state.evidence}));
  await assert.rejects(service.request('directory',{}),{status:404});
  assert.equal(calls.reads.mock.callCount(),0);
  assert.equal(calls.upstream.length+calls.local.length,0);
});

test('refresh invalidates prior state, old chart handles and an answer in flight',async t => {
  const {index,calls,respond} = setup(t);
  const {chart} = await index.sync(chartRows);
  const state = await index.search(question,chart);
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  respond(async () => { started.resolve(); await release.promise; return [{text:hit,sources:[1]}]; });
  const answer = index.answer(question,state);
  await started.promise;
  const fresh = await index.sync([patient,note('call','The appointment was rescheduled.')]);
  release.resolve();
  await assert.rejects(answer,{name:'AbortError'});
  assert.equal(calls.local[0].options.signal.aborted,true);
  await assert.rejects(index.search(question,chart));
  await assert.rejects(index.answer(question,state));
  const revised = await index.search(question,fresh.chart);
  assert.equal(revised.evidence[0].text,'The appointment was rescheduled.');
  assert.equal(calls.upstream.length,1);
});

test('an in-flight search cannot return after refresh and a closed tab cannot reuse its browser key',async t => {
  const {index,calls} = setup(t,{saved:false});
  index.enableAnswers('fixture-browser-key');
  const {chart} = await index.sync(chartRows);
  const state = await index.search(question,chart);
  await index.answer(question,state);
  assert.equal(calls.local.length,0);
  assert.equal(calls.upstream[0].options.headers.Authorization,'Bearer fixture-browser-key');
  assert.equal(calls.upstream[0].payload.evidence[0].text,original);
  const waiting = Promise.withResolvers();
  WikiVectors.score = () => waiting.promise;
  const pending = index.search(question,chart);
  await index.sync(chartRows);
  waiting.resolve(null);
  await assert.rejects(pending,{name:'AbortError'});
  index.close();
  assert.equal(index.browserAI,false);
  await assert.rejects(index.sync(chartRows));
  await assert.rejects(index.answer(question,state));
  assert.equal(calls.upstream.length,1);
});

test('two statements citing the same whole note can open different original sentences',()=>{
  const a='The review mentioned a change to daytime hours.', b='She kept a headache diary.';
  const full=a+' '+b,source='DocumentReference/same',pid='Patient/sample';
  const original={index:0,start:a.length+1,end:full.length,id:source,source,patient:pid,version:0,text:full};
  const state={scope:pid,wholeNotes:true,evidence:[original],targets:[{...original,text:b}]};
  const html=AskView.agentAnswer(state,[{text:'The schedule changed to daytime hours.',sources:[1]},{text:'She had a headache diary.',sources:[1]}]);
  assert.match(html,/data-id="1"/);assert.match(html,/data-id="0"/);
  assert.equal(state.targets[1].source,source);
  assert.equal(state.targets[1].text,a); assert.equal(state.targets[0].text,b);
});
