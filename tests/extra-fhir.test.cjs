'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/extra-fhir.js');
const { types, describe, fields, patientRefs } = ExtraFHIR;
const code = display => ({ coding: [{ display }] });
const ref = reference => ({ reference });
const patient = ref('Patient/a');
function project(resourceType, attributes) {
  const raw = { resourceType, id: 'fixture', ...attributes };
  const before = structuredClone(raw);
  const result = describe(raw);
  assert.deepEqual(raw, before);
  for (const part of result.parts) {
    assert.ok(part.text && part.paths.length);
    assert.doesNotMatch(part.text, /undefined|null|\[object Object\]/);
    for (const path of part.paths) {
      assert.notEqual(path.split('.').reduce((v, key) => v?.[key], raw), undefined, path);
    }
  }
  return result;
}

test('additional types are distinct and incomplete resources never invent clinical facts', () => {
  assert.equal(types.length, 53);
  assert.equal(new Set(types).size, types.length);
  for (const t of ['Patient', 'Condition', 'AuditEvent', 'Observation']) assert.ok(!types.includes(t));
  for (const t of types) {
    const item = project(t, {});
    assert.ok(item.kind && item.title);
    assert.deepEqual(item.parts, []);
    assert.deepEqual(fields({ resourceType: t, note: [{ text: 'Handled separately.' }] }), []);
    assert.deepEqual(project(t, { status: 'entered-in-error', code: code('Void') }).parts, []);
  }
});

test('identity uses only R4 patient roles, preserves conflicting patients and ignores unrelated participants', () => {
  const other = ref('Patient/b/_history/2'), provider = ref('Practitioner/a');
  for (const [resourceType, path] of Object.entries({
    Coverage: 'beneficiary', EnrollmentRequest: 'candidate', AppointmentResponse: 'actor',
    Task: 'for', ResearchSubject: 'individual', SupplyRequest: 'deliverTo'
  })) {
    assert.deepEqual(patientRefs({ resourceType, [path]: patient, requester: other }), ['Patient/a']);
  }
  const expected = ['Patient/a', 'Patient/b/_history/2'];
  for (const obj of [
    { resourceType: 'Appointment', participant: [patient, provider, other].map(actor => ({ actor })) },
    { resourceType: 'Person', link: [patient, provider, other].map(target => ({ target })) },
    { resourceType: 'Provenance', target: [patient, patient, other] },
    { resourceType: 'Account', subject: [patient, other] },
    { resourceType: 'Contract', subject: [patient, other] }
  ]) assert.deepEqual(patientRefs(obj), expected);
  assert.deepEqual(patientRefs({ resourceType: 'Coverage', subscriber: patient, policyHolder: other }), []);
  assert.deepEqual(patientRefs({ resourceType: 'Communication', subject: patient, recipient: [other] }), []);
  assert.deepEqual(patientRefs({ resourceType: 'Invoice', recipient: other }), []);
});

test('imaging, requests and care team carry status, purpose, local links and direct paths', () => {
  const study = project('ImagingStudy', {
    status: 'available', started: '2026-03-05T18:00:00Z', modality: [{ code: 'CT' }],
    series: [{ bodySite: { display: 'Chest' }, numberOfInstances: 24 }],
    encounter: ref('Encounter/visit'), basedOn: [ref('ServiceRequest/s'),ref('https://outside.invalid/ServiceRequest/x')]
  });
  assert.equal(study.date, '2026-03-05');
  assert.match(study.title, /CT/);
  assert.deepEqual(study.references, ['Encounter/visit', 'ServiceRequest/s']);
  assert.match(study.parts[1].text, /available.*Chest.*24/);
  assert.ok(study.parts[1].paths.includes('series.0.bodySite'));
  const request = project('ServiceRequest', { code: code('Test'), doNotPerform: true, intent: 'order', status: 'revoked' });
  assert.match(request.parts[0].text, /Do not perform.*revoked.*order.*Test/);
  assert.equal(request.parts[0].category, 'care');
  const team = project('CareTeam', { status: 'active', participant: [{ role: [code('Nurse')], member: { display: 'Example' } }] });
  assert.match(team.parts[0].text, /active.*Nurse.*Example/);
  assert.ok(team.parts[0].paths.includes('participant.0.role.0'));
});

test('medication administration, dispensing and devices retain their recorded context', () => {
  const med = { medicationCodeableConcept: code('Example medicine') };
  const admin = project('MedicationAdministration', { ...med, status: 'not-done',
    effectivePeriod: { start: '2026-05-17' }, dosage: { dose: { value: 2, unit: 'mg' }, route: code('Oral') } });
  assert.match(admin.parts[0].text, /not-done.*Example medicine.*2 mg.*Oral/);
  assert.equal(admin.date, '2026-05-17');
  const dispense = project('MedicationDispense', { ...med, status: 'completed', quantity: { value: 12, unit: 'tablets' },
    whenHandedOver: '2026-05-22', authorizingPrescription: [ref('MedicationRequest/prescription')] });
  assert.match(dispense.parts[0].text, /dispense.*completed.*12 tablets/);
  assert.deepEqual(dispense.references, ['MedicationRequest/prescription']);
  const device = project('Device', { status: 'inactive', type: code('Pump'), modelNumber: 'M3', serialNumber: 'private' });
  assert.match(device.parts[0].text, /inactive.*Pump.*M3/);
  assert.doesNotMatch(device.parts[0].text, /private/);
});

test('goals and risks remain explicitly targets and predictions, including zero values', () => {
  const risk = project('RiskAssessment', { status: 'final', prediction: [
    { outcome: code('Event A'), probabilityDecimal: 0 }, { outcome: code('Event B'), qualitativeRisk: code('low') }
  ] });
  assert.match(risk.parts[0].text, /Prediction.*Event A.*probability 0/);
  assert.match(risk.parts[1].text, /Prediction.*Event B.*low/);
  assert.ok(!risk.parts[0].paths.includes('prediction.1.outcome'));
  const goal = project('Goal', { lifecycleStatus: 'planned', target: [
    { measure: code('Example'), detailQuantity: { value: 17, unit: 'kg' }, dueDate: '2026-12-10' }
  ] });
  assert.match(goal.parts[0].text, /planned.*Target.*Example.*17 kg.*2026-12-10/);
});

test('billing facts distinguish billed items and totals from delivered care', () => {
  const item = [{ productOrService: code('Exam'), net: { value: 12, currency: 'USD' }, encounter: [ref('Encounter/a')] }];
  const claim = project('Claim', { status: 'active', use: 'preauthorization', item, total: { value: 0, currency: 'USD' } });
  assert.match(claim.parts[0].text, /preauthorization.*0 USD/);
  assert.match(claim.parts[1].text, /Requested item.*Exam.*12 USD/);
  assert.deepEqual(claim.references, ['Encounter/a']);
  const eob = project('ExplanationOfBenefit', { status: 'active', claim: ref('Claim/a'),
    total: [{ category: code('Submitted'), amount: { value: 12, currency: 'USD' } }] });
  assert.equal(eob.parts[0].category, 'notes');
  assert.match(eob.parts[0].text, /Submitted.*12 USD/);
  assert.deepEqual(eob.references, ['Claim/a']);
  const coverage = project('Coverage', { status: 'cancelled', type: code('Plan'), period: { end: '2026-09-23' } });
  assert.match(coverage.parts[0].text, /cancelled.*Plan.*2026-09-23/);
});

test('nested questionnaire answers preserve false and zero, keeping free text separate', () => {
  const raw = { resourceType: 'QuestionnaireResponse', status: 'completed', authored: '2026-02-30',
    item: [{ text: 'Synthetic item?', answer: [{ valueBoolean: false, item: [
      { linkId: 'a', answer: [{ valueInteger: 0 }, { valueString: 'Free text.' }] }
    ] }] }] };
  const result = project(raw.resourceType, raw);
  assert.equal(result.date, '');
  assert.match(result.parts[0].text, /Synthetic item\?.*Answer false/);
  assert.match(result.parts[1].text, /Answer 0/);
  assert.doesNotMatch(JSON.stringify(result), /Free text/);
  assert.deepEqual(fields(raw), [{ path: 'item.0.answer.0.item.0.answer.1.valueString', text: 'Free text.', format: 'text/plain' }]);
});

test('only allowlisted prose is returned with exact original spacing and no credentials', () => {
  const raw = { resourceType: 'Communication', payload: [
    { contentString: '  Original\r\n  text.  ' }, { contentString: 'Authorization: Bearer synthetic' },
    { contentAttachment: { data: 'ignored' } }
  ], password: 'ignored', note: [{ text: 'handled elsewhere' }] };
  assert.deepEqual(fields(raw), [{ path: 'payload.0.contentString', text: '  Original\r\n  text.  ', format: 'text/plain' }]);
  assert.deepEqual(describe(raw).parts, []);
  const goal = { resourceType: 'Goal', description: { text: 'A goal in prose.' } };
  assert.deepEqual(describe(goal).parts, []);
  assert.equal(fields(goal)[0].path, 'description.text');
});
