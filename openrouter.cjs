'use strict';
// Local, synthetic OpenRouter demonstration. No credentials or databases in dist/ or docs/.
const {Store}=require('./backend/store.cjs');
const {AutoExtract}=require('./backend/autostart.cjs');
const {Credentials}=require('./backend/credentials.cjs');
const {createServer,createPatientServer}=require('./serve.cjs');
const {patient,subject,visit}=require('./evaluation/atlas-fixture.cjs');
const fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'data','openrouter-demo.sqlite');
const liveKeys=new Credentials(path.join(__dirname,'data','openrouter.dpapi'));
function prime(db){
  if(db.stmt("SELECT 1 FROM metadata WHERE key='atlas-demo'").get())return false;
  if(db.stmt('SELECT 1 FROM resource LIMIT 1').get())throw Error('Use a separate empty demonstration database.');
  // Import only real free-provider responses matching the original prompt digest.
  // Never load the two Qwen replies from the historical mixed-model experiment.
  const {steps}=require('./evaluation/atlas-evidence/run.json');
  const replies=require('./evaluation/atlas-evidence/responses.json');
  const allow=new Set(steps.flatMap(s=>s.trace.filter(t=>t.accepted&&t.model.endsWith(':free')).map(t=>t.promptHash)));
  if(allow.size!==10)throw Error('Incomplete synthetic capture');
  db.transaction(()=>{
    for(const hash of allow){
      const {model,text}=replies[hash];
      if(!/^[a-f0-9]{64}$/.test(hash)||!/^nvidia\/[a-zA-Z0-9_.-]+:free$/.test(model)||typeof text!=='string')throw Error('Invalid capture');
      db.stmt('INSERT OR IGNORE INTO atlas_cache VALUES(?,?,?,?)').run(subject.reference,'threadatlas-ingestor 1.14/free',hash,JSON.stringify({model,text}));
    }
    db.stmt("INSERT INTO metadata(key,value) VALUES('atlas-demo','seeded')").run();
  });
  return true;
}
async function setup(filename,credentials){
  const db=new Store(filename,{threadatlas:true});
  try{
    const first=prime(db);
    const status=db.stmt("SELECT value FROM metadata WHERE key='atlas-demo'").get();
    if(first||status.value==='seeded'){
      const loader=new AutoExtract(db,credentials);
      const result=db.input([patient,...visit(0),...visit(1)]);
      db.stmt("UPDATE metadata SET value='imported' WHERE key='atlas-demo'").run();
      await loader.imported(result);
      await db.extraction.done;
    }
    return db.extraction.list();
  }finally{db.close()}
}
async function main(){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  console.log('Clearleaf · synthetic notes only · OpenRouter free route');
  console.log(liveKeys.saved()?'Windows credential available. First launch submits the fictional case for extraction.':
    'No key saved. Open Note processing in the workspace to enable extraction.');
  const jobs=await setup(file,liveKeys);
  console.log('Extraction status',jobs.counts,jobs.items.find(j=>j.error)?.error||'');
  const servers=[];
  const stop=()=>{for(const server of servers){server.close();server.closeAllConnections()}};
  for(const event of ['SIGINT','SIGTERM','disconnect'])process.once(event,stop);
  try{
    for(const [port,label,make] of [[4187,'Synthetic workspace',createServer],[4186,'SMART patient portal',createPatientServer]]){
      const server=make({threadatlas:true,credentials:liveKeys,file});
      servers.push(server);
      await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
      console.log(label+' · http://127.0.0.1:'+port+'/');
    }
  }catch(error){stop();throw error}
}
if(require.main===module)main().catch(error=>{console.error('Could not start the OpenRouter demo.',error.code||'Check setup or database.');process.exitCode=1});
module.exports={prime,setup};

