'use strict';
// ThreadAtlas vector sidecar. One local CPU session serves indexing and queries.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setImmediate: yieldTurn } = require('node:timers/promises');
const model = require('../dist/wiki-vectors.js');
const vendor = path.resolve(__dirname, '../dist/vendor');
let loaded, pending = Promise.resolve();

async function ready() {
  if (!loaded) {
    const ort = require(path.join(vendor, 'ort.wasm.min.js'));
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = pathToFileURL(vendor + path.sep).href;
    const read = name => fs.readFileSync(path.join(vendor, name));
    loaded = model.initialize(ort, read('vocab.txt'), read('encoder.onnx')).catch(error => {
      loaded = undefined;
      throw error;
    });
  }
  return loaded;
}

function bucket(vector) {
  let bits = 0;
  for (let i = 0; i < 12; i++) if (vector[i] >= 0) bits |= 1 << i;
  return bits;
}

// Sort by length to limit padding. Release the session after each small batch
// so interactive queries can run while a large document is still indexing.
async function run(batches) {
  const work = [];
  const result = batches.map(group => new Array(group.length));
  batches.forEach((group, i) => group.forEach((tokens, j) => work.push({ i, j, tokens })));
  work.sort((a, b) => a.tokens.length - b.tokens.length);
  for (let start = 0; start < work.length;) {
    const batch = work.slice(start, start + (work[start].tokens.length <= 64 ? 8 : 4));
    const task = pending.then(() => model.embed(batch.map(item => item.tokens)));
    pending = task.then(() => {}, () => {});
    const vectors = await task;
    batch.forEach(({ i, j }, index) => {
      const v = vectors[index];
      if (v.length !== 384 || !v.every(Number.isFinite)) throw Error('Invalid BGE output');
      result[i][j] = v;
    });
    start += batch.length;
    await yieldTurn();
  }
  return result;
}

// One vector per supplied model input. Only the IPC query path adds a prefix.
async function encode(texts) {
  if (!Array.isArray(texts) || texts.some(t => typeof t !== 'string')) throw TypeError('Expected strings');
  if (!texts.length) return [];
  await ready();
  return (await run(texts.map(text => model.windows(text, true)))).map(rows => rows[0]);
}

// Runtime-only document embeddings. Keep every window of long sentences.
async function encodeSentences(texts) {
  if (!texts.length) return [];
  await ready();
  return run(texts.map(text => model.windows(text)));
}

// Keep the transaction short. A record can disappear while the model runs.
function openQueue(filename) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  const next = db.prepare('SELECT r.id, r.kind, r.body FROM embedding_queue q JOIN record r ON r.id=q.record_id ORDER BY q.record_id LIMIT 24');
  const current = db.prepare('SELECT r.kind,r.body FROM embedding_queue q JOIN record r ON r.id=q.record_id WHERE q.record_id=?');
  const exists = db.prepare('SELECT 1 FROM vec_row WHERE record_id=? LIMIT 1');
  const save = db.prepare('INSERT INTO vec_row(record_id,vector,bucket) VALUES(?,?,?)');
  const done = db.prepare('DELETE FROM embedding_queue WHERE record_id=?');
  async function drain() {
    const records = next.all();
    if (!records.length) return false;
    const todo = records.filter(r => !exists.get(r.id));
    const vectors = new Map();
    if (todo.length) {
      await ready();
      const batches = todo.map(r => {
        const parts = model.passages({ text: r.body, kind: r.kind });
        return parts.flatMap(part => model.windows(part));
      });
      const encoded = await run(batches);
      todo.forEach((r, i) => vectors.set(r.id, encoded[i]));
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of records) {
        const now = current.get(r.id);
        if (!now || now.body !== r.body || now.kind !== r.kind) continue;
        if (!exists.get(r.id)) {
          if (!vectors.has(r.id)) continue;
          for (const v of vectors.get(r.id)) {
            save.run(r.id, Buffer.from(v.buffer, v.byteOffset, v.byteLength), bucket(v));
          }
        }
        done.run(r.id);
      }
      db.exec('COMMIT');
      return true;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return { drain, close: () => db.close() };
}

function worker(filename) {
  const queue = openQueue(filename);
  async function poll() {
    let busy = false;
    try { busy = await queue.drain(); }
    catch { console.error('Embedding batch failed. Retrying queued records.'); }
    setTimeout(poll, busy ? 0 : 500);
  }
  function stop() {
    queue.close();
    process.exit(0);
  }
  process.on('disconnect', stop);
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('message', async message => {
    const { id, question } = message || {};
    if (typeof question !== 'string') return;
    let reply;
    try {
      const [vector] = await encode([model.PROMPT + question.trim()]);
      reply = { id, vector: Array.from(vector) };
    } catch {
      reply = { id, error: 'Question embedding unavailable.' };
    }
    if (process.connected) process.send(reply, () => {});
  });
  poll();
}

module.exports = { encode, encodeSentences, bucket, openQueue };
if (require.main === module) {
  if (!process.argv[2]) throw Error('Usage: node backend/embed.cjs DBFILE');
  worker(process.argv[2]);
}
