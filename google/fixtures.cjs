'use strict';
// Generate a single paste-ready Code.gs for Apps Script. Only the authored
// stories and the public prompt are inputs. No database or private config.
const fs=require('node:fs');
const path=require('node:path');
const histories=require('../dist/histories.js');
for(const name of ['wiki-text','ledger','source-body','measurements','graph','answers','patient-scope','note-graph'])
  require('../dist/'+name+'.js');

function fixtures(){
  const cases={};
  for(const [id,history] of Object.entries({
    atlas:histories.atlas,treatment:histories.patient,infection:histories.infection
  })){
    const records=[history.patient,...history.resources];
    const index=NoteGraph.build(records,{structured:true});
    const sources=cases[id]={};
    for(const {id:key,date,kind,body:text} of index.documents){
      if(!text||Object.hasOwn(sources,key))throw Error('Invalid fictional record');
      sources[key]={date,kind,text};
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
