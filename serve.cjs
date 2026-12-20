'use strict';
// Loopback only. SMART patient sessions and the opt-in synthetic workspace
// have separate routes, origins and databases.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('./backend/store.cjs');
const { pool } = require('./backend/pool.cjs');
const { Credentials } = require('./backend/credentials.cjs');
const { AutoExtract } = require('./backend/autostart.cjs');
const { PatientSessions } = require('./backend/patient.cjs');
const root = path.join(__dirname, 'dist');
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain', wasm: 'application/wasm', onnx: 'application/octet-stream' };
const maxBytes = 10 * 1024 * 1024;
const patientAssets=new Set([
  'index.html','patient.js','patient-scope.js','patient.css','welcome.js','about.css',
  'style.css','leaf.svg','landscape.svg','icons.js','wiki-smart.js','wiki-text.js',
  'wiki-search.js','wiki-vectors.js','reranker.js','ranking.js','study.html','study.css','study.js','study-data.js','extra-fhir.js','ledger.js','measurements.js',
  'source-body.js','graph.js','identity.js','answers.js','views.js','about.js',
  'ask-view.js','read-note.js','research.html','research.css','research.js','cohort-counts.js',
  'research-ask.js','research-panels.js','research-panel-data.js','question.js','patient-index.js','table.css'
]);
const isString = x => typeof x === 'string';
const patient = pid => isString(pid) && /^(?:Patient\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,64})?$/.test(pid);
function check(ok, status = 400) {
  if (!ok) throw Object.assign(Error('Invalid request'), { status });
}
async function read(req,limit=maxBytes) {
  check(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''), 415);
  check(!(Number(req.headers['content-length']) > limit), 413);
  let total = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    check(total <= limit, 413);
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
      if (Object.hasOwn(body, 'all')) {
        check(body.all === true && Object.keys(body).every(k => ['all','key','kind','through','expected'].includes(k)));
        return store.extraction.startAll(body);
      }
      check(Object.keys(body).every(k => k === 'ids' || k === 'key'));
      return store.extraction.start(body.ids,body.key);
    case '/api/stop-extraction':
      check(!Object.keys(body).length);
      return store.extraction.stop();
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

function createServer({ file = process.env.CLEARLEAF_DB || path.join(__dirname, 'data/store.sqlite'), python, credentials, localModel=false } = {}) {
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
  const keys=credentials||new Credentials(path.join(path.dirname(file),'openrouter.dpapi'));
  const stores=[store,cohort].filter(Boolean);
  const auto=new Map(stores.map(db=>[db,new AutoExtract(db,keys)]));
  const keyStatus=()=>({keySaved:keys.saved(),canSaveKey:keys.supported,...(localModel?{localModel:true}:{})});
  // The private setup page writes a one-use request only after the user
  // presses Save and extract all. An ordinary restart never replays that action.
  const pendingSetup=path.join(path.dirname(file),'openrouter.requested');
  let handling=false;
  async function applySetup(){
    if(handling||!fs.existsSync(pendingSetup)||!keys.saved()||stores.some(db=>db.extraction.active))return;
    handling=true;
    try{
      const version=fs.readFileSync(pendingSetup,'utf8');
      if(!await keys.read())return;
      for(const runner of auto.values())await runner.all();
      if(fs.readFileSync(pendingSetup,'utf8')===version)fs.unlinkSync(pendingSetup);
    }catch{console.warn('Could not start automatic extraction. Check the local setup.');}
    finally{handling=false;}
  }
  const setupTimer=file===path.join(__dirname,'data/store.sqlite')?setInterval(applySetup,3000):null;
  let research;
  async function service(db,worker,endpoint,body){
    const runner=auto.get(db);
    if(endpoint==='/api/save-key'){
      check(isString(body.key)&&/^sk-or-[a-zA-Z0-9._-]{6,1000}$/.test(body.key));
      await keys.save(body.key);
      return {...keyStatus(),...await runner.all()};
    }
    if(endpoint==='/api/forget-key'){
      for(const other of stores)other.extraction.stop();
      await keys.clear();
      return keyStatus();
    }
    if(endpoint==='/api/ask-saved')return require('./backend/ask-saved.cjs').askSaved(body,keys);
    if(endpoint==='/api/research-answer'){
      // Workspace only. The server rebuilds the aggregate from fixed choices,
      // never accepting a prompt, custom SQL, a patient scope or raw evidence.
      check(db===store,404);
      if(body.plan?.kind==='panels'){
        check(localModel&&Object.keys(body).length===1,400);
        return require('./dist/research-panels.js').localAnswer(body.plan,require('./backend/local-model.cjs').generate);
      }
      check(Object.keys(body).length===1&&Object.hasOwn(body,'plan')&&
        body.plan&&typeof body.plan==='object'&&!Array.isArray(body.plan));
      if(!research){
        require('./dist/cohort-counts.js');
        research=require('./dist/research.js').service(globalThis.ClearleafCounts);
      }
      if(localModel)return require('./backend/local-model.cjs').research(body.plan,research);
      let key;
      try{key=await keys.read();}catch{throw Error('credentials');}
      if(!isString(key)||!key.trim())throw Error('credentials');
      const {answerPlan}=require('./dist/research-ask.js');
      const claims=await answerPlan(body.plan,research,key);
      return {claims};
    }
    if(endpoint==='/api/run-extraction'&&body.all===true&&!body.key&&keys.saved())body.key=await keys.read();
    const value=await api(db,worker,endpoint,body);
    if(endpoint==='/api/ingest'&&body.localOnly!==true)return runner.imported(value);
    if(endpoint==='/api/status'||endpoint==='/api/extractions')Object.assign(value,keyStatus());
    return value;
  }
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
  const server = localServer({workspace:async(route,body)=>{
    const bulk=route.startsWith('/api/synthea/');
    if(bulk)check(cohort,404);
    const endpoint=bulk?route.replace('/api/synthea/','/api/'):route;
    const value = await service(bulk?cohort:store,bulk?cohortWorkers:workers,endpoint,body);
    if(endpoint==='/api/status' && cohort){
      value.cohortPatients=cohort.stmt("SELECT n FROM counts WHERE t='patients'").get()?.n||0;
      value.workspace=bulk?'synthea':'demo';
    }
    return value;
  }});
  server.once('close', () => {
    clearInterval(setupTimer);
    clearInterval(publishTimer); workers.close(); store.close();
    if(cohort){clearInterval(cohortTimer);cohortWorkers.close();cohort.close();}
  });
  return server;
}

function createPatientServer(options={}){
  const credentials=options.credentials||new Credentials(path.join(__dirname,'data/openrouter.dpapi'));
  const sessions=new PatientSessions({...options,credentials});
  const server=localServer({sessions});
  server.once('close',()=>{server.cleaned=sessions.shutdown();});
  return server;
}

function localServer({sessions,workspace}){
  return http.createServer(async (req, res) => {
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
        const origin='http://'+host;
        if(sessions&&route==='/api/patient/config'){
          check(req.method==='GET',405);
          check(req.headers.origin===undefined||req.headers.origin===origin,403);
          check(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin',403);
          return json(200,sessions.config());
        }
        if(sessions)check(/^\/api\/patient\/(open|sync|chart|search|ask|close)$/.test(route),404);
        check(req.method === 'POST', 405);
        check(req.headers.origin===origin,403);
        if(sessions){
          check(!req.headers.authorization,403);
          const action=route.slice('/api/patient/'.length);
          const body=await read(req,action==='open'||action==='sync'?64*1024*1024:128*1024);
          return json(200,await sessions.request(action,body,req.headers['x-clearleaf-session']));
        }
        return json(200,await workspace(route,await read(req)));
      }
      check(req.method === 'GET' || req.method === 'HEAD', 405);
      const asset = route === '/' ? (sessions?'/index.html':'/workspace.html') : route;
      check(/^\/(?:vendor\/)?[a-z0-9_-][a-z0-9_.-]*\.(html|css|js|mjs|svg|woff2|txt|wasm|onnx)$/i.test(asset), 404);
      if(sessions)check(patientAssets.has(asset.slice(1))||asset.startsWith('/vendor/'),404);
      const file = path.join(root, asset);
      const realRoot=fs.realpathSync(root);
      check((await fs.promises.realpath(file))===path.join(realRoot,asset),404);
      const data = await fs.promises.readFile(file);
      res.writeHead(200, { 'Content-Type': types[path.extname(file).slice(1)], 'Content-Length': data.length });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch (error) {
      req.resume();
      const known = ['owner', 'blank', 'encounter', 'conflict', 'empty', 'busy', 'stale','credentials','answer'].includes(error.message);
      const status = error.status || (error.code === 'ENOENT' ? 404 : 400);
      json(status, { error: known ? error.message : 'Invalid or unavailable request' });
    }
  });
}

module.exports = { createServer, createPatientServer, api };
if (require.main === module) {
  const workspace=process.argv.slice(2).includes('--workspace');
  const localModel=process.argv.slice(2).includes('--local-model');
  const server = workspace?createServer({localModel}):createPatientServer({localModel});
  const stop = () => { server.close(); server.closeAllConnections(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  process.once('disconnect', stop);
  server.once('error', error => {
    console.error('Cannot start Clearleaf:', error.code);
    process.exitCode = 1;
    stop();
  });
  server.listen(Number(process.env.PORT || (workspace?4177:4176)), '127.0.0.1', () =>
    console.log('Clearleaf at http://127.0.0.1:' + server.address().port + '/'));
}
