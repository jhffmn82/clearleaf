'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const manifest = require('../google/appsscript.json');
const script = readFileSync(require.resolve('../google/Code.gs'), 'utf8');
const endpoint = 'https://openrouter.ai/api/v1/chat/completions';
const dummy = 'example-placeholder';
const sources = ['follow', 'visit'];
const valid = {caseId: 'atlas', question: 'What changed?', sources};
const visit = {kind: 'note', date: '2026-04-02', text: 'New prescription.'};
const follow = {kind: 'note', date: '2026-04-19', text: 'Stopped due to dizziness.'};
const cases = {atlas: {visit, follow}, infection: {operation: visit}, treatment: {phone: follow}};
const claim = {text: 'The prescription was stopped.', sources: [1, 2]};
const content = JSON.stringify({claims: [claim]});
const completion = text => JSON.stringify({choices: [{message: {content: text}}]});

// Exercise the production handler offline with a read-only property store.
function setup() {
  const calls = [], events = [];
  const properties = new Map([['OPENROUTER_API_KEY', dummy]]);
  const sim = {status: 200, body: completion(content)};
  const context = {
    demoCases_: () => cases, demoSystem_: () => 'System instructions',
    PropertiesService: {getScriptProperties: () => ({
      getProperty(name) { events.push('read ' + name); return properties.get(name) ?? null; }
    })},
    UrlFetchApp: {fetch(url, options) {
      calls.push({url, options});
      events.push('fetch');
      if (sim.offline) throw Error(dummy);
      return {getResponseCode: () => sim.status, getContentText: () => sim.body};
    }},
    ContentService: {
      MimeType: {JSON: 'application/json'},
      createTextOutput: value => ({setMimeType: type => ({type, value})})
    }
  };
  runInNewContext(script, context);
  function send(payload = valid, type = 'text/plain;charset=UTF-8') {
    const contents = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const output = context.doPost({postData: {contents, type}});
    assert.equal(output.type, 'application/json');
    assert.equal(output.value.includes(dummy), false);
    return JSON.parse(output.value);
  }
  return {sim, calls, events, properties, send};
}

test('anonymous script runs as its deployer with only external fetch and a single allowlisted endpoint', () => {
  assert.deepEqual(manifest.webapp, {access: 'ANYONE_ANONYMOUS', executeAs: 'USER_DEPLOYING'});
  assert.deepEqual(manifest.oauthScopes, ['https://www.googleapis.com/auth/script.external_request']);
  assert.deepEqual(manifest.urlFetchWhitelist, [endpoint,'https://r4.smarthealthit.org/']);
  assert.equal(manifest.exceptionLogging, 'NONE');
});

test('reconstructs selected passages in citation order on the free route with a server credential', () => {
  const {send, calls, events, properties, sim} = setup();
  assert.deepEqual(send(), {answer: content});
  assert.deepEqual(events, ['read OPENROUTER_API_KEY', 'fetch']);
  assert.equal(calls.length, 1);
  const {url, options} = calls[0];
  assert.equal(url, endpoint);
  assert.equal(options.followRedirects, false);
  assert.equal(options.headers.Authorization, 'Bearer ' + dummy);
  const body = JSON.parse(options.payload);
  assert.equal(body.model, 'openrouter/free');
  assert.equal(body.models, undefined);
  assert.equal(options.payload.includes(dummy), false);
  assert.equal(body.messages.length, 2);
  assert.deepEqual(body.messages[0], {role: 'system', content: 'System instructions'});
  assert.deepEqual(JSON.parse(body.messages[1].content), {
    question: valid.question, evidence: [
      {number: 1, alias: 'P1', ...follow}, {number: 2, alias: 'P1', ...visit}
    ]
  });
  assert.equal(properties.size, 1);
  const answer = JSON.stringify({claims: [{text: 'A follow-up was documented.', sources: [1]}]});
  sim.body = completion(answer);
  assert.deepEqual(send({...valid, caseId: 'infection', sources: ['operation']}, 'text/plain'), {answer});
  assert.deepEqual(send({...valid, caseId: 'treatment', sources: ['phone']}), {answer});
  assert.equal(calls.length, 3);
});

test('invalid requests, non-demo sources, cross-chart references and caller payloads never reach the key or provider', () => {
  const {send, events} = setup();
  const bad = [
    null, 7, [], 'bad json', ' '.repeat(8192) + JSON.stringify(valid), {},
    {...valid, caseId: 'population'}, {...valid, caseId: '__proto__'}, {...valid, caseId: ['atlas']},
    {...valid, caseId: 'infection'}, {...valid, sources: ['visit', 'phone']},
    {...valid, sources: ['visit', 'visit']}, {...valid, sources: ['constructor']},
    {...valid, sources: ['__proto__']}, {...valid, sources: []}, {...valid, sources: 'visit'},
    {...valid, sources: [['visit']]}, {...valid, sources: [{id: 'visit', text: 'forgery'}]},
    {...valid, question: ' '.repeat(5)}, {...valid, question: {}}, {...valid, question: 'a'.repeat(481)},
    {...valid, evidence: []}, {...valid, model: 'paid'}, {...valid, key: dummy}, {...valid, url: 'elsewhere'}
  ];
  for (const request of bad) assert.deepEqual(send(request), {error: 'invalid'});
  assert.deepEqual(send(valid, 'application/json'), {error: 'invalid'});
  assert.deepEqual(events, []);
});

test('missing credentials fail closed without a provider call', () => {
  const {send, properties, calls} = setup();
  properties.delete('OPENROUTER_API_KEY');
  assert.deepEqual(send(), {error: 'unavailable'});
  assert.equal(calls.length, 0);
});

test('forwards every request without local rate tracking and reports only provider throttling', () => {
  const {send, sim, calls, events} = setup();
  for (let i = 0; i < 50; i++) assert.deepEqual(send(), {answer: content});
  assert.equal(calls.length, 50);
  assert.deepEqual(events, Array.from({length: 50}, () => ['read OPENROUTER_API_KEY', 'fetch']).flat());
  sim.offline = true;
  assert.deepEqual(send(), {error: 'provider'});
  sim.offline = false;
  sim.status = 429;
  assert.deepEqual(send(), {error: 'limit'});
  sim.status = 200;
  assert.deepEqual(send(), {answer: content});
  assert.equal(calls.length, 53);
});

test('redacts provider errors, redirects and invalid answers and strips non-claim metadata', () => {
  const {send, sim} = setup();
  for (const [status, body, error] of [
    [429, dummy, 'limit'], [401, dummy, 'provider'], [302, dummy, 'provider'],
    [200, '{"error":{"code":429}}', 'limit'], [200, dummy, 'unverified'],
    [200, completion('bad json'), 'unverified'], [200, completion('{"claims":[null]}'), 'unverified'],
    [200, completion(JSON.stringify({claims: [{...claim, text: dummy}]})), 'unverified'],
    [200, completion(JSON.stringify({claims: [{...claim, sources: [3]}]})), 'unverified']
  ]) {
    Object.assign(sim, {status, body});
    assert.deepEqual(send(), {error});
  }
  sim.body = completion(JSON.stringify({claims: [{...claim, debug: dummy}], extra: dummy}));
  assert.deepEqual(send(), {answer: content});
  sim.body = completion('{"claims":[]}');
  assert.deepEqual(send(), {answer: '{"claims":[]}'});
});
