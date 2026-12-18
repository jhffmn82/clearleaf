'use strict';
const {createHash}=require('node:crypto');
require('../dist/read-note.js');
const schema=`
CREATE TABLE IF NOT EXISTS extraction(
 id INTEGER PRIMARY KEY AUTOINCREMENT,key TEXT NOT NULL,version INTEGER NOT NULL,pid TEXT NOT NULL,
 digest TEXT NOT NULL,title TEXT,date TEXT,chars INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1,
 state TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,
 requests INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',models TEXT NOT NULL DEFAULT '[]',
 entries TEXT NOT NULL DEFAULT '[]',count INTEGER NOT NULL DEFAULT 0,updated TEXT,
 UNIQUE(key,version,digest));
CREATE INDEX IF NOT EXISTS jobs_current ON extraction(active,id);
CREATE INDEX IF NOT EXISTS jobs_patient ON extraction(pid,active);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_version ON extraction(key) WHERE active=1;
CREATE INDEX IF NOT EXISTS jobs_status ON extraction(active,state,count);
`;
const digest=(raw,body)=>createHash('sha256').update(JSON.stringify([raw,body])).digest('hex');
const stamp="datetime('now')";
class Extraction {
  #queue=new Map();
  #imports=[];
  constructor(store){
    this.store=store;
    this.active=false;
    this.stopping=false;
    this.closed=false;
    store.db.exec(schema);
  }
  query(sql){return this.store.stmt(sql);}
  // Called inside the ingest transaction. A changed version always gets
  // its own job. Even identical wording is never copied to a new source.
  stage(row,pid){
    const raw=Ledger.raw(row),n=ChartGraph.describe(raw);
    const d=n.excerpts.length?digest(raw,n.body):'';
    this.query('UPDATE extraction SET active=0 WHERE active=1 AND key=? AND (version<>? OR digest<>?)')
      .run(row.key,row.current,d);
    if(!d)return;
    this.query(`INSERT INTO extraction(key,pid,version,digest,title,date,chars) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(key,version,digest) DO UPDATE SET active=1,pid=excluded.pid`)
      .run(row.key,pid,row.current,d,n.title,n.date,n.body.length);
  }
  recover(){
    const store=this.store;
    store.transaction(()=>{
      const migrated=this.query("SELECT 1 FROM metadata WHERE key='prose-v1'").get();
      const dirty=migrated?this.query("SELECT DISTINCT pid FROM extraction WHERE active=1 AND state='running'").all():this.query('SELECT DISTINCT pid FROM resource').all();
      this.query(`UPDATE extraction SET state='failed',error='Interrupted. Retry to resume.'
        WHERE state='running' OR (state='failed' AND error='Interrupted. Select this record to retry.')`).run();
      for(const {pid} of dirty){
        const rows=store.rows(pid);
        if(!migrated)for(const row of rows)this.stage(row,pid);
        store.index(pid,rows);
      }
      if(!migrated)this.query("INSERT INTO metadata VALUES('prose-v1','1')").run();
    });
  }
  attach(rows){
    return rows.map(row=>{
      const job=this.query('SELECT state,count,models,entries FROM extraction WHERE key=? AND active=1 AND version=?').get(row.key,row.current);
      return job?{...row,extraction:{...job,entries:JSON.parse(job.entries),models:JSON.parse(job.models)}}:row;
    });
  }
  stats(){
    const counts={pending:0,failed:0,complete:0,running:0};
    let modelFacts=0;
    for(const r of this.query('SELECT state,count(*) AS n,sum(count) AS mentions FROM extraction WHERE active=1 GROUP BY state').all()){
      counts[r.state]=r.n;modelFacts+=r.mentions;
    }
    return {extractions:counts,modelFacts};
  }
  list(after=0,kind=''){
    const items=this.query(`SELECT id,key,pid,title,date,state,models,count,requests,error,chars,attempts,updated,version,digest
      FROM extraction WHERE active=1 AND id>? AND (?='' OR key GLOB ?) ORDER BY id LIMIT 31`).all(after,kind,kind+'/*');
    const more=items.length>30;
    if(more)items.pop();
    for(const item of items)item.models=JSON.parse(item.models);
    // Summarize the entire matching scope, independently of the page cursor.
    const groups=this.query(`SELECT substr(key,1,instr(key,'/')-1) AS kind,count(*) AS n,
      sum(state IN ('pending','failed')) AS eligible,max(id) AS through
      FROM extraction WHERE active=1 GROUP BY 1 ORDER BY 1`).all();
    let eligible=0,through=0;
    for(const group of groups)if(!kind||kind===group.kind){
      eligible+=group.eligible;
      through=Math.max(through,group.through);
    }
    const kinds=groups.map(({kind,n})=>({kind,n}));
    return {items,kinds,counts:this.stats().extractions,next:more?items.at(-1).id:0,
      active:this.active,stopping:this.stopping,eligible,through};
  }
  eligible(keys){
    return keys.flatMap(key=>{
      const job=this.query("SELECT id FROM extraction WHERE active=1 AND key=? AND state IN ('pending','failed')").get(key);
      return job?[job.id]:[];
    });
  }
  checkStart(key,append=false){
    if(this.closed||(this.active&&!append))throw Error('busy');
    if(typeof key!=='string'||!key.trim()||key.length>1024||/\s/.test(key.trim()))throw Error('request');
  }
  selected(ids){
    if(!Array.isArray(ids)||!ids.every(x=>Number.isSafeInteger(x)&&x>0))throw Error('request');
    const ready=this.query("SELECT 1 FROM extraction WHERE active=1 AND id=? AND state IN ('pending','failed')");
    return [...new Set(ids)].filter(id=>!this.#queue.has(id)&&ready.get(id));
  }
  start(ids,key){
    this.checkStart(key);
    if(!ids?.length||ids.length>10000)throw Error('request');
    return this.#launch(this.selected(ids),key);
  }
  // Imports can join a run. A backlog trigger only calls this while idle.
  enqueue(ids,key){
    if(this.closed||this.stopping||!ids?.length)return {accepted:0};
    this.checkStart(key,true);
    const jobs=this.selected(ids);
    return jobs.length?this.#launch(jobs,key):{accepted:0};
  }
  startAll({kind='',through,expected,key}){
    this.checkStart(key);
    if(typeof kind!=='string'||!/^[A-Za-z]{0,60}$/.test(kind)||!Number.isSafeInteger(through)||through<1
      ||!Number.isSafeInteger(expected)||expected<1)throw Error('request');
    // Snapshot only IDs through the confirmed boundary. Separate, authorized
    // imports may enqueue their own IDs. run() rechecks each source version.
    const selection=this.query(`SELECT id FROM extraction WHERE active=1 AND id<=?
      AND state IN ('pending','failed') AND (?='' OR key GLOB ?) ORDER BY id`);
    const jobs=Array.from(selection.iterate(through,kind,kind+'/*'),r=>r.id);
    if(jobs.length!==expected)throw Error('stale');
    return this.#launch(jobs,key);
  }
  #launch(jobs,key){
    if(!jobs.length)throw Error('stale');
    // Keep attempted IDs until the run ends so reimports cannot retry a
    // failure mid-run or transfer it twice.
    const credential=key.trim();
    for(const id of jobs){
      this.#queue.set(id,credential);
      if(this.active)this.#imports.push(id);
    }
    if(!this.active){
      this.active=true;
      this.done=this.run(jobs).catch(()=>{}).finally(()=>{
        this.#queue.clear();
        this.#imports.length=0;
        this.active=false;
        this.stopping=false;
      });
    }
    return {accepted:jobs.length};
  }
  stop(){
    this.stopping=this.active;
    return {stopping:this.stopping};
  }
  reindex(job){
    if(job.pid)this.store.index(job.pid,this.store.rows(job.pid));
    else {
      const row=this.query("SELECT snapshot FROM resource WHERE key=? AND pid=''").get(job.key);
      if(row)this.store.index('',[JSON.parse(row.snapshot)],job.key);
    }
  }
  async run(backlog){
    // Finish the current note, then take new imports in arrival order before
    // resuming the backlog. Cursors avoid shifting a large queue on each job.
    let next=0,incoming=0;
    while(next<backlog.length||incoming<this.#imports.length){
      if(this.closed||this.stopping)return;
      const id=incoming<this.#imports.length?this.#imports[incoming++]:backlog[next++];
      const key=this.#queue.get(id);
      const job=this.query(`SELECT e.*,r.snapshot FROM extraction e JOIN resource r USING(key)
        WHERE e.id=? AND e.active=1 AND e.state IN ('pending','failed')`).get(id);
      if(!job)continue;
      const row=JSON.parse(job.snapshot),raw=Ledger.raw(row),n=ChartGraph.describe(raw);
      if(row.current!==job.version||digest(raw,n.body)!==job.digest)continue;
      const locked=this.query(`UPDATE extraction SET state='running',attempts=attempts+1,error='',updated=${stamp}
        WHERE id=? AND active=1 AND state IN ('pending','failed')`).run(id);
      if(!locked.changes)continue;
      let requests=0;
      try{
        const out=this.localModel?await require('./local-model.cjs').extract(n.body,n.date):await ReadNote.process(n.body,n.date,key);
        if(this.closed)return;
        requests=out.requests;
        const valid=ReadNote.validate(n.body,n.date,out.entries);
        if(!requests||!out.models.length||valid.length!==out.entries.length)throw Error('validation');
        const entries=valid.map((x,i)=>({...x,model:out.attribution?.[i]||out.models.join(', ')}));
        this.store.transaction(()=>{
          // Discard any late response if the source changed in flight.
          const current=this.query('SELECT pid,key FROM extraction WHERE active=1 AND id=? AND digest=?').get(id,job.digest);
          if(!current){this.query("UPDATE extraction SET state='superseded' WHERE id=?").run(id);return;}
          this.query(`UPDATE extraction SET state='complete',models=?,entries=?,count=?,requests=requests+?,updated=${stamp} WHERE id=?`)
            .run(JSON.stringify(out.models),JSON.stringify(entries),entries.length,requests,id);
          this.reindex(current);
        });
      }catch(err){
        if(this.closed)return;
        const status=Number(err.status);
        const reason=status===429?'Rate limited. Retry later.':status===401||status===403?'Key rejected. Check the OpenRouter key.':
          ({network:'Connection failed or timed out.',credentials:'Check the key and source text.',provider:'Provider unavailable.',validation:'Reply failed source or format checks.'}[err.code]||'Extraction failed.');
        this.store.transaction(()=>{
          this.query(`UPDATE extraction SET state='failed',requests=requests+?,error=?,updated=${stamp} WHERE id=?`)
            .run(err.requests||requests,reason,id);
          const current=this.query('SELECT pid,key FROM extraction WHERE active=1 AND id=?').get(id);
          if(current)this.reindex(current);
        });
        if([401,403,402,429].includes(status)||err.code==='network'||err.code==='credentials')return;
      }
    }
  }
}
module.exports={Extraction};
