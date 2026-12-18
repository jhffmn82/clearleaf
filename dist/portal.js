(() => {
  'use strict';
  const staticMode=!!globalThis.StaticPortal;
  const cohort=!staticMode&&typeof location!=='undefined'&&new URLSearchParams(location.search).get('workspace')==='synthea';
  async function api(endpoint,body={}){
    if(staticMode)return StaticPortal.api(endpoint,body);
    const response=await fetch((cohort?'/api/synthea/':'/api/')+endpoint,{method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const value=await response.json();
    if(!response.ok)throw Error(value.error||'request');
    return value;
  }
  // Resolve already indexed edges and record references. No extraction or
  // summarization runs when opening a published SQLite chart.
  function hydrate({graph,rows,localGraph}){
    if(localGraph)return localGraph;
    const {pid,records}=graph;
    const byKey=new Map(rows.map(row=>[row.key,row]));
    const nodes=new Map(graph.nodes.map(n=>{
      const row=byKey.get(n.key);
      return [n.key,{...n,owner:pid,r:Ledger.raw(row),row,facts:[]}];
    }));
    const patient=nodes.get(pid);
    const sources=[...nodes.values()].filter(n=>n!==patient).sort(ChartGraph.newest);
    const people=new Map([[pid,patient.r]]);
    const index=new Map(nodes);
    const facts=[];
    for(const r of records){
      const n=nodes.get(r.bundle);r.source=n;
      if(r.kind==='fact'){
        const f={...r.items[0],record:r,source:n,key:n.key};
        facts.push(f);n.facts.push(f);index.set(r.id,f);
      }
    }
    for(const n of nodes.values()){
      for(const field of ['visits','linked','reports','results','narrative'])n[field]=(n[field]||[]).map(id=>index.get(id)).filter(Boolean);
      n.facts.sort((a,b)=>Number(a.id.split('#')[1])-Number(b.id.split('#')[1]));
    }
    for(const r of records)r.items=r.items.map(i=>index.get(i.id)).filter(Boolean);
    facts.sort(ChartGraph.newest);
    const visits=sources.filter(x=>x.type==='Encounter'&&!x.inactive);
    const docs=sources.filter(x=>x.body||['Note','DiagnosticReport','DocumentReference','ClinicalImpression','Composition'].includes(x.type));
    const buckets=Object.fromEntries(Object.keys(ChartGraph.categories).map(k=>[k,facts.filter(f=>f.category===k)]));
    return {nodes,people,patient,sources,facts,visits,docs,buckets,records,trends:Measurements.series({patient,buckets})};
  }
  globalThis.Portal={api,hydrate,staticMode,cohort};
})();
