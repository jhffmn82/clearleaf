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
const { verifyEvidence } = require('./backend/patient.cjs');
const root = path.join(__dirname, 'dist');
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain', wasm: 'application/wasm', onnx: 'application/octet-stream' };
const maxBytes = 10 * 1024 * 1024;
const patientAssets=new Set([
  'portal.html','portal.css','patient-record.svg','provider-record.svg',
  'provider.html','provider.js','provider.css','provider-ai.js','panel.js',
  'stories.html','stories.js','demo-endpoint.js','review.css','histories.js',
  'index.html','patient.js','patient-scope.js','patient.css','welcome.js','about.css',
  'style.css','leaf.svg','landscape.svg','icons.js','wiki-smart.js','wiki-text.js',
  'wiki-search.js','wiki-vectors.js','reranker.js','ranking.js','study.html','study.css','study.js','study-data.js','extra-fhir.js','ledger.js','measurements.js',
  'note-graph.js','note-rag.js','runtime-notes.js','source-body.js','source-only.js','graph.js','identity.js','answers.js','views.js','about.js',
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
    case '/api/wiki': {
      check(patient(body.pid));
      const page=store.published(body.pid);
      if(!body.pid||!page.pending||page.ready||!store.extraction?.threadatlas)return page;
      // Expose only the current indexed source graph during a blocked package.
      // Never publish an incomplete wiki or reuse the previous chart version.
      const jobs=store.stmt("SELECT state,error FROM extraction WHERE active=1 AND pid=? AND state<>'complete'").all(body.pid);
      if(!jobs.length)return page;
      const graph=store.projection(body.pid);
      if(!graph||graph.records.some(r=>r.id.startsWith('ta:')))return page;
      const failed=jobs.find(j=>j.state==='failed');
      return {ready:true,provisional:true,sourceOnly:true,graph,rows:store.chart(body.pid),
        extractionNotice:failed?.error|| (jobs.some(j=>j.state==='running')?'ThreadAtlas is reading this chart.':'ThreadAtlas extraction is queued.')};
    }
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

// A workspace has no SMART session to bind an excerpt to a snapshot. Check
// each source identity, version and interval in addition to the patient
// service's quote checks. Identical wording in another note is insufficient.
async function verifiedChartAnswer(store,body,generate){
  const exact=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).length===fields.length&&fields.every(key=>Object.hasOwn(value,key));
  const {pid,scope,question,evidence,refs,panel}=body;
  check(exact(body,['pid','scope','question','evidence','refs',...(panel===undefined?[]:['panel'])]));
  check(scope==='chart'&&pid&&patient(pid)&&isString(question)&&question.trim()&&question.length<=4096);
  check(Array.isArray(evidence)&&evidence.length>0&&evidence.length<=20&&Array.isArray(refs)&&refs.length===evidence.length);
  if(panel!==undefined)check(Array.isArray(panel)&&panel.length===refs.length);
  const signature=(ref,row)=>JSON.stringify([ref.source,ref.version,ref.id,ref.start??null,ref.end??null,row.date||'',row.kind,row.text]);
  let size=0;
  const cited=refs.map((ref,i)=>{
    const row=evidence[i];
    check(exact(row,['alias','date','kind','text'])&&row.alias==='P1'&&isString(row.date)&&
      isString(row.kind)&&isString(row.text)&&row.text.trim()&&row.text.length<=4096);
    size+=row.text.length+100;
    check(size<=26000&&exact(ref,['source','version','id','start','end'])&&isString(ref.source)&&
      Number.isSafeInteger(ref.version)&&ref.version>=0&&isString(ref.id)&&
      (ref.start===null&&ref.end===null||Number.isSafeInteger(ref.start)&&Number.isSafeInteger(ref.end)&&
        ref.start>=0&&ref.start<ref.end)&&(!panel||panel[i]===ref.source));
    return signature(ref,row);
  });
  const verify=()=>{
    const pending=new Set(cited);
    for(const record of store.stmt('SELECT evidence FROM record WHERE pid=?').iterate(pid)){
      for(const item of JSON.parse(record.evidence))pending.delete(signature(item,item));
      if(!pending.size)break;
    }
    if(pending.size)throw Object.assign(Error('stale'),{status:409});
    verifyEvidence({store,pid},evidence,panel);
  };
  verify();
  // The selected generator receives only the reviewed payload. References
  // stay here to catch corrections before and during generation.
  try{return await generate({scope,question,evidence},panel!==undefined,verify);}
  finally{verify();}
}

function createServer({ threadatlas=false, file = process.env.CLEARLEAF_DB || path.join(__dirname, threadatlas?'data/threadatlas.sqlite':'data/store.sqlite'), python, credentials, localModel=false } = {}) {
  file = path.resolve(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const target = fs.existsSync(file) ? fs.realpathSync(file) : fs.realpathSync(path.dirname(file));
  const rel = path.relative(fs.realpathSync(root), target);
  if (!(rel.startsWith('..' + path.sep) || path.isAbsolute(rel))) throw Error('Keep CLEARLEAF_DB outside dist.');
  const store = new Store(file,{threadatlas});
  if(!threadatlas)store.seed();
  const workers = pool(file, store, python);
  const cohortFile = path.join(path.dirname(file),'synthea.sqlite');
  const cohort = !threadatlas && path.basename(file)==='store.sqlite' && fs.existsSync(cohortFile)
    ? new Store(cohortFile) : null;
  const cohortWorkers = cohort && pool(cohortFile,cohort,python);
  const keys=credentials||new Credentials(path.join(path.dirname(file),'openrouter.dpapi'));
  const stores=[store,cohort].filter(Boolean);
  for(const db of stores)db.extraction.localModel=localModel;
  const auto=new Map(stores.map(db=>[db,new AutoExtract(db,keys)]));
  const keyStatus=()=>({keySaved:!localModel&&keys.saved(),canSaveKey:!localModel&&keys.supported,...(localModel?{localModel:true}:{}),...(threadatlas?{threadatlas:true}:{})});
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
  const setupTimer=!localModel&&file===path.join(__dirname,'data/store.sqlite')?setInterval(applySetup,3000):null;
  let research;
  async function service(db,worker,endpoint,body){
    const runner=auto.get(db);
    if(endpoint==='/api/ask-local-chart'){
      check(threadatlas&&localModel&&db===store,404);
      return verifiedChartAnswer(db,body,({question,evidence},panel)=>
        require('./backend/local-model.cjs').patient(question,evidence,panel));
    }
    if(endpoint==='/api/ask-saved-chart'){
      check(threadatlas&&!localModel&&db===store,404);
      check(keys.saved(),403);
      return verifiedChartAnswer(db,body,(reviewed,panel,verify)=>
        require('./backend/ask-saved.cjs').askSaved(reviewed,{
          async read(){
            const key=await keys.read();
            verify(); // The chart can change while Windows unlocks the key.
            return key;
          }
        },panel));
    }
    if(endpoint==='/api/review'){
      const r=require('./backend/review.cjs');
      check(Object.keys(body).every(k=>['action','month','id','pid','question','decision'].includes(k)));
      if(body.action==='sample'){
        check(localModel&&db===store,403);
        const {population}=require('./dist/histories.js');
        const result=db.input(population.flatMap(c=>[c.patient,...c.resources]));
        return runner.imported(result);
      }
      if(body.action==='list')return {...r.overview(db,body),localModel,free:!localModel&&keys.saved()};
      if(body.action==='assess-free'){
        check(!localModel&&keys.saved(),403);
        return r.assess(db,body,require('./backend/review-provider.cjs').reviewer(keys));
      }
      if(body.action==='decide')return r.save(db,body,body.decision,true);
      if(body.action==='similar')return r.similar(db,body);
      if(body.action==='assess'){
        check(localModel,403);
        return r.assess(db,body,require('./backend/local-model.cjs').generate);
      }
      check(false,404);
    }
    if(localModel&&endpoint==='/api/run-extraction'){
      check(body.all===true);
      return runner.all();
    }
    if(localModel&&['/api/ask-saved','/api/save-key','/api/forget-key'].includes(endpoint))check(false,403);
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
    if(endpoint==='/api/ask-saved'){
      if(threadatlas&&body.scope==='chart')check(false,403);
      return require('./backend/ask-saved.cjs').askSaved(body,keys);
    }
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
    if((endpoint==='/api/ingest'||threadatlas&&endpoint==='/api/link')&&body.localOnly!==true)return runner.imported(value);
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
  const Service=options.sessionClass||require('./backend/runtime-patient.cjs').RuntimePatient;
  const sessions=new Service({...options,credentials});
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
        if(sessions)check(/^\/api\/patient\/(notes|open|sync|chart|search|ask|close)$/.test(route),404);
        check(req.method === 'POST', 405);
        check(req.headers.origin===origin,403);
        if(sessions){
          check(!req.headers.authorization,403);
          const action=route.slice('/api/patient/'.length);
          const body=await read(req,action==='open'||action==='sync'?64*1024*1024:action==='notes'?2*1024*1024:128*1024);
          return json(200,await sessions.request(action,body,req.headers['x-clearleaf-session']));
        }
        if(route==='/api/ask-local-chart'||route==='/api/ask-saved-chart'){
          check(['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&
            !req.headers.authorization&&!req.headers['x-clearleaf-session'],403);
          return json(200,await workspace(route,await read(req,128*1024)));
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
      const known = ['owner', 'blank', 'encounter', 'conflict', 'empty', 'busy', 'stale','credentials','answer','rate_limit'].includes(error.message);
      const status = error.status || (error.code === 'ENOENT' ? 404 : 400);
      json(status, { error: known ? error.message : 'Invalid or unavailable request' });
    }
  });
}

module.exports = { createServer, createPatientServer, api };
if (require.main === module) {
  const workspace=process.argv.slice(2).includes('--workspace');
  const localModel=process.argv.slice(2).includes('--local-model');
  const args=process.argv.slice(2);
  if(args.includes('--threadatlas')&&args.includes('--legacy-mentions'))throw Error('Choose one extraction mode.');
  const threadatlas=!args.includes('--legacy-mentions');
  const server = workspace?createServer({localModel,threadatlas}):createPatientServer({localModel,threadatlas});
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
    console.log('Clearleaf at http://127.0.0.1:' + server.address().port + '/ · '+
      (!workspace?'Session-only patient search':threadatlas?'ThreadAtlas ingestor 1.14':'legacy mention extraction')+
      (localModel?' · local model':' · OpenRouter free route when configured')));
}
