'use strict';
// Local synthetic workspace only. Bind to the loopback interface and keep
// the database outside the static asset directory.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('./backend/store.cjs');
const { pool } = require('./backend/pool.cjs');
const root = path.join(__dirname, 'dist');
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain', wasm: 'application/wasm', onnx: 'application/octet-stream' };
const maxBytes = 10 * 1024 * 1024;
const isString = x => typeof x === 'string';
const patient = pid => isString(pid) && /^(?:Patient\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,64})?$/.test(pid);
function check(ok, status = 400) {
  if (!ok) throw Object.assign(Error('Invalid request'), { status });
}
async function read(req) {
  check(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''), 415);
  check(!(Number(req.headers['content-length']) > maxBytes), 413);
  let total = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    check(total <= maxBytes, 413);
    chunks.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  check(value && typeof value === 'object' && !Array.isArray(value));
  return value;
}

function api(store, workers, route, body) {
  switch (route) {
    case '/api/extractions':
      check(Number.isSafeInteger(body.after ?? 0) && (body.after ?? 0) >= 0);
      check(body.kind === undefined || isString(body.kind) && /^[A-Za-z]{0,60}$/.test(body.kind));
      return store.extraction.list(body.after ?? 0,body.kind);
    case '/api/run-extraction':
      return store.extraction.start(body.ids,body.key);
    case '/api/status':
      return { ...store.stats(), backend: 'sqlite', python: workers.python };
    case '/api/directory': {
      const { q = '', after = '', limit = 30 } = body;
      check(isString(q) && isString(after) && Number.isInteger(limit) && limit > 0);
      if (after) {
        const cursor = JSON.parse(Buffer.from(after, 'base64url').toString());
        check(Array.isArray(cursor) && cursor.length === 2 && cursor.every(isString));
      }
      return store.directory({ q, after, limit });
    }
    case '/api/chart':
      check(patient(body.pid));
      return { rows: store.chart(body.pid) };
    case '/api/wiki':
      check(patient(body.pid));
      return store.published(body.pid);
    case '/api/ingest': {
      check(Array.isArray(body.list) && body.list.length);
      const list = body.list.flatMap(r => {
        check(r && isString(r.resourceType));
        return r.resourceType === 'Bundle' ? Ledger.parse(r) : [r];
      });
      return store.input(list);
    }
    case '/api/link': {
      const { key, patient: owner, encounter = '' } = body;
      check(isString(key) && /^[A-Za-z]+\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(key) && !key.startsWith('Patient/'));
      check(patient(owner) && isString(encounter) && (!encounter || owner && /^Encounter\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(encounter)));
      return store.ingest([], { key, patient: owner, encounter });
    }
    case '/api/search':
      check(isString(body.question) && body.question.trim() && body.question.length <= 4096);
      check(body.pid === null || patient(body.pid));
      return workers.search(body.question.trim(), body.pid);
    default: check(false, 404);
  }
}

function createServer({ file = process.env.CLEARLEAF_DB || path.join(__dirname, 'data/store.sqlite'), python } = {}) {
  file = path.resolve(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const target = fs.existsSync(file) ? fs.realpathSync(file) : fs.realpathSync(path.dirname(file));
  const rel = path.relative(fs.realpathSync(root), target);
  if (!(rel.startsWith('..' + path.sep) || path.isAbsolute(rel))) throw Error('Keep CLEARLEAF_DB outside dist.');
  const store = new Store(file);
  store.seed();
  const workers = pool(file, store, python);
  const cohortFile = path.join(path.dirname(file),'synthea.sqlite');
  const cohort = path.basename(file)==='store.sqlite' && fs.existsSync(cohortFile)
    ? new Store(cohortFile) : null;
  const cohortWorkers = cohort && pool(cohortFile,cohort,python);
  const cohortTimer = cohort && setInterval(() => {
    try {
      const disk=fs.statfsSync(cohortFile);
      if (disk.bavail*disk.bsize > 640*1024**2) cohort.publish(4);
    } catch { console.warn('Cohort wiki publication deferred.'); }
  }, 6000);
  const publishTimer = setInterval(() => {
    try { store.publish(); }
    catch { console.warn('Wiki publication deferred until next check.'); }
  }, 650);
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    try {
      const port = req.socket.localPort, host = req.headers.host;
      check(host === '127.0.0.1:' + port || host === 'localhost:' + port, 403);
      const route = req.url.split('?')[0];
      if (route.startsWith('/api/')) {
        check(req.method === 'POST', 405);
        check(req.headers.origin === 'http://' + host, 403);
        const body = await read(req);
        const bulk=route.startsWith('/api/synthea/');
        if(bulk)check(cohort,404);
        const endpoint=bulk?route.replace('/api/synthea/','/api/'):route;
        const value = await api(bulk?cohort:store,bulk?cohortWorkers:workers,endpoint,body);
        if(endpoint==='/api/status' && cohort){
          value.cohortPatients=cohort.stmt("SELECT n FROM counts WHERE t='patients'").get()?.n||0;
          value.workspace=bulk?'synthea':'demo';
        }
        return json(200,value);
      }
      check(req.method === 'GET' || req.method === 'HEAD', 405);
      const asset = route === '/' ? '/index.html' : route;
      check(/^\/(?:vendor\/)?[a-z0-9_-][a-z0-9_.-]*\.(html|css|js|mjs|svg|woff2|txt|wasm|onnx)$/i.test(asset), 404);
      const file = path.join(root, asset);
      check((await fs.promises.realpath(file)).startsWith(fs.realpathSync(root) + path.sep), 404);
      const data = await fs.promises.readFile(file);
      res.writeHead(200, { 'Content-Type': types[path.extname(file).slice(1)], 'Content-Length': data.length });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (error) {
      req.resume();
      const known = ['owner', 'blank', 'encounter', 'conflict', 'empty', 'busy', 'stale'].includes(error.message);
      const status = error.status || (error.code === 'ENOENT' ? 404 : 400);
      json(status, { error: known ? error.message : 'Invalid or unavailable request' });
    }
  });
  const cleanup = () => {
    clearInterval(publishTimer); workers.close(); store.close();
    if(cohort){clearInterval(cohortTimer);cohortWorkers.close();cohort.close();}
  };
  server.once('close', cleanup);
  return server;
}

module.exports = { createServer };
if (require.main === module) {
  const server = createServer();
  const stop = () => { server.close(); server.closeAllConnections(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.once('disconnect', stop);
  server.once('error', error => {
    console.error('Cannot start Clearleaf:', error.code);
    process.exitCode = 1;
    stop();
  });
  server.listen(Number(process.env.PORT || 4176), '127.0.0.1', () =>
    console.log('Clearleaf at http://127.0.0.1:' + server.address().port + '/'));
}
