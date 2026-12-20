'use strict';
// This command only transmits the fixed authored replication fixture, never an existing DB.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {setTimeout:sleep}=require('node:timers/promises');
const {Credentials}=require('../backend/credentials.cjs');
const {reviewer}=require('../backend/review-provider.cjs');
const {run}=require('./population.cjs');
const {run:ingest}=require('./import.cjs');
const fixture=require('./replication/population.json');
const questions=require('./replication/inputs.json');
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
(async()=>{
 const [prefix,consent,keyFile,resumeFrom]=process.argv.slice(2);
 assert(prefix&&keyFile&&consent==='--send-fictional-to-openrouter-free','Pass output prefix, --send-fictional-to-openrouter-free and a Windows protected key file path');
 assert.equal(digest(fixture),'ce6e522ad21fc115f319a730e93726eb02ac1fda011faafb8d611a871b8247d2');assert.equal(digest(questions),'c9f404269957c3794a38c830deff02a83d61068659955fb5491113786efbdb7c');
 const file=path.resolve(prefix+'.sqlite');
 assert(!fs.existsSync(file),'Use a fresh name');
 const ask=reviewer(new Credentials(path.resolve(keyFile)));
 let next=0,attempts=0;
 const generate=async(...args)=>{
   if(++attempts>32)throw Error('Request limit');
   await sleep(Math.max(0,next-Date.now()));
   next=Date.now()+5400;const result=await ask(...args);
   generate.lastModel=ask.lastModel;return result;
 };
 generate.provider=ask.provider;
 const m=await ingest(file,fixture,{local:false,seed:99});
 fs.writeFileSync(file+'.import.json',JSON.stringify(m,null,2));
 if(resumeFrom){
   // Only carry decisions for identical input bytes. No previous text goes to a provider.
   const old=JSON.parse(fs.readFileSync(resumeFrom,'utf8'));
   const {Store}=require('../backend/store.cjs'),r=require('../backend/review.cjs');
   const db=new Store(file,{recover:false});
   try{
    const spec={month:'2026-01',question:questions.populationQuestion};
    const now=r.overview(db,spec);
    assert.equal(old.promptVersion,now.promptVersion);
    assert.deepEqual(old.rows.map(x=>x.id),now.rows.map(x=>x.id));
    for(const [i,row] of now.rows.entries()){
     const a=old.rows[i].automatic;
     if(a&&(!a.issue||!row.passages.length))r.save(db,{...spec,pid:row.pid,id:row.id},a);
    }
   }finally{db.close()}
 }
 await run(file,prefix,false,'replication',generate);
 console.log('Requests',attempts);
})().catch(err=>{console.error(err.message);process.exitCode=1});
