'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const reranker = require('../dist/reranker.js');
const question = 'What was my blood pressure?';
const texts = [
  'The patient was vaccinated against influenza.',
  'Weight was 155 pounds.',
  'Blood pressure recorded as 125/73 mmHg at annual examination.',
  'LDL cholesterol measured 84 mg/dL.',
  'The patient has a skin reaction to latex gloves.',
  'Follow-up in two weeks.'
];

test('the bundled cross-encoder returns 20 finite local logits in input order', async t => {
  const network = t.mock.method(globalThis, 'fetch', async () => { throw Error('Unexpected request'); });
  assert.equal(globalThis.PatientReranker, reranker);
  const input = [...texts, ...Array.from({ length: 13 }, (_, i) => 'Visit ' + i + ' for dental care.'), texts[1]];
  const scores = await reranker.score(question, input);
  assert.ok(Array.isArray(scores));
  assert.equal(scores.length, 20);
  assert.ok(scores.every(Number.isFinite));
  assert.equal(scores[1], scores[19]);
  assert.equal(scores.indexOf(Math.max(...scores)), 2);
  assert.ok(Math.min(...scores) < -1, 'return raw logits');
  const next = await reranker.score('Are there any allergies to latex?', texts);
  assert.equal(next.indexOf(Math.max(...next)), 4);
  assert.equal(network.mock.callCount(), 0);
});

test('cancellation rejects active and queued work without blocking the next chart', async () => {
  const controller = new AbortController();
  const first = reranker.score(question, texts, controller.signal);
  const second = reranker.score('What was discussed?', texts, controller.signal);
  setTimeout(() => controller.abort(), 0);
  await Promise.all([first, second].map(task => assert.rejects(task, { name: 'AbortError' })));
  await assert.rejects(reranker.score(question, texts, controller.signal), { name: 'AbortError' });
  await assert.rejects(reranker.score(' ', texts), /question/);
  await assert.rejects(reranker.score(question, [{}]), TypeError);
  assert.deepEqual(await reranker.score(question, []), []);
  assert.ok(Number.isFinite((await reranker.score(question, texts.slice(0, 1)))[0]));
});

test('the Pages build reads only two same-origin assets and scores BERT pairs with real WASM', async () => {
  const file = name => require.resolve('../docs/' + name);
  const reads = [], seen = [];
  const ort = require(file('vendor/ort.wasm.min.js'));
  const env = {
    location: { href: pathToFileURL(file('index.html')).href + '?state=private' },
    URL, TextDecoder, Uint8Array, BigInt64Array, setTimeout,
    async fetch(url, options) {
      const name = ['vocab.txt', 'reranker.onnx'].find(n => pathToFileURL(file('vendor/' + n)).href === url.href);
      assert.ok(name);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.mode, 'same-origin');
      assert.equal(options.redirect, 'error');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(options.body, undefined);
      reads.push(name);
      return new Response(fs.readFileSync(file('vendor/' + name)));
    },
    ort: { env: ort.env, Tensor: ort.Tensor, InferenceSession: {
      async create(...args) {
        const session = await ort.InferenceSession.create(...args);
        return { async run(feeds) {
          const [rows, width] = feeds.input_ids.dims;
          for (let i = 0; i < rows; i++) {
            const row = tensor => Array.from(tensor.data.slice(i * width, (i + 1) * width), Number);
            const ids = row(feeds.input_ids), mask = row(feeds.attention_mask), types = row(feeds.token_type_ids);
            const length = mask.filter(Boolean).length;
            assert.equal(ids[0], 101);
            assert.equal(ids[length - 1], 102);
            assert.equal(types.indexOf(1), ids.indexOf(102) + 1);
            assert.ok(types.slice(types.indexOf(1), length).every(x => x === 1));
            assert.ok(ids.slice(length).every(x => x === 0));
            assert.ok(types.slice(length).every(x => x === 0));
            seen.push(length);
          }
          return session.run(feeds);
        } };
      }
    } }
  };
  vm.runInNewContext(fs.readFileSync(file('reranker.js'), 'utf8'), env);
  assert.deepEqual(reads, []);
  const scores = await env.PatientReranker.score(question, texts);
  assert.equal(scores.indexOf(Math.max(...scores)), 2);
  await env.PatientReranker.score('question '.repeat(110), ['visit '.repeat(400)]);
  assert.equal(seen.at(-1), 256);
  assert.deepEqual(reads.sort(), ['reranker.onnx', 'vocab.txt']);
});
