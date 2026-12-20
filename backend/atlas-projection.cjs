'use strict';
// Project the ingestor's completed JSONL package. A clinical assertion is
// eligible only when its *original* quoted passage is still in this snapshot.
// A generated cell or abstract points at the units it read. Its text never
// substitutes for a quotation and must not be sent to RAG as primary evidence.
const {createHash}=require('node:crypto');
const check=(ok,why)=>{if(!ok)throw Error('Invalid ThreadAtlas '+why)};
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const value=x=>{check(nonempty(x),'text');return x};
const digest=x=>createHash('sha256').update(x,'utf8').digest('hex');
const unique=xs=>[...new Set(xs)];
const key=(nodeId,unitId)=>nodeId+'@'+unitId;
const compatible=new Set(['document','unit','piece','node','alias','edge','cell','abstract','fact',
  'adjudicated_fact','contradiction','attribute','rejection','candidate','ledger','completion']);

// ThreadAtlas addresses Python string code points. Browser highlights use
// UTF-16 offsets into a single note. Preserve line endings and surrogate pairs.
function indexOfPoints(body){
  if(!/[\uD800-\uDFFF]/.test(body))return {length:body.length,offset:n=>n};
  const map=[0];
  for(const c of body)map.push(map.at(-1)+c.length);
  return {length:map.length-1,offset:n=>map[n]};
}
function note(unit,source,at,position,packageId){
  const {body,version}=source;
  check(nonempty(body)&&body.isWellFormed()&&Number.isSafeInteger(version)&&version>=0&&nonempty(source.digest),'source');
  const points=indexOfPoints(body);
  check(unit.unit_id===packageId+':u'+position&&unit.position===position&&
    unit.start===at&&unit.end===at+points.length&&unit.source===source.source&&
    unit.version===version&&unit.digest===source.digest&&(unit.occurred_at||'')===(source.date||''),'unit identity or bounds');
  const ranges=source.ranges??[{start:0,end:body.length}];
  let last=0;
  for(const {start,end} of ranges){
    check(Number.isInteger(start)&&Number.isInteger(end)&&start>=last&&start<end&&end<=body.length&&
      !body.slice(last,start).trim()&&body.slice(start,end).trim(),'content range');
    last=end;
  }
  check(!body.slice(last).trim()&&ranges.length,'unmasked header');
  const evidence=(start,end)=>({source:source.source,version,start,end,text:body.slice(start,end),
    date:source.date||'',kind:source.kind||'Document'});
  const context=[];
  for(const {start,end} of ranges){
    let cursor=start;
    while(cursor<end){
      let stop=Math.min(end,cursor+4000);
      if(stop<end&&/[\uD800-\uDBFF]/.test(body[stop-1]))stop--;
      if(body.slice(cursor,stop).trim())context.push(evidence(cursor,stop));
      cursor=stop;
    }
  }
  function quote(f){
    const {quote_start:a,quote_end:b}=f;
    check(Number.isInteger(a)&&Number.isInteger(b)&&a>=at&&b<=unit.end&&a<b,'quote bounds');
    const start=points.offset(a-at),end=points.offset(b-at);
    check(ranges.some(r=>r.start<=start&&end<=r.end),'quote across excluded text');
    const item=evidence(start,end);
    check(nonempty(item.text)&&item.text===f.quote,'quote text');
    return item;
  }
  return {position,quote,context,start:unit.start,end:unit.end};
}
function layout(sources,rows,packageId){
  check(Array.isArray(sources)&&sources.length&&Array.isArray(rows)&&rows.length,'input');
  const owner=sources[0].pid;
  check(typeof owner==='string'&&(owner||sources.length===1)&&
    sources.every(s=>s.pid===owner&&nonempty(s.source))&&unique(sources.map(s=>s.source)).length===sources.length,
    'patient scope');
  check(typeof packageId==='string'&&/^[0-9a-f]{64}$/.test(packageId),'package ID');
  const groups=new Map([...compatible].map(type=>[type,[]]));
  for(const row of rows){
    check(compatible.has(row.record)&&(!Object.hasOwn(row,'doc_id')||row.doc_id===packageId),'package row');
    groups.get(row.record).push(row);
  }
  const get=type=>groups.get(type),doc=rows[0],done=rows.at(-1);
  check(get('document').length===1&&get('completion').length===1&&doc.record==='document'&&
    done.record==='completion'&&doc.doc_id===packageId&&done.doc_id===packageId,'package envelope');
  check(doc.sha256===digest(sources.map(s=>s.body).join('\n\n'))&&get('unit').length===sources.length,'source digest');
  const units=new Map();
  let offset=0;
  get('unit').forEach((u,i)=>{
    units.set(u.unit_id,note(u,sources[i],offset,i+1,packageId));
    offset=u.end+2;
  });
  check(doc.text_length===offset-2,'document length');
  for(const p of get('piece')){
    const u=units.get(p.unit_id);
    check(u&&Number.isInteger(p.start)&&Number.isInteger(p.end)&&u.start<=p.start&&p.start<p.end&&p.end<=u.end,'piece');
  }
  const counts=done.counts;
  check(counts&&counts.facts_stored===get('fact').filter(r=>r.unit_id!==null).length&&
    counts.cells===get('cell').length,'completion counts');
  check(!counts.adjudications_rejected&&!done.stats?.correction_notes?.['call refused'],'incomplete support check');
  for(const t of ['attribute','contradiction','adjudicated_fact']){
    if(counts[t+'s']!==undefined)check(counts[t+'s']===get(t).length,'derived counts');
  }
  return {get,units};
}

function topology(get,units,tag){
  const documentId=tag+':doc',nodes=new Map(),membership=new Map(),aliases=new Map();
  for(const n of get('node')){
    const id=n.node_id;
    check(typeof id==='string'&&(id===documentId||id.startsWith(tag+':')&&/^n\d+$/.test(id.slice(tag.length+1)))&&
      !nodes.has(id)&&units.has(n.created_from_unit)&&nonempty(n.name),'entity');
    nodes.set(id,n);aliases.set(id,new Set());
  }
  check(nodes.get(documentId)?.kind==='document','document node');
  const covered=new Set();
  for(const edge of get('edge')){
    if(edge.predicate==='has_unit'){
      const unit=units.get(edge.object);
      check(edge.subject===documentId&&unit&&edge.position===unit.position&&!covered.has(edge.object),'unit edge');
      covered.add(edge.object);
    }else{
      check(edge.predicate==='appears_in'&&edge.object===documentId&&edge.subject!==documentId&&
        nodes.has(edge.subject)&&!membership.has(edge.subject)&&Array.isArray(edge.units)&&edge.units.length&&
        edge.units.every(id=>units.has(id))&&edge.units.includes(nodes.get(edge.subject).created_from_unit),'entity edge');
      membership.set(edge.subject,new Set(edge.units));
    }
  }
  check(covered.size===units.size&&membership.size===nodes.size-1,'missing edges');
  membership.set(documentId,covered);
  for(const a of get('alias')){
    check(a.node_id!==documentId&&membership.get(a.node_id)?.has(a.first_seen_unit),'alias');
    aliases.get(a.node_id).add(value(a.alias));
  }
  return {documentId,nodes,membership,aliases};
}
function relation(subject,predicate,object,qualifiers){
  return [value(subject),value(predicate).replaceAll('_',' '),value(object),
    qualifiers?'['+value(qualifiers)+']':''].filter(Boolean).join(' ');
}

// An exact span proves that the words exist, not that they name the
// relationship's target. Match whole Unicode tokens in that span only.
// Normalize typographic variants and wrapped words without moving offsets.
function surface(text){
  return (text.normalize('NFKC').toLowerCase().replace(/[‘’]/gu,"'").replace(/[“”]/gu,'"')
    .replace(/(\p{L})-\r?\n(?=\p{L})/gu,'$1').replace(/[\u00ad\u200b]/gu,'')
    .replace(/[\u2010-\u2015]/gu,'-').match(/[\p{L}\p{M}\p{N}_]+|\S/gu)||[]).join(' ');
}
function namedObjects({nodes,aliases,documentId}){
  const forms=new Map(),owner=new Map();
  for(const [id,node] of nodes){
    if(id===documentId)continue;
    const names=new Set([node.name,...aliases.get(id)].map(surface).filter(Boolean));
    forms.set(id,names);
    for(const name of names)owner.set(name,owner.has(name)?null:id);
  }
  return (object,id,evidence)=>{
    const name=surface(value(object));
    const target=id??owner.get(name);
    // A literal such as a category or paraphrase has no known entity to
    // anchor. Its support still comes from the ingestor's verification.
    if(target===undefined)return true;
    const choices=target===null?[name]:forms.get(target);
    check(choices,'named object');
    return evidence.some(span=>{
      const text=' '+surface(span.text)+' ';
      for(const form of choices){
        if(owner.get(form)===target&&text.includes(' '+form+' '))return true;
      }
      return false;
    });
  };
}

function project(sources,rows,packageId){
  const {get,units}=layout(sources,rows,packageId);
  const tag=packageId.slice(0,8),prefix='ta:'+packageId+':';
  const {documentId,nodes,membership,aliases}=topology(get,units,tag);
  const namesObject=namedObjects({nodes,aliases,documentId}),withheld=new Map();
  const records=[],all=new Map(),raw=new Map(),cells=new Map(),abstracts=new Map();
  const unsafeAbstracts=new Set(),factIds=new Set();
  const index=(kind,type,id,nodeId,text,evidence,provenance,extra={})=>{
    const node=nodes.get(nodeId);
    check(node&&evidence.length&&!all.has(prefix+id),'record reference');
    const dates=unique(evidence.map(x=>x.date));
    const rec={id:prefix+id,kind,type,entity:node.name,nodeId,entityKind:node.kind,aliases:[...aliases.get(nodeId)],
      text:value(text),date:dates.length===1?dates[0]:'',evidence,provenance,links:[],...extra};
    records.push(rec);all.set(rec.id,rec);
    return rec;
  };
  const link=(from,to)=>{if(from&&to&&from!==to)from.links.push(to.id)};
  const belongs=(n,u)=>membership.get(n)?.has(u);
  const activeUnits=new Set();
  for(const f of get('fact')){
    const unit=units.get(f.unit_id),nodeId=f.subject;
    if(f.unit_id===null){
      check(nodeId===documentId&&f.provenance?.from==='document record'&&f.quote===null,'metadata');
      continue; // Titles and other document metadata have no quoted clinical source.
    }
    const factPrefix=tag+':u'+unit?.position+':f';
    check(unit&&belongs(nodeId,f.unit_id)&&f.rank==='active'&&!factIds.has(f.fact_id)&&
      typeof f.fact_id==='string'&&f.fact_id.startsWith(factPrefix)&&
      /^[1-9]\d*$/.test(f.fact_id.slice(factPrefix.length)),'fact ID');
    factIds.add(f.fact_id);
    check(f.direction==='forward'||f.direction==='inverse','fact direction');
    const inverse=f.direction==='inverse';
    check(typeof f.object_is_node==='boolean'&&(!f.object_is_node||!inverse&&belongs(f.object,f.unit_id)),'object node');
    const person=nodes.get(nodeId).name;
    const subject=inverse?f.object:person;
    const object=inverse?person:f.object_is_node?nodes.get(f.object).name:f.object;
    const quote=unit.quote(f);
    const corrected=!!f.provenance?.corrected_from;
    // In an inverse landing, ingestor 1.14 serializes the lesser subject
    // as the value and retains the original target node. The corrected
    // target is unavailable, so reconstructing the claim would be unsafe.
    if(corrected&&inverse)continue;
    if(corrected)unsafeAbstracts.add(nodeId);
    const text=relation(subject,f.predicate,object,f.qualifiers);
    // A model can return no unsupported IDs even when a quote never names
    // its target. Preserve that package for audit, but quarantine the fact
    // and any pre-verification fold that consumed it.
    if(!namesObject(object,inverse?nodeId:f.object_is_node?f.object:null,[quote])){
      withheld.set(f.fact_id,nodeId);
      if(!inverse)unsafeAbstracts.add(nodeId);
      continue;
    }
    const record=index('fact','fact',f.fact_id,nodeId,text,
      [quote],'exact_quote',{factId:f.fact_id,unitId:f.unit_id,subject,predicate:f.predicate,object,
        qualifiers:f.qualifiers||'',direction:f.direction,validFrom:f.valid_from||'',corrected,
        objectNode:f.object_is_node?f.object:null});
    raw.set(f.fact_id,record);
  }

  // Fold precedes adjudicate in ingestor 1.14. Do not resurrect a rejected
  // relation through a pre-check entity abstract. Retain the original package
  // in SQLite for audit. Rejections do not themselves become index records.
  for(const r of get('rejection')){
    check(units.has(r.unit_id),'rejection unit');
    if(r.stage!=='verify')continue;
    for(const [id,node] of nodes){
      if(belongs(id,r.unit_id)&&(node.name===r.subject||node.provenance?.names?.includes(r.subject)||
          aliases.get(id).has(r.subject)))unsafeAbstracts.add(id);
    }
  }

  for(const c of get('cell')){
    const k=key(c.node_id,c.unit_id),unit=units.get(c.unit_id);
    check(unit&&belongs(c.node_id,c.unit_id)&&!cells.has(k),'cell');
    const summary=c.node_id===documentId;
    const cell=index('cell',summary?'unit_summary':'cell','cell:'+c.node_id+':'+unit.position,
      c.node_id,c.text,unit.context,'source_units',{unitId:c.unit_id});
    cells.set(k,cell);
    if(summary)activeUnits.add(c.unit_id);
  }
  const children=new Map();
  for(const c of cells.values()){
    if(!children.has(c.nodeId))children.set(c.nodeId,new Set());
    children.get(c.nodeId).add(c.unitId);
    link(c,cells.get(key(documentId,c.unitId)));
  }
  for(const f of raw.values()){
    if(f.direction==='inverse')continue;
    if(!children.has(f.nodeId))children.set(f.nodeId,new Set());
    children.get(f.nodeId).add(f.unitId);
  }
  for(const a of get('abstract')){
    const id=a.node_id,isDoc=id===documentId;
    check(nodes.has(id)&&!abstracts.has(id),'abstract node');
    // In one_reading the entity's own cells, when present, supply all
    // abstract text. There is no pre-verification raw fact input in this case.
    const onlyCell=units.size===1&&cells.get(key(id,units.keys().next().value));
    if(unsafeAbstracts.has(id)&&(!onlyCell||onlyCell.text!==a.text))continue;
    const members=isDoc?activeUnits:children.get(id);
    check(members?.size,'abstract inputs');
    const context=[...members].sort((a,b)=>units.get(a).position-units.get(b).position)
      .flatMap(uid=>units.get(uid).context);
    const abstract=index('abstract',isDoc?'document_abstract':'entity_abstract','abstract:'+id,
      id,a.text,context,'source_units');
    abstracts.set(id,abstract);
    for(const uid of members)link(abstract,cells.get(key(id,uid)));
  }
  for(const a of abstracts.values())link(a,abstracts.get(documentId));
  for(const f of raw.values()){
    link(f,cells.get(key(f.nodeId,f.unitId))||cells.get(key(documentId,f.unitId)));
    link(abstracts.get(f.nodeId),f);
    if(f.objectNode)link(f,cells.get(key(f.objectNode,f.unitId))||abstracts.get(f.objectNode));
  }

  let ordinal=0;
  for(const type of ['adjudicated_fact','attribute','contradiction']){
    for(const row of get(type)){
      const node=nodes.get(row.node_id),ids=row.from_facts;
      check(node&&Array.isArray(ids)&&ids.length&&unique(ids).length===ids.length&&
        ids.every(k=>(raw.get(k)?.nodeId??withheld.get(k))===row.node_id),'adjudication references');
      if(type==='contradiction')check(ids.length>=2&&(!row.holds||ids.includes(row.holds)),'contradiction');
      check(ids.every(k=>!raw.get(k)?.corrected),'pre-correction adjudication');
      // A merged assertion cannot be salvaged by silently shortening its
      // source list. Other, independent assertions can still be indexed.
      if(ids.some(k=>withheld.has(k)))continue;
      const inputs=ids.map(k=>raw.get(k));
      const bySpan=new Map();
      for(const input of inputs){
        const span=input.evidence[0];
        bySpan.set(JSON.stringify([span.source,span.start,span.end]),span);
      }
      const evidence=[...bySpan.values()];
      let text;
      if(type==='contradiction'){
        text=node.name+' · Conflicting accounts · '+value(row.note);
        if(row.holds)text+=' · Document favors '+raw.get(row.holds).text+(row.because?' ('+value(row.because)+')':'');
      }else if(type==='attribute'){
        if(row.value!==null&&!namesObject(row.value,null,evidence))continue;
        text=row.value===null?node.name+' · '+value(row.attribute).replaceAll('_',' '):
          relation(node.name,row.attribute,row.value);
      }else{
        if(!namesObject(row.object,null,evidence))continue;
        text=relation(node.name,row.predicate,row.object,row.qualifiers);
      }
      const rec=index('fact',type,type+':'+(++ordinal),row.node_id,text,evidence,'from_facts',
        {fromFacts:ids.slice(),holds:row.holds||null});
      for(const source of inputs)link(rec,source);
      link(abstracts.get(row.node_id),rec);
    }
  }
  return records;
}
module.exports={project};
