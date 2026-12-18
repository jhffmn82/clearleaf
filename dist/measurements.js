// Only compare like-for-like quantitative Observations from a single chart.
// A trend is a navigation aid. No threshold, diagnosis or interpolation is inferred.
(() => {
  'use strict';
  const familiar = new Map([
    ['13457-7','LDL cholesterol'],['18262-6','LDL cholesterol'],['2085-9','HDL cholesterol'],
    ['2093-3','Total cholesterol'],['4548-4','Hemoglobin A1c'],['2571-8','Triglycerides'],
    ['29463-7','Body weight'],['8867-4','Heart rate'],['39156-5','Body mass index']
  ]);
  function approximate(number) {
    const short=Number(number.toPrecision(5));
    return (short===number?'':'≈ ')+short;
  }
  function series(graph) {
    if(!graph.patient)return [];
    const groups=new Map();
    for(const f of graph.buckets.results){
      const n=f.source,r=n.r,q=r.valueQuantity;
      if(f.ai||n.type!=='Observation'||!Number.isFinite(q?.value)||q.comparator||
        !['final','amended','corrected'].includes(r.status)||!r.effectiveDateTime||f.date.length!==10)continue;
      const c=Array.isArray(r.code?.coding)?r.code.coding.find(t=>t?.system==='http://loinc.org'&&t.code):null;
      if(!Number.isFinite(Date.parse(f.date)))continue;
      if(!c||!q.unit||!q.code||q.system!=='http://unitsofmeasure.org')continue;
      const key=JSON.stringify([c.code,q.code,q.unit,r.method||null,r.bodySite||null]);
      if(!groups.has(key))groups.set(key,{key,title:n.title,alias:familiar.get(c.code)||'',unit:q.unit,points:[]});
      groups.get(key).points.push({f,value:q.value});
    }
    return [...groups.values()].filter(t=>new Set(t.points.map(p=>p.f.date)).size>1)
      .sort((a,b)=>b.points[0].f.date.localeCompare(a.points[0].f.date)||b.points.length-a.points.length);
  }
  function match(groups,question){
    const norm=s=>s.toLowerCase().match(/[a-z0-9]+/g)||[];
    const words=norm(question);
    const labels=new Set(groups.flatMap(g=>norm(g.title+' '+g.alias)));
    const targets=[...new Set(words.filter(w=>labels.has(w)&&!['in','and','or','of','with','by','the','from','a','at','to','on','as','for'].includes(w)))];
    if(!targets.length)return null;
    const matches=groups.filter(g=>{
      const keys=norm(g.title+' '+g.alias);
      return targets.every(t=>keys.includes(t));
    });
    return matches.length===1?matches[0]:null;
  }
  globalThis.Measurements={approximate,series,match};
})();
