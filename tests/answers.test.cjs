'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');

// Block real requests even during module initialization or a failed test.
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw Error('Unexpected request'); };
after(() => { globalThis.fetch = originalFetch; });
require('../dist/answers.js');

const question = 'What was the most recent LDL?';
const apiKey = 'unit-test-only-key';
const evidence = [
  { date: '2026-12-12', kind: 'Observation', text: 'LDL cholesterol 133 mg/dL.',
    target: { id: 'local-id-never-send', secret: 'private-token-never-send' } },
  { date: '2026-08-21', kind: 'Observation', text: 'LDL cholesterol 139 mg/dL.',
    target: { source: { raw: 'private-note-never-send' } } }
];
const claim = { text: 'LDL was 133 mg/dL.', sources: [1] };
const ask = (rows = evidence, key = apiKey, signal = new AbortController().signal) =>
  WikiAnswers.ask(question, rows, key, signal);
const reply = content => Response.json({ choices: [{ message: { content } }] });

test('a valid citation can still ignore the question and the strongest matching source',()=>{
  const q='Was any fever reported by phone, and did anyone examine the incision during the call?';
  const rows=[
    {text:'Devon reported a wet patch on the right knee dressing after getting home. The patient denied fever. No wound examination was possible by phone.'},
    {text:'The nurse documented intact wound edges and no visible drainage from the right knee incision.'},
    {text:'Right knee arthroscopy was performed. The incision was dry at discharge.'},
    {text:'The surgeon observed a small opening at the right knee incision with a drop of clear fluid. A swab was planned.',date:'2026-01-13'}
  ];
  const wrong={text:'The surgeon observed a small opening at the right knee incision with a drop of clear fluid on 2026-01-13. A swab was planned.',sources:[4]};
  const parsed=WikiAnswers.parse(JSON.stringify({claims:[wrong]}),rows);
  assert.deepEqual(parsed,[wrong]);
  assert.equal(WikiAnswers.offTopic(q,parsed,rows),true);
  assert.equal(WikiAnswers.offTopic(q,[{text:'There was no elevated temperature. An exam was impossible remotely.',sources:[1]}],rows),false);
  assert.equal(WikiAnswers.offTopic(q,[wrong,{text:'This was a phone assessment.',sources:[1]}],rows),false);
  assert.equal(WikiAnswers.offTopic(q,[{text:'There was no fever.',sources:[4]}],rows),false);
  assert.equal(WikiAnswers.offTopic(q,[wrong],[rows[1],rows[0],...rows.slice(2)]),false);
});

test('off-topic warnings require distinctive terms and no support in any cited source or claim',()=>{
  const q='How did transportation costs affect clinic attendance?';
  const rows=[{text:'Transportation costs made attendance difficult.'},{text:'The clinic ordered a medication.'}];
  const draft=[{text:'A prescription was sent.',sources:[2]}];
  const check=(question,claims=draft,evidence=rows)=>WikiAnswers.offTopic(question,claims,evidence);
  assert.equal(check(q),true);
  assert.equal(check(q,[...draft,{text:'The visit was missed.',sources:[3]}],
    [...rows,{text:'Transportation costs prevented the trip.'}]),false);
  assert.equal(check(q,draft,[rows[0],{text:'Clinic attendance was affected by a missed ride.'}]),false);
  assert.equal(check(q,draft,[...rows,{text:'Transportation costs changed.'}]),false);
  assert.equal(check(q,draft,[{...rows[0],alias:'P1'},{...rows[1],alias:'P2'}]),false);
  assert.equal(check(q,[{text:'Clinic attendance changed.',sources:[2]}]),false);
  assert.equal(check('Transportation? Transportation!'),false);
  assert.equal(check('What did the patient report during this visit?'),false);
  assert.equal(check('Any headaches?'),false);
  assert.equal(check(''),false);
  assert.equal(check(q,[]),false);
  assert.equal(check(q,draft,[]),false);
  assert.equal(check(q,[{text:'Missing source.',sources:[99]}]),false);
  assert.equal(WikiAnswers.offTopic(),false);
});

test('sends only display evidence and the question, keeping targets and credentials out of the body', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => reply(JSON.stringify({ claims: [claim] })));
  assert.deepEqual(await ask(), [claim]);
  assert.equal(mock.mock.callCount(), 1);
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(String(url), 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(options.method, 'POST');
  assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + apiKey);
  assert.doesNotMatch(options.body, /never-send|unit-test-only-key|"target"/);
  const payload = JSON.parse(options.body);
  assert.equal(payload.model, 'openrouter/free');
  const messages = payload.messages.map(m => m.content).join('\n');
  assert.ok(messages.includes(question));
  for (const { date, kind, text } of evidence) {
    for (const value of [date, kind, text]) assert.ok(messages.includes(value));
  }
});

test('accepts a JSON fence with one-based references and an explicit empty answer', async t => {
  const second = { text: 'LDL was 139 mg/dL.', sources: [2] };
  const fence = '\x60\x60\x60';
  const answers = [fence + 'json\n' + JSON.stringify({ claims: [second] }) + '\n' + fence, '{"claims":[]}'];
  t.mock.method(globalThis, 'fetch', async () => reply(answers.shift()));
  assert.deepEqual(await ask(), [second]);
  assert.deepEqual(await ask(), []);
});

test('rejects malformed answers, invalid references and numbers absent from cited evidence', async t => {
  let content;
  t.mock.method(globalThis, 'fetch', async () => reply(content));
  const invalid = [[], [0], [-1], [3], [1.5], [1, 99]].map(sources => ({ ...claim, sources }));
  invalid.push({ ...claim, text: 'LDL was 999 mg/dL.' }, { ...claim, text: 'LDL was 139 mg/dL.' });
  for (content of ['plain text', '{}', '{"claims":null}', ...invalid.map(x => JSON.stringify({ claims: [x] }))]) {
    await assert.rejects(ask(), 'Unexpectedly accepted ' + content);
  }
});

test('provider errors do not reveal response bodies, question, key or source text', async t => {
  const leak = 'untrusted-provider-body ' + apiKey + ' ' + question + ' ' + evidence[0].text;
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw Error(leak); });
  mock.mock.mockImplementationOnce(async () => Response.json({ error: { message: leak } }, { status: 403 }));
  for (let i = 0; i < 2; i++) {
    await assert.rejects(ask(), error => !/untrusted-provider-body|unit-test-only-key|most recent LDL|133 mg/.test(String(error)));
  }
});

test('no evidence or no usable key makes no request', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected request'); });
  for (const [rows, key] of [[[], apiKey], [evidence, ''], [evidence, '   ']]) {
    let answer;
    try { answer = await ask(rows, key); } catch { continue; }
    assert.deepEqual(answer, []);
  }
  assert.equal(mock.mock.callCount(), 0);
});

test('switching away can cancel an in-flight request', { timeout: 2000 }, async t => {
  const controller = new AbortController();
  let signal;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    signal = options.signal;
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      controller.abort();
      if (!signal.aborted) resolve(reply('{"claims":[]}'));
    });
  });
  await assert.rejects(ask(evidence, apiKey, controller.signal));
  assert.equal(signal?.aborted, true);
});

test('rejects changes to a signed measurement or its units',async t=>{
  const rows=[{kind:'Test',date:'',text:'Difference -3 mmol/L.'}];
  let text;
  t.mock.method(globalThis,'fetch',async()=>reply(JSON.stringify({claims:[{text,sources:[1]}]})));
  for(text of ['Difference 3 mmol/L.', 'Difference -3 mg/dL.', 'Difference 3 mg/dL.'])await assert.rejects(ask(rows));
  text='Difference -3 mmol/L.';assert.equal((await ask(rows))[0].text,text);
});

const {askSaved} = require('../backend/ask-saved.cjs');
const patient='Patient/local-id-never-send';
const reviewed=evidence.map(({date,kind,text})=>({date,kind,text,alias:'P1'}));
const targets=evidence.map((x,index)=>({...x,index,patient,name:'name-never-send',alias:'P1'}));
const approved={scope:'chart',question,evidence:reviewed};

test('the browser submits only reviewed excerpts and never receives the server credential',async t=>{
  const requests=[];
  let reads=0;
  const credentials={async read(){reads++;return apiKey;}};
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    requests.push(url);
    assert.doesNotMatch(opts.body,/never-send|unit-test-only-key|"target"/);
    if(url==='/api/ask-saved'){
      assert.equal(opts.method,'POST');
      assert.equal(opts.redirect,'error');
      assert.equal(opts.credentials,'omit');
      assert.equal(new Headers(opts.headers).has('authorization'),false);
      assert.deepEqual(JSON.parse(opts.body),approved);
      const result=await askSaved(JSON.parse(opts.body),credentials);
      assert.deepEqual(result,{claims:[claim]});
      return Response.json(result);
    }
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(opts.headers.Authorization,'Bearer '+apiKey);
    const {model,messages}=JSON.parse(opts.body);
    assert.equal(model,'openrouter/free');
    assert.deepEqual(JSON.parse(messages[1].content),{
      question,evidence:reviewed.map((r,i)=>({...r,number:i+1}))
    });
    return reply(JSON.stringify({claims:[claim],ignored:apiKey}));
  });
  assert.deepEqual(await WikiAnswers.askSaved(question,targets,patient),[claim]);
  assert.deepEqual(requests,['/api/ask-saved','https://openrouter.ai/api/v1/chat/completions']);
  assert.equal(reads,1);
});

test('malformed, unbounded, out-of-scope or parameterized relay requests never read a key',async t=>{
  let reads=0;
  const credentials={async read(){reads++;return apiKey;}};
  const mock=t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected request');});
  for(const part of [
    {scope:''},{scope:'library'},{scope:patient},{question:' '},{question:'x'.repeat(4097)},
    {url:'https://example.invalid/'},{model:'custom'},{key:apiKey},{messages:[]},
    {evidence:[]},{evidence:[null]},{evidence:[targets[0]]},
    ...[{alias:'P2'},{alias:patient},{kind:{}},{date:'2026-12-01 extra'},{text:[]},{text:' '},
      {text:'x'.repeat(4097)},{patient}].map(x=>({evidence:[{...reviewed[0],...x}]})),
    {evidence:Array(21).fill(reviewed[0])},
    {scope:'directory',evidence:Array(7).fill(reviewed[0])},
    {evidence:Array(9).fill({...reviewed[0],text:'x'.repeat(3000)})}
  ]) await assert.rejects(askSaved({...approved,...part},credentials),/^Error: request$/);
  assert.equal(reads,0);
  assert.equal(mock.mock.callCount(),0);
});

test('saved responses preserve alias boundaries and suppress malformed claims and sensitive failures',async t=>{
  const multi={...approved,scope:'directory',evidence:[reviewed[0],{...reviewed[1],alias:'P2'}]};
  let content;
  const mock=t.mock.method(globalThis,'fetch',async()=>reply(JSON.stringify({claims:content})));
  for(const read of [async()=>'',async()=>{throw Error(apiKey);}]){
    await assert.rejects(askSaved(multi,{read}),/^Error: credentials$/);
  }
  assert.equal(mock.mock.callCount(),0);
  const credentials={read:async()=>apiKey};
  content=[claim,{text:'LDL was 139 mg/dL.',sources:[2]}];
  assert.deepEqual(await askSaved(multi,credentials),{claims:content});
  for(content of [[{...claim,sources:[1,2]}],[{...claim,sources:[3]}],
    [{...claim,text:'LDL was 999 mg/dL.'}],[{...claim,text:apiKey}]]){
    await assert.rejects(askSaved(multi,credentials),/^Error: answer$/);
  }
  mock.mock.mockImplementationOnce(async()=>{throw Error(apiKey);});
  await assert.rejects(askSaved(multi,credentials),/^Error: answer$/);
  mock.mock.mockImplementationOnce(async()=>Response.json({error:apiKey},{status:401}));
  await assert.rejects(WikiAnswers.askSaved(question,targets,patient),err=>!String(err).includes(apiKey));
});

test('browser validates saved answer citations and excludes Library and mismatched chart rows',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({claims:[{...claim,sources:[0]}]}));
  await assert.rejects(WikiAnswers.askSaved(question,targets,''));
  await assert.rejects(WikiAnswers.askSaved(question,targets,'Patient/other'));
  await assert.rejects(WikiAnswers.askSaved(question,[targets[0],{...targets[1],patient:'Patient/other'}],null));
  assert.equal(mock.mock.callCount(),0);
  await assert.rejects(WikiAnswers.askSaved(question,targets,patient),/citation/);
  assert.equal(mock.mock.callCount(),1);
});

test('only locally configured answer forms use saved credentials and rendering sends nothing',async t=>{
  for(const file of ['wiki-text','ledger','measurements','graph','icons','views','ask-view'])require('../dist/'+file+'.js');
  const prior=globalThis.Portal;
  t.after(()=>{if(prior)globalThis.Portal=prior;else delete globalThis.Portal;});
  const mock=t.mock.method(globalThis,'fetch',async()=>{throw Error('Unexpected request');});
  const state={scope:patient,evidence:targets,targets};
  globalThis.Portal={staticMode:false};
  assert.match(AskView.form(state,question),/id="answer-key"/);
  state.keySaved=true;
  const form=AskView.form(state,question);
  assert.match(form,/saved OpenRouter key/);
  assert.match(form,/Generate answer/);
  assert.doesNotMatch(form,/answer-key|type="password"|unit-test-only-key/);
  assert.equal(AskView.form({...state,scope:''},question),'');
  globalThis.Portal.staticMode=true;
  assert.match(AskView.form(state,question),/id="answer-key"/);
  await assert.rejects(WikiAnswers.askSaved(question,targets,patient));
  assert.equal(mock.mock.callCount(),0);
});

test('a single dated test narrows the model preview without hiding ranked sources or moving citations',()=>{
  for(const file of ['wiki-text','ledger','measurements','graph','icons','views','ask-view'])require('../dist/'+file+'.js');
  function hit(id,name,date,value){
    return {pid:patient,kind:'fact',evidence:[{source:'Observation/'+id,id,kind:'Observation',date,
      text:name+' — '+value+' mg/dL'}]};
  }
  const data={hits:[hit('a','Total Cholesterol','2018-10-23',201),hit('b','HDL Cholesterol','2018-11-23',56),
    hit('c','Total Cholesterol','2018-11-23',173.81)]};
  const ask=q=>AskView.build(data,patient,q);
  const state=ask('What was my total cholesterol in November 2018?');
  assert.equal(state.list.length,3);
  assert.deepEqual(state.evidence.map(x=>state.targets[x.index].source),['Observation/c']);
  assert.equal(ask('What was my total cholesterol in December 2018?').evidence.length,0);
  assert.equal(ask('Compare total cholesterol in October and November 2018').evidence.length,3);
  assert.equal(ask('Total cholesterol on 2018-11-23').evidence[0].id,'c');
});
