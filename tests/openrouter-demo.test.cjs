'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prime,setup}=require('../openrouter.cjs');
const {Store}=require('../backend/store.cjs');
const {api}=require('../serve.cjs');
const {patient,subject,visit}=require('../evaluation/atlas-fixture.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const pid=subject.reference;
test('OpenRouter fixture permits free captures only and keeps unpublished notes readable',()=>{
 const db=new Store(':memory:',{threadatlas:true});
 try{
   assert.equal(prime(db),true);assert.equal(prime(db),false);
   const cache=db.stmt('select * from atlas_cache').all();
   assert.equal(cache.length,10);
   for(const entry of cache){
     assert.equal(entry.scope,pid);
     assert.match(JSON.parse(entry.value).model,/:free$/);
   }
   db.input([patient,...visit(0),...visit(1)]);
   assert.equal(db.published(pid).ready,false);
   const preview=api(db,{},'/api/wiki',{pid});
   assert(preview.ready&&preview.provisional&&preview.sourceOnly);
   assert.equal(preview.rows.length,5);
   assert.equal(preview.graph.records.some(r=>r.id.startsWith('ta:')),false);
   assert.equal(api(db,{},'/api/wiki',{pid:'Patient/someone-else'}).ready,false);
   assert.equal(db.stmt('select count(*) n from wiki').get().n,0);
 }finally{db.close()}
});
test('daily 429 leaves an actionable error and reopening does not repeat provider requests',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-free-')),file=path.join(dir,'demo.sqlite');
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const credentials={saved:()=>true,read:async()=>'dummy-credential-for-openrouter-test'};
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const payload=JSON.parse(opts.body);
   calls.push([url,payload.model]);
   return Response.json({error:{message:'Daily allowance reached'}},{status:429});
 });
 for(let i=0;i<2;i++){
   const status=await setup(file,credentials);
   assert.equal(status.counts.failed,2);
   assert.match(status.items[0].error,/daily free allowance/);
 }
 assert.deepEqual(calls,[['https://openrouter.ai/api/v1/chat/completions','openrouter/free']]);
 const db=new Store(file,{threadatlas:true});
 try{
   const view=api(db,{},'/api/wiki',{pid});
   assert(view.sourceOnly&&view.provisional);
   assert.match(view.extractionNotice,/daily/);
   assert.equal(db.stmt('SELECT count(*) n FROM atlas_package WHERE active=1').get().n,0);
 }finally{db.close()}
});
