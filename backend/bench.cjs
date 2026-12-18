'use strict';

// This command never opens a supplied database. Each run creates one empty,
// temporary Store, closes it, then removes its own files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { Store } = require('./store.cjs');

const CHARTS = 2_000, BATCH = 50, PAGE = 30;
const first = 'Ava Caleb Daria Elena Ethan Ezra Felix Giselle Henry Isla Jade Julia Kai Liam Lily Luca Maya Miles Naomi Nina Nolan Omar Owen Priya Quinn Ravi Rosa Sofia Theo Uma Vera Zoe'.split(' ');
const last = 'Adams Baker Brooks Chen Cruz Davis Diaz Ellis Evans Foster Green Hall Hayes Hill Jones Kim King Lane Lee Li Lopez Miller Morris Nelson Ortiz Patel Perez Reed Rivera Ross Silva Singh Smith Stone Taylor Tran Wang West Wilson Wood Yang Young'.split(' ');
const pid = n => 'B' + String(n).padStart(7, '0');
const ms = t => +(performance.now() - t).toFixed(3);
const report = (step, values) => console.log(JSON.stringify({ step, ...values }));
const mb = bytes => +(bytes / 1e6).toFixed(2);

function chart(n) {
  const id = pid(n), subject = { reference: 'Patient/' + id };
  const encounter = { reference: 'Encounter/v-' + id };
  const date = '2026-05-' + String(n % 28 + 1).padStart(2, '0');
  const name = first[n % first.length] + ' ' + last[Math.floor(n / first.length) % last.length];
  return [
    { resourceType: 'Patient', id, name: [{ text: name }], birthDate: '1989-03-11' },
    { resourceType: 'Encounter', id: 'v-' + id, subject, status: 'finished',
      class: { code: 'AMB' }, type: [{ text: 'Wellness visit' }], period: { start: date } },
    { resourceType: 'Note', id: 'n-' + id, subject, encounter, title: 'Visit summary', date,
      text: 'No cough reported. Pulse ' + (60 + n % 25) + ' bpm. Follow up in six months.' }
  ];
}

// Extra rows exercise the actual directory table, sort index and FTS triggers.
// They deliberately have no encounters, source ledger or vector index.
function scaffold(db, start, total) {
  const statement = db.prepare(
    "WITH RECURSIVE seq(n) AS (VALUES ($from) UNION ALL SELECT n+1 FROM seq WHERE n<$to), " +
    "people AS MATERIALIZED (SELECT printf('B%07d',n) AS id," +
    " json_extract($first,'$['||((n / 31250) % $nf)||']') || ' ' || char(65+n%26) || '. ' ||" +
    " json_extract($last,'$['||((n / 744) % $nl)||']') AS person," +
    " printf('%04d-%02d-%02d',1945+n%60,1+(n/60)%12,1+n%28) AS dob FROM seq) " +
    "INSERT INTO patient(pid,name,sort_name,birth,visits,documents,latest,generated,raw) " +
    "SELECT 'Patient/'||id,person,lower(person),dob,0,0,'',0," +
    " json_object('resourceType','Patient','id',id,'name',json_array(json_object('text',person)),'birthDate',dob) FROM people"
  );
  // Bind counters as SQLite INTEGERs, including JSON array subscripts.
  const params = { first: JSON.stringify(first), last: JSON.stringify(last), nf: BigInt(first.length), nl: BigInt(last.length) };
  return function* batches() {
    for (let from = start; from <= total; from += 10_000) {
      const to = Math.min(from + 9_999, total);
      statement.run({ ...params, from: BigInt(from), to: BigInt(to) });
      yield to;
    }
  };
}

async function measure(store, name, args, samples, expectRows = true) {
  const times = [];
  let page;
  for (let i = 0; i <= samples; i++) {
    const start = performance.now();
    page = await store.directory({ q: '', after: '', limit: PAGE, ...args });
    const elapsed = ms(start);
    if (i) times.push(elapsed); // One untimed warm-up for each query shape.
    assert.ok(Array.isArray(page.items) && page.items.length <= PAGE);
    assert.equal(page.items.length > 0, expectRows, name);
  }
  times.sort((a, b) => a - b);
  const percentile = value => times[Math.ceil(value * times.length) - 1];
  report(name, { samples, returned: page.items.length, total: page.total, medianMs: percentile(.5), p95Ms: percentile(.95) });
  return page;
}

async function run() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--million')) throw Error('Use node backend/bench.cjs [--million]');
  const total = args.length ? 1_000_000 : CHARTS;
  const project = path.resolve(__dirname, '..');
  const base = path.dirname(project);
  const scratch = path.basename(base) === 'work' ? base : path.join(project, 'work');
  fs.mkdirSync(scratch, { recursive: true });
  const root = fs.realpathSync(scratch);
  const available = fs.statfsSync(root);
  assert.ok(available.bavail * available.bsize > 700_000_000, 'Insufficient free space for benchmark');
  const temp = fs.mkdtempSync(path.join(root, 'clearleaf-bench-'));
  const file = path.join(temp, 'test.sqlite');
  let store, peak = 0;
  const disk = () => {
    const bytes = fs.readdirSync(temp).reduce((sum, item) => sum + fs.statSync(path.join(temp, item)).size, 0);
    peak = Math.max(peak, bytes);
    assert.ok(bytes < 625_000_000, 'Temporary disk safety limit reached');
    return bytes;
  };
  try {
    const start = performance.now();
    store = new Store(file);
    const db = store.db;
    const pageSize = db.prepare('PRAGMA page_size').get().page_size;
    // Leave room for WAL and journal files within the temporary disk budget.
    db.exec('PRAGMA max_page_count=' + Math.floor(525_000_000 / pageSize) +
      '; PRAGMA journal_size_limit=8000000; PRAGMA wal_autocheckpoint=1500; PRAGMA temp_store=MEMORY;');
    const count = () => db.prepare('SELECT count(*) AS n FROM patient').get().n;
    assert.equal(count(), 0);
    report('runtime', { node: process.version, platform: process.platform, arch: process.arch,
      sqlite: db.prepare('SELECT sqlite_version() AS v').get().v, total });
    const ingestStart = performance.now();
    for (let n = 1; n <= CHARTS; n += BATCH) {
      await store.ingest(Array.from({ length: BATCH }, (_, i) => chart(n + i)).flat());
      disk();
    }
    const ingestMs = ms(ingestStart);
    assert.equal(count(), CHARTS);
    const linked = db.prepare('SELECT count(*) AS n FROM patient WHERE visits=1 AND documents=1').get().n;
    assert.equal(linked, CHARTS);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    report('ingest', { charts: CHARTS, linked, batchCharts: BATCH, resources: CHARTS * 3, ingestMs, dbMB: mb(disk()) });
    if (total > CHARTS) {
      const buildStart = performance.now();
      const batches = scaffold(db, CHARTS + 1, total);
      for (const to of batches()) {
        disk();
        if ((to - CHARTS) % 250_000 === 0) report('progress', { patients: to, elapsedMs: ms(buildStart), dbAndWalMB: mb(disk()) });
      }
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      report('scaffold', { directoryOnly: total - CHARTS, elapsedMs: ms(buildStart), dbMB: mb(disk()) });
    }
    assert.equal(count(), total);
    assert.equal(db.prepare('SELECT count(*) AS n FROM patient_search').get().n, total);
    const a = await measure(store, 'first page', {}, 20);
    assert.ok(a.next, 'Missing continuation cursor');
    const b = await measure(store, 'second page', { after: a.next }, 20);
    assert.equal(a.items.length, PAGE);
    assert.equal(b.items.length, PAGE);
    assert.equal(new Set([...a.items, ...b.items].map(x => x.pid ?? x.key ?? x.id)).size, 2 * PAGE);
    await measure(store, 'name search', { q: 'Ava Nelson' }, 20);
    await measure(store, 'id search', { q: pid(total) }, 20);
    await measure(store, 'no match', { q: 'Unlistedxyz' }, 20, false);
    report('complete', { patients: total, elapsedMs: ms(start), peakSampledDiskMB: mb(peak), peakRssMB: mb(process.resourceUsage().maxRSS * 1024) });
  } finally {
    if (typeof store?.close === 'function') await store.close();
    else store?.db?.close();
    // Only delete the newly created database and SQLite's own sidecars.
    assert.equal(path.dirname(fs.realpathSync(temp)), root);
    assert.ok(path.basename(temp).startsWith('clearleaf-bench-'));
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      if (fs.existsSync(file + suffix)) fs.unlinkSync(file + suffix);
    }
    fs.rmdirSync(temp);
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
