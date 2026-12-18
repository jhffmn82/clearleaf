// Local retrieval with Xenova/bge-small-en-v1.5 and ONNX Runtime Web.
// Fixed model assets are the only downloads. No record or question leaves this page.
(() => {
  'use strict';
  const PROMPT = 'Represent this sentence for searching relevant passages: ';
  const MAX_TOKENS = 256, CONTENT = MAX_TOKENS - 2, OVERLAP = 48;
  const cache = new Map();
  let model;
  let pending = Promise.resolve();
  let patient = new AbortController();

  function clear() {
    // A synchronous WASM call can finish, but its result must never reach a new chart.
    patient.abort();
    patient = new AbortController();
    cache.clear();
  }

  function unpack(encoded) {
    if (!encoded) throw Error('Missing packaged search asset.');
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(encoded);
    const data = atob(encoded);
    const bytes = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
    return bytes;
  }

  async function createModel(ort, words, weights) {
    const lines = new TextDecoder().decode(words).trimEnd().split(/\r?\n/);
    const vocab = new Map(lines.map((word, id) => [word, id]));
    if (vocab.get('[PAD]') !== 0 || vocab.get('[SEP]') !== 102) throw Error('Invalid search vocabulary.');
    const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] });
    return { ort, session, vocab };
  }

  async function loadModel() {
    const ort = globalThis.ort;
    if (!ort) throw Error('Search runtime unavailable.');
    const wasm = ort.env.wasm;
    wasm.numThreads = 1;
    wasm.proxy = false;
    const packed = globalThis.WikiAssets;
    const base = new URL('./vendor/', location.href);
    const blobs = [];

    async function read(name) {
      if (packed) return unpack(packed[name]);
      const response = await fetch(new URL(name, base), {
        mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer'
      });
      if (!response.ok) throw Error('Local search assets unavailable.');
      return new Uint8Array(await response.arrayBuffer());
    }

    function objectURL(name, type) {
      const url = URL.createObjectURL(new Blob([unpack(packed[name])], { type }));
      blobs.push(url);
      return url;
    }

    try {
      // A portable HTML file has no fetchable sibling files. Give the runtime
      // explicit URLs for both the module and the WebAssembly it imports.
      wasm.wasmPaths = packed ? {
        mjs: objectURL('ort-wasm-simd-threaded.mjs', 'text/javascript'),
        wasm: objectURL('ort-wasm-simd-threaded.wasm', 'application/wasm')
      } : base.href;
      const [words, weights] = await Promise.all([read('vocab.txt'), read('encoder.onnx')]);
      return await createModel(ort, words, weights);
    } finally {
      for (const url of blobs) URL.revokeObjectURL(url);
    }
  }

  // BERT uncased WordPiece. Match the longest prefix, then continuations marked
  // with ##. A word that cannot be fully segmented becomes one unknown token.
  function pieces(word, vocab) {
    if (vocab.has(word)) return [vocab.get(word)];
    const chars = Array.from(word), ids = [];
    if (chars.length > 100) return [vocab.get('[UNK]')];
    let start = 0;
    while (start < chars.length) {
      let end = chars.length;
      const prefix = start ? '##' : '';
      while (end > start) {
        const piece = prefix + chars.slice(start, end).join('');
        if (vocab.has(piece)) {
          ids.push(vocab.get(piece));
          break;
        }
        end--;
      }
      if (end === start) return [vocab.get('[UNK]')];
      start = end;
    }
    return ids;
  }

  // Reserve one position each for CLS and SEP. A long record is never cut
  // at a character offset. Adjacent windows share 48 WordPieces so a phrase
  // straddling a boundary has context on both sides in the next window.
  function windows(text, question = false) {
    const { vocab } = model;
    const words = text.replace(/\s/g, ' ').replace(/[\p{C}\uFFFD]/gu, '')
      .toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
      .replace(/([\p{P}\p{Script=Han}\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E])/gu, ' $1 ')
      .trim().split(/\s+/);
    const ids = [], rows = [];
    for (const word of words) {
      ids.push(...pieces(word, vocab));
      if (question && ids.length >= CONTENT) break;
    }
    for (let start = 0; ; start += CONTENT - OVERLAP) {
      rows.push([vocab.get('[CLS]'), ...ids.slice(start, start + CONTENT), vocab.get('[SEP]')]);
      if (question || start + CONTENT >= ids.length) return rows;
    }
  }

  // ThreadAtlas indexes each sentence of a cell or abstract independently.
  // Keep decimals together. Repeated sentences need only one embedding.
  function passages(record) {
    const text = typeof record?.text === 'string' ? record.text : '';
    const parts = record?.kind === 'cell' || record?.kind === 'abstract'
      ? text.split(/[\r\n]+|(?<=[.!?;])\s+/u) : [text];
    return parts.map(part => part.trim().replace(/\s+/g, ' ')).filter(Boolean);
  }

  async function embed(batch) {
    const { ort, session } = model;
    const width = Math.max(...batch.map(tokens => tokens.length));
    const dims = [batch.length, width];
    const ids = new BigInt64Array(batch.length * width);
    const mask = new BigInt64Array(ids.length);
    batch.forEach((tokens, i) => {
      ids.set(tokens.map(BigInt), i * width);
      mask.fill(1n, i * width, i * width + tokens.length);
    });
    const tensor = data => new ort.Tensor('int64', data, dims);
    const feeds = {
      input_ids: tensor(ids), attention_mask: tensor(mask),
      token_type_ids: tensor(new BigInt64Array(ids.length))
    };
    let output;
    try {
      output = (await session.run(feeds)).last_hidden_state;
      const size = output.dims[2], data = output.data;
      return batch.map((_, row) => {
        // BGE uses the first token's last hidden state, L2 normalized.
        // https://huggingface.co/BAAI/bge-small-en-v1.5
        const offset = row * width * size;
        const cls = data.subarray(offset, offset + size);
        const norm = Math.hypot(...cls);
        if (!Number.isFinite(norm) || norm === 0) throw Error('Invalid search embedding.');
        return cls.map(x => x / norm);
      });
    } finally {
      output?.dispose();
      for (const input of Object.values(feeds)) input.dispose();
    }
  }

  async function search(question, passagesByRecord, onProgress, signal) {
    signal.throwIfAborted();
    const unique = new Set(passagesByRecord.flat());
    const missing = [...unique].filter(text => !cache.has(text));
    let done = unique.size - missing.length;
    onProgress?.(done, unique.size);
    if (!unique.size) return passagesByRecord.map(() => 0);
    signal.throwIfAborted();
    model ??= await loadModel();
    signal.throwIfAborted();

    // Keep padding small by batching similar lengths. Small chunks also let
    // the UI repaint and switch charts between synchronous WASM runs.
    const todo = [];
    for (const text of missing) {
      const rows = windows(text);
      const entry = { text, remaining: rows.length, vectors: [] };
      for (const tokens of rows) todo.push({ entry, tokens });
    }
    todo.sort((a, b) => a.tokens.length - b.tokens.length);
    for (let i = 0; i < todo.length;) {
      signal.throwIfAborted();
      const group = todo.slice(i, i + (todo[i].tokens.length <= 64 ? 8 : 4));
      const vectors = await embed(group.map(item => item.tokens));
      signal.throwIfAborted();
      // Cache a passage only once all its windows succeeded. An interrupted
      // search must not make a partial vector set look complete on retry.
      group.forEach(({ entry }, j) => {
        entry.vectors.push(vectors[j]);
        if (--entry.remaining === 0) {
          cache.set(entry.text, entry.vectors);
          done++;
        }
      });
      i += group.length;
      onProgress?.(done, unique.size);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    // The retrieval prefix belongs to the question only. Do not cache questions.
    const [query] = await embed(windows(PROMPT + question, true));
    signal.throwIfAborted();
    // A record scores as its strongest sentence or window, in input order.
    const scores = new Map();
    for (const text of unique) {
      let best = -1;
      for (const vector of cache.get(text)) {
        let dot = 0;
        for (let j = 0; j < vector.length; j++) dot += vector[j] * query[j];
        best = Math.max(best, dot);
      }
      scores.set(text, Math.min(1, best));
    }
    return passagesByRecord.map(parts => {
      let best = -1;
      for (const part of parts) best = Math.max(best, scores.get(part));
      return parts.length ? best : 0;
    });
  }

  async function score(question, records, onProgress) {
    if (typeof question !== 'string' || !question.trim()) throw Error('Enter a question.');
    const query = question.trim().replace(/\s+/g, ' '), texts = records.map(passages);
    const { signal } = patient;
    // Serialize work on the one runtime. A failed request cannot block a retry.
    const task = pending.then(() => search(query, texts, onProgress, signal));
    pending = task.then(() => {}, () => {});
    return task;
  }

  // The SQLite worker supplies the same local assets through Node's filesystem.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      async initialize(ort, words, weights) { model = await createModel(ort, words, weights); },
      passages, windows, embed, PROMPT
    };
  } else {
    globalThis.WikiVectors = { score, clear };
  }
})();
