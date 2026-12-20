'use strict';
// An isolated, synthetic rehearsal. No application key file or pre-existing patient database is opened.
const path=require('node:path'),fs=require('node:fs');
const {Store}=require('../backend/store.cjs');
const {createPatientServer,createServer}=require('../serve.cjs');
const demo=require('../dist/histories.js');
const folder=path.resolve(__dirname,'../data/case-preview');
fs.mkdirSync(folder,{recursive:true});
const file=path.join(folder,'review.sqlite');
const credentials={saved:()=>false,supported:false,read:async()=>''};
const db=new Store(file);
try{db.ingest(demo.population.flatMap(x=>[x.patient,...x.resources]))}finally{db.close()}
const portal=createPatientServer({credentials}),staff=createServer({credentials,file});
const stop=()=>{for(const s of [portal,staff]){s.close();s.closeAllConnections()}};
for(const sig of ['SIGTERM','SIGINT','disconnect'])process.once(sig,stop);
for(const [s,port,page] of [[portal,4176,'stories.html'],[staff,4177,'review.html']]){
 s.once('error',err=>{console.error('Unable to open loopback port',port,err.code);process.exitCode=1;stop()});
 s.listen(port,'127.0.0.1',()=>console.log('Synthetic preview  http://127.0.0.1:'+port+'/'+page));
}
