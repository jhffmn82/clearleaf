'use strict';
// node backend/fast-index.cjs DBFILE [--follow] [--threads=3] [--wasm]
// Complements the server's head-of-queue worker by processing the other end.
// Both recheck ownership of the work inside a short SQLite write transaction.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { DatabaseSync } = require('node:sqlite');
const { setTimeout: sleep } = require('node:timers/promises');
const { encode, bucket } = require('./embed.cjs');
const model = require('../dist/wiki-vectors.js');

function cpu(threads, interpreter) {
  const supplied = path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
  const python = interpreter || process.env.CLEARLEAF_PYTHON ||
    (fs.existsSync(supplied) ? supplied : process.platform === 'win32' ? 'python' : 'python3');
  const child = spawn(python, ['-I', '-B', path.join(__dirname, 'fast-index.py'), String(threads)], {
    windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, OPENBLAS_NUM_THREADS: '1', MKL_NUM_THREADS: '1', OMP_NUM_THREADS: String(threads) }
  });
  let pending, closed = false;
  function close() {
    if (closed) return;
    closed = true;
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(Error('Native CPU worker unavailable'));
      pending = undefined;
    }
    child.stdin.destroy();
    if (child.exitCode === null) child.kill();
  }
  child.once('error', close);
  child.once('exit', close);
  child.stdin.on('error', close);
  const reader = createInterface({ input: child.stdout });
  reader.on('error', close);
  reader.on('line', line => {
    if (!pending) return close();
    const { size, resolve, reject, timer } = pending;
    clearTimeout(timer);
    pending = undefined;
    try {
      const bytes = Buffer.from(line, 'base64');
      if (bytes.length !== size * 384 * 4) throw Error('Unexpected native output size');
      const data = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
      const result = [];
      for (let i = 0; i < size; ++i) {
        const row = data.subarray(i * 384, (i + 1) * 384);
        const norm = Math.hypot(...row);
        if (!Number.isFinite(norm) || !norm) throw Error('Invalid native vector');
        for (let j = 0; j < row.length; j++) row[j] /= norm;
        result.push(row);
      }
      resolve(result);
    } catch (err) { reject(err); }
  });
  function run(rows) {
    return new Promise((resolve, reject) => {
      if (closed || pending) return reject(Error('Native worker not ready'));
      pending = { size: rows.length, resolve, reject, timer: setTimeout(close, 45000) };
      child.stdin.write(JSON.stringify(rows) + '\n');
    });
  }
  return { run, close };
}

async function encoder(options) {
  // This initializes the existing tokenizer and the WASM fallback. A short
  // local calibration checks both the CLS output and ordering on this CPU.
  const sample = ['Annual checkup', 'LDL cholesterol 120 mg/dL', 'No allergy documented.'];
  const reference = await encode(sample);
  const threads = Math.min(os.availableParallelism(), options.threads || 3);
  if (!Number.isInteger(threads) || threads < 1 || threads > 8) throw Error('Expected 1 to 8 CPU threads');
  let native, calibration;
  function fallback() {
    native?.close();
    native = undefined;
  }
  if (!options.wasm) {
    try {
      native = cpu(threads, options.python);
      const rows = await native.run(sample.map(text => model.windows(text)[0]));
      calibration = Math.min(...rows.map((v, i) => v.reduce((s, x, j) => s + x * reference[i][j], 0)));
      if (!(calibration >= 0.98)) fallback();
    } catch { fallback(); }
  }
  async function fill(entries) {
    entries.sort((a, b) => a.tokens.length - b.tokens.length);
    for (let i = 0; i < entries.length;) {
      const length = entries[i].tokens.length;
      let count = native ? Math.min(48, Math.floor(1024 / length)) : length <= 64 ? 8 : 4;
      count = Math.min(count, entries.length - i);
      while (count > 1 && entries[i + count - 1].tokens.length > length * 1.25 + 3) count--;
      const rows = entries.slice(i, i + count).map(x => x.tokens);
      let vectors;
      if (native) {
        try { vectors = await native.run(rows); }
        catch { fallback(); continue; }
      } else vectors = await model.embed(rows);
      for (const vector of vectors) {
        if (vector.length !== 384 || !vector.every(Number.isFinite)) throw Error('Invalid embedding');
        const entry = entries[i++];
        entry.vector = Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
        entry.bucket = bucket(vector);
      }
    }
  }
  return { fill, close: fallback, get mode() { return native ? 'native' : 'wasm'; }, calibration };
}

function openQueue(filename, options = {}) {
  if (!fs.statSync(filename).isFile()) throw Error('Expected an existing Clearleaf database');
  const limit = options.limit ?? 512;
  if (!Number.isInteger(limit) || limit < 1 || limit > 2048) throw Error('Invalid record batch size');
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=20000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
  let engine, busy = false;
  const next = db.prepare('SELECT r.id,r.kind,r.body,EXISTS(SELECT 1 FROM vec_row v WHERE v.record_id=r.id) AS done ' +
    'FROM embedding_queue q CROSS JOIN record r ON r.id=q.record_id ORDER BY q.record_id DESC LIMIT ?');
  // Exact token IDs, including CLS/SEP, are the cache key. The bundled
  // vocabulary fits in unsigned 16-bit integers. Only the first vector's
  // row ID is retained. Its removal also removes this cache entry.
  db.exec('CREATE TABLE IF NOT EXISTS fast_bge_v1(' +
    'tokens BLOB PRIMARY KEY, vec_id INTEGER UNIQUE NOT NULL REFERENCES vec_row(id) ON DELETE CASCADE) WITHOUT ROWID');
  const lookup = db.prepare('SELECT v.vector,v.bucket FROM fast_bge_v1 c JOIN vec_row v ON v.id=c.vec_id WHERE c.tokens=?');
  const cache = db.prepare('INSERT OR IGNORE INTO fast_bge_v1(tokens,vec_id) VALUES (?,?)');
  const current = db.prepare('SELECT r.kind,r.body,EXISTS(SELECT 1 FROM vec_row v WHERE v.record_id=r.id) AS done ' +
    'FROM embedding_queue q JOIN record r ON r.id=q.record_id WHERE q.record_id=?');
  const insert = db.prepare('INSERT INTO vec_row(record_id,vector,bucket) VALUES (?,?,?)');
  const done = db.prepare('DELETE FROM embedding_queue WHERE record_id=?');
  const pending = db.prepare('SELECT count(*) n FROM embedding_queue');

  async function drain() {
    if (busy) throw Error('Queue is already draining');
    busy = true;
    try {
      const records = [];
      let chars = 0;
      for (const row of next.iterate(limit)) {
        records.push(row);
        chars += row.body.length;
        if (chars >= 512000) break;
      }
      if (!records.length) return null;
      if (!engine) engine = await encoder(options);
      const inputs = new Map(), missing = [];
      let windows = 0;
      for (const row of records) {
        if (row.done) continue;
        row.entries = [];
        for (const part of model.passages({ kind: row.kind, text: row.body })) {
          for (const tokens of model.windows(part)) {
            const key = Buffer.from(Uint16Array.from(tokens).buffer);
            const id = key.toString('base64');
            let entry = inputs.get(id);
            if (!entry) {
              const found = lookup.get(key);
              entry = { key, tokens, ...found };
              if (!found) missing.push(entry);
              inputs.set(id, entry);
            }
            windows++;
            row.entries.push(entry);
          }
        }
      }
      // No read or write transaction stays open while the model runs.
      await engine.fill(missing);
      const stats = { records: 0, vectors: 0, encoded: missing.length, reused: windows - missing.length,
        mode: engine.mode, calibration: engine.calibration };
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of records) {
          const now = current.get(row.id);
          if (!now || now.kind !== row.kind || now.body !== row.body) continue;
          if (!now.done) {
            if (!row.entries) continue;
            for (const entry of row.entries) {
              const saved = insert.run(row.id, entry.vector, entry.bucket);
              if (!entry.persisted) {
                cache.run(entry.key, saved.lastInsertRowid);
                entry.persisted = true;
              }
              stats.vectors++;
            }
          }
          done.run(row.id);
          stats.records++;
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return stats;
    } finally { busy = false; }
  }
  return {
    drain, pending: () => pending.get().n,
    close() { engine?.close(); db.close(); }
  };
}

async function main([filename, ...args]) {
  if (!filename || args.some(x => !/^(--follow|--wasm|--threads=[1-8])$/.test(x))) {
    throw Error('Usage: node backend/fast-index.cjs DBFILE [--follow] [--wasm] [--threads=3]');
  }
  const follow = args.includes('--follow');
  const threads = Number(args.find(x => x.startsWith('--threads='))?.slice(10) || 3);
  const q = openQueue(filename, { threads, wasm: args.includes('--wasm') });
  let stopping = false, previous = 0, start = Date.now(), active = false;
  const total = { records: 0, vectors: 0, encoded: 0, reused: 0 };
  process.on('SIGINT', () => { stopping = true; });
  process.on('SIGTERM', () => { stopping = true; });
  try {
    while (!stopping) {
      const disk = fs.statfsSync(filename);
      if (disk.bavail * disk.bsize < 640 * 1024 ** 2) throw Error('Paused with less than 640 MiB available. Free space and restart.');
      const result = await q.drain();
      if (result) {
        for (const k of Object.keys(total)) total[k] += result[k];
        active = true;
      }
      const now = Date.now();
      if (!previous || (active && (!result || now - previous > 5000))) {
        console.log(JSON.stringify({ ...total, pending: q.pending(), mode: result?.mode || 'idle',
          elapsedSeconds: Math.round((now - start) / 1000) }));
        previous = now;
      }
      if (!result) {
        if (!follow) break;
        active = false;
        await sleep(500);
      }
    }
  } finally { q.close(); }
}
module.exports = { openQueue };
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error('Fast indexing stopped.', error.message);
  process.exitCode = 1;
});
