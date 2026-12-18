'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const { createServer } = require('../serve.cjs');

async function local(t, disablePython = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearleaf-server-'));
  const file = path.join(dir, 'test.sqlite');
  const server = createServer({ file, python: disablePython ? path.join(dir, 'missing-python') : undefined });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    for (let tries = 0; tries < 50; tries++) {
      try {
        for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(file + suffix)) fs.unlinkSync(file + suffix);
        fs.rmdirSync(dir);
        return;
      } catch (error) {
        if (tries === 49) throw error;
        await delay(40);
      }
    }
  });
  function post(route, data, headers = {}) {
    return fetch(base + '/api/' + route, {
      method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(data)
    });
  }
  async function api(route, data = {}) {
    const response = await post(route, data);
    assert.equal(response.status, 200, route);
    return response.json();
  }
  return { base, post, api };
}

test('only local assets are served, and the API requires same-origin JSON with explicit scope', async t => {
  const { base, post } = await local(t, true);
  const home = await fetch(base + '/?state=example');
  assert.match(await home.text(), /Clearleaf/);
  assert.equal(home.headers.get('cache-control'), 'no-store');
  for (const url of ['/data/store.sqlite', '/vendor/%2e%2e%2fserve.cjs', '/backend/store.cjs']) {
    assert.equal((await fetch(base + url)).status, 404);
  }
  for (const origin of ['null', 'https://example.org', '']) {
    const denied = await post('status', {}, { Origin: origin });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.has('access-control-allow-origin'), false);
  }
  const fakeHost = await new Promise((resolve, reject) => {
    http.get(base, { headers: { Host: 'example.org' } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject);
  });
  assert.equal(fakeHost, 403);
  assert.equal((await post('chart', { pid: null })).status, 400);
  assert.equal((await post('search', { question: 'LDL' })).status, 400);
  assert.equal((await post('search', { question: 'LDL', pid: 'Patient/..' })).status, 400);
  assert.equal((await post('status', {}, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post('ingest', { list: ['x'.repeat(10 * 1024 * 1024)] })).status, 413);
});

test('scoped SQLite fallback, directory cursors and explicit library links', async t => {
  const { api, post } = await local(t, true);
  const stats = await api('status');
  assert.equal(stats.backend, 'sqlite');
  assert.equal(stats.patients, 2);
  const page = await api('directory', { limit: 1 });
  const rest = await api('directory', { after: page.next, limit: 1 });
  assert.notEqual(page.items[0].pid, rest.items[0].pid);
  const text = 'Synthetic underwaterhockey record.';
  const imported = await api('ingest', { list: [{ resourceType: 'Note', title: 'Sports', text }] });
  assert.equal(imported.unassigned, true);
  const search = pid => api('search', { question: 'underwaterhockey', pid });
  const library = await search('');
  assert.equal(library.fallback, true);
  assert.equal(library.semantic, false);
  assert.ok(library.hits.length);
  assert.deepEqual((await search(null)).hits, []);
  const key = library.hits[0].bundle;
  assert.equal((await post('link', { key, patient: 'Patient/eli', encounter: 'Encounter/dec26' })).status, 400);
  await api('link', { key, patient: 'Patient/maya', encounter: 'Encounter/dec26' });
  assert.deepEqual((await search('')).hits, []);
  assert.deepEqual((await search('Patient/eli')).hits, []);
  assert.equal((await search(null)).hits[0].pid, 'Patient/maya');
  assert.ok((await api('chart', { pid: 'Patient/maya' })).rows.some(r => r.key === key));
  assert.deepEqual(await api('wiki', { pid: 'Patient/absent' }), { ready: false, pending: false });
});

test('persistent search and indexing stay in the requested patient scope', { timeout: 150000 }, async t => {
  const { api } = await local(t);
  const status = await api('status');
  const result = await api('search', { question: 'LDL', pid: 'Patient/maya' });
  assert.ok(result.hits.length > 0);
  assert.ok(result.hits.every(hit => hit.pid === 'Patient/maya'));
  assert.equal(typeof result.pending, 'number');
  if (status.python && (await api('status')).python) {
    assert.equal(result.fallback, false);
    assert.equal(result.semantic, true);
  }
  const all = await api('search', { question: 'exercise', pid: null });
  assert.ok(all.hits.every(hit => hit.pid.startsWith('Patient/')));
  // The publisher runs separately, after the last embedding for this chart.
  let page;
  for (let attempt = 0; attempt < 400; attempt++) {
    page = await api('wiki', { pid: 'Patient/eli' });
    if (page.ready) break;
    await delay(250);
  }
  assert.ok(page.ready);
  assert.equal(page.graph.pid, 'Patient/eli');
  assert.ok(page.graph.records.length > 0);
});

test('real HTTP, SQLite, BGE and wiki publication with only provider response mocked', {timeout:160000},async t=>{
  const {base,api,post}=await local(t);
  const network=globalThis.fetch;
  let providerCalls=0;
  const quote='No acute fracture or dislocation was seen.';
  t.mock.method(globalThis,'fetch',(url,init)=>{
    if(String(url).startsWith(base+'/'))return network(url,init);
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    const payload=JSON.parse(init.body);
    const {sentences}=JSON.parse(payload.messages[1].content);
    assert.deepEqual(sentences,[{sentence:1,quote}]);
    providerCalls++;
    const entries=['fracture','dislocation'].map(focus=>({sentence:1,quote,focus,category:'conditions',subject:'patient',assertion:'negated'}));
    return Response.json({model:'synthetic/mock',choices:[{message:{content:JSON.stringify({entries})}}]});
  });
  const before=await api('extractions');
  assert.equal(before.counts.pending,21);
  const job=before.items.find(j=>j.key==='DiagnosticReport/wrist-imaging');
  assert.equal(job.pid,'Patient/eli');
  assert.equal((await post('run-extraction',{ids:[job.id],key:''})).status,400);
  assert.equal(providerCalls,0);
  assert.equal((await api('run-extraction',{ids:[job.id],key:'test-only-credential'})).accepted,1);
  const pid='Patient/eli';
  let page;
  for(let i=0;i<500;i++){
    const stats=await api('status');
    if(stats.extractions.failed)assert.fail('Unexpected failed job');
    page=await api('wiki',{pid});
    if(page.ready&&stats.extractions.complete===1&&stats.modelFacts===2)break;
    await delay(200);
  }
  assert.equal(providerCalls,1);
  assert.ok(page.ready);
  assert.doesNotMatch(JSON.stringify(page),/test-only-credential/);
  const mentions=page.graph.records.filter(r=>r.kind==='fact'&&r.bundle===job.key);
  assert.equal(mentions.length,2);
  assert.equal(mentions[0].items[0].assertion,'negated');
  assert.equal(mentions[1].items[0].focus,'dislocation');
  const search=await api('search',{question:'negated fracture',pid});
  if((await api('status')).python)assert.equal(search.semantic,true);
  assert.ok(search.hits.some(x=>x.kind==='fact'&&x.evidence.some(e=>e.focus==='fracture'&&e.text===quote&&e.assertion==='negated')));
  const completed=(await api('extractions')).items.find(j=>j.id===job.id);
  assert.equal(completed.state,'complete');
  assert.equal(completed.count,2);
  assert.deepEqual(completed.models,['synthetic/mock']);
});
