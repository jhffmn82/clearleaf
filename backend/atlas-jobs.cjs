'use strict';
// A ThreadAtlas document is one chart's current ordered notes. Unassigned
// sources are separate documents, even though they share the empty pid.
const {setImmediate:tick}=require('node:timers/promises');
const prompt='threadatlas-ingestor 1.14';
const scope=(pid,key)=>pid||'unassigned:'+key;
const group=id=>id.startsWith('unassigned:')?{pid:'',key:id.slice(11)}:{pid:id,key:''};
const valid=ok=>{if(!ok)throw Object.assign(Error('Invalid ThreadAtlas package'),{code:'validation'})};
const schema=
 "CREATE TABLE IF NOT EXISTS atlas_package("+
 "scope TEXT NOT NULL,package_id TEXT NOT NULL,active INTEGER NOT NULL,sources TEXT NOT NULL,"+
 "package TEXT NOT NULL,records TEXT NOT NULL,trace TEXT NOT NULL,models TEXT NOT NULL,"+
 "requests INTEGER NOT NULL,created TEXT NOT NULL,PRIMARY KEY(scope,package_id));"+
 "CREATE UNIQUE INDEX IF NOT EXISTS atlas_current ON atlas_package(scope) WHERE active=1;"+
 "CREATE TABLE IF NOT EXISTS atlas_cache(scope TEXT NOT NULL,mode TEXT NOT NULL,hash TEXT NOT NULL,"+
 "value TEXT NOT NULL,PRIMARY KEY(scope,mode,hash));";

class AtlasJobs{
  #queue=new Map();
  #current;
  constructor(owner,digest){
    this.owner=owner;
    this.store=owner.store;
    this.digest=digest;
    this.store.db.exec(schema);
  }
  query(sql){return this.store.stmt(sql);}
  close(){
    this.#queue.clear();
    this.#current?.controller.abort();
  }
  stats(){
    return {threadatlas:true,atlasPackages:this.query('SELECT count(*) n FROM atlas_package WHERE active=1').get().n};
  }
  package(pid,key){
    if(!pid&&!key)return null;
    const row=this.query('SELECT * FROM atlas_package WHERE scope=? AND active=1').get(scope(pid,key));
    if(!row)return null;
    return {packageId:row.package_id,requests:row.requests,sources:JSON.parse(row.sources),
      package:JSON.parse(row.package),trace:JSON.parse(row.trace),records:JSON.parse(row.records),models:JSON.parse(row.models)};
  }
  // Called synchronously in the resource transaction before old jobs change.
  changed(row,pid,digest,scopes){
    if(!scopes)return;
    const old=this.query('SELECT pid,version,digest FROM extraction WHERE key=? AND active=1').get(row.key);
    if(old&&old.pid===pid&&old.version===row.current&&old.digest===digest)return;
    if(old)scopes.add(scope(old.pid,row.key));
    if(digest)scopes.add(scope(pid,row.key));
  }
  invalidate(scopes){
    for(const id of scopes){
      const {pid,key}=group(id);
      this.query('UPDATE atlas_package SET active=0 WHERE scope=? AND active=1').run(id);
      this.query("UPDATE extraction SET state='pending',count=0,models='[]',entries='[]',error='',updated=datetime('now') "+
        "WHERE active=1 AND pid=? AND (?='' OR key=?)").run(pid,key,key);
    }
  }
  members(id){
    const {pid,key}=group(id);
    return this.query("SELECT id,key,state,version,digest,attempts FROM extraction WHERE active=1 AND pid=? "+
      "AND (?='' OR key=?) ORDER BY date='',date,key").all(pid,key,key);
  }
  jobs(scopes,keys){
    const ids=new Set(scopes);
    for(const key of keys){
      const row=this.query("SELECT pid FROM extraction WHERE key=? AND active=1 AND state IN ('pending','failed')").get(key);
      if(row)ids.add(scope(row.pid,key));
    }
    return [...ids].flatMap(id=>this.members(id).filter(r=>['pending','failed'].includes(r.state)).map(r=>r.id));
  }
  // Only the projection needed by the graph leaves SQLite. Every source gets
  // its package ID, but a record is emitted once, under its first citation.
  attach(rows){
    const seen=new Map();
    return rows.map(row=>{
      const job=this.query('SELECT pid,state,count,models,attempts,requests,error FROM extraction WHERE key=? AND active=1 AND version=?').get(row.key,row.current);
      if(!job)return row;
      const {pid,...fields}=job;
      const extraction={...fields,entries:[],models:JSON.parse(job.models)};
      if(job.state==='complete'){
        const id=scope(pid,row.key);
        if(!seen.has(id)){
          const saved=this.query('SELECT package_id,records FROM atlas_package WHERE scope=? AND active=1').get(id);
          valid(saved);
          const records=new Map();
          for(const record of JSON.parse(saved.records)){
            const key=record.evidence[0].source;
            if(!records.has(key))records.set(key,[]);
            records.get(key).push(record);
          }
          seen.set(id,{packageId:saved.package_id,records});
        }
        const saved=seen.get(id);
        extraction.atlas={packageId:saved.packageId,records:saved.records.get(row.key)||[]};
      }
      return {...row,extraction};
    });
  }
  launch(ids,key,explicit){
    const selected=new Set(ids),pending=new Set(),queue=this.owner;
    for(const id of selected){
      const job=this.query('SELECT key,pid FROM extraction WHERE id=? AND active=1').get(id);
      if(job)pending.add(scope(job.pid,job.key));
    }
    // Full-scope consent. Never expand a partial id selection into a request
    // for other notes that weren't part of that submission or retry.
    const batch=[];
    for(const id of pending){
      const jobs=this.members(id);
      if(!jobs.length)continue;
      if(!jobs.every(j=>selected.has(j.id)&&['failed','pending'].includes(j.state))){
        // A second import may have committed while the first import was
        // unlocking a credential. Only its newer snapshot can be launched.
        if(explicit)throw Error('stale');
        continue;
      }
      const signature=JSON.stringify(jobs.map(j=>j.id));
      if(this.#queue.get(id)?.signature!==signature)batch.push({id,signature,key,count:jobs.length});
    }
    for(const item of batch)this.#queue.set(item.id,item);
    if(batch.length&&!queue.active){
      queue.active=true;
      queue.lastError='';
      queue.done=this.run();
    }
    return {accepted:batch.reduce((n,j)=>n+j.count,0)};
  }
  async run(){
    const owner=this.owner;
    try{
      // Let synchronous and microtask imports settle. A burst for a chart
      // replaces its queued snapshot, without starting any partial transfer.
      await tick();
      while(this.#queue.size&&!owner.stopping&&!owner.closed){
        const item=this.#queue.values().next().value;
        this.#queue.delete(item.id);
        if(await this.execute(item)==='halt')break;
      }
    }catch{
      owner.lastError='ThreadAtlas queue interrupted. Reopen the store and retry outstanding notes.';
    }finally{
      this.#queue.clear();this.#current=undefined;
      owner.active=false;owner.stopping=false;
    }
  }
  document(id,jobs){
    const {pid}=group(id);
    return jobs.map(job=>{
      const row=this.query('SELECT snapshot FROM resource WHERE key=? AND pid=?').get(job.key,pid);
      valid(row);
      const snapshot=JSON.parse(row.snapshot),raw=Ledger.raw(snapshot),n=ChartGraph.describe(raw);
      valid(snapshot.current===job.version&&n.ranges.length&&this.digest(raw,n.body)===job.digest);
      return {pid,source:job.key,version:job.version,digest:job.digest,date:n.date||'',title:n.title,
        kind:n.kind,body:n.body,ranges:n.ranges};
    });
  }
  async execute({id,signature,key}){
    const owner=this.owner,localModel=!!owner.localModel,controller=new AbortController();
    const {pid,key:source}=group(id);
    const started=this.store.transaction(()=>{
      const jobs=this.members(id);
      if(signature!==JSON.stringify(jobs.map(j=>j.id))||jobs.some(j=>!['pending','failed'].includes(j.state)))return;
      const sources=this.document(id,jobs);
      for(const j of jobs){
        this.query("UPDATE extraction SET state='running',attempts=attempts+1,error='',updated=datetime('now') WHERE id=?").run(j.id);
        this.query("INSERT INTO extraction_attempt(job,attempt,prompt,state,started) VALUES(?,?,?,'running',datetime('now'))").run(j.id,++j.attempts,prompt);
      }
      return {jobs,sources};
    });
    if(!started)return;
    this.#current={id,controller};
    const {jobs,sources}=started,leader=jobs[0];
    let requests=0;
    const matches=()=>{
      if(owner.closed)return false;
      const now=this.members(id);
      return now.length===jobs.length&&now.every((j,i)=>j.state==='running'&&j.id===jobs[i].id&&j.attempts===jobs[i].attempts);
    };
    const onProgress=count=>{
      if(!matches())throw Error('stale');
      valid(Number.isSafeInteger(count)&&count>=requests);
      requests=count;
      // A single upstream request can cover the whole chart. Attribute the
      // cost to the first unit once, never once for every source in it.
      this.query("UPDATE extraction_attempt SET requests=? WHERE job=? AND attempt=? AND state='running'").run(requests,leader.id,leader.attempts);
    };
    const encode=value=>{
      const json=JSON.stringify(value);
      valid(typeof json==='string'&&(localModel||!json.includes(key)));
      return json;
    };
    const mode=prompt+(localModel?'/local':'/free');
    const cache={
      get:hash=>{
        if(!matches())throw Error('stale');
        const row=this.query('SELECT value FROM atlas_cache WHERE scope=? AND mode=? AND hash=?').get(id,mode,hash);
        return row?JSON.parse(row.value):undefined;
      },
      set:(hash,value)=>{
        if(!matches())throw Error('stale');
        this.query('INSERT OR REPLACE INTO atlas_cache VALUES(?,?,?,?)').run(id,mode,hash,encode(value));
      }
    };
    const finish=(state,error='',counts=new Map(),models='[]')=>{
      if(!matches())state='superseded';
      for(const j of jobs){
        const cost=j.id===leader.id?requests:0,count=counts.get(j.key)||0;
        this.query("UPDATE extraction_attempt SET state=?,requests=?,error=?,models=?,count=?,finished=datetime('now') WHERE job=? AND attempt=?")
          .run(state,cost,error,models,count,j.id,j.attempts);
        if(state==='superseded'){
          this.query("UPDATE extraction SET requests=requests+?,state=CASE WHEN active=0 THEN 'superseded' ELSE state END WHERE id=?").run(cost,j.id);
        }else{
          this.query("UPDATE extraction SET state=?,models=?,count=?,requests=requests+?,error=?,updated=datetime('now') WHERE id=?")
            .run(state,models,count,cost,error,j.id);
        }
      }
      if(state!=='superseded')owner.reindex({pid,key:source});
    };
    try{
      const result=await require('./atlas.cjs').extract(sources,{key,localModel,onProgress,cache,signal:controller.signal});
      if(owner.closed)return;
      if(Number.isSafeInteger(result?.requests))requests=Math.max(requests,result.requests);
      this.store.transaction(()=>{
        if(!matches())return finish('superseded');
        const counts=validate(result,sources);
        const {packageId,records,models,trace}=result;
        this.query("INSERT OR REPLACE INTO atlas_package(scope,package_id,active,sources,package,records,trace,models,requests,created) "+
          "VALUES(?,?,1,?,?,?,?,?,?,datetime('now'))").run(id,packageId,encode(sources.map(({body,...meta})=>meta)),
            encode(result.package),encode(records),encode(trace),encode(models),requests);
        finish('complete','',counts,encode(models));
      });
    }catch(err){
      if(owner.closed)return;
      if(Number.isSafeInteger(err.requests))requests=Math.max(requests,err.requests);
      const status=Number(err.status);
      const limit=err.limit==='daily'?'Rate limited. OpenRouter’s daily free allowance is exhausted. Retry after the daily reset.':
        Number.isSafeInteger(err.retryAfter)&&err.retryAfter>0?'Rate limited. Retry in '+err.retryAfter+' seconds.':'Rate limited. Retry later.';
      const reason=status===429?limit:[401,402,403].includes(status)?'Model request refused. Check credentials and provider access.':
        ({network:'Connection failed or timed out.',credentials:'Check credentials.',provider:'Provider unavailable.',validation:'ThreadAtlas source or package checks failed.'}[err.code]||'ThreadAtlas extraction failed.');
      this.store.transaction(()=>finish('failed',reason));
      if([401,402,403,429].includes(status)||['network','credentials'].includes(err.code))return 'halt';
    }finally{this.#current=undefined;}
  }
}

function validate(result,sources){
  valid(result&&/^[a-f0-9]{64}$/.test(result.packageId)&&Array.isArray(result.package)&&
    result.package.at(-1)?.record==='completion'&&result.package.at(-1).doc_id===result.packageId&&
    Array.isArray(result.trace)&&Array.isArray(result.models)&&
    Array.isArray(result.records)&&Number.isSafeInteger(result.requests)&&result.requests>=0);
  const counts=new Map(),byKey=new Map(sources.map(s=>[s.source,s]));
  const ids=new Set();
  for(const r of result.records){
    valid(typeof r.id==='string'&&r.id.startsWith('ta:'+result.packageId+':')&&!ids.has(r.id)&&typeof r.text==='string'&&r.text.trim()&&
      ['fact','cell','abstract'].includes(r.kind)&&Array.isArray(r.evidence)&&r.evidence.length);
    ids.add(r.id);
    for(const e of r.evidence){
      const source=byKey.get(e.source);
      valid(source&&e.version===source.version&&Number.isSafeInteger(e.start)&&Number.isSafeInteger(e.end)&&e.start<e.end&&
        source.ranges.some(x=>x.start<=e.start&&x.end>=e.end)&&source.body.slice(e.start,e.end)===e.text);
    }
    const anchor=r.evidence[0].source;
    if(r.kind==='fact')counts.set(anchor,(counts.get(anchor)||0)+1);
  }
  return counts;
}
module.exports={AtlasJobs};

