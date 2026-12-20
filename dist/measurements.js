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
  const scalar=x=>typeof x==='string'||typeof x==='number'?String(x):'';
  const quantity=q=>scalar(q?.value)?[scalar(q.comparator)+q.value,scalar(q.unit)||scalar(q.code)].filter(Boolean).join(' '):'';
  function limits(r){
    const low=quantity(r?.low),high=quantity(r?.high);
    return low&&high?low+' – '+high:low?'Low '+low:high?'High '+high:'';
  }
  function ratio(r){
    const a=quantity(r?.numerator),b=quantity(r?.denominator);
    return a&&b?a+' / '+b:'';
  }
  // Identify what was requested before looking at the available chart. An
  // absent HDL result must not turn an HDL search into a generic lipid search.
  const names=[
    ['LDL cholesterol',/\b(?:ldl(?:[ -]?c)?|low[ -]density lipoprotein|bad cholesterol)\b/],
    ['HDL cholesterol',/\b(?:hdl(?:[ -]?c)?|high[ -]density lipoprotein|good cholesterol)\b/],
    ['Total cholesterol',/\b(?:total (?:blood )?chol(?:esterol)?|cholesterol[ ,]+total)\b/],
    ['Triglycerides',/\btriglycerides?\b/],
    ['Hemoglobin A1c',/\b(?:hb[ -]?)?a1c\b/],
    ['Body weight',/\b(?:body weight|my weight|weigh(?:ed)?)\b/],
    ['Heart rate',/\b(?:heart[ -]?rate|pulse rate)\b/],
    ['Body mass index',/\b(?:bmi|body mass index)\b/]
  ];
  function identities(text){
    const q=String(text??'').toLowerCase().replace(/[‑–—]/g,'-')
      .replace(/\bnon[ -]?hdl\b|\bvery[ -]low[ -]density lipoprotein\b/g,' ');
    return names.filter(([,pattern])=>pattern.test(q)).map(([name])=>name);
  }
  function matchesTest(identity,observation){
    if(!observation||observation.resourceType!=='Observation')return false;
    const code=observation.code;
    const coding=Array.isArray(code?.coding)?code.coding:[];
    const known=new Set(coding.filter(c=>c?.system==='http://loinc.org').map(c=>familiar.get(c.code)).filter(Boolean));
    if(known.size)return known.size===1&&known.has(identity);
    const label=[code?.text,...coding.map(c=>c?.display)].filter(Boolean).join(' ');
    const ids=identities(label);
    return ids.length===1&&ids[0]===identity&&!/\bratio\b/i.test(label);
  }
  const months='january february march april may june july august september october november december'.split(' ');
  const pad=n=>String(n).padStart(2,'0');
  // A single date constrains a point lookup. Comparisons and date ranges must
  // not silently discard one side of a question.
  function period(question){
    const q=String(question).toLowerCase().replace(/[,\.]/g,' ').replace(/\s+/g,' ');
    const years=q.match(/\b(?:19|20)\d{2}\b/g)||[];
    if(years.length!==1||/\b(before|after|since|between|through|until|prior to|earlier than|later than)\b/.test(q))return '';
    const year=years[0];
    const iso=q.match(/\b(?:19|20)\d\d[-/](\d{1,2})(?:[-/](\d{1,2}))?\b/);
    const us=q.match(/\b(\d{1,2})\/(\d{1,2})\/(?:19|20)\d\d\b/);
    let [,month,day]=iso||us||[];
    if(!month){
      const words=q.match(/[a-z]+/g)||[];
      const matches=words.map(w=>months.findIndex(m=>m===w||m.slice(0,3)===w||w==='sept'&&m==='september')).filter(i=>i!==-1);
      if(matches.length>1)return '';
      if(!matches.length)return year;
      month=matches[0]+1;
      const name=months[month-1];
      const token=name==='september'?'sept?(?:ember)?':name+'|'+name.slice(0,3);
      const date=q.match(new RegExp('\\b(?:(\\d{1,2})(?:st|nd|rd|th)? (?:of )?)?(?:'+token+')\\b(?: (\\d{1,2})(?:st|nd|rd|th)?\\b)?'));
      day=date?.[1]||date?.[2];
    }
    return year+'-'+pad(month)+(day?'-'+pad(day):'');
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
    return [...groups.values()].filter(t=>
      new Set(t.points.map(p=>p.f.date)).size>1||
      new Set(t.points.map(p=>ChartGraph.timeOf(p.f)).filter(Boolean).map(s=>Date.parse(s))).size>1)
      .sort((a,b)=>ChartGraph.newest(a.points[0].f,b.points[0].f)||b.points.length-a.points.length);
  }
  function match(groups,question){
    const ids=identities(question);
    if(ids.length>1||/\b(?:non[ -]?hdl|vldl|ratio)\b/i.test(question))return null;
    const norm=s=>' '+(s.toLowerCase().match(/[a-z0-9]+/g)||[]).join(' ')+' ';
    const words=norm(question);
    const matches=groups.filter(g=>ids.length?
      matchesTest(ids[0],g.points[0].f.source.r):norm(g.title).trim().length>1&&words.includes(norm(g.title)));
    if(matches.length!==1)return null;
    const group=matches[0],when=period(question);
    if(!when)return group;
    const points=group.points.filter(p=>p.f.date.startsWith(when));
    return points.length>1?{...group,points}:null;
  }
  globalThis.Measurements={approximate,series,match,quantity,limits,ratio,identities,matchesTest,period};
})();
