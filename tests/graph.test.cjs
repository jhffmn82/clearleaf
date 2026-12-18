'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/ledger.js');
require('../dist/measurements.js');
require('../dist/wiki-text.js');
require('../dist/graph.js');
require('../dist/read-note.js');
require('../dist/wiki-sample.js');
const { build } = globalThis.ChartGraph;
const { ingest, raw } = globalThis.Ledger;
const ref = reference => ({ reference });
const person = id => ({ resourceType: 'Patient', id, name: [{ text: 'Same synthetic name' }] });
const p = 'Patient/a', q = 'Patient/b';
const resource = (resourceType, id, fields = {}) => ({ resourceType, id, subject: ref(p), ...fields });
const rowsFor = resources => ingest([], [person('a'), person('b'), ...resources]).rows;
const keys = nodes => nodes.map(n => n.key);
const edges = (graph, id) => graph.records.find(r => r.id === id).edges;

test('same-name charts reject foreign visit, diagnosis and report references in both directions', () => {
  const rows = rowsFor([
    resource('Encounter', 'a', { diagnosis: [{ condition: ref('Condition/b') }] }),
    resource('Encounter', 'b', { subject: ref(q) }),
    resource('Condition', 'b', { subject: ref(q), code: { text: 'Foreign chart' } }),
    resource('Observation', 'b', { subject: ref(q), encounter: ref('Encounter/a'), valueString: 'Foreign value' }),
    resource('DiagnosticReport', 'a', {
      encounter: ref('Encounter/b'), result: [ref('Observation/b')], conclusion: 'Report for A'
    })
  ]);
  const a = build(rows, p), b = build(rows, q);
  assert.equal(a.people.size, 2);
  assert.deepEqual(keys(a.sources).sort(), ['DiagnosticReport/a', 'Encounter/a']);
  assert.equal(a.nodes.get('DiagnosticReport/a').results.length, 0);
  assert.equal(a.nodes.get('DiagnosticReport/a').visits.length, 0);
  assert.equal(a.nodes.get('Encounter/a').linked.length, 0);
  assert.equal(edges(a, 'Encounter/a').conditions, undefined);
  assert.equal(b.nodes.get('Observation/b').visits.length, 0);
  assert.equal(a.records.some(r => r.text.includes('Foreign')), false);
  assert.equal(b.records.some(r => r.text.includes('Report for A')), false);
});

test('unresolved references stay pending, cannot be reassigned by link, and resolve on patient arrival', () => {
  const rows = rowsFor([
    resource('Note', 'unknown', { subject: ref('Patient/missing'), text: 'Awaiting chart.' }),
    resource('Observation', 'external', { subject: ref('https://elsewhere.invalid/Patient/a') }),
    resource('Condition', 'display', { subject: { display: 'Same synthetic name' } })
  ]);
  for (const row of rows.slice(2)) row.link = { patient: p };
  assert.equal(build(rows, p).sources.length, 0);
  const pending = build(rows, '');
  assert.equal(pending.sources.length, 3);
  assert.ok(pending.sources.every(n => n.pending));
  const next = ingest(rows, [person('missing')]).rows;
  assert.deepEqual(keys(build(next, 'Patient/missing').sources), ['Note/unknown']);
  assert.equal(build(next, '').sources.length, 2);
});

test('an unlinked inbox never infers a visit sequence between unresolved patients', () => {
  const pending = build(ingest([], [
    resource('Encounter', 'one', { period: { start: '2025-01-01' } }),
    resource('Encounter', 'two', { subject: ref(q), period: { start: '2025-02-01' } })
  ]).rows, '');
  assert.equal(pending.sources.length, 2);
  assert.ok(pending.records.every(r => !r.edges.previous && !r.edges.next));
});

test('manual links apply to unowned notes only, and visits stay in the selected chart', () => {
  const rows = rowsFor([
    resource('Encounter', 'local'),
    resource('Encounter', 'another', { subject: ref(q) }),
    { resourceType: 'Note', id: 'manual', text: 'Follow up in April.' }
  ]);
  const note = rows.at(-1);
  assert.equal(build(rows, '').nodes.get(note.key).pending, false);
  note.link = { patient: p, encounter: 'Encounter/another' };
  assert.equal(build(rows, p).nodes.get(note.key).visits.length, 0);
  assert.ok(!build(rows, q).nodes.has(note.key));
  note.link = { patient: p, encounter: 'Encounter/local' };
  const linked = build(rows, p);
  assert.deepEqual(keys(linked.nodes.get(note.key).visits), ['Encounter/local']);
  assert.deepEqual(keys(linked.visits[0].linked), [note.key]);
  assert.deepEqual(edges(linked, note.key).encounter, ['Encounter/local']);
  assert.deepEqual(edges(linked, 'Encounter/local').documents, [note.key]);
  delete note.link;
  assert.ok(build(rows, '').nodes.has(note.key));
});

test('both sample charts have closed edges, exact citations, and independent visit histories on replay', () => {
  const input = WikiExamples.flatMap(chart => [chart.patient, ...chart.resources]);
  const initial = ingest([], input);
  const replay = ingest(JSON.parse(JSON.stringify(initial.rows)), input);
  assert.equal(replay.ignored, input.length);
  for (const chart of WikiExamples) {
    const owner = 'Patient/' + chart.patient.id;
    const g = build(replay.rows, owner);
    assert.equal(g.sources.length, chart.resources.length);
    assert.equal(g.visits.length, chart.resources.filter(r => r.resourceType === 'Encounter').length);
    const ids = new Set(g.records.map(r => r.id));
    assert.equal(ids.size, g.records.length);
    for (const record of g.records) {
      assert.equal(record.source.owner, owner);
      for (const id of Object.values(record.edges).flat()) assert.ok(ids.has(id));
      for (const item of record.items) assert.equal((item.source || item).owner, owner);
    }
    for (const [index, visit] of g.visits.entries()) {
      if (index === 0) continue;
      const moreRecent = g.visits[index - 1];
      assert.ok(visit.date <= moreRecent.date);
      assert.deepEqual(edges(g, moreRecent.key).previous, [visit.key]);
      assert.deepEqual(edges(g, visit.key).next, [moreRecent.key]);
    }
    for (const f of g.facts) {
      assert.equal(f.source.r, raw(f.source.row));
      if (f.start != null) assert.equal(f.text, f.source.body.slice(f.start, f.end));
      else assert.ok(f.paths.some(path => path in f.source.r));
    }
  }
});

test('versioned references connect related records, a corrected lab replaces a stale value', () => {
  const visit = resource('Encounter', 'e', { subject: ref('https://r4.smarthealthit.org/Patient/a/_history/4') });
  const result = (versionId, value, status) => resource('Observation', 'lab', {
    meta: { versionId }, code: { text: 'Glucose' }, status, valueQuantity: { value, unit: 'mg/dL' },
    encounter: ref('/Encounter/e/_history/1')
  });
  const report = resource('DiagnosticReport', 'panel', { result: [ref('Observation/lab')] });
  const initial = rowsFor([visit, report, result('1', 112, 'final')]);
  const updated = ingest(initial, [result('3', 92, 'corrected'), result('2', 102, 'final')]);
  const g = build(updated.rows, p);
  const lab = g.nodes.get('Observation/lab');
  assert.equal(lab.row.versions.length, 3);
  assert.equal(lab.row.current, 1);
  assert.deepEqual(keys(lab.visits), ['Encounter/e']);
  assert.deepEqual(keys(g.docs[0].results), [lab.key]);
  assert.deepEqual(edges(g, 'DiagnosticReport/panel').observations, [lab.facts[0].id]);
  assert.deepEqual(edges(g, lab.facts[0].id).reports, ['DiagnosticReport/panel']);
  assert.match(g.buckets.results[0].text, /92 mg\/dL.*corrected/);
  assert.ok(g.buckets.results[0].paths.includes('valueQuantity'));
  assert.ok(g.records.every(r => !/112|102/.test(r.text)));
  assert.match(build(initial, p).facts[0].text, /112 mg\/dL/);
  const voided = build(ingest(updated.rows, [result('4', 92, 'entered-in-error')]).rows, p);
  assert.equal(voided.nodes.get(lab.key).inactive, true);
  assert.equal(voided.buckets.results.length, 0);
  assert.equal(voided.docs[0].results.length, 0);
  assert.equal(voided.records.some(r => r.bundle === lab.key), false);
});

test('missing data remains unavailable, distinct from a measured zero or false', () => {
  const g = build(rowsFor([
    resource('Observation', 'unknown', { dataAbsentReason: { text: 'Not performed' } }),
    resource('Observation', 'zero', { valueQuantity: { value: 0, unit: 'mg/dL' } }),
    resource('Observation', 'false', { valueBoolean: false }),
    resource('DiagnosticReport', 'absent', { result: [ref('Observation/missing')] }),
    resource('DocumentReference', 'broken', { content: [{ attachment: { contentType: 'text/plain', data: '%%%' } }] })
  ]), p);
  const fact = id => g.nodes.get('Observation/' + id).facts[0];
  assert.match(fact('unknown').text, /Value unavailable \(Not performed\).*status unavailable/);
  assert.equal(fact('unknown').date, '');
  assert.match(fact('zero').text, /0 mg\/dL/);
  assert.match(fact('false').text, /false/);
  assert.equal(g.buckets.allergies.length, 0);
  assert.equal(g.nodes.get('DocumentReference/broken').facts.length, 0);
  assert.equal(g.nodes.get('DiagnosticReport/absent').results.length, 0);
});

test('UTF-8 text stays searchable, raw suggestions are ignored, and only validated mentions become facts', () => {
  const body = '🧾 Review.\r\nNo known penicillin allergy.\r\nNo known penicillin allergy.';
  const quote = 'No known penicillin allergy.';
  const start = body.indexOf(quote), end = start + quote.length;
  const attachment = { contentType: 'text/plain; charset=UTF-8', data: Buffer.from(body).toString('base64') };
  const rows = rowsFor([
    resource('Encounter', 'e'),
    resource('DocumentReference', 'imported', { context: { encounter: [ref('Encounter/e')] }, content: [{ attachment }] }),
    resource('Note', 'local', { text: body, suggestions: [
      { start: start + 3, end, category: 'conditions', text: 'Unsupported prose.' },
      { start, end, category: 'notes', text: 'Unsupported prose.', date: '1999-12-30' },
      { start, end, quote, focus: 'penicillin', category: 'conditions', subject: 'family', assertion: 'reported' }
    ] })
  ]);
  const before = build(rows, p);
  assert.deepEqual(before.facts, []);
  for (const doc of before.docs) {
    assert.equal(doc.body, body);
    assert.equal(doc.chunks.length, 1);
    assert.ok(doc.chunks[0].text.endsWith(body));
    assert.deepEqual(doc.excerpts.map(x => x.start), [0, start, body.lastIndexOf(quote)]);
  }
  const entries = ReadNote.validate(body, '', [start, body.lastIndexOf(quote)].map(at => ({
    start: at, end: at + quote.length, quote, focus: 'penicillin allergy',
    category: 'allergies', subject: 'patient', assertion: 'negated'
  })));
  assert.equal(entries.length, 2);
  const extraction = { state: 'complete', count: entries.length, models: ['test-model'], entries };
  const indexed = rows.map(row => before.docs.some(n => n.key === row.key) ? { ...row, extraction } : row);
  const g = build(indexed, p);
  assert.deepEqual(keys(g.nodes.get('DocumentReference/imported').visits), ['Encounter/e']);
  for (const doc of g.docs) {
    assert.equal(doc.body, body);
    assert.equal(doc.facts.length, 2);
    assert.equal(doc.facts[0].start, start);
    assert.equal(doc.facts[1].start, body.lastIndexOf(quote));
    for (const f of doc.facts) {
      assert.equal(f.text, quote);
      assert.equal(f.date, '');
      assert.equal(f.ai, true);
      assert.equal(f.category, 'allergies');
      assert.equal(f.subject, 'patient');
      assert.equal(f.assertion, 'negated');
      assert.equal(f.focus, 'penicillin allergy');
      assert.equal(f.model, 'test-model');
      assert.deepEqual(f.record.edges.source, [doc.key]);
    }
  }
  assert.deepEqual(build(rows, p).facts, [], 'validated entries must not leak into the cached raw resource');
  assert.equal(raw(rows.at(-1)).extraction, undefined);
  assert.equal(g.records.some(r => r.text.includes('Unsupported prose')), false);
  const stale = { ...entries[0], start: entries[0].start + 1 };
  assert.throws(() => build(rows.map(row => row.key === 'Note/local'
    ? { ...row, extraction: { ...extraction, count: 1, entries: [stale] } } : row), p), /stale extraction/);
});
