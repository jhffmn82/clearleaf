// MS MARCO MiniLM-L6-v2. Score a question and a candidate together, locally.
// Keep the model across requests. Never cache questions, passages or scores.
(() => {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const LIMIT = 256, QUESTION_LIMIT = 96;
  let model, pending = Promise.resolve();

  async function load() {
    const ort = node ? require('./vendor/ort.wasm.min.js') : globalThis.ort;
    if (!ort) throw Error('Reranking runtime unavailable.');
    const base = node ? require('node:url').pathToFileURL(__dirname + '/vendor/')
      : new URL('./vendor/', location.href);
    async function read(name) {
      const url = new URL(name, base);
      if (node) return require('node:fs/promises').readFile(url);
      const response = await fetch(url, {
        mode: 'same-origin', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'
      });
      if (!response.ok) throw Error('Local reranking assets unavailable.');
      return new Uint8Array(await response.arrayBuffer());
    }
    const [words, weights] = await Promise.all([read('vocab.txt'), read('reranker.onnx')]);
    const lines = new TextDecoder().decode(words).trimEnd().split(/\r?\n/);
    const vocab = new Map(lines.map((token, id) => [token, id]));
    if (vocab.get('[PAD]') !== 0 || vocab.get('[UNK]') !== 100 ||
        vocab.get('[CLS]') !== 101 || vocab.get('[SEP]') !== 102) {
      throw Error('Invalid reranking vocabulary.');
    }
    Object.assign(ort.env.wasm, { numThreads: 1, proxy: false, wasmPaths: base.href });
    const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] });
    return { ort, session, vocab };
  }

  // The two models share the BERT uncased vocabulary. Use greedy WordPiece
  // segmentation and replace the entire word if any continuation is unknown.
  function tokenize(text, limit, vocab) {
    const words = text.replace(/\s/g, ' ').replace(/[\p{C}\uFFFD]/gu, '')
      .toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
      .replace(/([\p{P}\p{Script=Han}\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E])/gu, ' $1 ')
      .match(/\S+/gu) || [];
    const ids = [];
    for (const word of words) {
      if (ids.length >= limit) break;
      if (vocab.has(word)) {
        ids.push(vocab.get(word));
        continue;
      }
      const chars = Array.from(word);
      if (chars.length > 100) {
        ids.push(100);
        continue;
      }
      const before = ids.length;
      for (let start = 0; start < chars.length;) {
        let end = chars.length, id;
        while (end > start) {
          id = vocab.get((start ? '##' : '') + chars.slice(start, end).join(''));
          if (id !== undefined) break;
          end--;
        }
        if (id === undefined) {
          ids.length = before;
          ids.push(100);
          break;
        }
        ids.push(id);
        start = end;
      }
    }
    return ids.slice(0, limit);
  }

  async function run({ ort, session }, batch, boundary) {
    const width = Math.max(...batch.map(row => row.tokens.length));
    const ids = new BigInt64Array(batch.length * width);
    const mask = new BigInt64Array(ids.length), types = new BigInt64Array(ids.length);
    batch.forEach(({ tokens }, i) => {
      const offset = i * width;
      ids.set(tokens.map(BigInt), offset);
      mask.fill(1n, offset, offset + tokens.length);
      // Segment 0 is [CLS] question [SEP], segment 1 is passage [SEP].
      types.fill(1n, offset + boundary, offset + tokens.length);
    });
    const tensor = data => new ort.Tensor('int64', data, [batch.length, width]);
    const feeds = { input_ids: tensor(ids), attention_mask: tensor(mask), token_type_ids: tensor(types) };
    let logits;
    try {
      ({ logits } = await session.run(feeds));
      const scores = Array.from(logits.data);
      if (scores.length !== batch.length || !scores.every(Number.isFinite)) {
        throw Error('Invalid reranking output.');
      }
      return scores;
    } finally {
      logits?.dispose();
      for (const input of Object.values(feeds)) input.dispose();
    }
  }

  async function rank(question, texts, signal) {
    signal?.throwIfAborted();
    model ??= await load();
    signal?.throwIfAborted();
    const prefix = [101, ...tokenize(question, QUESTION_LIMIT, model.vocab), 102];
    const unique = new Map();
    for (const text of texts) {
      if (unique.has(text)) continue;
      const tokens = [...prefix, ...tokenize(text, LIMIT - prefix.length - 1, model.vocab), 102];
      unique.set(text, { tokens });
    }
    const work = [...unique.values()].sort((a, b) => a.tokens.length - b.tokens.length);
    for (let i = 0; i < work.length;) {
      signal?.throwIfAborted();
      const batch = work.slice(i, i + (work[i].tokens.length <= 64 ? 4 : 2));
      const scores = await run(model, batch, prefix.length);
      batch.forEach((row, j) => { row.score = scores[j]; });
      i += batch.length;
      // Allow chart changes to interrupt between synchronous WASM calls.
      if (i < work.length) await new Promise(resolve => setTimeout(resolve, 0));
    }
    signal?.throwIfAborted();
    return texts.map(text => unique.get(text).score);
  }

  async function score(question, texts, signal) {
    signal?.throwIfAborted();
    if (typeof question !== 'string' || !question.trim()) throw Error('Enter a question.');
    if (!Array.isArray(texts) || texts.some(text => typeof text !== 'string')) {
      throw TypeError('Expected a list of excerpts.');
    }
    if (!texts.length) return [];
    const input = texts.slice();
    const task = pending.then(() => rank(question, input, signal));
    pending = task.then(() => {}, () => {});
    return task;
  }
  globalThis.PatientReranker = Object.freeze({ score });
  if (node) module.exports = globalThis.PatientReranker;
})();
