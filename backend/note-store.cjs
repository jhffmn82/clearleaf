'use strict';
// The optional provider uses a read-only local source. SQLite contains the
// original synthetic FHIR records. All sentence vectors belong to this process.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {encode,encodeSentences}=require('./embed.cjs');
const {PROMPT}=require('../dist/wiki-vectors.js');
const reranker=require('../dist/reranker.js');
for(const part of ['extra-fhir','patient-scope','source-body','wiki-text','wiki-search','measurements','note-graph','note-rag'])require('../dist/'+part+'.js');
const defaultPath=path.join(__dirname,'../data/prepared.sqlite');
function sources(filename){
  if(!fs.existsSync(filename)){
    if(filename!==defaultPath)throw Error('Source not found');
    const examples=require('../dist/histories.js');
    return [examples.patient,examples.atlas,examples.infection,...examples.population]
      .map(({patient,resources})=>({...NoteGraph.build([patient,...resources],{structured:true}),name:patient.name[0].text}));
  }
  const db=new DatabaseSync(filename,{readOnly:true});
  try{
    db.exec('PRAGMA query_only=ON; BEGIN');
    const query=db.prepare('SELECT snapshot FROM resource WHERE pid=? ORDER BY key=pid DESC, key');
    const charts=[];
    for(const {pid,name} of db.prepare('SELECT pid,name FROM patient ORDER BY name,pid').all()){
      const list=query.all(pid).map(row=>{
        const value=JSON.parse(row.snapshot);
        return value.versions[value.current].raw;
      });
      if(PatientScope.validate(list)!==pid)throw Error('Invalid source ownership');
      const graph=NoteGraph.build(list,{structured:true});
      charts.push({...graph,name});
    }
    return charts;
  }finally{db.close();}
}
function openReadOnly(filename=process.env.CLEARLEAF_NOTE_SOURCE||defaultPath){
  const charts=sources(filename);
  const byPatient=new Map(charts.map(g=>[g.pid,g]));
  const vectors=new Map();
  let done=false,pending=Promise.resolve();
  function graph(pid){
    if(done||!byPatient.has(pid))throw Error('context');
    return byPatient.get(pid);
  }
  function directory(q='',offset=0){
    if(done||typeof q!=='string'||!Number.isSafeInteger(offset)||offset<0)throw Error('context');
    const parts=q.toLowerCase().trim().split(/\s+/);
    const filtered=charts.filter(g=>parts.every(part=>(g.name+' '+g.pid).toLowerCase().includes(part)));
    return {total:filtered.length,items:filtered.slice(offset,offset+30).map(g=>({pid:g.pid,name:g.name,documents:g.documents.length}))};
  }
  async function rank(question,pid){
    if(done||!question?.trim())throw Error('context');
    const graphs=pid?[graph(pid)]:charts.filter(g=>g.documents.length);
    const texts=graphs.flatMap(g=>NoteGraph.embeddingRows(g,NoteRAG.rows(g))).map(r=>r.text.trim().replace(/\s+/g,' '));
    if(!texts.length)return {evidence:[],reranked:false,omitted:0};
    const missing=[...new Set(texts.filter(t=>!vectors.has(t)))];
    for(let i=0;i<missing.length;i+=48){
      const group=missing.slice(i,i+48),prepared=await encodeSentences(group);
      if(done)throw Error('closed');
      group.forEach((text,j)=>vectors.set(text,prepared[j]));
    }
    const [query]=await encode([PROMPT+question.trim()]);
    if(done)throw Error('closed');
    const scores=texts.map(text=>Math.max(...vectors.get(text).map(window=>{
      let sum=0;
      for(let i=0;i<query.length;i++)sum+=query[i]*window[i];
      return Math.min(1,sum);
    })));
    const results=await NoteRAG.retrieve({question,graphs,scores,rerank:reranker.score});
    if(done)throw Error('closed');
    return results;
  }
  function search(question,pid=''){
    const task=pending.then(()=>rank(question,pid));
    pending=task.catch(()=>{});
    return task;
  }
  return {directory,graph,search,close(){done=true;vectors.clear();byPatient.clear();charts.length=0;}};
}
module.exports={openReadOnly};
