'use strict';
// Exercise the shipped ONNX model, tokenizer, and runtime with synthetic text.
// These tests use local files only. Browser Content Security Policy and blob
// imports still need a browser smoke test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const dist = path.resolve(__dirname, '../dist');
const file = name => path.join(dist, 'vendor', name);
const source = fs.readFileSync(path.join(dist, 'wiki-vectors.js'), 'utf8');
const ort = require(file('ort.wasm.min.js'));

function runtime(portable, inspect) {
  const assets = ['encoder.onnx', 'vocab.txt', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];
  const reads = [], created = [], revoked = [];
  // Node imports an .mjs by file URL. Verify both generated blobs correspond
  // to their actual local assets before using those files as stand-ins.
  class LocalURL extends URL {
    static createObjectURL(blob) {
      const name = {
        'text/javascript': 'ort-wasm-simd-threaded.mjs',
        'application/wasm': 'ort-wasm-simd-threaded.wasm'
      }[blob.type];
      assert.ok(name);
      assert.equal(blob.size, fs.statSync(file(name)).size);
      const url = pathToFileURL(file(name)).href;
      created.push({ name, url, blob });
      return url;
    }
    static revokeObjectURL(url) { revoked.push(url); }
  }
  const env = {
    URL: LocalURL, location: { href: pathToFileURL(path.join(dist, 'index.html')).href },
    ort, TextDecoder, Uint8Array, BigInt64Array, atob, Blob, AbortController, setTimeout,
    async fetch(url, options) {
      assert.equal(portable, false, 'Portable searches should never use fetch');
      const name = assets.find(asset => url.href === pathToFileURL(file(asset)).href);
      assert.ok(name, 'Only fixed assets are permitted');
      assert.equal(options.mode, 'same-origin');
      reads.push(name);
      return new Response(fs.readFileSync(file(name)));
    }
  };
  if (inspect) {
    env.ort = { env: ort.env, Tensor: ort.Tensor, InferenceSession: {
      async create(...args) {
        const session = await ort.InferenceSession.create(...args);
        return { async run(feeds) {
          const output = await session.run(feeds);
          inspect(feeds, output.last_hidden_state);
          return output;
        } };
      }
    } };
  }
  if (portable) env.WikiAssets = Object.fromEntries(assets.map(name => [name, fs.readFileSync(file(name), 'base64')]));
  vm.runInNewContext(source, env, { filename: 'wiki-vectors.js' });
  return { vectors: env.WikiVectors, reads, created, revoked };
}

const records = [
  'Blood pressure, 131 / 72 mmHg at a checkup.',
  'The patient weighs 72 kilograms.',
  'Medication refill: Albuterol inhaler.',
  'Vaccines: influenza shot administered.',
  'Hemoglobin A1c 5.9 percent. Blood glucose was tested.',
  'Blood pressure, 131 / 72 mmHg at a checkup.',
  '',
  'Adverse reaction to latex, hives, allergy.',
  'Knee pain worsens during exercise.',
  'The patient will return in two weeks for a follow-up assessment.',
  'Patient had a routine dental cleaning two weeks ago.'
].map(text => ({ text }));

test('Packaged BGE ranks the relevant excerpts, keeps original order and caches duplicate passages', async () => {
  const { vectors, created, revoked, reads } = runtime(true);
  for (const [question, expected] of [
    ['What was my blood pressure?', 0],
    ['What injections or immunizations were given?', 3],
    ['What do my blood sugar tests say?', 4],
    ['Did they prescribe medicine?', 2],
    ['Any allergies or reactions to latex?', 7]
  ]) {
    const progress = [];
    const scores = await vectors.score(question, records, (done, total) => progress.push([done, total]));
    assert.equal(scores.length, records.length);
    assert.ok(scores.every(n => Number.isFinite(n) && n >= -1 && n <= 1));
    assert.equal(scores[0], scores[5], 'Repeated text gets an identical score');
    assert.equal(scores[6], 0, 'An empty excerpt does not get an embedding');
    assert.equal(scores.indexOf(Math.max(...scores)), expected, question);
    assert.deepEqual(progress.at(-1), [9, 9]);
    if (expected === 0) {
      assert.deepEqual(progress[0], [0, 9]);
      assert.ok(progress.some(([done]) => done > 0 && done < 9));
    } else assert.deepEqual(progress, [[9, 9]]);
  }
  assert.deepEqual(reads, []);
  assert.equal(created.length, 2);
  for (const { blob, name, url } of created) {
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), fs.readFileSync(file(name)));
    assert.ok(revoked.includes(url));
  }
  const progress = [];
  await vectors.score('What was discussed?', [...records, { text: 'Synthetic routine checkup' }],
    (done, total) => progress.push([done, total]));
  assert.deepEqual(progress, [[9, 10], [10, 10]]);
  vectors.clear();
});

test('Local assets are the only requests. A chart change cancels active and queued work and clears patient vectors', async () => {
  const { vectors, reads, created } = runtime(false);
  await assert.rejects(vectors.score(' ', records), /question/i);
  assert.equal((await vectors.score('Anything?', [])).length, 0);
  assert.equal(reads.length, 0);
  const first = vectors.score('Old chart', records, (done, total) => {
    if (done > 0 && done < total) vectors.clear();
  });
  const queued = vectors.score('Another question about the old chart', records);
  await Promise.all([first, queued].map(task => assert.rejects(task, { name: 'AbortError' })));
  const progress = [];
  const scores = await vectors.score('Any allergies or reactions to latex?', records, (n, total) => progress.push([n, total]));
  assert.deepEqual(progress[0], [0, 9]);
  assert.deepEqual(progress.at(-1), [9, 9]);
  assert.equal(scores.indexOf(Math.max(...scores)), 7);
  assert.deepEqual(reads.sort(), ['encoder.onnx', 'vocab.txt']);
  assert.deepEqual(created, []);
  vectors.clear();
});

test('long records cover every WordPiece with overlap and score as the strongest actual BGE window', async () => {
  const vocab = fs.readFileSync(file('vocab.txt'), 'utf8').split(/\r?\n/);
  const calls = [];
  const { vectors } = runtime(false, (feeds, output) => {
    const [count, width, dim] = output.dims;
    for (let i = 0; i < count; i++) {
      const offset = i * width;
      const words = Array.from(feeds.input_ids.data.slice(offset, offset + width), id => vocab[Number(id)])
        .filter(word => word !== '[PAD]');
      const cls = output.data.slice(offset * dim, offset * dim + dim);
      const norm = Math.hypot(...cls);
      calls.push({ words, vector: cls.map(x => x / norm) });
    }
  });
  // Four full windows then a tail with 48 repeated tokens and the only relevant sentence.
  const text = 'walking '.repeat(872) + 'The patient has a severe allergy to latex. Avoid latex gloves.';
  const question = 'Any allergies or reactions to latex?';
  const rows = [{ text, kind: 'fact' }, { text, kind: 'abstract' }, { text, kind: 'chunk' }];
  const scores = await vectors.score(question, rows);
  assert.ok(text.length > 4096);
  const query = calls.pop();
  assert.deepEqual(query.words.slice(0, 5), ['[CLS]', 'represent', 'this', 'sentence', 'for']);
  const windows = calls.filter(c => c.words[1] === 'walking');
  const full = windows.filter(c => c.words.length === 256);
  assert.equal(full.length, 8); // full text and the abstract's first sentence, four windows each
  const tail = windows.find(c => c.words.length < 256 && c.words.includes('avoid'));
  assert.ok(tail);
  assert.equal(tail.words.filter(w => w === 'walking').length, 48);
  assert.equal(tail.words.at(-1), '[SEP]');
  const similarity = ({ vector }) => vector.reduce((sum, v, i) => sum + v * query.vector[i], 0);
  const best = Math.max(...full.map(similarity), similarity(tail));
  assert.ok(similarity(tail) > Math.max(...full.map(similarity)));
  assert.ok(Math.abs(scores[0] - best) < 1e-6);
  assert.equal(scores[0], scores[2]);
  calls.length = 0;
  await vectors.score('Another question', rows);
  assert.equal(calls.length, 1, 'Only the new question should need embedding');
  vectors.clear();
});

test('cell and abstract rows reuse claim vectors and take the maximum, preserving decimal values', async () => {
  const { vectors } = runtime(false);
  const claims = ['Weight recorded as 73.5 kg.', 'Blood pressure 110/70 mmHg.', 'Routine eye exam.'];
  const rows = [...claims.map(text => ({ text, kind: 'fact' })),
    { kind: 'cell', text: claims.join(' ') }, { kind: 'abstract', text: claims.join('\n') }];
  const progress = [];
  const result = await vectors.score('What was my blood pressure?', rows, (n, total) => progress.push([n, total]));
  assert.deepEqual(progress.at(-1), [3, 3]);
  assert.equal(result[3], Math.max(...result.slice(0, 3)));
  assert.equal(result[4], result[3]);
  assert.equal(result[3], result[1]);
  vectors.clear();
});
