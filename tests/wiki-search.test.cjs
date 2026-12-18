'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const beside = path.join(__dirname, 'wiki-search.js');
require(fs.existsSync(beside) ? beside : '../dist/wiki-search.js');
const { keyword, retrieve } = globalThis.WikiSearch;
const row = (id, text, edges = {}, bundle = id, kind = 'fact') => ({ id, text, edges, bundle, kind });
const ids = rows => rows.map(r => r.id);
const groups = results => results.map(r => r.bundle);
const numbered = (n, text = 'unrelated') => Array.from({ length: n },
  (_, i) => row('r' + String(i).padStart(2, '0'), text));

test('literal BM25 matches Unicode, punctuation and whole words, returning original records', () => {
  const rows = [row('b', 'A1c 5.5'), row('a', 'MÉDICAL LDL'), row('c', 'LDLcalc')];
  assert.deepEqual(ids(keyword('medical', rows)), ['a']);
  assert.deepEqual(ids(keyword('ldl?', rows)), ['a']);
  assert.equal(keyword('a1C', rows)[0], rows[0]);
  assert.deepEqual(ids(keyword('“ldl” + A1c', rows)), ['a', 'b']);
  assert.deepEqual(keyword('[]!', rows), []);
  assert.deepEqual(keyword('absent', rows), []);
});

test('rare terms outweigh common terms, term frequency saturates, length is normalized', () => {
  const rows = [row('a', 'chart'), row('b', 'chart chart'), row('c', 'chart entry entry'),
    row('d', 'chart entry'), row('e', 'one very long note about pollen allergies')];
  assert.deepEqual(ids(keyword('chart', rows)), ['b', 'a', 'd', 'c']);
  assert.equal(keyword('chart pollen', rows)[0].id, 'e');
});

test('lexical fallback excludes unmatched records, including linked neighbors', () => {
  const rows = [row('one', 'yearly exam', { next: ['two'] }), row('two', 'allergy')];
  for (const vectors of [null, undefined, [0.1], [0.5, NaN]]) {
    assert.deepEqual(retrieve('absent', rows, vectors), []);
    assert.deepEqual(groups(retrieve('exam', rows, vectors)), ['one']);
  }
  assert.deepEqual(retrieve('  ', rows, [1, 0]), []);
  assert.deepEqual(retrieve('exam', rows, null, 0), []);
  assert.deepEqual(retrieve('exam', [], []), []);
});

test('reciprocal rank fusion uses one-based ranks and vector similarity for ties', () => {
  const rows = [row('b', 'lipids'), row('a', 'lipids'), row('c', 'imaging')];
  const packet = retrieve('lipids', rows, new Float32Array([0.75, 0.5, 0.25]));
  assert.deepEqual(groups(packet), ['b', 'a', 'c']);
  assert.equal(packet[0].via, 'Keyword + semantic');
  assert.equal(packet[2].via, 'Semantic');
  assert.ok(Math.abs(packet[0].score - (1 / 61 + 1 / 62 + 0.75e-12)) < 1e-15);
  assert.deepEqual(groups(retrieve('synonym', rows, [0.1, 0.2, 0.3])), ['c', 'a', 'b']);
});

test('bundle score follows its top member and count limit never splits a group', () => {
  const rows = [row('c', 'exam', {}, 'visit', 'cell'), row('b', 'exam', {}, 'lab'),
    row('a', 'exam', {}, 'visit')];
  rows.forEach(Object.freeze);
  Object.freeze(rows);
  const packet = retrieve('exam', rows, null, 1);
  assert.equal(packet.length, 1);
  assert.equal(packet[0].score, 1 / 61);
  assert.equal(packet[0].bundle, 'visit');
  assert.equal(packet[0].via, 'Keyword');
  assert.deepEqual(ids(packet[0].items), ['a', 'c']);
  assert.equal(packet[0].items[0], rows[2]);
  assert.deepEqual(ids(rows), ['c', 'b', 'a']);
});

test('search arms each nominate 40 records, while keyword returns all instant matches', () => {
  const rows = numbered(90, 'record');
  const vectors = rows.map((_, i) => i / rows.length);
  const packet = retrieve('record', rows, vectors, 100);
  assert.equal(keyword('record', rows).length, 90);
  assert.equal(retrieve('record', rows, null).length, 19);
  assert.equal(retrieve('record', rows, null, 100).length, 40);
  assert.equal(packet.filter(r => r.via === 'Semantic').length, 40);
  assert.equal(packet.filter(r => r.via === 'Keyword').length, 40);
  assert.equal(packet.length, 80);
});

test('only 20 frontier records expand, with 10 distinct neighbors per named edge', () => {
  const rows = numbered(55);
  const targets = ids(rows.slice(40, 52)).reverse();
  rows[0].edges = { facts: ['unknown', 'r00', 'r40', ...targets], next: ['r52'] };
  rows[19].edges = { facts: ['r53'] };
  rows[20].edges = { facts: ['r54'] };
  const packet = retrieve('query', rows, rows.map((_, i) => 1 - i / 100), 100);
  assert.deepEqual(groups(packet.filter(r => r.via === '1 hop')), [...ids(rows.slice(40, 50)), 'r52', 'r53']);
  assert.equal(packet.length, 52);
});

test('walk applies the per-hop discount, prunes cycles, and stops after two hops', () => {
  const rows = numbered(45);
  rows[0].edges = { facts: ['r40', 'r41'] };
  rows[40].edges = { next: ['r42', 'r43', 'r00'] };
  rows[42].edges = { next: ['r44'] };
  rows[41].edges = { previous: ['r40'] };
  const vectors = [...Array(40).fill(1), 0.65, 0.4, 0.75, 0.8, 0.9];
  const packet = retrieve('query', rows, vectors, 100);
  // Discounted values are .52, .32, .48 and .512 respectively.
  const walked = packet.filter(r => r.via.endsWith('hop') || r.via.endsWith('hops'));
  assert.deepEqual(groups(walked), ['r40', 'r43', 'r42', 'r41']);
  assert.deepEqual(walked.map(r => r.via), ['1 hop', '2 hops', '2 hops', '1 hop']);
  assert.ok(Math.abs(walked[0].score - (1 / 61 + 0.65e-12)) < 1e-15);
  assert.equal(packet.length, 44);
});

test('results never follow a missing ID into another invocation', () => {
  const a = [row('same', 'allergy', { related: ['other'] }), row('other', 'pollen')];
  const b = [row('same', 'wrist', { related: ['other'] })];
  retrieve('allergy', a, [1, 0.5]);
  const packet = retrieve('wrist', b, [1]);
  assert.deepEqual(packet.flatMap(r => r.items), b);
  assert.deepEqual(keyword('pollen', b), []);
});
