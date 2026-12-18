'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const regular = require('../backend/embed.cjs');
const fast = require('../backend/fast-index.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearleaf-fast-'));
  const file = path.join(dir, 'test.sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;' +
    'CREATE TABLE record(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT,body TEXT);' +
    'CREATE TABLE vec_row(id INTEGER PRIMARY KEY,record_id INTEGER REFERENCES record(id) ON DELETE CASCADE,vector BLOB,bucket INTEGER);' +
    'CREATE INDEX vector_record ON vec_row(record_id);' +
    'CREATE TABLE embedding_queue(record_id INTEGER PRIMARY KEY REFERENCES record(id) ON DELETE CASCADE);' +
    'CREATE TRIGGER record_ai AFTER INSERT ON record BEGIN INSERT INTO embedding_queue VALUES(new.id); END;');
  const add = db.prepare('INSERT INTO record(kind,body) VALUES(?,?)');
  const read = db.prepare('SELECT vector,bucket FROM vec_row WHERE record_id=? ORDER BY id');
  let q;
  function start(worker = fast, options = {}) {
    q?.close();
    q = worker.openQueue(file, options);
    return q;
  }
  function vectors(id) {
    return read.all(id).map(row => {
      const v = new Float32Array(row.vector.slice().buffer);
      assert.equal(v.length, 384);
      assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-5);
      assert.equal(regular.bucket(v), row.bucket);
      return v;
    });
  }
  t.after(() => {
    q?.close();
    db.close();
    for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(file + ext)) fs.unlinkSync(file + ext);
    fs.rmdirSync(dir);
  });
  return { db, file, start, vectors, insert: (kind, text) => add.run(kind, text).lastInsertRowid };
}

test('fast and regular queues retain the same ordered sentence and window evidence', { timeout: 90000 }, async t => {
  const s = fixture(t);
  const data = [
    ['cell', 'Routine checkup.\nFollow-up visit. Routine checkup.'],
    ['fact', 'Blood pressure recorded at the visit.'],
    ['chunk', 'walking '.repeat(258) + 'Final observation.'],
    ['abstract', 'Routine checkup. Blood pressure recorded at the visit.']
  ];
  const originals = data.map(row => s.insert(...row));
  const baseline = s.start(regular);
  await baseline.drain();
  const expected = originals.map(s.vectors);
  assert.deepEqual(expected.map(group => group.length), [3, 1, 2, 2]);

  const updated = data.map(row => s.insert(...row));
  const q = s.start();
  const result = await q.drain();
  assert.equal(result.records, 4);
  assert.equal(result.vectors, 8);
  assert.equal(result.encoded, 5);
  assert.equal(result.reused, 3);
  assert.equal(q.pending(), 0);
  const sims = [];
  updated.forEach((id, i) => {
    const rows = s.vectors(id);
    assert.equal(rows.length, expected[i].length);
    rows.forEach((v, j) => {
      const sim = v.reduce((sum, x, k) => sum + x * expected[i][j][k], 0);
      sims.push(sim);
      // Dynamic quantization depends on padding, batch contents and CPU.
      assert.ok(sim > 0.96, 'vector drift or reordering, cosine ' + sim);
    });
  });
  t.diagnostic(result.mode + ' · lowest paired cosine ' + Math.min(...sims).toFixed(5));
});

test('cache survives restart and deduplicates exact token IDs while retaining every row', async t => {
  const s = fixture(t);
  const first = s.insert('fact', 'Routine checkup');
  const a = s.start(fast, { wasm: true });
  assert.equal((await a.drain()).encoded, 1);
  const b = s.start(fast, { wasm: true });
  const other = s.insert('chunk', 'ROUTINE    CHECKUP');
  const next = s.insert('fact', 'Routine checkup 2');
  const stats = await b.drain();
  assert.equal(stats.encoded, 1);
  assert.equal(stats.reused, 1);
  assert.deepEqual(s.vectors(first), s.vectors(other));
  assert.notDeepEqual(s.vectors(first), s.vectors(next));
  s.db.prepare('INSERT INTO embedding_queue VALUES(?)').run(first);
  assert.equal((await b.drain()).vectors, 0);
  assert.equal(s.vectors(first).length, 1);
  s.db.prepare('DELETE FROM record WHERE id=?').run(first);
  assert.equal(s.db.prepare('SELECT count(*) n FROM fast_bge_v1').get().n, 1);
  assert.equal(s.vectors(other).length, 1);
  assert.deepEqual(s.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('concurrent changes stay queued, and unavailable native inference falls back to WASM', async t => {
  const s = fixture(t);
  const first = s.insert('fact', 'First version.');
  const second = s.insert('fact', 'Old version.');
  const q = s.start(fast, { python: s.file + '.missing' });
  const pending = q.drain();
  s.db.prepare('DELETE FROM record WHERE id=?').run(first);
  s.db.prepare("UPDATE record SET body='Corrected.' WHERE id=?").run(second);
  const later = s.insert('fact', 'Arrived later.');
  const skipped = await pending;
  assert.equal(skipped.mode, 'wasm');
  assert.equal(skipped.records, 0);
  assert.equal(q.pending(), 2);
  assert.equal((await q.drain()).records, 2);
  assert.equal(s.vectors(first).length, 0);
  assert.equal(s.vectors(second).length, 1);
  assert.equal(s.vectors(later).length, 1);
  assert.equal(q.pending(), 0);
  assert.equal(await q.drain(), null);
});
