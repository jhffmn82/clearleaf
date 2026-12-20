'use strict';

// Each SMART tab owns a disposable database and workers. Never open, seed,
// or query a workspace database from this service.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomBytes,createHash}=require('node:crypto');
const {Store}=require('./store.cjs');
const {pool}=require('./pool.cjs');
const {AutoExtract}=require('./autostart.cjs');
const {askSaved}=require('./ask-saved.cjs');

function check(ok,status=400){
  if(!ok)throw Object.assign(Error('request'),{status});
}
function fields(value,...names){
  check(Object.keys(value).length===names.length&&names.every(k=>Object.hasOwn(value,k)));
}
function validate(list){
  require('../dist/patient-scope.js');
  check(Array.isArray(list)&&list.filter(r=>r?.resourceType==='Patient').length===1);
  const pid=PatientScope.validate(list);
  check(typeof pid==='string'&&/^Patient\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(pid));
  // OAuth tokens stay with the browser SDK. Closed request shapes also
  // prevent an SDK client or an entire token response being sent as a chart.
  const json=JSON.stringify(list);
  check(!/"(?:access_?token|refresh_?token|id_?token|client_?secret|api_?key)"\s*:|"\s*Bearer\s+\S+/i.test(json));
  return {pid,digest:createHash('sha256').update(json).digest('hex')};
}

// Match the exact reviewed quote, date and source type, including the
// separately labeled AI qualifiers shown by AskView. Never accept evidence
// from another tab, an earlier snapshot, or a directory-wide prompt.
function verifyEvidence({store,pid},rows,panel){
  check(Array.isArray(rows)&&rows.length>0&&rows.length<=20);
  if(panel!==undefined){
    check(Array.isArray(panel)&&panel.length===rows.length&&panel.length>=3&&new Set(panel).size===panel.length);
    check(panel.every((key,i)=>typeof key==='string'&&key.startsWith(i===1?'DiagnosticReport/':'Observation/')));
    const report=store.stmt('SELECT data FROM graph_node WHERE pid=? AND key=?').get(pid,panel[1]);
    check(report);
    const linked=new Set(JSON.parse(report.data).results);
    check(panel.every((key,i)=>i===1||linked.has(key)));
  }
  const pending=new Set(rows.map((row,i)=>{
    check(row?.alias==='P1'&&typeof row.text==='string'&&row.text.length<=4096);
    return JSON.stringify([row.date,row.kind,row.text,panel?.[i]]);
  }));
  for(const record of store.stmt('SELECT evidence FROM record WHERE pid=?').iterate(pid)){
    for(const item of JSON.parse(record.evidence)){
      const text=item.ai&&item.focus?
        `AI labels · subject ${item.subject||'unclear'} · assertion ${item.assertion||'unclear'} · focus “${item.focus}”\nSource quote · ${item.text}`:item.text;
      pending.delete(JSON.stringify([item.date||'',item.kind,text,panel?item.source:undefined]));
    }
    if(!pending.size)return;
  }
  check(false);
}

class PatientSessions{
  #sessions=new Map();
  #disposals=new Set();
  #closed=false;
  constructor({credentials,python,workers=pool,tempRoot=os.tmpdir(),ttlMs=20*60*1000,now=Date.now,localModel=false,threadatlas=false}){
    this.localModel=localModel;
    this.threadatlas=threadatlas;
    this.credentials=credentials;
    this.python=python;
    this.workers=workers;
    this.tempRoot=path.resolve(tempRoot);
    this.now=now;
    this.ttlMs=ttlMs;
    this.timer=setInterval(()=>this.expire(),Math.min(ttlMs,60000)).unref();
  }
  config(){return {...(this.localModel?{keySaved:false,localModel:true}:{keySaved:this.credentials.saved()}),
    ...(this.threadatlas?{threadatlas:true}:{})};}
  expire(){
    const now=this.now();
    for(const [handle,snapshot] of this.#sessions){
      if(now-snapshot.last>=this.ttlMs){
        this.#sessions.delete(handle);
        this.#dispose(snapshot);
      }
    }
  }
  #dispose(snapshot){
    snapshot.store?.extraction.stop();
    snapshot.workers?.close();
    snapshot.store?.close();
    // Windows workers may hold WAL handles briefly while exiting. Remove
    // only the private directory generated for this particular snapshot.
    const dir=path.resolve(snapshot.dir);
    check(path.dirname(dir)===this.tempRoot&&/^clearleaf-tab-[a-zA-Z0-9]+$/.test(path.basename(dir)));
    const cleanup=fs.promises.rm(dir,{recursive:true,force:true,maxRetries:30,retryDelay:25})
      .catch(()=>console.warn('Could not remove temporary Clearleaf files.'))
      .finally(()=>this.#disposals.delete(cleanup));
    this.#disposals.add(cleanup);
    return cleanup;
  }
  async shutdown(){
    this.#closed=true;
    clearInterval(this.timer);
    for(const snapshot of this.#sessions.values())this.#dispose(snapshot);
    this.#sessions.clear();
    await Promise.all(this.#disposals);
  }
  #build(list,pid,digest){
    const dir=fs.mkdtempSync(path.join(this.tempRoot,'clearleaf-tab-'));
    const file=path.join(dir,'chart.sqlite');
    const snapshot={pid,digest,dir,last:this.now()};
    try{
      const store=snapshot.store=new Store(file,{threadatlas:this.threadatlas});
      const result=store.input(list);
      // Reject any discrepancies between ownership validation and indexing.
      check(result.patients.length===1&&result.patients[0]===pid&&!result.unassigned);
      check(!store.stmt('SELECT 1 FROM resource WHERE pid<>? LIMIT 1').get(pid));
      snapshot.workers=this.workers(file,store,this.python);
      store.extraction.localModel=this.localModel;
      snapshot.auto=new AutoExtract(store,this.localModel?{saved:()=>true,read:async()=>'loopback'}:this.credentials);
      return {snapshot,result};
    }catch(error){
      this.#dispose(snapshot);
      throw error;
    }
  }
  async request(action,body,handle){
    check(!this.#closed,503);
    this.expire();
    const opening=action==='open';
    let snapshot;
    if(opening){
      check(handle===undefined);
      handle=randomBytes(32).toString('hex');
    }else{
      snapshot=this.#sessions.get(handle);
      check(snapshot,401);
      snapshot.last=this.now();
    }
    if(opening||action==='sync'){
      fields(body,'list');
      const {pid,digest}=validate(body.list);
      check(!snapshot||snapshot.pid===pid);
      if(snapshot?.digest===digest)return {pid};
      // Build a complete replacement first. A failed sync cannot partially
      // modify the active chart or retain a revoked resource in its history.
      const next=this.#build(body.list,pid,digest);
      this.#sessions.set(handle,next.snapshot);
      const retired=snapshot?this.#dispose(snapshot):undefined;
      await next.snapshot.auto.imported(next.result);
      await retired;
      check(this.#sessions.get(handle)===next.snapshot,401);
      return opening?{session:handle,pid,...this.config()}:{pid};
    }
    const {pid,store,workers}=snapshot;
    if(action==='close'){
      fields(body);
      this.#sessions.delete(handle);
      await this.#dispose(snapshot);
      return {closed:true};
    }
    if(action==='chart'){
      fields(body);
      return {pid,rows:store.chart(pid),stats:store.stats(),...this.config(),active:store.extraction.active};
    }
    check(action==='search'||action==='ask',404);
    check(typeof body.question==='string'&&body.question.trim()&&body.question.length<=4096);
    let result;
    if(action==='search'){
      fields(body,'question');
      result=await workers.search(body.question.trim(),pid);
      check(result.hits.every(hit=>hit.pid===pid));
      // A source may have many matched chunks or facts. Keep the highest
      // ranked match for each source before applying the patient result cap.
      const sources=new Map();
      for(const hit of result.hits){
        if(hit.bundle&&!sources.has(hit.bundle))sources.set(hit.bundle,hit);
        if(sources.size===20)break;
      }
      result={...result,hits:[...sources.values()]};
    }else{
        const panel=Object.hasOwn(body,'panel');
        fields(body,'question','scope','evidence',...(panel?['panel']:[]));
      check(body.scope==='chart');
        verifyEvidence(snapshot,body.evidence,body.panel);
        const {question,scope,evidence}=body;
        result=this.localModel?await require('./local-model.cjs').patient(question,evidence,panel):await askSaved({question,scope,evidence},this.credentials,panel);
    }
    // An in-flight operation may have raced a sync, close or idle expiry.
    this.expire();
    check(this.#sessions.get(handle)===snapshot,401);
    return result;
  }
}
module.exports={PatientSessions,verifyEvidence};
