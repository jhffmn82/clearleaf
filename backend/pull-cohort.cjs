'use strict';
// Download the public SMART synthetic cohort. Never send local records, credentials
// or follow links outside this server. Pages are committed independently.
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const base='https://r4.smarthealthit.org/',tag='synthea-5-2019';
const dir=path.resolve(__dirname,'../data');fs.mkdirSync(dir,{recursive:true});
const db=new DatabaseSync(path.join(dir,'synthea-raw.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=10000;
CREATE TABLE IF NOT EXISTS source(key TEXT PRIMARY KEY,kind TEXT,raw BLOB NOT NULL,tagged INTEGER,linked INTEGER);
CREATE INDEX IF NOT EXISTS source_kind ON source(kind);
CREATE TABLE IF NOT EXISTS fetch_job(kind TEXT,mode TEXT,expected INTEGER,seen INTEGER DEFAULT 0,pages INTEGER DEFAULT 0,next TEXT,status TEXT,PRIMARY KEY(kind,mode));`);
const get=db.prepare('SELECT * FROM fetch_job WHERE kind=? AND mode=?');
const put=db.prepare(`INSERT INTO source VALUES(?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET
 tagged=max(source.tagged,excluded.tagged),linked=max(source.linked,excluded.linked)`);
const save=db.prepare('INSERT OR REPLACE INTO fetch_job VALUES(?,?,?,?,?,?,?)');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function read(url){
  const target=new URL(url);if(target.origin!==base.slice(0,-1)||target.username||target.password)throw Error('origin');
  for(let i=0;i<4;i++){
    try{
      const {stdout}=await exec(process.platform==='win32'?'curl.exe':'curl',['-q','--compressed','--max-time','70','-fsS','-H','Prefer: handling=strict',url],{maxBuffer:48e6,windowsHide:true,encoding:'utf8'});
      return JSON.parse(stdout);
    }catch(e){if(i===3||/400|403|404|422/.test(e.stderr||''))throw Error('request');await delay(1200*2**i);}
  }
}
function query(kind,mode,count=false){
  const filter=mode==='tag'?'_tag':mode+'._tag';
  return base+kind+'?'+new URLSearchParams({[filter]:tag,...(count?{_summary:'count'}:{_count:250}),_format:'json'});
}
async function pull(kind,mode){
  const prior=get.get(kind,mode);
  if(prior?.status==='done')return;
  let url=prior?.next||query(kind,mode),seen=prior?.seen||0,pages=prior?.pages||0,total=prior?.expected??null;
  try{
    if(total===null){
      const result=await read(query(kind,mode,true));
      if(result.resourceType!=='Bundle'||!Number.isInteger(result.total))throw Error('count');
      total=result.total;
      if(!total){save.run(kind,mode,0,0,0,'','done');return;}
      console.log('start',kind,mode,total);
    }
    if(pages&&prior.status==='failed'){url=query(kind,mode);seen=pages=0;}
    while(url){
      const page=await read(url);
      if(page.resourceType!=='Bundle'||page.type!=='searchset')throw Error('type');
      const rows=[];
      for(const x of page.entry||[]){
        const r=x.resource;
        if(r?.resourceType!==kind||!/^[a-zA-Z0-9.-]{1,64}$/.test(r.id)||!r.id)throw Error('record');
        if(mode==='tag'&&!r.meta?.tag?.some(t=>t.code===tag))throw Error('unverified-tag');
        rows.push([kind+'/'+r.id,kind,z.deflateRawSync(Buffer.from(JSON.stringify(r)),{level:2}),+(mode==='tag'),+(mode!=='tag')]);
      }
      const link=page.link?.find(l=>l.relation==='next')?.url;
      const next=link?new URL(link,base).href.replace('http://r4.smarthealthit.org/',base):'';
      if(next&&(!rows.length||next===url||!next.startsWith(base)||pages>1000||seen>total+1000))throw Error('page');
      if(fs.statfsSync(dir).bavail*fs.statfsSync(dir).bsize<1100e6)throw Error('space');
      db.exec('BEGIN IMMEDIATE');
      try{
        for(const row of rows)put.run(...row);
        save.run(kind,mode,total,seen+rows.length,pages+1,next,next?'active':total===seen+rows.length?'done':'mismatch');
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
      url=next;pages++;seen+=rows.length;
      if(pages%50===0)console.log('progress',kind,mode,seen,total);
    }
    console.log('end',kind,mode,seen,total);
  }catch(e){
    save.run(kind,mode,total,seen,pages,url,'failed');
    console.log('failed',kind,mode,seen,e.message?.slice(0,40));
    process.exitCode=1;
  }
}
(async()=>{
  const caps=await read(base+'metadata?_format=json');
  const types=caps.rest.find(r=>r.mode==='server').resource.filter(r=>r.interaction.some(i=>i.code==='search-type'));
  await pull('Patient','tag');
  if(get.get('Patient','tag')?.status!=='done')throw Error('patients');
  const priority='Observation Encounter Procedure DiagnosticReport RiskAssessment ServiceRequest ClinicalImpression MedicationStatement DocumentReference Composition Condition MedicationRequest Immunization AllergyIntolerance CarePlan ImagingStudy MedicationAdministration CareTeam QuestionnaireResponse Claim'.split(' ');
  const order=k=>priority.includes(k)?priority.indexOf(k):999;
  types.sort((a,b)=>order(a.type)-order(b.type));
  const jobs=[];
  for(const t of types){
    if(t.type==='Patient')continue;
    const fields=(t.searchParam||[]).map(p=>p.name);
    const field=fields.includes('patient')?'patient':['SupplyRequest','AdverseEvent'].includes(t.type)&&fields.includes('subject')?'subject':'';
    if(field)jobs.push([t.type,field]);
  }
  // Direct tags also find detached records, shared providers and organizations.
  // These remain archived if no unique verified owner exists.
  for(const t of types)if(t.type!=='Patient')jobs.push([t.type,'tag']);
  async function run(){while(jobs.length)await pull(...jobs.shift());}
  await Promise.all(Array.from({length:4},run));
  console.table(db.prepare('SELECT status,count(*) AS jobs,sum(seen) AS rows FROM fetch_job GROUP BY status').all());
  console.table(db.prepare('SELECT kind,count(*) AS n FROM source GROUP BY kind').all());
})().catch(e=>{console.error('Pull stopped',e.message?.slice(0,48));process.exitCode=1;}).finally(()=>db.close());
