'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Store}=require('../backend/store.cjs');
const {createServer}=require('../serve.cjs');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
test('Synthea chart previews are separate from wiki publication and demo patients',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'clearleaf-cohort-'));
  const cohortPath=path.join(folder,'synthea.sqlite');
  const db=new Store(cohortPath);
  db.db.exec("INSERT INTO metadata VALUES('synthea','test')");
  db.compact=true;
  const pid='Patient/extra';
  db.ingest([{resourceType:'Patient',id:'extra',name:[{text:'Fictional Example'}]},
    {resourceType:'ServiceRequest',id:'order',subject:{reference:pid},note:[{text:'Repeat this fictional test.'}]},
    {resourceType:'RiskAssessment',id:'risk',subject:{reference:pid},note:[{text:'A synthetic risk assessment.'}]}]);
  const preview=db.published(pid);
  assert.equal(preview.provisional,true);
  assert.equal(preview.rows.length,3);
  assert.equal(db.stmt('SELECT count(*) AS n FROM wiki').get().n,0);
  assert.equal(db.publish().built,0);
  assert.equal(db.extraction.list(0,'ServiceRequest').items.length,1);
  db.close();
  const server=createServer({file:path.join(folder,'store.sqlite')});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    fs.rmSync(folder,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  });
  const origin='http://127.0.0.1:'+server.address().port;
  async function request(route,body={}){
    const response=await fetch(origin+'/api/'+route,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal(response.status,200);
    return response.json();
  }
  assert.equal((await request('status')).cohortPatients,1);
  assert.equal((await request('synthea/status')).patients,1);
  assert.equal((await request('wiki',{pid})).ready,false);
  assert.equal((await request('synthea/wiki',{pid})).graph.pid,pid);
  assert.equal((await request('synthea/extractions',{kind:'RiskAssessment'})).items[0].key,'RiskAssessment/risk');
  assert.equal((await request('extractions',{kind:'RiskAssessment'})).items.length,0);
});
