'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const name of ['wiki-text', 'wiki-sample', 'ledger', 'measurements', 'graph', 'icons', 'views', 'directory']) {
  require('../dist/' + name + '.js');
}

function state(extra = []) {
  const seed = WikiExamples.flatMap(x => [x.patient, ...x.resources]);
  const rows = Ledger.ingest([], [...seed, ...extra]).rows;
  const pid = 'Patient/maya';
  return { rows, pid, chart: ChartGraph.build(rows, pid), smart: false };
}

test('Directory shows actual chart counts, separates unassigned documents and opens the correct patient ID', () => {
  const s = state([{ resourceType: 'Note', id: 'unassigned', title: 'Library only', text: 'Unlinked note.' }]);
  const people = Directory.people(s);
  assert.equal(people.length, 2);
  const html = Directory.html(s);
  assert.ok(html.includes('2 patients'));
  assert.ok(html.includes('data-a="go" data-id="library"'));
  assert.ok(html.includes('data-a="importpatient"'));
  assert.ok(html.includes('Add records'));
  assert.ok(html.includes('id="findpatient"'));
  assert.equal(html.match(/id="cohortAsk"/g).length, 1);
  assert.ok(html.indexOf('id="cohortAsk"') < html.indexOf('id="dir-list"'));
  for (const person of people) {
    const graph = ChartGraph.build(s.rows, person.pid);
    assert.equal(person.visits, graph.visits.length);
    assert.equal(person.documents, graph.docs.length);
    assert.equal(person.latest, graph.visits[0].date);
    assert.ok(html.includes('data-a="patient" data-id="' + person.pid + '"'));
    assert.ok(html.includes(person.name));
    assert.ok(html.includes(Views.dt(person.patient.birthDate)));
    assert.ok(html.includes(Views.dt(person.latest)));
  }
  assert.doesNotMatch(html, /Library only|Disconnect SMART/);
});

test('the empty ThreadAtlas store prompts for synthetic records and never presents itself as seeded demo charts',()=>{
  const s={directory:{items:[],total:0},stats:{threadatlas:true}};
  assert.match(Directory.html(s),/Local research · ThreadAtlas/);
  assert.match(Directory.html(s),/Use Add records to import synthetic/);
  assert.doesNotMatch(Directory.html(s),/Demo charts|Synthea/);
  assert.doesNotMatch(Directory.html({...s,stats:{}}),/ThreadAtlas/);
  assert.match(Directory.html({...s,filter:'missing'}),/No patients match/);
});
test('Generated charts use escaped names, clear provenance and explicit date gaps', () => {
  const s = state([
    { resourceType: 'Patient', id: 'derived-1', generated: true, name: [{ text: 'A <chart> & "B"' }] },
    { resourceType: 'Patient', id: 'derived-2', generated: true }
  ]);
  const html = Directory.html(s);
  assert.doesNotMatch(html, /<chart>/);
  assert.match(html, /A &lt;chart&gt; &amp; &quot;B&quot;/);
  assert.match(html, /From records/);
  assert.match(html, /ID derived-1/);
  assert.match(html, /ID derived-2/);
  assert.match(html, /Birth date unavailable/);
  assert.match(html, /No visits recorded/);
});

test('SMART renders only the authorized chart even when the state contains additional patients', () => {
  const s = state();
  s.smart = true;
  const html = Directory.html(s);
  assert.deepEqual(Directory.people(s).map(person => person.pid), [s.pid]);
  assert.match(html, /SMART access is limited/);
  assert.match(html, /data-a="leave"/);
  assert.match(html, /Disconnect SMART/);
  assert.match(html, /1 patient</);
  assert.doesNotMatch(html, /importpatient|Eli Brooks|Patient\/eli/);
});

test('Search ignores case, accents, word order and whitespace. Clearing restores rows and count', t => {
  const rows = ['josé rivera patient/q-004', 'maya sullivan patient/maya'].map(text => ({
    dataset: { lookup: text.normalize('NFD').replace(/\p{M}/gu, '') }, hidden: false
  }));
  const elements = { 'dir-list': { children: rows }, 'dir-count': {}, 'dir-empty': {} };
  const original = globalThis.document;
  globalThis.document = { getElementById: id => elements[id] };
  t.after(() => { if (original) globalThis.document = original; else delete globalThis.document; });
  Directory.filter('  RiverA  José  ');
  assert.deepEqual(rows.map(r => r.hidden), [false, true]);
  assert.equal(elements['dir-count'].textContent, '1 of 2 patients');
  Directory.filter('q-004');
  assert.deepEqual(rows.map(r => r.hidden), [false, true]);
  Directory.filter('Patient/maya');
  assert.deepEqual(rows.map(r => r.hidden), [true, false]);
  Directory.filter('nobody');
  assert.ok(rows.every(r => r.hidden));
  assert.equal(elements['dir-empty'].hidden, false);
  Directory.filter('');
  assert.ok(rows.every(r => !r.hidden));
  assert.equal(elements['dir-count'].textContent, '2 patients');
  assert.equal(elements['dir-empty'].hidden, true);
});
