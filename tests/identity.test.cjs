'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const script of ['ledger', 'wiki-text', 'measurements', 'graph', 'identity']) require('../dist/' + script + '.js');
const { project, fromText } = Identity;
const rows = (...resources) => Ledger.ingest([], resources).rows;
const doc = (id, reference, display) => ({
  resourceType: 'DocumentReference', id, status: 'current', subject: { reference, display }
});
const person = key => ({ resourceType: 'Patient', id: key, name: [{ text: 'Official name' }] });

test('explicit leading IDs preserve case, optional fields and canonical references', () => {
  const text = '\uFEFF Patient name:  Morgan Day\r\nPatient ID: ex.12-A\r\nPatient ID: Patient/ex.12-A\r\n' +
    'Encounter ID: Encounter/visit-2\r\nDocument date: 2024-02-29\r\n\r\nNotes\r\nA visit.';
  assert.deepEqual(fromText(text), {
    patient: 'Patient/ex.12-A', name: 'Morgan Day', date: '2024-02-29', encounter: 'Encounter/visit-2', reason: ''
  });
  const fields = fromText('patient id: abc\nEncounter ID: checkup\nDocument date: 2026-02-29');
  assert.equal(fields.encounter, 'Encounter/checkup');
  assert.equal(fields.date, '');
});

test('ambiguous, invalid and incidental identifiers never assign a patient or a visit', () => {
  for (const text of [
    '', 'Patient name: Morgan Day', 'MRN: abc', 'Encounter ID: visit-2', 'A note\nPatient ID: abc',
    'Patient ID: a\nPatient ID: b', 'Patient ID: a\nNotes\nPatient ID: b',
    'Patient ID: a\nEncounter ID: x\nEncounter ID: y', 'Patient ID: abc\nEncounter ID: ../x',
    'Patient ID: abc\nPatient name: A\nPatient name: B', 'Patient ID: abc\nPatient ID:',
    ...['Patient/', '.', '..', 'a/b', 'a b', 'a_b', 'a, b', 'Patient/a?b', 'unknown', 'a'.repeat(65)]
      .map(id => 'Patient ID: ' + id)
  ]) {
    const parsed = fromText(text);
    assert.equal(parsed.patient, '', text);
    assert.equal(parsed.encounter, '', text);
    assert.ok(parsed.reason);
  }
});

test('virtual charts group sources by ID and keep original snapshots unchanged', () => {
  const header = fromText('Patient ID: a\nPatient name: Morgan Day');
  const input = rows(
    { resourceType: 'Note', id: 'n', subject: { reference: header.patient, display: header.name }, text: 'Example.' },
    { resourceType: 'Immunization', id: 'i', patient: { reference: 'Patient/a', display: 'morgan  day' } },
    doc('d', 'https://r4.smarthealthit.org/Patient/b/_history/2', 'Morgan Day')
  );
  const copy = structuredClone(input);
  input.forEach(Object.freeze);
  const result = project(Object.freeze(input));
  assert.deepEqual(input, copy);
  assert.notEqual(result, input);
  assert.equal(result.length, 5);
  assert.deepEqual(Ledger.raw(result[3]), {
    resourceType: 'Patient', id: 'a', generated: true, name: [{ text: 'Morgan Day' }],
    derivedFrom: ['Note/n', 'Immunization/i']
  });
  assert.equal(Ledger.raw(result[4]).id, 'b');
  assert.deepEqual(project(result), result);
  const graph = ChartGraph.build(result, 'Patient/a');
  assert.equal(graph.sources.length, 2);
  assert.equal(graph.nodes.has('DocumentReference/d'), false);
});

test('conflicting names leave a visible ID and an arriving Patient replaces the virtual chart', () => {
  const input = rows(doc('a', 'Patient/one', 'First name'), doc('b', 'Patient/one', 'Different name'));
  const generated = Ledger.raw(project(input).at(-1));
  assert.equal(generated.conflict, true);
  assert.equal(generated.name, undefined);
  assert.equal(ChartGraph.name(generated), 'Patient one');
  const updated = Ledger.ingest(input, [person('one')]).rows;
  assert.deepEqual(project(updated), updated);
  assert.equal(ChartGraph.name(ChartGraph.build(project(updated), 'Patient/one').patient.r), 'Official name');
});

test('only active explicit patient references in current versions can create charts', () => {
  const input = rows(
    doc('name', undefined, 'Morgan Day'), doc('foreign', 'https://elsewhere.example/Patient/a'),
    doc('broken', 'Patient/..'), doc('type', 'Group/abc'),
    { ...doc('a', 'Patient/a'), status: 'superseded' },
    { ...doc('b', 'Patient/b'), docStatus: 'entered-in-error' },
    { ...doc('c', 'Patient/c'), verificationStatus: { coding: [{ code: 'entered-in-error' }] } },
    { ...doc('d', 'Patient/d'), clinicalStatus: { coding: [{ code: 'inactive' }] } },
    doc('e', 'Patient/e'), { ...doc('e', 'Patient/e'), status: 'entered-in-error' }
  );
  assert.deepEqual(project(input), input);
  const unnamed = Ledger.raw(project(rows(doc('d', 'Patient/new'))).at(-1));
  assert.equal(unnamed.generated, true);
  assert.equal(unnamed.name, undefined);
});
