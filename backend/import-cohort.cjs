'use strict';
// No external requests. All source records remain in the compressed archive.
// Only resources with one verified patient in this cohort enter the chart DB.
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {Store}=require('./store.cjs');
const dir=path.join(__dirname,'../data');
const raw=new DatabaseSync(path.join(dir,'synthea-raw.sqlite'),{readOnly:true});
raw.exec('PRAGMA busy_timeout=20000');
const ownerList=raw.prepare("SELECT key FROM source WHERE kind='Patient' AND tagged=1").all();
const owners=new Set(ownerList.map(x=>x.key));
const cohort=raw.prepare("SELECT * FROM fetch_job WHERE kind='Patient' AND mode='tag'").get();
if(!owners.size||cohort.status!=='done'||owners.size!==cohort.expected)throw Error('Incomplete patient list');
// A running server can own in-flight extraction jobs on subsequent passes.
const s=new Store(path.join(dir,'synthea.sqlite'),{recover:!fs.existsSync(path.join(dir,'synthea.sqlite'))});
s.db.exec(`
INSERT OR IGNORE INTO metadata VALUES ('synthea','synthea-5-2019');
INSERT OR IGNORE INTO metadata VALUES ('seed','1');
CREATE TABLE IF NOT EXISTS archive_map(num INTEGER PRIMARY KEY,pid TEXT,kind TEXT,disposition TEXT,done INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS archive_pending ON archive_map(done,pid);
`);
s.compact=true;
const fetch=raw.prepare('SELECT raw FROM source WHERE rowid=?');
const read=blob=>JSON.parse(zlib.inflateRawSync(blob).toString('utf8'));
function classify(r){
  if(!Ledger.types.includes(r.resourceType))return ['','archive only'];
  const pid=r.resourceType==='Patient'?'Patient/'+r.id:ChartGraph.patientRef(r);
  if(!pid)return ['','no unique owner'];
  if(!owners.has(pid))return ['','outside cohort'];
  return [pid,'chart'];
}
function run(){
  const last=raw.prepare('SELECT max(rowid) AS n FROM source').get().n;
  const insert=s.stmt('INSERT INTO archive_map(num,pid,kind,disposition,done) VALUES(?,?,?,?,?)');
  let current=s.stmt('SELECT coalesce(max(num),0) AS n FROM archive_map').get().n;
  const rows=raw.prepare('SELECT rowid AS num,kind,raw FROM source WHERE rowid>? AND rowid<=? ORDER BY rowid LIMIT 1000');
  while(current<last){
    const block=rows.all(current,last);
    if(!block.length)throw Error('Gap in archive');
    const planned=block.map(x=>{
      const [pid,why]=classify(read(x.raw));
      return [x.num,pid,x.kind,why,pid?0:1];
    });
    s.transaction(()=>{for(const entry of planned)insert.run(...entry);});
    current=block.at(-1).num;
  }
  const todo=s.stmt(`SELECT pid,count(*) AS n, MAX(kind='RiskAssessment') AS assessment,MAX(kind='ServiceRequest') AS referral
      FROM archive_map WHERE done=0 GROUP BY pid ORDER BY assessment DESC,referral DESC,n,pid`).all();
  console.log('Archived',last,'pending charts',todo.length);
  const find=s.stmt("SELECT num FROM archive_map WHERE pid=? AND done=0 ORDER BY kind='Patient' DESC,num");
  const complete=s.stmt('UPDATE archive_map SET done=1 WHERE done=0 AND pid=?');
  let imported=0,charts=0;
  for(const {pid} of todo){
    const disk=fs.statfsSync(dir);
    if(disk.bavail*disk.bsize<900e6)throw Error('Import paused for disk space');
    const items=find.all(pid).map(x=>read(fetch.get(x.num).raw));
    if(items.some(r=>classify(r)[0]!==pid))throw Error('Source changed');
    const result=s.ingest(items);
    if(result.patients.length!==1||result.patients[0]!==pid||result.unassigned)throw Error('Owner mismatch');
    complete.run(pid);
    imported+=items.length;
    if(++charts%100===0)console.log('Indexed',charts,imported);
  }
  console.log('Imported',imported,JSON.stringify(s.stats()));
  console.table(s.stmt('SELECT disposition,count(*) AS n FROM archive_map GROUP BY disposition').all());
}
try{run();}finally{s.close();raw.close();}
