'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/ledger.js');
const { types, parse, ingest, raw } = globalThis.Ledger;
const patient = { resourceType: 'Patient', id: 'demo-1' };
const reading = {
  resourceType: 'Observation', id: 'glucose.1',
  subject: { reference: 'Patient/demo-1' },
  valueQuantity: { value: 82, unit: 'mg/dL' }
};
const counts = ({ added, revised, ignored, rejected }) => [added, revised, ignored, rejected];

test('parse accepts a decoded resource, array or JSON Bundle, retaining source order', () => {
  assert.deepEqual(parse(patient), [patient]);
  assert.deepEqual(parse([patient, reading]), [patient, reading]);
  const bundle = { resourceType: 'Bundle', entry: [{ resource: reading }, { resource: patient }] };
  assert.deepEqual(parse(JSON.stringify(bundle)), [reading, patient]);
  assert.deepEqual(parse({ resourceType: 'Bundle', type: 'searchset', total: 0 }), []);
  for (const resourceType of types) assert.equal(parse({ resourceType, id: 'x' })[0].resourceType, resourceType);
});

test('unsupported, malformed or partly invalid imports fail as a batch', () => {
  const bad = [null, {}, { resourceType: 'Note', id: 'local' }, { resourceType: 'Binary', id: 'x' },
    { resourceType: 'Bundle', entry: {} }, { resourceType: 'Bundle', entry: [{ resource: patient }, {}] },
    ...['', '.', '..', 'abc/', 'abc def', 'a'.repeat(65), '_id', 5, undefined].map(id => ({ ...reading, id }))];
  for (const entry of bad) {
    assert.throws(() => parse(entry));
    assert.throws(() => parse([patient, entry]));
  }
  assert.throws(() => parse('not JSON'));
  const result = ingest([], bad.filter(x => x?.resourceType !== 'Note'));
  assert.deepEqual(counts(result), [0, 0, bad.length - 1, 0]);
});

test('canonical dedup covers the full history, including nested objects and after storage', () => {
  const changed = { ...reading, valueQuantity: { value: 88, unit: 'mg/dL' } };
  const reordered = { valueQuantity: { unit: 'mg/dL', value: 82 }, subject: reading.subject,
    id: reading.id, resourceType: reading.resourceType };
  const first = ingest([], [patient, reading, changed, reordered]);
  assert.deepEqual(counts(first), [2, 1, 1, 0]);
  const stored = JSON.parse(JSON.stringify(first.rows));
  const result = ingest(stored, [reading, patient, changed]);
  assert.deepEqual(counts(result), [0, 0, 3, 0]);
  assert.equal(result.rows[1].key, 'Observation/glucose.1');
  assert.equal(result.rows[1].versions.length, 2);
  assert.deepEqual(raw(result.rows[1]), changed);
  assert.equal(raw(undefined), undefined);
});

test('notes keep their prior values, array order and row metadata after revision', () => {
  const draft = { resourceType: 'Note', id: 'a', text: 'Synthetic.', suggestions: [{ start: 0 }, { start: 1 }] };
  const before = ingest([], [draft]).rows;
  before[0].link = { patient: 'Patient/demo-1', encounter: 'Encounter/e' };
  draft.suggestions.reverse();
  const update = ingest(before, [draft]);
  draft.suggestions[0].start = 99;
  assert.deepEqual(counts(update), [0, 1, 0, 0]);
  assert.equal(before[0].versions.length, 1);
  assert.equal(raw(before[0]).suggestions[0].start, 0);
  assert.equal(raw(update.rows[0]).suggestions[0].start, 1);
  assert.deepEqual(update.rows[0].link, before[0].link);
  assert.throws(() => { raw(update.rows[0]).suggestions[0].start = 0; });
  assert.throws(() => { update.rows[0].versions.pop(); });
});

test('late historical snapshots are retained without replacing newer server data', () => {
  const v = (versionId, lastUpdated) => ({ ...reading, meta: { versionId, lastUpdated } });
  const latest = v('opaque', '2026-01-11T10:00:00-05:00');
  const older = v('zz', '2026-01-11T14:00:00Z');
  const result = ingest([], [latest, older, reading, latest]);
  assert.deepEqual(counts(result), [1, 2, 1, 0]);
  assert.equal(result.rows[0].versions.length, 3);
  assert.deepEqual(raw(result.rows[0]), latest);
  const numeric = ingest([], [v('2'), v('10'), v('9')]);
  assert.equal(raw(numeric.rows[0]).meta.versionId, '10');
  assert.equal(numeric.rows[0].current, 1);
});

test('patient conflicts are rejected even across unlinked versions and reference fields', () => {
  const same = { ...reading, subject: { reference: 'https://example.org/r4/Patient/demo-1/_history/2' } };
  const unlinked = { ...reading, subject: undefined };
  const other = { ...reading, subject: { reference: 'Patient/demo-2' } };
  const mixed = { ...reading, id: 'other', patient: { reference: 'Patient/demo-3' } };
  const result = ingest([], [reading, same, unlinked, other, mixed]);
  assert.deepEqual(counts(result), [1, 2, 0, 2]);
  assert.equal(result.rows[0].versions.length, 3);
  assert.equal(raw(result.rows[0]).subject, undefined);
  const vaccine = { resourceType: 'Immunization', id: reading.id, patient: reading.subject };
  const next = ingest(result.rows, [vaccine, { ...vaccine, patient: other.subject }]);
  assert.deepEqual(counts(next), [1, 0, 0, 1]);
  assert.equal(next.rows.length, 2);
});
