'use strict';
// Structural coverage plus a patient-scoped retrieval smoke test per record
// kind. A query intentionally reuses indexed text. This checks reachability,
// not relevance, paraphrase quality, model accuracy or browser rendering.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const {encode}=require('../backend/embed.cjs');
const {PROMPT}=require('../dist/wiki-vectors.js');
for(const name of ['wiki-text','measurements','graph'])require('../dist/'+name+'.js');
const hash=x=>createHash('sha256').update(x).digest('hex');
const kinds=['fact','chunk','cell','abstract'];
const norm=x=>Math.sqrt(x.reduce((s,n)=>s+n*n,0));
function vector(blob){
  assert.equal(blob?.byteLength,384*4,'Missing or invalid BGE vector');
  const x=new Float32Array(blob.buffer.slice(blob.byteOffset,blob.byteOffset+blob.byteLength));
  assert(x.every(Number.isFinite)&&Math.abs(norm(x)-1)<0.001,'Corrupt or unnormalized embedding');
  return x;
}
function citation(row,item,sources){
  const source=sources.get(item.source);
  assert(source&&source.pid===row.pid&&item.version===source.version,'Missing, stale or foreign source');
  if(item.start!=null||item.end!=null){
    assert(Number.isInteger(item.start)&&Number.isInteger(item.end)&&item.start>=0&&item.end>item.start&&
      item.end<=source.n.body.length,'Invalid source span');
    assert.equal(source.n.body.slice(item.start,item.end),item.text,'Source quote mismatch');
    const fields=source.n.spans.filter(s=>s.start<item.end&&s.end>item.start);
    assert(fields.length&&fields.every(s=>item.paths?.includes(s.path)),'Missing source field for quote');
    if(item.ai)assert(item.focus&&item.text.includes(item.focus)&&item.model,'Unanchored extracted mention');
    return 'quotes';
  }
  const n=source.n;
  const label=[n.title,n.reason,n.who,n.state].filter(Boolean).join(' · ');
  const field=item.text===label&&!item.category?n:n.parts.find(p=>p.text===item.text&&p.category===item.category);
  assert(item.text&&field&&field.date===item.date,'Structured evidence mismatch');
  assert(item.paths?.some(p=>field.paths?.includes(p)&&p.split('.').reduce((value,key)=>value?.[key],source.raw)!=null),
    'No readable source field');
  return 'typedFields';
}
async function probe(file){
  const db=new DatabaseSync(file,{readOnly:true});
  const counts=Object.fromEntries(kinds.map(k=>[k,{records:0,lexical:0,embedded:0,quotes:0,typedFields:0}]));
  try{
    db.exec('PRAGMA query_only=ON; BEGIN');
    assert(!db.prepare('SELECT 1 FROM embedding_queue LIMIT 1').get(),'Finish indexing before this check');
    const sources=new Map();
    for(const {key,pid,snapshot} of db.prepare('SELECT * FROM resource').iterate()){
      const row=JSON.parse(snapshot),raw=row.versions[row.current].raw;
      sources.set(key,{pid,raw,version:row.current,n:ChartGraph.describe(raw)});
    }
    const record=db.prepare('SELECT * FROM record ORDER BY pid,rid');
    const examples=new Map();
    const vec=db.prepare('SELECT vector FROM vec_row WHERE record_id=?');
    const fts=db.prepare('SELECT body,pid FROM search WHERE rowid=?');
    const hasMatch=db.prepare('SELECT 1 AS ok FROM search WHERE search MATCH ? AND rowid=? AND pid=?');
    let vectors=0;
    for(const row of record.iterate()){
      const metrics=counts[row.kind];
      assert(metrics);
      metrics.records++;
      const shadow=fts.get(row.id);
      const words=row.body.match(/[\p{L}\p{N}]+/gu)||[];
      assert(words.length&&shadow?.body===row.body&&shadow.pid===row.pid,'Missing or stale full-text record');
      const query=words.slice(0,10).map(w=>'"'+w+'"').join(' AND ');
      assert(hasMatch.get(query,row.id,row.pid),'Full-text index did not match stored tokens');
      metrics.lexical++;
      if(!examples.has(row.kind))examples.set(row.kind,{...row,query});
      const blobs=vec.all(row.id);
      assert(blobs.length);
      for(const {vector:blob} of blobs)vector(blob);
      metrics.embedded++;
      vectors+=blobs.length;
      const items=JSON.parse(row.evidence);
      assert(items.length,'No source citation');
      for(const item of items)metrics[citation(row,item,sources)]++;
    }
    const total=Object.values(counts).reduce((n,x)=>n+x.records,0);
    assert.equal(db.prepare('SELECT count(*) n FROM search').get().n,total);
    assert.equal(db.prepare('SELECT count(*) n FROM vec_row').get().n,vectors);
    const samples=[...examples.values()];
    const embeddings=await encode(samples.map(r=>PROMPT+r.body.slice(0,320)));
    const matches=db.prepare('SELECT r.rid FROM search JOIN record r ON search.rowid=r.id WHERE search MATCH ? AND r.pid=? ORDER BY bm25(search),r.rid LIMIT 20');
    const chart=db.prepare('SELECT r.rid,v.vector FROM record r JOIN vec_row v ON v.record_id=r.id WHERE r.pid=?');
    const probes=samples.map(({id,pid,rid,kind,query,body},i)=>{
      const q=embeddings[i],scores=new Map();
      const lexicalRank=matches.all(query,pid).findIndex(r=>r.rid===rid)+1;
      for(const r of chart.iterate(pid)){
        const similarity=vector(r.vector).reduce((s,n,j)=>s+n*q[j],0);
        scores.set(r.rid,Math.max(scores.get(r.rid)??-Infinity,similarity));
      }
      const ranked=[...scores].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
      const semanticRank=ranked.findIndex(([r])=>r===rid)+1;
      return {recordId:id,kind,lexicalRank,semanticRank,queryDigest:hash(body.slice(0,320)),
        inBothTop20:lexicalRank>0&&semanticRank>0&&semanticRank<=20};
    });
    return {file:path.basename(file),counts,total,vectors,probes,allKindsInBothTop20:
      probes.length===kinds.length&&probes.every(p=>p.inBothTop20)};
  }finally{db.close()}
}
module.exports={probe,citation,vector};
if(require.main===module)(async()=>{
  const [out,...files]=process.argv.slice(2);
  if(!out?.endsWith('.json')||!files.length||!files.every(f=>f.endsWith('.sqlite')))
    throw Error('Usage: node evaluation/extraction-coverage.cjs output.json clinical.sqlite cohort.sqlite');
  const artifacts=Object.fromEntries(['encoder.onnx','vocab.txt'].map(name=>[name,hash(fs.readFileSync(path.join(__dirname,'../dist/vendor',name)))]));
  const result={model:'Xenova/bge-small-en-v1.5',sha256:artifacts,method:'All rows checked against FTS postings, normalized BGE vectors and versioned source text or structured fields. Per database and kind, one exact lexical query and one BGE query from the same sampled record. Rank is within its patient chart. This is a reachability check only.',databases:[]};
  for(const file of files)result.databases.push(await probe(file));
  fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result.databases.map(({file,total,vectors,allKindsInBothTop20})=>({file,total,vectors,allKindsInBothTop20}))));
})().catch(error=>{console.error(error);process.exitCode=1});

