'use strict';
// Exercise the adapter in isolation with a fake browser tab and fake SMART SDK.
// No network, server, real patient or account is used by these tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = path.resolve(__dirname, '../dist/wiki-smart.js');
const source = fs.readFileSync(fs.existsSync(script) ? script : path.join(__dirname, 'wiki-smart.js'), 'utf8');
const types = [
  'Encounter', 'Condition', 'Observation', 'DiagnosticReport', 'Procedure',
  'MedicationRequest', 'MedicationStatement', 'AllergyIntolerance',
  'Immunization', 'CarePlan', 'DocumentReference', 'ClinicalImpression', 'Composition'
];
const example = { resourceType: 'Patient', id: 'example-1' };
const stateKey = 'test-state';
const granted = 'patient/Patient.read patient/Observation.read';
const record = (resourceType, id, reference = 'Patient/' + example.id) => ({
  resourceType, id,
  [['Immunization', 'AllergyIntolerance'].includes(resourceType) ? 'patient' : 'subject']: { reference }
});
const bundle = (items = [], next) => ({
  resourceType: 'Bundle', type: 'searchset', entry: items.map(resource => ({ resource })),
  link: next ? [{ relation: 'next', url: next }] : []
});
const coverage = (result, type) => result.coverage.find(row => row.type === type);

function sandbox(respond = () => bundle()) {
  const location = new URL('https://demo.example/wiki/?code=test-code&state=' + stateKey);
  const store = new Map([['wiki.smart', stateKey]]);
  const sessionStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key)
  };
  const calls = { launches: [], ready: [], reads: [], requests: [], peak: 0 };
  let busy = 0;
  const client = {
    state: { tokenResponse: { access_token: 'dummy-for-tests', scope: granted } },
    patient: { id: example.id, async read(options) { calls.reads.push(options); return example; } },
    async request(request, options) {
      const url = new URL(request.url, client.state.serverUrl + '/');
      calls.requests.push({ url, request, options });
      calls.peak = Math.max(calls.peak, ++busy);
      try {
        await Promise.resolve();
        return await respond(url.pathname.split('/').pop(), url);
      } finally {
        busy--;
      }
    }
  };
  const oauth2 = {
    async authorize(options) { calls.launches.push(options); },
    async ready(options) { calls.ready.push(options); return client; }
  };
  const env = {
    URL, URLSearchParams, btoa, AbortSignal, FHIR: { oauth2 }, location, sessionStorage,
    crypto: { randomUUID: () => stateKey },
    history: { replaceState(_state, _title, url) { location.href = new URL(url, location).href; } }
  };
  vm.runInNewContext(source, env, { filename: 'wiki-smart.js' });
  const smart = env.WikiSmart;
  client.state.serverUrl = smart.settings.iss;
  return { smart, calls, client, location, store, oauth2 };
}

test('Read-only patient launch pins sandbox, callback, scopes and PKCE despite URL overrides', async () => {
  const { smart, calls, location, store } = sandbox();
  location.search = '?iss=https://other.example/&launch=untrusted';
  store.clear();
  await smart.connect();
  const [opts] = calls.launches;
  assert.equal(location.search, '');
  assert.equal(new URL(opts.iss).origin, 'https://launch.smarthealthit.org');
  assert.equal(opts.redirectUri, 'https://demo.example/wiki/');
  assert.equal(opts.clientId, 'my_web_app');
  assert.equal(opts.clientSecret, undefined);
  assert.equal(opts.pkceMode, 'required');
  assert.equal(opts.stateKey, store.get('wiki.smart'));
  assert.equal(smart.active(), true);
  assert.deepEqual(opts.scope.split(' ').sort(),
    ['launch/patient', 'patient/Patient.read', ...types.map(t => 'patient/' + t + '.read')].sort());
});

test('Opening a local file cannot begin SMART. A rejected launch leaves no pending state', async () => {
  const { smart, calls, location, oauth2 } = sandbox();
  location.href = 'file:///example/index.html';
  await assert.rejects(smart.connect(), /^Error: server$/);
  assert.equal(calls.launches.length, 0);
  location.href = 'https://demo.example/wiki/';
  oauth2.authorize = async () => { throw Error('private SDK details'); };
  await assert.rejects(smart.connect(), /^Error: auth$/);
  assert.equal(smart.active(), false);
});

test('Reject absent, mismatched and ambiguous callbacks before exchanging codes', async () => {
  for (const search of ['?error=access_denied', '?code=x', '?code=x&state=wrong', '?state=wrong',
    '?code=x&state=test-state&state=another', '?code=x&code=y&state=test-state', null]) {
    const { smart, location, store, calls } = sandbox();
    if (search == null) store.clear();
    else location.search = search;
    await assert.rejects(smart.complete(), /^Error: auth$/);
    assert.equal(location.search, '');
    assert.equal(calls.ready.length, 0);
    assert.equal(calls.reads.length, 0);
  }
});

test('A failed exchange, missing or expired grant, or different issuer stops before a FHIR read', async () => {
  for (const issue of ['exchange', 'missing', 'expired', 'issuer']) {
    const { smart, client, calls, oauth2 } = sandbox();
    if (issue === 'exchange') oauth2.ready = async () => { throw Error('private details'); };
    if (issue === 'missing') delete client.state.tokenResponse.access_token;
    if (issue === 'expired') client.state.expiresAt = 1;
    if (issue === 'issuer') client.state.serverUrl = 'https://other.example/fhir';
    await assert.rejects(smart.complete(), /^Error: auth$/);
    assert.equal(calls.reads.length, 0);
    assert.equal(calls.requests.length, 0);
    assert.equal(smart.active(), false);
  }
});

test('Missing or invalid context and an inaccessible or mismatched Patient prevent all searches', async () => {
  for (const id of ['', 'invalid/id', '..', 'other-patient', 'denied']) {
    const { smart, client, calls } = sandbox();
    client.patient.id = id;
    if (id === 'denied') client.patient.read = async () => { throw Error('sensitive details'); };
    await assert.rejects(smart.complete(), id === 'denied' ? /^Error: patient$/ : /^Error: context$/);
    assert.equal(calls.requests.length, 0);
  }
});

test('Search all thirteen related types for the authorized patient with bounded concurrency and no code filter', async () => {
  const { smart, calls, location } = sandbox(type => bundle([record(type, 'one')]));
  location.searchParams.set('patient', 'ignore-this-id');
  const result = await smart.complete();
  assert.equal(calls.ready[0].stateKey, stateKey);
  assert.equal(location.search, '');
  assert.equal(calls.reads.length, 1);
  assert.equal(calls.reads[0].redirect, 'error');
  assert.equal(calls.requests.length, types.length);
  assert.ok(calls.peak > 1 && calls.peak <= 3);
  for (const { url, request, options } of calls.requests) {
    assert.ok(url.href.startsWith(smart.settings.iss + '/'));
    assert.equal(url.searchParams.get('patient'), example.id);
    assert.equal(url.searchParams.get('_count'), '100');
    assert.equal(url.searchParams.has('code'), false);
    assert.equal(request.redirect, 'error');
    assert.equal(request.cache, 'no-store');
    assert.equal(options.pageLimit, 1);
  }
  // Same id on distinct types is legitimate. No credentials or SDK objects escape.
  assert.deepEqual(structuredClone(result), {
    patient: example, resources: types.map(t => record(t, 'one')), granted,
    coverage: types.map(type => ({ type, count: 1, status: 'ok' }))
  });
});

test('Only same-patient records pass, including versioned references and patient fields', async () => {
  const { smart } = sandbox(type => bundle([
    record(type, 'good', 'Patient/example-1/_history/2'),
    record(type, 'absolute', smart.settings.iss + '/Patient/example-1'),
    record(type, 'other', 'Patient/example-10'), record(type, 'group', 'Group/example-1'),
    record(type, 'unknown', ''), record(type, 'foreign', 'https://other.example/Patient/example-1'),
    example, { resourceType: type, id: 'missing-reference' }
  ]));
  const result = await smart.complete();
  assert.equal(result.resources.length, types.length * 2);
  assert.ok(result.resources.every(r => ['good', 'absolute'].includes(r.id)));
  assert.ok(result.coverage.every(r => r.count === 2 && r.status === 'partial'));
});

test('Continue type and opaque cursor pages, deduplicate IDs, preserve raw values, never fetch attachments', async () => {
  const doc = { ...record('DocumentReference', 'attachment'), content: [{ attachment: { url: 'https://other.example/report' } }] };
  const obs = id => ({ ...record('Observation', id), valueString: 'original text' });
  const { smart, calls, location } = sandbox((type, url) => {
    if (type === 'DocumentReference') return bundle([doc]);
    if (url.searchParams.has('_getpages')) return bundle([obs('third')]);
    if (type !== 'Observation') return bundle();
    if (url.searchParams.has('page')) return bundle([obs('first'), obs('second')], smart.settings.iss + '?_getpages=demo');
    return bundle([obs('first')], 'Observation?page=2');
  });
  location.search = ''; // Authorized tab reload.
  const result = await smart.complete();
  assert.equal(calls.requests.length, types.length + 2);
  assert.deepEqual(structuredClone(result.resources), [obs('first'), obs('second'), obs('third'), doc]);
  assert.equal(coverage(result, 'Observation').status, 'ok');
  assert.equal(coverage(result, 'Observation').count, 3);
});

test('Failures, partial pages, OperationOutcome and successful empty searches stay distinct', async () => {
  const { smart } = sandbox((type, url) => {
    if (type === 'Immunization' || url.searchParams.has('page')) throw Error('private details');
    if (type === 'MedicationRequest') return { ...bundle(), type: 'history' };
    if (type === 'Condition') return bundle([record(type, 'one')], '?page=2');
    if (type === 'Encounter') return bundle([{ resourceType: 'OperationOutcome' }, record(type, 'two')]);
    if (type === 'Procedure') return { ...bundle(), total: 10 };
    return bundle();
  });
  const result = await smart.complete();
  assert.equal(coverage(result, 'Immunization').status, 'failed');
  assert.equal(coverage(result, 'MedicationRequest').status, 'failed');
  assert.equal(coverage(result, 'Condition').status, 'partial');
  assert.equal(coverage(result, 'Encounter').status, 'partial');
  assert.equal(coverage(result, 'Procedure').status, 'partial');
  assert.equal(coverage(result, 'Observation').status, 'ok');
  assert.equal(coverage(result, 'Observation').count, 0);
  assert.equal(result.resources.length, 2);
});

test('Never follow pagination beyond the authorized service, resource type or patient', async () => {
  for (const next of ['https://other.example/fhir/Observation', '//other.example/',
    '../other-service', 'Patient', 'Observation/other', 'Observation?patient=someone-else',
    'Observation?subject=Patient/another']) {
    const { smart, calls } = sandbox(type => type === 'Observation' ? bundle([record(type, 'one')], next) : bundle());
    const result = await smart.complete();
    assert.equal(calls.requests.length, types.length);
    assert.equal(coverage(result, 'Observation').status, 'partial');
    assert.equal(result.resources.length, 1);
  }
});

test('Stop repeated next URLs and cap long result sets without calling them complete', async () => {
  for (const repeated of [true, false]) {
    let n = 0;
    const { smart } = sandbox(type => {
      if (type !== 'Encounter') return bundle();
      n++;
      return bundle([record(type, String(n))], 'Encounter?page=' + (repeated ? 2 : n + 1));
    });
    const result = await smart.complete();
    assert.equal(n, repeated ? 2 : 50);
    assert.equal(coverage(result, 'Encounter').count, n);
    assert.equal(coverage(result, 'Encounter').status, 'partial');
  }
});

test('Disconnect drops the current session only and prevents pending results from returning', async () => {
  for (const sdkKey of [stateKey, 'other-app']) {
    const { smart, store } = sandbox(() => { smart.disconnect(); return bundle(); });
    store.set('SMART_KEY', JSON.stringify(sdkKey));
    store.set(stateKey, 'fake session');
    store.set('other-app', 'preserved');
    await assert.rejects(smart.complete(), /^Error: auth$/);
    assert.equal(smart.active(), false);
    assert.equal(store.has(stateKey), false);
    assert.equal(store.get('SMART_KEY'), sdkKey === stateKey ? undefined : JSON.stringify(sdkKey));
    assert.equal(store.get('other-app'), 'preserved');
  }
});
