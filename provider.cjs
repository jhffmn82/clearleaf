'use strict';
// A separate loopback origin for the synthetic records. No patient
// session handlers, key management endpoints or write paths are mounted.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {Credentials} = require('./backend/credentials.cjs');
const {patientRouter,directoryPage,filterSpec} = require('./dist/provider.js');
require('./dist/answers.js');

const assets = new Map([
  ['/provider.html','text/html; charset=utf-8'],
  ['/provider.js','text/javascript; charset=utf-8'],
  ['/provider.css','text/css; charset=utf-8'],
  ['/style.css','text/css; charset=utf-8'],
  ['/landscape.svg','image/svg+xml'], ['/leaf.svg','image/svg+xml'],
  ['/vendor/manrope.woff2','font/woff2']
]);
function check(ok, status=400) {
  if (!ok) throw Object.assign(new Error('Unavailable'), {status});
}
async function read(req) {
  check(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''),415);
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    check(size <= 24576,413);
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { check(false); }
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value;
}
function chart(store,pid) {
  let data;
  try { data = store.graph(pid); }
  catch (error) { if (error.message === 'context') check(false,404); throw error; }
  check(data && data.pid === pid,404);
  check(data.documents.every(d => d.pid === pid),409);
  return data;
}

// Check the entire document, not just the matched passage. A client supplies
// a question and scope only. The source text and aliases always come from
// the local notes service and never from client-provided citation targets.
function verified(store,pid,rows,filters) {
  const spec=filterSpec(filters);
  const patients = new Map(), aliases = new Map();
  return rows.map(row => {
    const {patient,alias,source,version,kind,date,text,start,end,matches,via} = row;
    check(patient && (!pid || patient === pid) && /^P[1-9]\d*$/.test(alias),409);
    if (!patients.has(patient)) {
      const data = chart(store,patient);
      patients.set(patient,{alias,name:data.name,notes:new Map(data.documents.map(d => [d.id,d]))});
    }
    const p = patients.get(patient), note = p.notes.get(source);
    check(p.alias === alias && (!aliases.has(alias) || aliases.get(alias) === patient),409);
    aliases.set(alias,patient);
    check(note && spec.enabled(patient) && spec.named(p) && spec.matches(note) && row.id === source && note.version === version && note.body === text &&
      note.kind === kind && note.date === date && typeof text === 'string' && text.trim(),409);
    const valid = span => Number.isSafeInteger(span?.start) && Number.isSafeInteger(span?.end)
      && span.start >= 0 && span.end > span.start && span.end <= text.length;
    check(valid(row) && Array.isArray(matches) && matches.every(valid),409);
    return {patient,alias,name:p.name,source,id:source,version,title:note.title,kind,date,text,start,end,matches,via};
  });
}

function* directory(store) {
  // The local snapshot is immutable for the life of this server. Do not
  // confuse the first page of a filtered UI list with the whole directory.
  let offset = 0;
  while (true) {
    const {items,total} = store.directory('',offset);
    yield* items;
    offset += items.length;
    if (offset >= total) return;
    check(items.length,409);
  }
}

async function request(store,keys,resolve,route,body,signal) {
  const {q='',offset=0,pid:requested='',question,filters} = body;
  const fields = (...names) => check(Object.keys(body).every(k => names.includes(k)));
  if (route === 'directory') {
    fields('q','offset','filters','sort','desc');
    check(typeof q === 'string' && q.length <= 200 && Number.isSafeInteger(offset) && offset >= 0);
    const charts=Array.from(directory(store),({pid})=>chart(store,pid));
    return {...directoryPage(charts,body),keySaved:keys.saved()};
  }
  check(typeof requested === 'string' && (!requested || /^Patient\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(requested)));
  if (route === 'chart') {
    fields('pid');
    check(requested);
    return chart(store,requested);
  }
  fields('pid','question','filters');
  filterSpec(filters);
  check(Object.hasOwn(body,'pid') && typeof question === 'string' && question.trim() && question.length <= 4096);
  const plan = resolve(question.trim(),requested);
  if (plan.error) return plan;
  const {pid} = plan;
  if (pid) chart(store,pid);
  const {evidence,reranked,omitted} = await store.search(plan.question,pid,filters);
  const result = {scope:pid,scopeName:plan.name,evidence:verified(store,pid,evidence,filters),reranked,omitted};
  if (route === 'search' || !evidence.length || signal.aborted) return result;
  let key;
  try { if (keys.saved()) key = await keys.read(); } catch {}
  if (!key) return {...result,error:'credentials'};
  // Unlocking the key and receiving the reply both yield to other requests.
  // Recheck ownership and text at each boundary before using any citations.
  verified(store,pid,result.evidence,filters);
  if (signal.aborted) return result;
  try {
    result.claims = await WikiAnswers.ask(plan.question,result.evidence,key,signal);
  } catch (error) {
    result.error = error?.status === 429 ? 'rate_limit' : 'answer';
  }
  verified(store,pid,result.evidence,filters);
  return result;
}

function createProviderServer({
  store = require('./backend/note-store.cjs').openReadOnly(),
  credentials = new Credentials(path.join(__dirname,'data','openrouter.dpapi'))
}={}) {
  const resolve = patientRouter(directory(store));
  const server = http.createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const json = (status,body) => {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(body));
    };
    try {
      const host = req.headers.host, port = req.socket.localPort;
      check(['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress),403);
      check(host === '127.0.0.1:'+port || host === 'localhost:'+port,403);
      check(!req.headers.authorization && !req.headers['x-clearleaf-session'],403);
      const route = /^\/api\/provider\/(directory|chart|search|ask)$/.exec(req.url)?.[1];
      if (route) {
        check(req.method === 'POST',405);
        check(req.headers.origin === 'http://'+host,403);
        check(!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin',403);
        const controller = new AbortController();
        res.once('close', () => controller.abort());
        const result = await request(store,credentials,resolve,route,await read(req),controller.signal);
        if (!res.destroyed) json(200,result);
        return;
      }
      const pathname = req.url.split('?')[0];
      const asset = pathname === '/' ? '/provider.html' : pathname;
      check(assets.has(asset),404);
      check(req.method === 'GET' || req.method === 'HEAD',405);
      let data = await fs.promises.readFile(path.join(__dirname,'dist',asset));
      // Only this server can opt its own page into local APIs. Static hosts
      // use their own directory. Do not load external integrations here.
      if (asset === '/provider.html') data = Buffer.from(data.toString().replace('<body>','<body data-local>')
        .replace(/<script defer data-hosted[^>]*><\/script>/g,''));
      res.writeHead(200,{'Content-Type':assets.get(asset),'Content-Length':data.length});
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (error) {
      req.resume();
      const status = [400,403,404,405,409,413,415].includes(error.status) ? error.status : 500;
      if (!res.destroyed) json(status,{error:status === 409 ? 'stale' : 'unavailable'});
    }
  });
  server.once('close', () => store.close());
  return server;
}

module.exports = {createProviderServer};
if (require.main === module) {
  const server = createProviderServer();
  const stop = () => { server.close(); server.closeAllConnections(); };
  for (const event of ['SIGTERM','SIGINT','disconnect']) process.once(event,stop);
  server.once('error', () => {
    console.error('Could not start the local provider view.');
    process.exitCode = 1;
    stop();
  });
  server.listen(4188,'127.0.0.1', () =>
    console.log('Clearleaf provider view at http://127.0.0.1:4188/ · read-only synthetic records'));
}
