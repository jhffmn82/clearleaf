'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const index = require('../dist/note-graph.js');
const histories = require('../dist/histories.js');
const patient = {resourceType:'Patient',id:'example'};
const subject = {reference:'Patient/example'};
const note = (id,summary) => ({resourceType:'ClinicalImpression',id,status:'completed',subject,summary,
  effectiveDateTime:'2026-08-10T23:00:00-06:00'});
const excerpts = d => d.sentences.map(({start,end}) => d.body.slice(start,end));

test('sentence offsets preserve headings, dose, abbreviation, negation, emoji and multi-field spacing', () => {
  const text = 'Patient name: A. Person. Not evidence.\r\n' +
    'Assessment:\r\nDr. M. Lane noted no swelling. 🌿 No fever.\r\n' +
    'Plan:\r\nTake 2.5 mg p.o. twice daily. Do not\nincrease the dose.\nNO PAIN';
  const resource = {...note('first',text),note:[{text:'Reviewed. No fever.'}]};
  const result = index.build([patient,resource]);
  const [d] = result.documents;
  assert.equal(d.pid,'Patient/example');
  assert.equal(d.id,'ClinicalImpression/first');
  assert.equal(d.date,'2026-08-10');
  assert.equal(d.kind,'Clinical impression');
  assert.equal(d.version,0);
  assert.equal(d.body,SourceBody.read(resource));
  assert.deepEqual(excerpts(d),[
    'Assessment:\r\nDr. M. Lane noted no swelling.', '🌿 No fever.',
    'Plan:\r\nTake 2.5 mg p.o. twice daily.', 'Do not\nincrease the dose.', 'NO PAIN', 'Reviewed.', 'No fever.'
  ]);
  let last = 0;
  for (const span of d.sentences) {
    assert.deepEqual(Object.keys(span),['start','end']);
    assert.ok(span.start >= last && span.end > span.start && span.end <= d.body.length);
    last = span.end;
  }
  assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
});

test('only current prose is indexed, without interpreting structured values or duplicate boilerplate', () => {
  const lab = {resourceType:'Observation',id:'labs',subject,code:{text:'Lab'},valueQuantity:{value:1,unit:'mg'}};
  const retired = ['entered-in-error','superseded','cancelled','revoked','draft']
    .map(status => ({...note(status,'Retired.'),status}));
  const report = {resourceType:'DiagnosticReport',id:'one',subject,status:'final',conclusion:'No change.',
    presentedForm:[{contentType:'text/html',data:Buffer.from('<p>No change.</p><script>ignore()</script>').toString('base64')},
      {contentType:'text/plain',url:'https://invalid.invalid/unfetched'}]};
  const result = index.build([patient,lab,...retired,report,note('header','Document date: 2026-01-01'),
    note('raw',JSON.stringify({id:'ignored',resourceType:'Observation'},null,2))]);
  assert.equal(result.documents.length,1);
  const [d] = result.documents;
  assert.equal(d.title,'Report');
  assert.equal(d.body,SourceBody.read(report));
  assert.deepEqual(excerpts(d),['No change.']);
  assert.equal(index.walk,undefined);
});

test('procedure scope uses explicit encounters and reason references, never timing or a shared patient', () => {
  const h = histories.infection, op = 'Procedure/cldemo-op';
  const indexVisit = 'Encounter/cldemo-incision-2026-01-06';
  const visit = {...h.resources[0],id:'unrelated',period:{start:'2026-01-06'}};
  const attach = (id,reference) => ({...h.resources[1],id,context:{encounter:[{reference}]}});
  const list = [h.patient,...h.resources,visit,attach('another','Encounter/unrelated'),
    attach('remote','https://untrusted.invalid/' + indexVisit),attach('local','https://r4.smarthealthit.org/' + indexVisit + '/_history/2')];
  const graph = index.build(list);
  const scoped = index.scope(JSON.parse(JSON.stringify(graph)),op);
  assert.deepEqual(new Set(scoped),new Set(['DocumentReference/local',...['06','09','10','13']
    .map(dd => 'DocumentReference/cldemo-incision-2026-01-' + dd)]));
  for (const id of ['Patient/cldemo-incision','Procedure/absent',indexVisit]) {
    assert.throws(() => index.scope(graph,id),/context/);
  }
  assert.throws(() => index.scope(index.build(list.map(r => r.resourceType === 'Procedure' ?
    {...r,status:'in-progress'} : r)),op),/context/);
  assert.deepEqual(index.build([h.patient,...list.slice(1).reverse()]),graph);
});

test('rejects cross-patient resources and duplicate IDs before projecting any note', () => {
  const r = note('same','Follow-up.');
  assert.throws(() => index.build([patient,r,r]),/context/);
  assert.throws(() => index.build([patient,{...r,subject:{reference:'Patient/other'}}]),/context/);
  assert.throws(() => index.build([patient,{...r,contained:[{resourceType:'Patient',id:'other'}]}]),/context/);
});

test('browser and Node produce identical document indexes without loading ChartGraph', () => {
  const context = vm.createContext({btoa,atob,TextDecoder});
  for (const file of ['patient-scope','extra-fhir','source-body','note-graph']) {
    vm.runInContext(fs.readFileSync(require.resolve('../dist/' + file + '.js'),'utf8'),context);
  }
  const h = histories.patient, list = [h.patient,...h.resources];
  assert.equal(context.ChartGraph,undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(context.NoteGraph.build(list))),index.build(list));
});
