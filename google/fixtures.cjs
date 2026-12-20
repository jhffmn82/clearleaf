'use strict';
// Generate a single paste-ready Code.gs for Apps Script. Only the authored
// stories and the public prompt are inputs. No database or private config.
const fs=require('node:fs');
const path=require('node:path');
const histories=require('../dist/histories.js');
for(const name of ['wiki-text','ledger','source-body','measurements','graph','answers','patient-scope'])
  require('../dist/'+name+'.js');

function fixtures(){
  const cases={};
  for(const [id,history] of Object.entries({
    atlas:histories.atlas,treatment:histories.patient,infection:histories.infection
  })){
    const records=[history.patient,...history.resources];
    const pid=PatientScope.validate(records);
    const {rows,ignored,rejected}=Ledger.ingest([],records);
    if(ignored||rejected||rows.length!==records.length)throw Error('Invalid fictional chart');
    const chart=ChartGraph.build(rows,pid);
    const sources=cases[id]={};
    for(const n of chart.nodes.values()){
      if(n.owner!==pid||n.type==='Patient'||n.inactive||n.r.status==='cancelled')continue;
      const add=(key,date,text)=>{
        if(!key||!text||Object.hasOwn(sources,key))throw Error('Invalid source '+key);
        sources[key]={date,kind:n.kind,text};
      };
      if(n.type==='Encounter'){
        add(n.key,n.date,[n.title,n.reason,n.who,n.state].filter(Boolean).join(' · '));
      }
      for(const chunk of n.chunks||[])add(chunk.id,n.date,n.body.slice(chunk.start,chunk.end));
      for(const fact of n.facts||[]){
        if(!fact.ai&&fact.start==null)add(fact.id,fact.date,fact.text);
      }
    }
  }
  return cases;
}
function generate(){
  return '// Generated from the public fictional cases by google/fixtures.cjs.\n'+
    'function demoSystem_(){return '+JSON.stringify(WikiAnswers.systemPrompt)+';}\n'+
    'function demoCases_(){return '+JSON.stringify(fixtures(),null,2)+';}\n';
}
function bundle(){
  return fs.readFileSync(path.join(__dirname,'Code.gs'),'utf8').trimEnd()+'\n\n'+generate();
}
module.exports={fixtures,generate,bundle};
if(require.main===module)process.stdout.write(bundle());
