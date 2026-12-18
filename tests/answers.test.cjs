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
