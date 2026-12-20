'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const file of ['wiki-text', 'wiki-sample', 'ledger', 'measurements', 'graph', 'icons', 'views', 'directory']) {
  require('../dist/' + file + '.js');
}
const rows = Ledger.ingest([], [WikiSample.patient, ...WikiSample.resources]).rows;
const pid = 'Patient/' + WikiSample.patient.id;
const chart = ChartGraph.build(rows, pid);
function render(page, query = '', smart = false) {
  const state = { page, query, smart, rows, pid, chart, patient: chart.patient.r };
  return Views.main(state, page === 'library' ? ChartGraph.build(rows, '') : chart);
}
function patientControls(html) {
  assert.equal(html.match(/id="search"/g)?.length, 1);
  assert.equal(html.match(/data-a="ask"/g)?.length, 1);
  assert.match(html, /<form[^>]*id="search"[^>]*>[\s\S]*?<(?:input|textarea)[^>]*name="query"[^>]*>[\s\S]*?<\/form>/);
  assert.match(html, /type="submit" class="primary" data-a="ask"[^>]*>.*Ask an AI Agent/);
  assert.doesNotMatch(html,/Run search|Search or ask|class="suggested"|data-a="prompt"|<kbd>/);
}

test('patient overview places one agent question field between identity and chart contents', () => {
  for (const smart of [false, true]) {
    const html = render('overview', '', smart);
    patientControls(html);
    const header = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/)[0];
    assert.doesNotMatch(header, /id="search"|data-a="ask"/);
    const between = html.match(/<section class="(hero|chart-identity)">[\s\S]*?<\/section>([\s\S]*?)<div\b[^>]*class="[^"]*\bcolumns\b/);
    assert.ok(between);
    assert.equal(between[1],smart?'chart-identity':'hero');
    patientControls(between[2]);
  }
});

test('patient answer retains a single editable escaped question and clear action', () => {
  const html = render('overview', 'LDL "then" & <now>');
  patientControls(html);
  assert.match(html, /value="LDL &quot;then&quot; &amp; &lt;now&gt;"/);
  assert.match(html, /data-a="clear"/);
  assert.match(html, /id="matches"/);
});

test('directory, library and patient subpages keep controls scoped to the current page', () => {
  const directory = render('patients');
  assert.match(directory, /id="findpatient"/);
  assert.match(directory, /id="cohortAsk"/);
  assert.doesNotMatch(directory, /id="search"|data-a="ask"/);
  const library = render('library');
  assert.equal(library.match(/id="search"/g)?.length, 1);
  assert.match(library, /<input[^>]*placeholder="[^"]*library/i);
  assert.doesNotMatch(library, /data-a="ask"|id="cohortAsk"/);
  for (const page of ['encounters', 'documents', 'results']) patientControls(render(page));
});
