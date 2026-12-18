'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../dist/source-body.js');
require('../dist/wiki-text.js');
const { read, fields } = globalThis.SourceBody;
const inline = (text, type = 'text/plain') => ({
  contentType: type, title: 'Metadata only', data: Buffer.from(text).toString('base64')
});
const doc = (...attachments) => ({
  resourceType: 'DocumentReference', description: 'Do not include this heading',
  content: attachments.map(attachment => ({ attachment }))
});
const html = body => read(doc(inline(body, 'text/html; charset=utf-8')));

test('plain notes and supported attachments keep original UTF-16 text, spaces and line endings', () => {
  const raw = '  🧪 Rene\u0301\r\nNo cough.  \r\n';
  const note = { resourceType: 'Note', title: 'Private heading', text: raw };
  assert.equal(read(note), raw);
  assert.deepEqual(fields(note), [{ path: 'text', text: raw, format: 'text/plain' }]);
  const md = '## Plan\n\n  * keep <b>literal</b> &amp; units\n';
  const r = doc(inline(raw, 'TEXT/PLAIN; charset=UTF-8'), inline('  '), inline(md, 'text/markdown'));
  assert.equal(read(r), raw + '\n\n' + md);
  assert.deepEqual(fields(r), [
    { path: 'content.0.attachment.data', text: raw, format: 'text/plain' },
    { path: 'content.2.attachment.data', text: md, format: 'text/markdown' }
  ]);
});

test('HTML paragraphs and tables retain row order, cells, entities and inline punctuation', () => {
  const markup = '<!DOCTYPE html><html><HEAD><title>Ignored</title></HEAD><body>' +
    '<h1>  Visit &amp; labs  </h1><p>No <b>new</b> concerns.<br/>No fever.</p>' +
    '<table><thead><tr><th>Test</th><th>Result</th></tr></thead>' +
    '<tbody><tr><td> LDL </td><td><p>&lt; 120&nbsp;mg/dL</p></td></tr>' +
    '<tr><td>Temperature</td><td>37.1&deg;C</td></tr></tbody></table>' +
    '<p>Jos&eacute; &#128512; &#x1F9EA; &mdash; 1 &le; 2 &lt; 3.</p></body></html>';
  const expected = 'Visit & labs\nNo new concerns.\nNo fever.\nTest | Result\nLDL | < 120 mg/dL\nTemperature | 37.1°C\nJosé 😀 🧪 — 1 ≤ 2 < 3.';
  assert.equal(html(markup), expected);
  assert.equal(html('<div>  BP < 130 and O<sub>2</sub> &gt; 92%.  </div>'), 'BP < 130 and O2 > 92%.');
  assert.equal(html('<p>&amp;lt; &unknown; &#x110000;</p>'), '&lt; &unknown; �');
});

test('no DOM parsing, active tags, event handlers, URL loads or attribute text', t => {
  const calls = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected request'); });
  const marker = '__clearleafSourceBodyWasExecuted';
  assert.equal(globalThis[marker], undefined);
  const remote = 'https://example.invalid/external';
  const unsafe = '<div><style>body{background:url(' + remote + ')}</style>' +
    '<script>globalThis.' + marker + '=1;fetch("' + remote + '")</script>' +
    '<!-- hidden --><iframe src="' + remote + '">frame</iframe><svg><script>bad()</script></svg>' +
    '<a title="ignore > this" href="' + remote + '">Read lab</a> <img src="' + remote + '" onerror="bad()">today.</div>';
  const data = doc(inline(unsafe, 'text/html'), { url: remote, contentType: 'text/plain' });
  assert.equal(read(data), 'Read lab today.');
  assert.equal(html('Before<script>ignored'), 'Before');
  assert.equal(html('Results: &lt;strong&gt;text&lt;/strong&gt;'), 'Results: <strong>text</strong>');
  assert.equal(calls.mock.calls.length, 0);
  assert.equal(globalThis[marker], undefined);
});

test('Composition follows nested sections in source order without titles or narrative metadata', () => {
  const r = { resourceType: 'Composition', title: 'Top title', text: { div: '<p>Overview omitted</p>' },
    section: [
      { title: 'Metadata', text: { div: '<div xmlns="http://www.w3.org/1999/xhtml">First</div>' },
        section: [{ text: { div: '<p>Second</p>' } }, { section: [{ text: { div: '<xhtml:p>Third</xhtml:p>' } }] }] },
      { title: 'No body' }, { text: { div: '<div>Last</div>' } }
    ] };
  assert.equal(read(r), 'First\n\nSecond\n\nThird\n\nLast');
  assert.deepEqual(fields(r).map(x => x.path), [
    'section.0.text.div', 'section.0.section.0.text.div', 'section.0.section.1.section.0.text.div', 'section.2.text.div'
  ]);
  assert.ok(fields(r).every(f => f.format === 'application/xhtml+xml'));
});

test('report provenance retains original attachment indices, then conclusion and annotations', () => {
  const report = { resourceType: 'DiagnosticReport', status: 'entered-in-error',
    presentedForm: [inline('🧪 Original.'), inline('Skipped', 'application/pdf'),
      inline('<p>No fever.</p>', 'application/xhtml+xml')],
    conclusion: 'No fever.', note: [null, { text: '  Recheck tomorrow.\r\n' }] };
  const source = read(report);
  assert.equal(source, '🧪 Original.\n\nNo fever.\n\nNo fever.\n\n  Recheck tomorrow.\r\n');
  // Extraction policy (including inactive records) belongs to the chart graph.
  assert.deepEqual(fields(report).map(x => x.path), ['presentedForm.0.data', 'presentedForm.2.data', 'conclusion', 'note.1.text']);
  const offsets = WikiText.extract(source, '2026-10-05').filter(x => source.slice(x.start, x.end) === 'No fever.');
  assert.deepEqual(offsets.map(x => x.start), [source.indexOf('No fever.'), source.lastIndexOf('No fever.')]);
  assert.equal(fields(report).map(x => x.text).join('\n\n'), source);
});

test('clinical text fields remain distinct from labels and metadata', () => {
  assert.deepEqual(fields({ resourceType: 'CarePlan', title: 'Metadata', description: 'Keep the log.' }),
    [{ path: 'description', text: 'Keep the log.', format: 'text/plain' }]);
  assert.equal(read({ resourceType: 'ClinicalImpression', summary: 'Summary only.', description: 'Omitted' }), 'Summary only.');
  const request = { resourceType: 'MedicationRequest', dosageInstruction: [{ text: 'As directed.' }, {}, { text: 'With food.' }],
    note: [{ text: 'Patient requested clarification.' }] };
  assert.deepEqual(fields(request).map(x => x.path), ['dosageInstruction.0.text', 'dosageInstruction.2.text', 'note.0.text']);
  assert.equal(read(request), 'As directed.\n\nWith food.\n\nPatient requested clarification.');
  assert.equal(read({ resourceType: 'Observation', note: [{ text: 'Unverified reading.' }] }), 'Unverified reading.');
  assert.equal(read({ resourceType: 'Patient', name: [{ text: 'Omit' }] }), '');
});

test('unknown formats, corrupt data, missing paths and title-only documents produce no derived body', () => {
  const broken = doc({ contentType: 'text/html', data: '%%%%' }, { contentType: 'text/plain', data: '/w==' },
    inline('Title', 'text/html-malformed'), inline('No text', 'application/pdf'), null, {});
  for (const value of [null, undefined, {}, { resourceType: 'Composition', section: [null, {}] }, broken]) {
    assert.deepEqual(fields(value), []);
    assert.equal(read(value), '');
  }
});
