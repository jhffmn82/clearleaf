'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const local = path.join(__dirname, 'wiki-text.js');
require(fs.existsSync(local) ? local : '../dist/wiki-text.js');
const { extract, suggest } = globalThis.WikiText;
const day = '2026-01-11';
function check(source, expected) {
  const spans = extract(source, day);
  let cursor = 0;
  assert.equal(spans.length, expected.length);
  for (const [i, [quote, category, date = day]] of expected.entries()) {
    const start = source.indexOf(quote, cursor);
    assert.ok(start >= 0);
    cursor = start + quote.length;
    assert.deepEqual(spans[i], { start, end: cursor, category, date });
    assert.equal(source.slice(spans[i].start, spans[i].end), quote);
  }
}

test('UTF-16 offsets survive bullets, emoji, accent combinations, CRLF and repeated phrases', () => {
  const line = '🌿 Rene\u0301 has a note.';
  check('  ' + line + ' \r\n  ' + line + '  \r\n\u2028 - Denies cough.\rDenies cough.  Denies cough.\n', [
    [line, 'notes'], [line, 'notes'], ['- Denies cough.', 'conditions'],
    ['Denies cough.', 'conditions'], ['Denies cough.', 'conditions']
  ]);
  check('\r\n  \t\n  ', []);
});

test('ISO calendar dates, heading dates, same-line dates, invalid dates and fallback', () => {
  check([
    '2024-02-29 Labs:', '  LDL 105 mg/dL', '  Glucose 80 mg/dL',
    '2026-09-08 BP 110/70. Pulse 70 bpm.', '  Date: 2026-02-29',
    '2026-02-30 A1c 6.4%.', '2026-13-01 BP pending.', '2025-05-12T12:42:00Z LDL 87.',
    '2025-05-121 BP not available.', '2026-01-01', 'HbA1c 5.0% on 2025-03-21.', 'Glucose unknown.'
  ].join('\n'), [
    ['LDL 105 mg/dL', 'results', '2024-02-29'], ['Glucose 80 mg/dL', 'results', '2024-02-29'],
    ['2026-09-08 BP 110/70.', 'results', '2026-09-08'], ['Pulse 70 bpm.', 'results', '2026-09-08'],
    ['2026-02-30 A1c 6.4%.', 'results'], ['2026-13-01 BP pending.', 'results'],
    ['2025-05-12T12:42:00Z LDL 87.', 'results', '2025-05-12'], ['2025-05-121 BP not available.', 'results'],
    ['HbA1c 5.0% on 2025-03-21.', 'results', '2025-03-21'], ['Glucose unknown.', 'results', '2026-01-01']
  ]);
});

test('multiline headings, neutral entries, and inline labels retain exact evidence', () => {
  check([
    '## Medical history', '  - Unconfirmed breathing concerns', 'Current medications:', '  • Example 25',
    '[Allergies]', '  Aspirin', '  Peanuts', '**Immunizations:**', '  Seasonal 2024',
    'Surgical history:', '  Ear tubes', 'Results: pending.', 'Care plan — next Friday.', 'Notes: brought paperwork.'
  ].join('\r\n'), [
    ['- Unconfirmed breathing concerns', 'conditions'], ['• Example 25', 'medications'],
    ['Aspirin', 'allergies'], ['Peanuts', 'allergies'], ['Seasonal 2024', 'immunizations'],
    ['Ear tubes', 'procedures'], ['Results: pending.', 'results'], ['Care plan — next Friday.', 'care'],
    ['Notes: brought paperwork.', 'notes']
  ]);
});

test('English clues preserve uncertainty, negation, numbers, abbreviations and medication status', () => {
  const lines = [
    ['Dr. Doe did not confirm asthma; symptoms uncertain.', 'conditions'],
    ['Not taking metformin 500 mg.', 'medications'], ['A1c 6.2% (unverified).', 'results'],
    ['No surgery reported.', 'procedures'], ['No known drug allergies.', 'allergies'],
    ['Declined flu shot.', 'immunizations'], ['Follow up in six weeks.', 'care'],
    ['May bring a family member.', 'notes']
  ];
  check(lines.map(([q]) => q).join(' '), lines);
  const wrapped = 'No evidence of:\r\n  - fever\r\n  - cough';
  check(wrapped + '\nBP unknown.', [[wrapped, 'conditions'], ['BP unknown.', 'results']]);
});

// No external connections. Every test that calls suggest replaces fetch first.
function mock(t, implementation) {
  return t.mock.method(globalThis, 'fetch', implementation);
}
function response(content) {
  return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
}

test('only explicit opt-in calls the API, and only unambiguous exact quotes can return', async t => {
  const text = '2025-09-09 No asthma. No cough. No cough. BP 116/72. No lab results pending.';
  const request = mock(t, async (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.headers.Authorization, 'Bearer unit-test-only');
    assert.equal(options.body.includes('unit-test-only'), false);
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'openrouter/free');
    assert.deepEqual(JSON.parse(body.messages[1].content), [
      '2025-09-09 No asthma.', 'BP 116/72.', 'No lab results pending.'
    ]);
    return response(JSON.stringify([
      { quote: 'BP 116/72.', category: 'results', date: '2001-01-01', start: 0 },
      { quote: 'asthma.', category: 'conditions' }, { quote: 'No cough.', category: 'conditions' },
      { quote: 'No lab results pending.', category: '__proto__' },
      { quote: 'BP 116/72.', category: 'results' }, { quote: 'No asthma.', category: 'conditions' },
      { quote: '2025-09-09 No asthma.', category: 'conditions' }, { quote: 'Imaginary note.', category: 'notes' }
    ]));
  });
  const local = extract(text, day);
  assert.equal(request.mock.calls.length, 0);
  assert.deepEqual(await suggest(text, day, 'unit-test-only'), [local[0], local[3]]);
  assert.equal(request.mock.calls.length, 1);
});

test('excludes matching substrings elsewhere and conflicting suggestions, handles JSON fences', async t => {
  const text = 'No fever. fever.\nNext Friday.\nPossible migraine.';
  const quotes = [
    { category: 'conditions', quote: 'fever.' },
    { category: 'notes', quote: 'Possible migraine.' },
    { category: 'conditions', quote: 'Possible migraine.' },
    { category: 'care', quote: 'Next Friday.' }
  ];
  mock(t, async () => response('\x60\x60\x60json\n' + JSON.stringify(quotes) + '\n\x60\x60\x60'));
  assert.deepEqual(await suggest(text, day, 'mock'), [{ ...extract(text, day)[2], category: 'care' }]);
});

test('ambiguous-only notes and missing keys send nothing', async t => {
  const request = mock(t, async () => { throw Error('Unexpected network request'); });
  assert.deepEqual(await suggest('No fever.\nNo fever.', day, 'mock'), []);
  await assert.rejects(suggest('No fever.', day, '   '), /unavailable/);
  assert.equal(request.mock.calls.length, 0);
});

test('malformed replies and provider failures do not echo source text or credentials', async t => {
  const responses = [
    response('We suggest a diagnosis.'), response('{}'), response('[]'),
    response('[{"quote":"fever.","category":"conditions"}]'), { ok: false }
  ];
  mock(t, async () => {
    if (responses.length) return responses.shift();
    throw Error('provider error with unit-test-only and No fever.');
  });
  for (let i = 0; i < 6; i++) {
    await assert.rejects(suggest('No fever.', day, 'unit-test-only'), error =>
      /unavailable/.test(error.message) && !/fever|unit-test-only|provider/.test(error.message));
  }
});
