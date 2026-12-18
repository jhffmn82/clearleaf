'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const script of ['ledger', 'wiki-text', 'measurements', 'graph', 'wiki-search', 'read-note']) require('../dist/' + script + '.js');

const patient = { resourceType: 'Patient', id: 'person' };
const subject = { reference: 'Patient/person' };
const encounter = { reference: 'Encounter/check' };
const visit = {
  resourceType: 'Encounter', id: 'check', subject, status: 'finished',
  type: [{ text: 'Follow-up' }], reasonCode: [{ text: 'Review symptoms' }],
  serviceProvider: { display: 'Example practice' }, period: { start: '2026-04-12' }
};
const item = (resourceType, id, extra) => ({ resourceType, id, subject, encounter, ...extra });
const rowsFor = items => Ledger.ingest([], [patient, visit, ...items]).rows;
const build = (...items) => ChartGraph.build(rowsFor(items), subject.reference);
// Simulate a completed extraction job on the ledger row. Never put generated
// labels on the source resource, even in tests.
function extracted(items, fixtures) {
  const rows = rowsFor(items);
  const before = ChartGraph.build(rows, subject.reference);
  for (const [key, labels] of Object.entries(fixtures)) {
    const doc = before.nodes.get(key);
    assert.deepEqual(doc.facts, []);
    assert.ok(doc.chunks.length);
    assert.ok(before.visits[0].narrative.every(f => f.source !== doc));
    const entries = ReadNote.validate(doc.body, doc.date, labels.map(([quote, focus, category, assertion]) => {
      const start = doc.body.indexOf(quote);
      assert.ok(start >= 0);
      return { start, end: start + quote.length, quote, focus, category, assertion, subject: 'patient' };
    }));
    assert.equal(entries.length, labels.length);
    const row = rows.find(row => row.key === key);
    row.extraction = { state: 'complete', models: ['test-model'], count: entries.length, entries };
    assert.equal(Ledger.raw(row).extraction, undefined);
  }
  return ChartGraph.build(rows, subject.reference);
}
const text = g => g.records.map(x => x.text).join('\n');
const structured = [
  item('MedicationRequest', 'request', { medicationCodeableConcept: { text: 'Example prescription' }, authoredOn: '2026-04-14' }),
  item('Observation', 'lab', { code: { text: 'Test' }, valueString: 'Example value', effectiveDateTime: '2026-04-12' }),
  item('Procedure', 'procedure', { code: { text: 'Example exam' }, performedDateTime: '2026-04-12' }),
  item('CarePlan', 'plan', { title: 'Review in two weeks', created: '2026-04-13' }),
  item('Condition', 'problem', { code: { text: 'Labeled condition' }, recordedDate: '2026-04-11' })
];

test('Visit summaries reuse original facts, include two preserved excerpts, and respect chronology', () => {
  const g = extracted([...structured, item('Note', 'a', {
    date: '2026-04-12', text: 'No pain today. A second sentence.'
  }), item('Note', 'b', { date: '2026-04-15', text: 'Medication not started.' })], {
    'Note/a': [['No pain today.', 'pain', 'conditions', 'negated']],
    'Note/b': [['Medication not started.', 'Medication', 'medications', 'negated']]
  });
  const v = g.visits[0];
  assert.deepEqual(v.narrative.map(f => f.id), ['Condition/problem#0', 'Note/a#0', 'CarePlan/plan#0', 'Note/b#0']);
  assert.equal(v.record.kind, 'cell');
  assert.equal(v.record.items[0], v);
  for (const [index, fact] of v.narrative.entries()) {
    assert.ok(g.facts.includes(fact));
    assert.equal(v.record.items[index+1], fact);
    assert.ok(v.record.text.includes(fact.text));
  }
  for (const field of ['title', 'who', 'reason', 'date', 'state']) assert.ok(v.record.text.includes(v[field]));
  assert.match(v.record.text, /No pain today\./);
  assert.match(v.record.text, /Medication not started\./);
  assert.doesNotMatch(v.record.text, /A second sentence|Example prescription/);
  assert.ok(g.nodes.get('Note/a').chunks[0].text.includes('A second sentence.'));
  assert.equal(g.facts.some(f => f.text === 'A second sentence.'), false);
  assert.deepEqual(v.narrative.filter(f => f.ai).map(f => f.assertion), ['negated', 'negated']);
  // Non-selected entries remain reachable from the visit and searchable individually.
  assert.deepEqual(new Set(v.record.edges.facts), new Set(g.facts.map(f => f.id)));
  for (const f of g.facts) {
    assert.equal(f.record.kind, 'fact');
    assert.deepEqual(f.record.edges.encounter, [v.key]);
  }
});

test('Structured-only visits prioritize distinct topics and retain visit navigation in both directions', () => {
  const prior = { ...visit, id: 'before', period: { start: '2026-02-01' } };
  const g = build(prior, ...structured, item('Condition', 'problem2', { recordedDate: '2026-04-14' }));
  const [v, old] = g.visits;
  assert.deepEqual(v.narrative.map(f => f.category), ['conditions', 'procedures', 'care', 'medications']);
  assert.deepEqual(v.record.edges.previous, [old.key]);
  assert.deepEqual(old.record.edges.next, [v.key]);
  assert.deepEqual(old.narrative, []);
  assert.equal(old.record.items.length, 1);
});

test('Header lines are excluded from facts and search text while UTF-16 evidence remains exact', () => {
  const body = 'Patient ID: hidden-id\r\nPatient name: Dr. Hidden. Extra detail.\r\n' +
    'Encounter ID: hidden-visit\r\nDocument date: 1999-03-20\r\n' +
    '📝 New concern.\r\n  PATIENT NAME : hidden-name\r\nNo prior fracture.';
  const g = extracted([item('Note', 'labelled', { text: body, date: '2026-04-12' })], {
    'Note/labelled': [
      ['📝 New concern.', 'New concern', 'notes', 'reported'],
      ['No prior fracture.', 'fracture', 'conditions', 'negated']
    ]
  });
  const n = g.nodes.get('Note/labelled');
  assert.equal(n.body, body);
  assert.deepEqual(n.facts.map(f => f.text), ['📝 New concern.', 'No prior fracture.']);
  assert.doesNotMatch(text(g), /hidden|extra detail|1999-03-20|Patient ID:|Document date:/i);
  for (const f of n.facts) assert.equal(n.body.slice(f.start, f.end), f.text);
  assert.equal(n.chunks.length, 2);
  for (const c of n.chunks) {
    assert.ok(c.text.includes(n.body.slice(c.start, c.end)));
    assert.equal(c.source, n);
    assert.equal(c.items[0], n);
    assert.ok(c.items[1].start >= c.start);
  }
});

test('All long note text is indexed, attributed and retrievable, including the final passage', () => {
  const body = 'x'.repeat(999) + '📝\r\n' + 'A paragraph of synthetic text.\n'.repeat(200) + 'Final task: check amethyst.';
  const attachment = { contentType: 'text/plain', data: Buffer.from(body).toString('base64') };
  const doc = item('DocumentReference', 'long', { content: [{ attachment }] });
  const before = build(doc);
  const passages = WikiSearch.keyword('amethyst', before.records);
  assert.deepEqual(passages, [before.nodes.get('DocumentReference/long').chunks.at(-1)]);
  assert.equal(before.facts.length, 0);
  const g = extracted([doc], {
    'DocumentReference/long': [['Final task: check amethyst.', 'check amethyst', 'care', 'planned']]
  });
  const n = g.nodes.get('DocumentReference/long');
  assert.ok(n.chunks.length > 6);
  assert.equal(n.chunks.map(c => c.source.body.slice(c.start,c.end)).join(''), body);
  assert.equal(n.chunks[0].id, n.key);
  const ids = new Set(g.records.map(r => r.id));
  assert.equal(ids.size, g.records.length);
  for (const c of n.chunks) {
    assert.equal(c.kind, 'chunk');
    assert.equal(c.bundle, n.key);
    assert.ok(c.end > c.start && c.end - c.start <= 1000);
    assert.ok(c.text.endsWith(body.slice(c.start, c.end)));
    assert.doesNotMatch(c.text, /[\uD800-\uDBFF]$/);
    assert.equal(c.items[0], n);
    assert.ok(c.items.slice(1).every(f => f.start < c.end && f.end > c.start));
    assert.deepEqual(c.edges.encounter, [visit.resourceType + '/' + visit.id]);
  }
  const hits = WikiSearch.keyword('amethyst', g.records);
  assert.ok(hits.includes(n.chunks.at(-1)));
  assert.ok(hits.includes(n.facts.at(-1).record));
  for (const r of g.records) for (const id of Object.values(r.edges).flat()) assert.ok(ids.has(id));
});

test('Foreign, unlinked and withdrawn text cannot enter the visit or patient search index', () => {
  const rows = Ledger.ingest([], [
    patient, visit, { resourceType: 'Patient', id: 'other' },
    item('Note', 'unlinked', { subject: undefined, text: 'Library-only excerpt.' }),
    item('Note', 'foreign', { subject: { reference: 'Patient/other' }, text: 'Other chart excerpt.' }),
    item('Note', 'voided', { status: 'entered-in-error', text: 'Voided excerpt.' })
  ]).rows;
  const g = ChartGraph.build(rows, subject.reference);
  assert.deepEqual(g.visits[0].narrative, []);
  assert.doesNotMatch(text(g), /excerpt/);
  const library = ChartGraph.build(rows, '');
  assert.match(text(library), /Library-only/);
  assert.doesNotMatch(text(library), /Other chart|Voided/);
  assert.equal(library.records.some(r => r.edges.encounter), false);
});
