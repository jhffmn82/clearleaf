'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const worker = require.resolve('../backend/embed.cjs');
const { encode, bucket, openQueue } = require(worker);

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearleaf-embeddings-'));
  const file = path.join(dir, 'test.sqlite');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;' +
    'CREATE TABLE record(id INTEGER PRIMARY KEY AUTOINCREMENT, pid TEXT, kind TEXT, rid TEXT, body TEXT);' +
    'CREATE TABLE vec_row(id INTEGER PRIMARY KEY,record_id INTEGER REFERENCES record(id) ON DELETE CASCADE,vector BLOB,bucket INTEGER);' +
    'CREATE TABLE embedding_queue(record_id INTEGER PRIMARY KEY REFERENCES record(id) ON DELETE CASCADE);');
  const insert = (kind, body) => {
    const id = db.prepare('INSERT INTO record(kind,body) VALUES(?,?)').run(kind, body).lastInsertRowid;
    db.prepare('INSERT INTO embedding_queue VALUES (?)').run(id);
    return id;
  };
  const queue = () => db.prepare('SELECT count(*) AS n FROM embedding_queue').get().n;
  const rows = id => db.prepare('SELECT * FROM vec_row WHERE record_id=? ORDER BY id').all(id);
  const cleanup = () => {
    db.close();
    for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(file + suffix)) fs.unlinkSync(file + suffix);
    fs.rmdirSync(dir);
  };
  return { db, file, insert, queue, rows, cleanup };
}

function checkVector(v) {
  assert.ok(v instanceof Float32Array);
  assert.equal(v.length, 384);
  assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-5);
}

test('BGE returns ordered L2-normalized float vectors and low-bit-first buckets', async () => {
  assert.deepEqual(await encode([]), []);
  const [a, b, c] = await encode(['blood pressure', 'latex allergy', 'blood pressure']);
  [a, b, c].forEach(checkVector);
  assert.deepEqual(a, c);
  assert.notDeepEqual(a, b);
  const signs = new Float32Array(384).fill(-1);
  signs[0] = signs[3] = signs[11] = signs[13] = 1;
  assert.equal(bucket(signs), 1 + 8 + 2048);
});

test('an item removed during encoding cannot be resurrected, even after a new insert', async t => {
  const s = setup(t), q = openQueue(s.file);
  t.after(() => { q.close(); s.cleanup(); });
  const removed = s.insert('fact', 'An old record.');
  const pending = q.drain();
  s.db.prepare('DELETE FROM record WHERE id=?').run(removed);
  const newId = s.insert('fact', 'A new result.');
  await pending;
  assert.equal(s.rows(removed).length, 0);
  assert.equal(s.queue(), 1);
  await q.drain();
  assert.equal(s.rows(newId).length, 1);
  s.db.prepare('INSERT INTO embedding_queue VALUES (?)').run(newId);
  await q.drain();
  assert.equal(s.rows(newId).length, 1);
  assert.equal(s.queue(), 0);
});

test('the persistent worker stores all windows, polls again and answers prefixed IPC questions',
  { timeout: 60000 }, async t => {
    const s = setup(t);
    const cell = s.insert('cell', 'LDL was 135 mg/dL. Follow-up in April.');
    const fact = s.insert('fact', 'walking '.repeat(260) + 'Latex allergy.');
    const child = fork(worker, [s.file], { silent: true, windowsHide: true });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        const stopped = once(child, 'exit');
        if (child.connected) child.disconnect();
        else child.kill();
        await stopped;
      }
      s.cleanup();
    });
    const wait = async () => {
      for (let i = 0; i < 500 && s.queue(); i++) {
        assert.equal(child.exitCode, null);
        await delay(60);
      }
      assert.equal(s.queue(), 0);
    };
    const message = once(child, 'message');
    const question = 'What was my LDL?';
    child.send({ id: 'query-1', question });
    const [answer] = await message;
    assert.equal(answer.id, 'query-1');
    const [expected] = await encode(['Represent this sentence for searching relevant passages: ' + question]);
    assert.deepEqual(answer.vector, Array.from(expected));
    await wait();
    assert.equal(s.rows(cell).length, 2);
    assert.equal(s.rows(fact).length, 2);
    for (const row of [...s.rows(cell), ...s.rows(fact)]) {
      const vector = new Float32Array(row.vector.slice().buffer);
      checkVector(vector);
      assert.equal(row.bucket, bucket(vector));
    }
    await delay(100);
    const later = s.insert('abstract', 'Updated record. Three symptoms.');
    await wait();
    assert.equal(s.rows(later).length, 2);
    s.db.prepare('DELETE FROM record WHERE id=?').run(later);
    assert.equal(s.rows(later).length, 0);
  });
