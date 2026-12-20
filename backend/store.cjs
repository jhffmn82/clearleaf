'use strict';
const {DatabaseSync}=require('node:sqlite');
const zlib=require('node:zlib');
for(const file of ['ledger','wiki-text','measurements','graph','identity','wiki-sample'])require('../dist/'+file+'.js');
const {build,patientRef,declared}=ChartGraph;
const {Extraction}=require('./extract.cjs');
const schema=`
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA busy_timeout=10000;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT);
CREATE TABLE IF NOT EXISTS patient(pid TEXT PRIMARY KEY,name TEXT,sort_name TEXT,birth TEXT,visits INTEGER,documents INTEGER,latest TEXT,generated INTEGER,raw TEXT);
CREATE INDEX IF NOT EXISTS directory_order ON patient(sort_name,pid);
CREATE VIRTUAL TABLE IF NOT EXISTS patient_search USING fts5(name,pid);
CREATE TABLE IF NOT EXISTS counts(t TEXT PRIMARY KEY,n INTEGER);
INSERT OR IGNORE INTO counts VALUES ('patients',0),('library',0),('fact',0),('cell',0),('chunk',0),('abstract',0);
CREATE TRIGGER IF NOT EXISTS patient_ai AFTER INSERT ON patient BEGIN
 INSERT INTO patient_search(rowid,name,pid) VALUES(new.rowid,new.name,new.pid);
 UPDATE counts SET n=n+1 WHERE t='patients';
END;
CREATE TRIGGER IF NOT EXISTS patient_ad AFTER DELETE ON patient BEGIN
 DELETE FROM patient_search WHERE rowid=old.rowid;
 UPDATE counts SET n=n-1 WHERE t='patients';
END;
CREATE TRIGGER IF NOT EXISTS patient_au AFTER UPDATE OF name ON patient WHEN old.name<>new.name BEGIN
 UPDATE patient_search SET name=new.name WHERE rowid=new.rowid;
END;
CREATE TABLE IF NOT EXISTS resource(key TEXT PRIMARY KEY,pid TEXT NOT NULL,snapshot TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS by_patient ON resource(pid,key);
CREATE TABLE IF NOT EXISTS record(
 id INTEGER PRIMARY KEY AUTOINCREMENT,pid TEXT NOT NULL,kind TEXT NOT NULL,rid TEXT NOT NULL,body TEXT NOT NULL,
 bundle TEXT NOT NULL,edges TEXT NOT NULL,evidence TEXT NOT NULL, UNIQUE(pid,rid));
CREATE INDEX IF NOT EXISTS record_source ON record(pid,bundle);
CREATE TABLE IF NOT EXISTS graph_node(pid TEXT,key TEXT,data TEXT NOT NULL,PRIMARY KEY(pid,key));
CREATE TABLE IF NOT EXISTS wiki_dirty(pid TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS wiki(pid TEXT PRIMARY KEY,graph TEXT NOT NULL,updated TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(body,pid UNINDEXED);
CREATE TABLE IF NOT EXISTS vec_row(id INTEGER PRIMARY KEY,record_id INTEGER REFERENCES record(id) ON DELETE CASCADE,vector BLOB,bucket INTEGER);
CREATE INDEX IF NOT EXISTS vector_record ON vec_row(record_id);
CREATE INDEX IF NOT EXISTS vector_bucket ON vec_row(bucket);
CREATE TABLE IF NOT EXISTS embedding_queue(record_id INTEGER PRIMARY KEY REFERENCES record(id) ON DELETE CASCADE);
CREATE TRIGGER IF NOT EXISTS record_ai AFTER INSERT ON record BEGIN
 INSERT INTO search(rowid,body,pid) VALUES(new.id,new.body,new.pid);
 INSERT INTO embedding_queue VALUES(new.id);
 UPDATE counts SET n=n+1 WHERE t=new.kind;
END;
CREATE TRIGGER IF NOT EXISTS record_ad AFTER DELETE ON record BEGIN
 DELETE FROM search WHERE rowid=old.id;
 UPDATE counts SET n=n-1 WHERE t=old.kind;
END;
`;

function reference(x) {
  const n=x.source||x;
  const text=x.text||[n.title,n.reason,n.who,n.state].filter(Boolean).join(' · ');
  return {source:n.key,version:n.row.current,id:x.id||n.key,text,date:x.date,kind:n.kind,
    start:x.start,end:x.end,category:x.category,ai:x.ai,paths:x.paths,focus:x.focus,assertion:x.assertion,subject:x.subject,model:x.model,format:x.format};
}
class Store{
  constructor(file,{recover=true,threadatlas=false}={}){
    this.db=new DatabaseSync(file);
    this.db.exec(schema);
    this.cache=new Map();
    this.compact=!!this.stmt("SELECT 1 FROM metadata WHERE key='synthea'").get();
    try{
      this.extraction=new Extraction(this,{threadatlas});
      if(recover)this.extraction.recover();
    }catch(error){this.db.close();throw error}
  }
  stmt(sql){
    if(!this.cache.has(sql))this.cache.set(sql,this.db.prepare(sql));
    return this.cache.get(sql);
  }
  close(){this.extraction.close();this.db.close();}
  transaction(fn){
    this.db.exec('BEGIN IMMEDIATE');
    try{const result=fn();this.db.exec('COMMIT');return result;}
    catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  seed(){
    if(this.stmt('SELECT 1 FROM metadata WHERE key=?').get('seed'))return;
    this.ingest(WikiExamples.flatMap(x=>[x.patient,...x.resources]).concat([{
      resourceType:'Note',id:'aftercare',title:'After-visit instructions',date:'2026-12-15',
      text:'Save the exercise log for the next visit.\nFollow-up: Bring the home blood pressure readings to the clinic.'
    }]));
    this.stmt('INSERT OR IGNORE INTO metadata VALUES (?,?)').run('seed','1');
  }
  stats(){
    const counts=Object.fromEntries(this.stmt('SELECT * FROM counts').all().map(x=>[x.t,x.n]));
    return {...counts,...this.extraction.stats(),pending:this.stmt('SELECT count(*) AS n FROM embedding_queue').get().n,
      unpublished:this.stmt('SELECT count(*) AS n FROM wiki_dirty').get().n};
  }
  directory({q='',after='',limit=30}={}){
    const max=Math.max(1,Math.min(100,Number(limit)||30));
    const terms=(String(q).slice(0,150).match(/[\p{L}\p{N}]+/gu)||[]).map(w=>'"'+w+'"*').join(' AND ');
    const [name,id]=after?JSON.parse(Buffer.from(after,'base64url').toString()):['',''];
    const items=this.stmt(`SELECT pid,name,sort_name,birth,visits,documents,latest,generated FROM patient
      WHERE (sort_name,pid)>(?,?) ${terms?'AND rowid IN (SELECT rowid FROM patient_search WHERE patient_search MATCH ?)':''}
      ORDER BY sort_name,pid LIMIT ?`).all(name,id,...(terms?[terms]:[]),max+1);
    const hasMore=items.length>max;if(hasMore)items.pop();
    const last=items.at(-1);
    return {items,next:hasMore?Buffer.from(JSON.stringify([last.sort_name,last.pid])).toString('base64url'):'',
      total:this.stmt("SELECT n FROM counts WHERE t='patients'").get().n};
  }
  rows(pid){
    return this.stmt('SELECT snapshot FROM resource WHERE pid=? ORDER BY key').all(pid).map(x=>JSON.parse(x.snapshot));
  }
  chart(pid){
    const rows=this.rows(pid);
    if(pid&&!rows.some(r=>r.key===pid)){
      const p=this.stmt('SELECT raw FROM patient WHERE pid=?').get(pid);
      if(p)rows.push(...Ledger.ingest([],[JSON.parse(p.raw)]).rows);
    }
    return this.extraction.attach(rows);
  }
  index(pid,rows,key){
    const g=build(Identity.project(this.extraction.attach(rows)),pid);
    if(pid){
      this.stmt('DELETE FROM graph_node WHERE pid=?').run(pid);
      const refs=arr=>arr.map(x=>x.key);
      for(const n of g.nodes.values()){
        const data={title:n.title,type:n.type,kind:n.kind,date:n.date,state:n.state,body:n.body,paths:n.paths,who:n.who,reason:n.reason,
          extraction:n.extraction,spans:n.spans,inactive:n.inactive,priorPatient:n.priorPatient,requested:n.requested,visits:refs(n.visits),linked:refs(n.linked),
          reports:refs(n.reports),results:refs(n.results),narrative:n.narrative?.map(f=>f.id)};
        this.stmt('INSERT INTO graph_node VALUES(?,?,?)').run(pid,n.key,JSON.stringify(data));
      }
      this.stmt('DELETE FROM wiki WHERE pid=?').run(pid);
      this.stmt('INSERT OR IGNORE INTO wiki_dirty VALUES(?)').run(pid);
    }
    if(pid){
      if(!g.patient){
        this.stmt('DELETE FROM patient WHERE pid=?').run(pid);
      }else{
        const p=g.patient.r;
        this.stmt(`INSERT INTO patient VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(pid) DO UPDATE SET
          name=excluded.name,sort_name=excluded.sort_name,birth=excluded.birth,visits=excluded.visits,
          documents=excluded.documents,latest=excluded.latest,generated=excluded.generated,raw=excluded.raw`)
            .run(pid,g.patient.title,g.patient.title.toLowerCase(),p.birthDate||'',g.visits.length,g.docs.length,g.visits[0]?.date||'',+!!p.generated,JSON.stringify(p));
      }
    }
    const old=new Map(this.stmt('SELECT id,rid,body,edges,evidence,bundle FROM record WHERE pid=?'+(key?' AND bundle=?':'')).all(pid,...(key?[key]:[])).map(v=>[v.rid,v]));
    for(const rec of g.records){
      if(!rec.text.trim())continue;
      const prior=old.get(rec.id);
      old.delete(rec.id);
      const edges=JSON.stringify(rec.edges);
      // One exact, bounded passage per chunk. Full quotations live on
      // atomic facts and are reached through the graph, without replication.
      const evidence=JSON.stringify(rec.kind==='chunk'&&rec.start!=null?
        [{...reference(rec.source),start:rec.start,end:rec.end,text:rec.source.body.slice(rec.start,rec.end),
          paths:rec.source.spans.filter(s=>s.end>rec.start&&s.start<rec.end).map(s=>s.path)}]:rec.items.map(reference));
      if(prior&&prior.body===rec.text){
        if(edges!==prior.edges||evidence!==prior.evidence||prior.bundle!==rec.bundle)
          this.stmt('UPDATE record SET edges=?,evidence=?,bundle=? WHERE id=?').run(edges,evidence,rec.bundle,prior.id);
        continue;
      }
      if(prior)this.stmt('DELETE FROM record WHERE id=?').run(prior.id);
      this.stmt('INSERT INTO record(pid,kind,rid,body,bundle,edges,evidence) VALUES(?,?,?,?,?,?,?)')
        .run(pid,rec.kind,rec.id,rec.text,rec.bundle,edges,evidence);
    }
    for(const r of old.values())this.stmt('DELETE FROM record WHERE id=?').run(r.id);
  }
  // Only committed, fully indexed graphs can be projected into wiki pages.
  // This pass never calls extraction, graph.build, or any embedding code.
  projection(pid){
    const p=this.stmt('SELECT raw FROM patient WHERE pid=?').get(pid);
    if(!p)return null;
      const nodes=this.stmt('SELECT key,data FROM graph_node WHERE pid=? ORDER BY key').all(pid)
        .map(n=>({key:n.key,...JSON.parse(n.data)}));
      const records=this.stmt(`SELECT rid AS id,kind,body AS text,bundle,edges,evidence
        FROM record WHERE pid=? ORDER BY rid`).all(pid)
        .map(r=>({...r,edges:JSON.parse(r.edges),items:JSON.parse(r.evidence)}));
      return {pid,patient:JSON.parse(p.raw),nodes,records};
  }
  publish(limit=32){
    const waiting=()=>this.stmt('SELECT count(*) AS n FROM wiki_dirty').get().n;
    if(!waiting())return {built:0,waiting:0};
    return this.transaction(()=>{
      let built=0;
      const ready=this.stmt(`SELECT d.pid FROM wiki_dirty d WHERE NOT EXISTS
        (SELECT 1 FROM record r JOIN embedding_queue q ON q.record_id=r.id WHERE r.pid=d.pid)
        ${this.extraction.threadatlas?"AND NOT EXISTS (SELECT 1 FROM extraction e WHERE e.pid=d.pid AND e.active=1 AND e.state<>'complete')":''}
        ORDER BY d.rowid LIMIT ?`).all(limit);
      for(const {pid} of ready){
        const page=this.projection(pid);
        if(page){
          const serialized=JSON.stringify(page);
          this.stmt("INSERT OR REPLACE INTO wiki VALUES(?,?,datetime('now'))").run(pid,this.compact?zlib.deflateRawSync(Buffer.from(serialized),{level:2}):serialized);
          built++;
        }
        this.stmt('DELETE FROM wiki_dirty WHERE pid=?').run(pid);
      }
      return {built,waiting:waiting()};
    });
  }
  published(pid){
    // A separate importer may be revising this chart. Keep sources and
    // graph on the same WAL snapshot, even for the read-only preview.
    if(!this.compact)return this.readPage(pid);
    this.db.exec('BEGIN');
    try{return this.readPage(pid);}finally{this.db.exec('COMMIT');}
  }
  readPage(pid){
    const found=this.stmt('SELECT graph,updated FROM wiki WHERE pid=?').get(pid);
    if(!found&&this.compact){
      const graph=this.projection(pid);
      if(graph)return {ready:true,provisional:true,graph,rows:this.chart(pid)};
    }
    if(!found)return {ready:false,pending:!!this.stmt('SELECT 1 FROM wiki_dirty WHERE pid=?').get(pid)};
    const graph=typeof found.graph==='string'?found.graph:zlib.inflateRawSync(found.graph).toString('utf8');
    return {ready:true,graph:JSON.parse(graph),updated:found.updated,rows:this.chart(pid)};
  }
  rebuild(){
    this.db.exec('BEGIN IMMEDIATE; DELETE FROM wiki; INSERT OR IGNORE INTO wiki_dirty SELECT pid FROM patient; COMMIT;');
    return this.publish();
  }
  ingest(resources,link=null){
    if(!resources.length&&!link)throw Error('empty');
    return this.transaction(()=>{
      const keys=[...new Set(resources.map(r=>r.resourceType+'/'+r.id))];
      if(link)keys.push(link.key);
      const prev=new Map(), touched=new Set(), orphan=new Set();
      for(const key of keys){
        const record=this.stmt('SELECT pid,snapshot FROM resource WHERE key=?').get(key);
        if(record)prev.set(key,{pid:record.pid,row:JSON.parse(record.snapshot)});
      }
      const result=Ledger.ingest([...prev.values()].map(x=>x.row),resources);
      if(result.rejected||result.rows.length!==keys.length)throw Error('conflict');
      if(link){
        const row=result.rows[0],r=Ledger.raw(row);
        if(!row||declared(r)||row.versions.some(v=>patientRef(v.raw)))throw Error('conflict');
        if(link.patient&&!this.stmt('SELECT 1 FROM patient WHERE pid=?').get(link.patient))throw Error('owner');
        if(link.encounter&&!this.stmt('SELECT 1 FROM resource WHERE key=? AND pid=?').get(link.encounter,link.patient))throw Error('encounter');
        row.link=link.patient?{patient:link.patient,encounter:link.encounter||''}:null;
      }
      const destinations=new Set(),changedScopes=new Set();
      for(const row of result.rows){
        const r=Ledger.raw(row),before=prev.get(row.key);
        const pid=r.resourceType==='Patient'?row.key:patientRef(r)||(declared(r)?'':before?.pid&&!link?before.pid:row.link?.patient||'');
        destinations.add(pid);
        if(!link&&before?.row===row)continue;
        if(before)before.pid?touched.add(before.pid):orphan.add(row.key);
        pid?touched.add(pid):orphan.add(row.key);
        this.stmt('INSERT INTO resource VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET pid=excluded.pid,snapshot=excluded.snapshot')
          .run(row.key,pid,JSON.stringify(row));
        this.extraction.stage(row,pid,changedScopes);
      }
      this.extraction.atlas?.invalidate(changedScopes);
      for(const pid of touched)this.index(pid,this.rows(pid));
      for(const key of orphan){
        const found=this.stmt("SELECT snapshot FROM resource WHERE pid='' AND key=?").get(key);
        this.index('',found?[JSON.parse(found.snapshot)]:[],key);
      }
      if(orphan.size)this.stmt("UPDATE counts SET n=(SELECT count(*) FROM resource WHERE pid='') WHERE t='library'").run();
      const {added,revised,ignored}=result;
      // A late version may have lost to a correction in SQLite. Only offer
      // extraction for a body that was in this particular import.
      const submitted=new Map();
      for(const r of resources){
        const k=r.resourceType+'/'+r.id;
        if(!submitted.has(k))submitted.set(k,new Set());
        submitted.get(k).add(ChartGraph.describe(r).body);
      }
      const selected=result.rows.filter(row=>submitted.get(row.key)?.has(ChartGraph.describe(Ledger.raw(row)).body));
      const jobs=this.extraction.atlas
        ? this.extraction.atlas.jobs(changedScopes,selected.map(row=>row.key))
        : this.extraction.eligible(selected.map(row=>row.key));
      return {added,revised,ignored,jobs,patients:[...destinations].filter(Boolean),unassigned:destinations.has('')};
    });
  }
  input(list){
    const valid=list.map(r=>{
      if(r.resourceType!=='Note')return Ledger.parse(r)[0];
      if(typeof r.text!=='string'||!r.text.trim())throw Error('blank');
      const got=Identity.fromText(r.text);
      const date=got.date||r.date||'';
      const title=String(r.title||'Imported note').slice(0,160);
      const id=require('node:crypto').createHash('sha256').update(JSON.stringify([r.text,date,title])).digest('hex').slice(0,32);
      return {resourceType:'Note',id,title,date,text:r.text,
        ...(got.patient?{subject:{reference:got.patient,display:got.name}}:{}),
        ...(got.encounter?{encounter:{reference:got.encounter}}:{})};
    });
    return this.ingest(valid);
  }
  hits(rows){
    const out=[];
    for(const r of rows){
      const row=this.stmt(`SELECT kind,body,bundle,evidence, (SELECT name FROM patient WHERE pid=?) as name FROM record WHERE pid=? AND rid=?`).get(r.pid,r.pid,r.rid);
      if(row)out.push({...r,name:row.name,body:row.body,bundle:row.bundle,evidence:JSON.parse(row.evidence)});
    }
    return out;
  }
}
module.exports={Store};
