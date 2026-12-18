'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const original = globalThis.fetch;
globalThis.fetch = async () => { throw Error('No live network calls'); };
after(() => { globalThis.fetch = original; });
for (const file of ['wiki-text', 'measurements', 'graph', 'read-note']) require('../dist/' + file + '.js');

const day = '2026-12-12', key = 'fictional-test-key';
const quote = '🩺 Patient denies cough and fever.';
const text = 'Patient ID: id-123\r\nPatient name: Hidden. Name.\r\nEncounter ID: private-visit\r\n' +
  'Document date: 2026-12-12\r\n2026-10-03\r\n' + quote + '\r\n2026-11-09\r\n' + quote;
const first = { start: text.indexOf(quote), end: text.indexOf(quote) + quote.length,
  quote, focus: 'cough', category: 'conditions', subject: 'patient', assertion: 'negated', date: '2026-10-03' };
const second = { ...first, start: text.lastIndexOf(quote), end: text.lastIndexOf(quote) + quote.length, date: '2026-11-09' };
const reply = (data, finish_reason = 'stop') => Response.json({
  choices: [{ message: { content: JSON.stringify(data) }, finish_reason }]
});

test('server revalidation preserves both occurrences, multiple focuses and only local dates', () => {
  const fever = { ...first, focus: 'fever' };
  const rows = [second, fever, { ...first, date: '1900-02-01', title: 'invented' }, first];
  const before = structuredClone(rows);
  const valid = ReadNote.validate(text, day, rows);
  assert.deepEqual(valid, [first, fever, second]);
  assert.deepEqual(ReadNote.validate(text, day, valid), valid);
  assert.deepEqual(before, rows);
  for (const row of valid) assert.equal(text.slice(row.start, row.end), row.quote);
});

test('rejects metadata, forged offsets, shortened quotes, nonverbatim focus and unknown labels', () => {
  const header = 'Patient ID: id-123';
  const bad = [
    { start: 0, end: header.length, quote: header, focus: 'id-123' },
    { start: first.start + 1 }, { end: first.end - 1 }, { start: String(first.start) },
    { start: text.indexOf('cough'), quote: 'cough and fever.' }, { quote: 'Patient has cough.' },
    { focus: 'coughing' }, { focus: 'ough' }, { focus: '' }, { focus: 'fever and cough' },
    { assertion: 'diagnosed' }, { subject: 'doctor' }, { category: '__proto__' }
  ];
  assert.deepEqual(ReadNote.validate(text, day, [null, ...bad.map(b => ({ ...first, ...b }))]), []);
  const lab = 'A1c was 5.3%.';
  const entry = { ...first, start: 0, end: lab.length, quote: lab, focus: '5', category: 'results' };
  assert.deepEqual(ReadNote.validate(lab, day, [entry]), []);
  assert.equal(ReadNote.validate(lab, '', [{ ...entry, focus: '5.3%' }])[0].date, '');
});

test('one opt-in request excludes headers and maps returned ordinals to the correct sentence', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => reply({ entries: [
    { ...first, sentence: 2, date: '2099-01-01' },
    { ...first, sentence: 1, focus: 'invented' }, { ...first, sentence: 0 }
  ] }));
  assert.deepEqual(await ReadNote.extract(text, day, key), [second]);
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(options.headers.Authorization, 'Bearer ' + key);
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.doesNotMatch(options.body, /id-123|Hidden|private-visit|fictional-test-key/);
  const body = JSON.parse(options.body);
  assert.equal(body.model, 'openrouter/free');
  assert.equal(body.response_format.type, 'json_object');
  assert.deepEqual(JSON.parse(body.messages[1].content).sentences, [{ sentence: 1, quote }, { sentence: 2, quote }]);
});

test('rejects oversize notes without truncation and does not send empty inputs or secrets', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => reply({ entries: [] }));
  await assert.rejects(ReadNote.extract('a'.repeat(16001), day, key), /16,000/);
  await assert.rejects(ReadNote.extract(quote, day, '  '), /key/i);
  await assert.rejects(ReadNote.extract('Key ' + key, day, key), /credentials/i);
  assert.deepEqual(await ReadNote.extract('Patient ID: abc', day, key), []);
  assert.equal(request.mock.callCount(), 0);
  assert.deepEqual(await ReadNote.extract(quote, day, key), []);
  assert.equal(request.mock.callCount(), 1);
});

test('bad JSON, truncated replies and network failures do not leak input or retry', async t => {
  const calls = [
    () => reply({ entries: [] }, 'length'), () => reply({ entries: [{ ...first, sentence: 9 }] }),
    () => Response.json({ choices: [{ message: { content: 'Not JSON: ' + key } }] }),
    () => new Response(quote + key, { status: 429 }), () => { throw Error(quote + key); }
  ];
  const request = t.mock.method(globalThis, 'fetch', async () => calls.shift()());
  for (let i = 1; i <= 5; i++) {
    await assert.rejects(ReadNote.extract(text, day, key), error => !/fictional-test-key|cough/.test(error.message));
    assert.equal(request.mock.callCount(), i);
  }
});

const sent = options => JSON.parse(JSON.parse(options.body).messages[1].content).sentences;
const mention = (source, focus) => ({ ...source, focus, category: 'results', subject: 'patient', assertion: 'documented' });

test('process reads beyond 16k, disambiguates repeated sentences and reports the actual models used', async t => {
  const sentence = 'LDL measured 126 mg/dL.';
  const body = 'Patient name: Hidden\n2026-08-09\n' + (sentence + '\n').repeat(750);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const rows = sent(options);
    assert.doesNotMatch(options.body, /Hidden|fictional-test-key/);
    assert.ok(rows.reduce((sum, row) => sum + row.quote.length, 0) <= 3200);
    const entries = rows.map(row => mention(row, '126 mg/dL'));
    const model = ++calls === 1 ? undefined : 'mock/provider-1:free';
    return Response.json({ model, choices: [{ message: { content: JSON.stringify({ entries }) } }] });
  });
  const result = await ReadNote.process(body, day, key);
  assert.ok(calls > 5);
  assert.equal(result.requests, calls);
  assert.deepEqual(result.models, ['openrouter/free', 'mock/provider-1:free']);
  assert.equal(result.entries.length, 750);
  assert.equal(new Set(result.entries.map(e => e.start)).size, 750);
  for (const e of result.entries) {
    assert.equal(e.date, '2026-08-09');
    assert.equal(body.slice(e.start, e.end), sentence);
  }
  assert.deepEqual(ReadNote.validate(body, day, result.entries), result.entries);
});

test('oversized fragments keep the entire original sentence and split safely across surrogate pairs', async t => {
  const body = '2026-02-01\n' + 'a'.repeat(3199) + '🩺' + 'b'.repeat(4000) + ' LDL 130 mg/dL.';
  const fragments = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const rows = sent(options);
    const entries = [], skipped = [];
    for (const row of rows) {
      fragments.push(row.quote);
      if (row.quote.includes('LDL')) entries.push(mention(row, 'LDL 130 mg/dL'));
      else skipped.push(row.sentence);
    }
    return reply({ entries, skipped });
  });
  const result = await ReadNote.process(body, day, key);
  assert.ok(fragments.every(s => s.length <= 3200 && s.isWellFormed()));
  assert.equal(fragments.join(''), body.slice(11));
  assert.equal(result.entries.length, 1);
  assert.deepEqual(result.entries[0], { start: 11, end: body.length, quote: body.slice(11),
    focus: 'LDL 130 mg/dL', category: 'results', subject: 'patient', assertion: 'documented', date: '2026-02-01' });
});

test('process rejects partial replies, missing acknowledgments and forged classifications', async t => {
  const row = { ...first, sentence: 1 };
  const answers = [
    { entries: [row] }, { entries: [row, { ...row, focus: 'invented' }], skipped: [2] },
    { entries: [row], skipped: [1, 2] }, { entries: [{ ...row, quote: 'cough' }], skipped: [2] },
    { entries: [{ ...row, subject: 'unknown' }], skipped: [2] }
  ];
  t.mock.method(globalThis, 'fetch', async () => reply(answers.shift()));
  while (answers.length) {
    await assert.rejects(ReadNote.process(text, day, key), { code: 'validation', batch: 1, requests: 1 });
  }
});

test('process stops at the first failed batch with sanitized error metadata', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    if (++calls === 2) return new Response('secret provider message ' + key, { status: 429 });
    return reply({ entries: sent(options).map(row => mention(row, 'LDL')) });
  });
  await assert.rejects(ReadNote.process('LDL 135 mg/dL.\n'.repeat(900), day, key), error => {
    assert.equal(error.code, 'provider');
    assert.equal(error.status, 429);
    assert.equal(error.batch, 2);
    assert.equal(error.requests, 2);
    assert.equal(error.entries, undefined);
    assert.doesNotMatch(error.message, /fictional-test-key|secret provider|135/);
    return true;
  });
  assert.equal(calls, 2);
  assert.deepEqual(await ReadNote.process('Patient ID: abc', day, key), { entries: [], models: [], requests: 0 });
});
