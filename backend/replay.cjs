'use strict';

// Replay each event independently. No existing store, seeding, SMART or AI API.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { Store } = require('./store.cjs');
const project = path.resolve(__dirname, '..');
const now = () => performance.now();
const ms = start => +(now() - start).toFixed(1);
const digest = obj => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');
const report = (step, values) => console.log(JSON.stringify({ step, ...values }));
const seeds = [7, 19, 42, 101, 2718, 31415, 880301, 20261217];
const syntheticId = 'Patient/example123';

function fixtures() {
  const read = name => fs.readFileSync(path.join(project, 'examples', name), 'utf8');
  const list = WikiExamples.flatMap(chart => [chart.patient, ...chart.resources]);
  const duplicate = list.find(r => r.resourceType === 'DocumentReference');
  assert.ok(duplicate);
  for (const file of ['01-report.json', '02-visit-and-result.json', '03-corrected-result.json']) {
    list.push(...Ledger.parse(read(file)));
  }
  list.push(
    { resourceType: 'Note', title: 'Unassigned paperwork', text: read('04-library-note.txt') },
    { resourceType: 'Note', title: 'ID only', text: 'Patient ID: example123\r\n2026-10-28 Review scheduled.\r\nNo cough reported.' },
    duplicate
  );
  return { list, duplicate };
}

// Reproducible Fisher-Yates shuffle using a nonzero xorshift32 seed.
function shuffle(list, seed) {
  let x = seed;
  const order = list.slice();
  for (let i = order.length - 1; i > 0; i--) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const j = Math.floor((x >>> 0) / 4294967296 * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function duplicateState(db) {
  return digest(['patient', 'resource', 'record', 'graph_node', 'wiki_dirty', 'embedding_queue', 'counts'].map(table =>
    db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()));
}

function replay(store, order, duplicate) {
  const start = now();
  let seen = false, ignored = 0, revised = 0, added = 0;
  for (const r of order) {
    const before = r === duplicate && seen ? duplicateState(store.db) : '';
    // input normalizes a single text note, then calls ingest once for it.
    const result = r.resourceType === 'Note' ? store.input([r]) : store.ingest([r]);
    if (before) {
      assert.equal(result.ignored, 1);
      assert.equal(duplicateState(store.db), before, 'Duplicate changed the stored state');
    }
    if (r === duplicate) seen = true;
    ignored += result.ignored;
    added += result.added;
    revised += result.revised;
  }
  assert.equal(ignored, 1);
  assert.equal(revised, 1);
  assert.equal(added, order.length - 2);
  return ms(start);
}

function sourceText(raw) { return SourceBody.read(raw); }

function verify(store) {
  const db = store.db;
  const patients = db.prepare('SELECT * FROM patient ORDER BY pid').all();
  const expected = [syntheticId, ...WikiExamples.map(c => 'Patient/' + c.patient.id)].sort();
  assert.deepEqual(patients.map(p => p.pid), expected);
  assert.deepEqual(patients.filter(p => p.generated).map(p => p.pid), [syntheticId]);
  const resources = new Map();
  for (const { key, pid, snapshot } of db.prepare('SELECT * FROM resource ORDER BY key').all()) {
    const row = JSON.parse(snapshot);
    assert.equal(row.key, key);
    for (const { raw } of row.versions) {
      const owner = raw.resourceType === 'Patient' ? key : (raw.subject || raw.patient)?.reference || '';
      assert.equal(pid, owner, 'Patient mismatch for ' + key);
      if (raw.resourceType === 'Note') assert.equal(pid, raw.title === 'ID only' ? syntheticId : '');
    }
    resources.set(key, { pid, row });
  }
  const correction = resources.get('Observation/oct-ldl').row;
  assert.equal(correction.versions.length, 2);
  assert.equal(Ledger.raw(correction).valueQuantity.value, 136);
  assert.equal(correction.versions[1 - correction.current].raw.valueQuantity.value, 138);
  assert.equal([...resources.values()].filter(x => !x.pid).length, 1);

  const records = db.prepare('SELECT pid,rid,kind,body,bundle,edges,evidence FROM record ORDER BY pid,rid').all();
  const ids = new Set(records.map(r => r.pid + '\0' + r.rid));
  let edges = 0, citations = 0, quotes = 0;
  for (const r of records) {
    assert.equal(r.kind === 'abstract' ? r.bundle : resources.get(r.bundle)?.pid, r.pid);
    r.edges = JSON.parse(r.edges);
    for (const id of Object.values(r.edges).flat()) {
      assert.ok(ids.has(r.pid + '\0' + id), 'Missing or foreign edge ' + r.rid + ' -> ' + id);
      edges++;
    }
    r.evidence = JSON.parse(r.evidence);
    assert.ok(r.evidence.length, 'Missing source for ' + r.rid);
    for (const e of r.evidence) {
      const source = resources.get(e.source);
      assert.ok(source, 'Orphan citation ' + e.source);
      assert.equal(source.pid, r.pid, 'Citation outside selected patient');
      assert.equal(e.version, source.row.current, 'Stale version ' + e.source);
      const raw = source.row.versions[e.version].raw;
      if(e.start!==undefined&&r.kind==='fact')assert.fail('Unprocessed narratives must not create model facts');
      if (e.start !== undefined || e.end !== undefined) {
        const text = sourceText(raw);
        assert.ok(Number.isInteger(e.start) && Number.isInteger(e.end));
        assert.ok(e.start >= 0 && e.end > e.start && e.end <= text.length);
        assert.equal(text.slice(e.start, e.end), e.text, 'Quote mismatch in ' + e.id);
        quotes++;
      }
      if (e.id !== e.source) {
        const sourceIndex = Number(e.id.slice(e.source.length + 1));
        assert.equal(e.id, e.source + '#' + sourceIndex);
        const part = ChartGraph.describe(raw).parts[sourceIndex];
        assert.ok(part, 'Missing source item ' + e.id);
        assert.equal(part.text, e.text);
        assert.equal(part.start, e.start);
        assert.equal(part.end, e.end);
      }
      // Source version ordinals depend on arrival order. Validate above before
      // removing only this counter from the normalized comparison.
      delete e.version;
      citations++;
    }
  }
  assert.ok(edges && citations && quotes);
  return {
    patients: patients.length, resources: resources.size, records: records.length, edges, citations, quotes,
    correctionFirst: correction.current === 0, patientHash: digest(patients), recordHash: digest(records)
  };
}

async function publish(store, file, expected) {
  const db = store.db;
  assert.equal(db.prepare('SELECT count(*) AS n FROM wiki').get().n, 0);
  assert.equal(store.stats().pending, expected.records);
  const started = now();
  const queue = require('./embed.cjs').openQueue(file);
  let batches = 0;
  try {
    while (await queue.drain()) assert.ok(++batches <= expected.records);
  } finally {
    queue.close();
  }
  const embeddingMs = ms(started);
  assert.equal(store.stats().pending, 0);
  const vector = db.prepare('SELECT count(*) AS vectors, count(DISTINCT record_id) AS covered FROM vec_row').get();
  assert.equal(vector.covered, expected.records);
  report('embedded', { ...vector, batches, embeddingMs });
  const t = now();
  const result = await store.publish();
  const publishMs = ms(t);
  const pages = db.prepare('SELECT pid, count(*) AS n FROM wiki GROUP BY pid ORDER BY pid').all();
  assert.equal(result.waiting, 0);
  assert.equal(result.built, expected.patients);
  assert.deepEqual(pages.map(x => x.pid), db.prepare('SELECT pid FROM patient ORDER BY pid').all().map(x => x.pid));
  assert.ok(pages.every(page => page.n === 1));
  assert.deepEqual(verify(store), expected);
  report('published', { ...result, pages, publishMs });
  const wikiHash = () => digest(db.prepare('SELECT graph FROM wiki ORDER BY pid').all().map(row => row.graph));
  const before = wikiHash();
  const rebuildStart = now();
  const rebuilt = await store.rebuild();
  const rebuildMs = ms(rebuildStart);
  assert.equal(rebuilt.waiting, 0);
  assert.equal(rebuilt.built, expected.patients);
  assert.equal(wikiHash(), before, 'Rebuilt wiki content changed');
  report('rebuilt', { ...rebuilt, wikiHash: before, matched: true, rebuildMs });
}

async function main() {
  const start = now();
  const { list, duplicate } = fixtures();
  const parent = path.dirname(project);
  const scratch = path.basename(parent) === 'work' ? parent : path.join(project, 'work');
  fs.mkdirSync(scratch, { recursive: true });
  const root = fs.realpathSync(scratch);
  const dir = fs.mkdtempSync(path.join(root, 'clearleaf-replay-'));
  let baseline, reversed = 0;
  const permutations = new Set();
  try {
    for (const seed of [0, ...seeds]) {
      const file = path.join(dir, 'replay-' + seed + '.sqlite');
      const store = new Store(file);
      try {
        assert.equal(store.stats().patients, 0);
        const order = seed ? shuffle(list, seed) : list;
        permutations.add(digest(order));
        const ingestMs = replay(store, order, duplicate);
        const checked = verify(store);
        if (!seed) {
          baseline = checked;
          report('ordered', { events: order.length, ingestMs, ...checked });
        } else {
          assert.equal(checked.patientHash, baseline.patientHash, 'Patient rows differ for seed ' + seed);
          assert.equal(checked.recordHash, baseline.recordHash, 'Evidence graph differs for seed ' + seed);
          reversed += Number(checked.correctionFirst);
          report('shuffled', { seed, ingestMs, correctionFirst: checked.correctionFirst, matched: true });
        }
        if (seed === seeds.at(-1)) {
          await publish(store, file, checked);
          // Optional self-contained snapshot of the final shuffled run only.
          if (process.argv[2] === '--snapshot') {
            const out=path.resolve(process.argv[3]);
            if (fs.existsSync(out)) throw Error('Choose a new snapshot filename.');
            store.db.prepare('VACUUM INTO ?').run(out);
            report('snapshot',{seed,bytes:fs.statSync(out).size});
          }
        }
      } finally {
        store.close();
      }
    }
    assert.equal(permutations.size, seeds.length + 1);
    assert.ok(reversed > 0 && reversed < seeds.length);
    report('complete', { shuffled: seeds.length, correctionsArrivingFirst: reversed, elapsedMs: ms(start) });
  } finally {
    assert.equal(path.dirname(fs.realpathSync(dir)), root);
    assert.ok(path.basename(dir).startsWith('clearleaf-replay-'));
    for (const seed of [0, ...seeds]) {
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        const file = path.join(dir, 'replay-' + seed + '.sqlite' + suffix);
        if (fs.existsSync(file)) fs.unlinkSync(file);
      }
    }
    fs.rmdirSync(dir);
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
