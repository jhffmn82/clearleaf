(() => {
'use strict';
const {categories, name, portalName, describe}=ChartGraph;
const e = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const format = (d,short=false) => {
  if(!d)return 'Date unavailable';
  if(d.length<10 || isNaN(Date.parse(d)))return d;
  return new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{month:short?'short':'long',day:'numeric',year:'numeric',timeZone:'UTC'});
};
const dt=d=>e(format(d,true));
function recordedAt(item){
  const date=format(item.date,true);
  const time=ChartGraph.timeOf(item).split('T')[1];
  if(!time)return date;
  const clock=time.replace(/(Z|[+-]\d\d:\d\d)$/,(_,zone)=>' UTC'+(zone==='Z'?'':zone))
    .replace(/^(\d\d:\d\d):00(?:\.0+)? UTC/,'$1 UTC');
  return date+' · '+clock;
}
const stamp=item=>e(recordedAt(item));
const initial=(p,smart=false)=>(smart?portalName(p):name(p)).split(' ').map(w=>w[0]).filter(Boolean).slice(0,2).join('').toUpperCase();
const button=(action,label,cl='',id='',at='')=>`<button type="button" class="${cl}" data-a="${action}" data-id="${e(id)}" ${at}>${label}</button>`;
const actionLink=(id,text)=>button('go',text+' '+icon('arrow',15),'inline',id);
const tag=(s,cl='')=>`<span class="tag ${cl}">${s}</span>`;
const titles={overview:'Overview',encounters:'Encounters',documents:'Documents',sources:'All sources',library:'Library',...categories};
const icons={overview:'grid',encounters:'history',documents:'file',sources:'source',conditions:'pulse',medications:'pill',results:'flask',procedures:'care',allergies:'alert',immunizations:'shield',care:'prep',notes:'book',library:'folder'};
const src=(x,label='',cl='inline')=>button('source',label||e(x.text||x.title),cl,x.id||x.key,`title="View highlighted source"`);
const empty=(text)=>`<div class="empty">${icon('folder',26)}<span>${text}</span></div>`;
const status=n=>n.inactive?'Excluded from facts':n.pending?'Awaiting patient':n.visits.length?n.visits.map(x=>x.title).join(' / '):n.requested.length?'Encounter unresolved':n.owner?'Patient only':'Unassigned';
const line=(...parts)=>parts.filter(Boolean).join(' <span class="sep">·</span> ');
const documentNode=n=>n.runtime?n.documentKind:n.body||['Note','DocumentReference','DiagnosticReport','ClinicalImpression','Composition'].includes(n.type);
const fileIcon=n=> n.type==='DiagnosticReport'?'<i class="square blue">'+icon('flask')+'</i>':
  n.type==='Encounter'?'<i class="square">'+icon('calendar')+'</i>':'<i class="square violet">'+icon('file')+'</i>';
function doc(n,compact=false) {
  return button('source',`${fileIcon(n)}<span class="stretch"><strong>${e(n.title)}</strong><small>${line(stamp(n),compact?'':e(status(n)),n.row.versions.length>1?'v'+(n.row.current+1):'')}</small>${extraction(n,true)}</span>${icon('next',15)}`,'entry',n.key);
}
function extraction(n,compact=false){
  const info=n.extraction;
  if(!info||n.inactive)return '';
  const count=Number.isInteger(info.count)?info.count:0;
  const message=n.atlas?'ThreadAtlas extraction complete':
    info.state==='complete'?`Extraction complete · ${count} AI mention${count===1?'':'s'}`:
    info.state==='failed'?'Extraction failed':info.state==='pending'?'Extraction pending':'';
  if(!message)return '';
  if(compact)return `<small>${e(message)}</small>`;
  const detail=n.atlas?'Check generated claims against the original passages.':
    info.state==='complete'?'Check AI labels against the source.':
    'Read the original text. Missing labels cannot establish that something was absent.';
  const models=Array.isArray(info.models)?info.models.filter(Boolean).map(e).join(', '):'';
  return `<div class="${info.state==='failed'?'warning':'relation'}"><span><b>${e(message)}</b><small>${detail}${models?' · '+models:''}</small></span></div>`;
}
function atlasLabel(record){
  const labels={fact:'Extracted fact',adjudicated_fact:'Adjudicated fact',attribute:'Attribute',
    contradiction:'Conflicting accounts',unit_summary:'Note summary',cell:'Narrative',
    document_abstract:'Document abstract',entity_abstract:'Topic abstract',abstract:'Abstract'};
  const type=record.atlas?.type;
  return 'ThreadAtlas · '+(Object.hasOwn(labels,type)?labels[type]:labels[record.kind]);
}
function atlasRows(records,preview=false){
  if(!records.length)return '';
  const render=r=>{
    const {entity,text,date,provenance}=r.atlas;
    const label=provenance==='source_units'?'Input passages':provenance==='from_facts'?'Linked quotations':'Source text';
    const citations=r.items.map((x,i)=>src(x,`[${i+1}] ${e(x.source.title)} · ${dt(x.date)}`)).join(' ');
    const sources=r.items.length>3?`<details><summary>${label} (${r.items.length})</summary>${citations}</details>`:`<small>${label} · ${citations}</small>`;
    return `<article class="atlas-record"><small>${line(e(atlasLabel(r)),e(entity),date&&dt(date))}</small>
      <p>${e(text)}</p>${sources}</article>`;
  };
  const groups=[['abstract','Abstracts'],['cell','Narratives and note summaries'],['fact','Extracted facts']];
  const lead=preview&&(records.find(r=>r.atlas.type==='document_abstract')||records.find(r=>r.kind==='abstract'));
  return `<section class="card atlas-records"><div class="heading"><h2>From the notes</h2>${tag('ThreadAtlas')}</div>
    <p>AI-generated. Open a dated link to check the original wording. A source passage may support only part of a summary.</p>
    ${lead?render(lead):''}
    ${groups.map(([kind,title])=>{
      const rows=records.filter(r=>r.kind===kind&&r!==lead);
      if(!rows.length)return '';
      return `<details ${!lead&&kind==='abstract'&&rows.length<=2?'open':''}><summary>${title} · ${rows.length}</summary>${rows.map(render).join('')}</details>`;
    }).join('')}</section>`;
}
const mention=x=>!!x?.ai&&typeof x.focus==='string'&&!!x.focus;
const topic=x=>Object.hasOwn(categories,x.category)?categories[x.category]:'';
const qualifier=x=>line('Subject '+e(x.subject||'unclear'),'Assertion '+e(x.assertion||'unclear'));
// The offsets identify the entire quote. Emphasize the focus only when its
// position within that quote is unambiguous.
function focused(text,focus){
  if(!focus)return e(text);
  const at=text.indexOf(focus);
  if(at<0||text.lastIndexOf(focus)!==at)return e(text);
  return e(text.slice(0,at))+'<b><u>'+e(focus)+'</u></b>'+e(text.slice(at+focus.length));
}
// Shared by chart rows, source panels, retrieved records and AI previews.
function entryContent(x,kind='',prefix=''){
  const ai=mention(x);
  const metadata=line(stamp(x),e(kind),e(topic(x)),ai?'AI · '+e(x.model||'model unavailable'):x.start!=null?'Source excerpt':'');
  const content=ai?`<strong>${prefix}${e(x.focus)}</strong><small>${qualifier(x)}</small>
      <span>“${focused(x.text,x.focus)}”</span>`:`<strong>${prefix}${e(x.text)}</strong>`;
  return `<span class="stretch">${content}<small>${metadata}</small></span>${icon('link',16)}`;
}
function fact(f,sub=true) {
  return src(f,entryContent(f,sub?f.source.kind:''),'entry fact');
}
function side(s,g) {
  const p=s.patient;
  function nav(id,count) {
    return button('go',icon(icons[id],18)+titles[id]+(count!=null?`<span>${count}</span>`:''),'nav '+(s.page===id?'chosen':''),id,s.page===id?'aria-current="page"':'');
  }
  const inside=!['patients','about','library'].includes(s.page)&&!!p;
  const whole=(id,symbol,label,count='')=>button('go',icon(symbol,18)+label+(count!==''?`<span>${count}</span>`:''),'nav '+(s.page===id?'chosen':''),id);
  if(s.smart)return `<aside class="patient-side" aria-label="My chart navigation">
    <div class="brand"><i class="leaf"></i>Clearleaf</div>
    <nav class="sidescroll" aria-label="My chart">
      <div class="patient-person"><span class="avatar" aria-hidden="true">${e(initial(p,true))}</span>
        <span class="stretch"><small>My chart</small><strong>${e(portalName(p))}</strong></span>
      </div>
      ${nav('overview')}${nav('encounters',g.visits.length)}${nav('documents',g.docs.length)}${nav('sources',g.sources.length)}
      ${g.runtime?'':whole('table','grid','Evidence table')}
      <h4>${g.atlas?.size?'Chart entries':'Categories'}</h4>${Object.keys(categories).map(k=>nav(k,g.buckets[k].length)).join('')}
    </nav>
    <div class="sidefoot">${whole('about','info','About')}
      ${button('sync',icon('history')+(s.syncing?'Checking…':'Refresh records'),'nav','',s.syncing?'disabled':'')}
      ${button('settings',icon('settings')+'Data & settings','nav')}
    </div></aside>`;
  return `<aside><div class="brand"><i class="leaf"></i>Clearleaf</div>
  <div class="sidescroll">
    <h4>Local research</h4>${whole('patients','user','Patients',s.stats?.patients??'')}
    ${whole('library','folder','Library',s.stats?.library??'')}
    ${whole('about','info','Workspace status')}
    ${inside?`<h4>Selected chart</h4>${button('go',`<span class="avatar">${e(initial(p))}</span><span class="stretch"><strong>${e(name(p))}</strong><small>All patients</small></span>${icon('down',16)}`,'picker','patients')}
      ${nav('overview')}${nav('encounters',s.chart.visits.length)}${nav('documents',s.chart.docs.length)}${nav('sources',g.sources.length)}
      <h4>${s.chart.atlas?.size?'Chart entries':'Categories'}</h4>${Object.keys(categories).map(k=>nav(k,s.chart.buckets[k].length)).join('')}`:''}
  </div>
  <div class="sidefoot"><a href="./research.html" class="nav" target="_blank" rel="noopener noreferrer">${icon('grid',18)}Cohort explorer</a>
  ${button('settings',icon('settings')+'Data & settings','nav')}</div></aside>`;
}
function searchTools(s,lib=false,overview=false){
  const prompt=lib?'Search the unassigned library':s.smart?'Ask about my chart':'Ask about this patient';
  const notice=s.smart&&s.shared?'<small id="agent-notice">Use fictional details only. Asking shares the question and selected records with the AI service.</small>':'';
  return `<form id="search" class="${lib?'library-search':'agent-question'}" aria-label="${prompt}"${notice?' aria-describedby="agent-notice"':''}>
    <label>${lib?icon('search',18):''}${s.smart&&overview?`<textarea name="query" rows="1" maxlength="${s.shared?480:1200}" required autocomplete="off" aria-label="${prompt}" placeholder="${prompt}…">${e(s.query)}</textarea>`:`<input name="query" maxlength="${s.shared?480:1200}" required autocomplete="off" aria-label="${prompt}" placeholder="${prompt}…" value="${e(s.query)}">`}</label>
    ${s.query?button('clear',icon('close',17),'mini','','aria-label="Clear '+(lib?'search':'question')+'"'):''}
    ${lib?'<button type="submit" class="inline">Search</button>':'<button type="submit" class="primary" data-a="ask">'+icon('sparkle',16)+'Ask an AI Agent</button>'}</form>${notice}`;
}
function header(s){
  const lib=s.page==='library',root=['patients','about'].includes(s.page);
  const overview=s.page==='overview'&&(s.smart||!s.query);
  if(s.smart){
    const search=!overview&&(s.page!=='about'||s.query);
    const page=s.query&&!overview?'AI Agent':s.page==='about'?'About':s.page==='table'?'Evidence table':titles[s.page]||'Facts and mentions';
    return `<header class="patient-header${search?' with-search':''}">
      ${button('menu',icon('menu'),'mini menu','','aria-label="Open navigation"')}
      <div class="crumb">${button('go','My chart','inline','overview')}<span>${icon('next',14)}${e(page)}</span></div>
      ${search?`<div class="patient-tools">${searchTools(s)}</div>`:''}
      ${button('settings','<i class="dot"></i>SMART sandbox','live')}
      ${button('leave',icon('exit',16)+'Sign out','outline sign-out')}
    </header>`;
  }
  return `<header>${button('menu',icon('menu'),'mini menu','','aria-label="Open navigation"')}
    ${root||overview?`<div class="crumb">${button('go','Patients','inline','patients')} ${icon('next',14)} ${overview?'Overview':s.page==='about'?'Workspace status':s.query?'Search results':'Directory'}</div>`:`
    ${button('go',icon('back',15)+'Patients','inline allpatients','patients')}
    ${searchTools(s,lib)}`}
    <div class="stretch"></div>
    ${button('settings','<i class="dot"></i>Synthetic data','live')}</header>`;
}
function hero(g,s={}){
  const n=g.patient,p=n.r;
  const label=e(s.smart?portalName(p):n.title);
  const gender=typeof p.gender==='string'&&p.gender?p.gender[0].toUpperCase()+p.gender.slice(1):'Gender unavailable';
  const born=p.birthDate?'Born '+dt(p.birthDate):'Birth date unavailable';
  if(s.smart)return `<section class="chart-identity"><h1>${label}</h1>
    ${button('source',line(born,e(gender))+icon('next',15),'bio',n.key,'title="View personal details"')}</section>`;
  return `<section class="hero">${src(n,`<span class="eyebrow">Patient overview</span><h1>${label}</h1><span class="bio">${line(born,e(gender),'ID '+e(p.id))}</span>`,'identity')}</section>`;
}
function abstract(g){
  const summary=g.summary;
  if(!summary?.claims?.length)return '';
  const refs=new Map();
  const citation=i=>{
    if(!refs.has(i))refs.set(i,refs.size+1);
    const number=refs.get(i);
    return button('summary-source','<sup>'+number+'</sup>','cite',String(i-1),'aria-label="Read source '+number+'"');
  };
  const prose=summary.claims.map(c=>e(c.text)+c.sources.map(citation).join('')).join(' ');
  return `<section class="card abstract"><div class="heading"><h2>${icon('sparkle',21)}Your health summary</h2>${button('about',icon('info',17),'mini','','aria-label="How your summary was prepared"')}</div>
    <p>${prose}</p><div class="hint">${icon('link',15)} Select a number to read the original entry.</div></section>`;
}
function encounter(v,brief=false){
  const docs=v.linked.filter(documentNode);
  if(v.runtime)docs.sort((a,b)=>Number(b.documentKind==='Clinical notes')-Number(a.documentKind==='Clinical notes'));
  const quotes=(v.narrative||[]).slice(0,brief?1:4);
  const date=dt(v.date).split(', ');
  return `<article class="visit"><div class="datecol">${date[0]}<small>${date[1]||''}</small></div><div class="rail"></div><div class="stretch">
    ${button('visit',e(v.title)+' '+icon('next',16),'visitname',v.key)}
    ${v.who||v.r.status!=='finished'?src(v,'<small>'+line(e(v.who),v.r.status!=='finished'?e(v.r.status||'Status unavailable'):'')+'</small>','byline'):''}
    <div class="narrative">${v.reason&&v.title!=='Visit · '+v.reason?src(v,e(v.reason)+'.','quote')+' ':''}${quotes.map(quote=>src(quote,focused(quote.text,mention(quote)?quote.focus:'')+' '+icon('link',13),'quote')).join(' ')}</div>
    <div class="chips">${docs.slice(0,brief?1:3).map(d=>src(d,icon('file',13)+e(d.title),'chip')).join('')}
    ${docs.length>(brief?1:3)?button('visit','+'+(docs.length-(brief?1:3))+' more','chip',v.key):''}</div>
    </div></article>`;
}
function timeline(g,s,brief){
  const visits=brief?g.visits.filter(v=>v.r.status==='finished'):s.oldest?[...g.visits].reverse():g.visits;
  return `<section class="card timeline">
    <div class="heading"><h2>${brief?'Recent completed visits':'Encounter timeline'}</h2>${brief?actionLink('encounters','View all'):button('order',s.oldest?'Oldest first':'Newest first','inline')}</div>
    ${visits.length?visits.slice(0,brief?3:visits.length).map(v=>encounter(v,brief)).join(''):empty(brief?'No completed visits recorded.':'No encounter records available.')}</section>`;
}
function network(g,smart=false) {
  // A compact sample with stable, separated targets. Keep the full chart
  // available via visit links and the source browser, even on dense charts.
  const pts=new Map(), links=[], circles=[];
  const center=[160,101];
  const circle=(n,x,y,r,color,label='')=>{
    pts.set(n.key,[x,y]);
    const description=e(n.title+' · '+recordedAt(n));
    circles.push(`<g data-a="${n.type==='Encounter'?'visit':'source'}" data-id="${e(n.key)}" role="button" tabindex="0" class="vertex" aria-label="${description}"><title>${description}</title><rect x="${x-14}" y="${y-14}" width="28" height="28" fill="transparent"/><circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="white" stroke-width="1.25"/>${label}</g>`);
  };
  const edge=(a,b,stroke='#b2d4cc',w=1)=>links.push(`<path d="M${a.join(' ')}L${b.join(' ')}" stroke="${stroke}" stroke-width="${w}"/>`);
  const add=(origin,n,xy)=>{
    const doc=documentNode(n);
    edge(origin,pts.get(n.key)||xy,doc?'#b5addb':'#c3d2e3',1.4);
    if(!pts.has(n.key))circle(n,...xy,doc?7:6,doc?'#8b79cb':'#659dd4');
  };
  const visits=g.visits.slice(0,4);
  visits.forEach((v,i)=>{
    const dx=i%2?1:-1,dy=i>1?1:-1;
    const x=160+dx*75,y=101+dy*43;
    const slots=[[x+dx*60,y],[x+dx*36,y+dy*34],[x-dx*6,y+dy*38]];
    edge(center,[x,y],'#81b9ac',1.8);
    circle(v,x,y,10,'#15967e',`<text x="${x}" y="${y-dy*24+3}" fill="#20584f" text-anchor="middle" font-size="10" font-weight="600">${v.date?dt(v.date):'Visit'}</text>`);
    const attached=v.linked.filter(n=>!n.inactive&&n.type!=='Encounter');
    const report=attached.find(n=>n.results.length);
    const result=report?.results.find(o=>o.visits.includes(v));
    const chosen=new Set([report,result,attached.find(n=>documentNode(n)&&n!==report)].filter(Boolean));
    for(const n of attached){if(chosen.size===slots.length)break;chosen.add(n);}
    [...chosen].forEach((n,j)=>add([x,y],n,slots[j]));
  });
  const other=g.sources.filter(n=>!n.inactive&&!n.visits.length&&n.type!=='Encounter').slice(0,visits.length?4:10);
  const freeSlots=[[141,31],[179,31],[141,171],[179,171]];
  other.forEach((n,i)=>{
    const angle=2*Math.PI*i/other.length-Math.PI/2;
    add(center,n,visits.length?freeSlots[i]:[160+Math.cos(angle)*120,101+Math.sin(angle)*76]);
  });
  for(const n of g.docs)for(const result of n.results)if(pts.has(n.key)&&pts.has(result.key))edge(pts.get(n.key),pts.get(result.key),'#d7ccea',.7);
  return `<svg viewBox="0 0 320 202" class="network" aria-label="Linked sources for this patient">${links.join('')}${circles.join('')}<g class="vertex" tabindex="0" role="button" data-a="source" data-id="${e(g.patient.key)}"><title>${e(smart?portalName(g.patient.r):g.patient.title)}</title><circle cx="160" cy="101" r="21" fill="#c2ebdf"/><circle cx="160" cy="101" r="17.5" fill="#086a58"/><text x="160" y="105" fill="white" text-anchor="middle" font-size="11" font-weight="700">${e(initial(g.patient.r,smart))}</text></g></svg>`;
}
function mapCard(g,smart){
  return `<section class="card map"><div class="heading"><h2>Record map</h2>${button('map',icon('expand',17),'mini','','aria-label="Expand record map"')}</div>${network(g,smart)}
  <small>Preview of recent records. ${g.visits.length?'Select a green point to open a visit.':'Select a point to see its source.'}</small>
  <div class="legend">${[['encounters','Encounters',g.visits.length],['documents','Documents',g.docs.length],['all','Facts',g.facts.length+g.records.filter(r=>r.atlas&&r.kind==='fact').length]].map(([id,label,count])=>button('go',`<b>${count}</b><span><i></i>${label}</span>`,'stat',id)).join('')}</div></section>`;
}
const requestType=type=>type.endsWith('Request')||type==='RequestGroup';
const sourceIcons={
  RiskAssessment:'trend',requests:'prep',CareTeam:'user',CarePlan:'book',Goal:'flag',
  ImagingStudy:'grid',Observation:'flask',DiagnosticReport:'flask',Procedure:'care',
  MedicationRequest:'pill',MedicationAdministration:'pill',MedicationDispense:'pill',Condition:'pulse',Encounter:'calendar',
  AllergyIntolerance:'alert',Immunization:'shield',Coverage:'shield',Claim:'file',QuestionnaireResponse:'prep'
};
const sourceIcon=type=>sourceIcons[type]||(requestType(type)?'prep':'file');
const plural={
  RiskAssessment:'Risk assessments',requests:'Requests',ImagingStudy:'Imaging studies',CareTeam:'Care teams',
  MedicationAdministration:'Administrations',MedicationDispense:'Dispenses',Observation:'Observations',
  DiagnosticReport:'Reports',Condition:'Conditions',Procedure:'Procedures',CarePlan:'Care plans',
  QuestionnaireResponse:'Questionnaires',Goal:'Goals',Claim:'Claims',Device:'Devices',Coverage:'Coverage'
};
const chartLabels={MedicationRequest:'Medication orders',Observation:'Measurements',DiagnosticReport:'Reports'};
function sourceKinds(g){
  const counts=new Map();
  let requests=0;
  for(const n of g.sources){
    if(!counts.has(n.type))counts.set(n.type,{type:n.type,label:g.runtime&&chartLabels[n.type]||n.kind,count:0});
    counts.get(n.type).count++;
    if(requestType(n.type)&&!g.runtime)requests++;
  }
  return {counts,requests};
}
function sourceHighlights(g){
  const {counts,requests}=sourceKinds(g);
  const labels=g.runtime?{...chartLabels,Condition:'Conditions',Procedure:'Procedures',CarePlan:'Care plans'}:plural;
  const featured=Object.keys(labels).filter(k=>k==='requests'?requests:counts.has(k)).slice(0,4);
  if(!featured.length)return '';
  return `<section class="card source-highlights"><div class="heading"><h2>Browse records</h2>${actionLink('sources','All sources')}</div>
    <div class="source-shortcuts">${featured.map(k=>{
      const count=k==='requests'?requests:counts.get(k).count;
      return button('source-kind',`<i>${icon(sourceIcon(k),17)}</i><span>${labels[k]}</span><b>${count}</b>${icon('next',13)}`,'source-shortcut',k);
    }).join('')}</div></section>`;
}
function overview(g,s){
  return hero(g,s)+`<div class="patient-search">${searchTools(s,false,true)}${s.anchor && g.nodes.has(s.anchor)?`<div class="scope-row">Questions cover ${e(g.nodes.get(s.anchor).title)} and linked visits ${button('unfocus','Use entire chart','inline')}</div>`:''}</div>${s.smart&&s.query?'<div id="matches" aria-live="polite"></div>':''}<div class="columns"><div>${g.runtime?'':abstract(g)+atlasRows(g.records.filter(r=>r.atlas),true)}${sourceHighlights(g)}${timeline(g,s,true)}</div><div>${g.runtime?'':mapCard(g,s.smart)}
  <section class="card"><div class="heading"><h2>Recent documents</h2>${actionLink('documents','View all')}</div>
  ${g.docs.length?g.docs.slice(0,4).map(n=>doc(n,true)).join(''):empty('No documents available.')}</section></div></div>`;
}
function unknownOrder(a,b){
  if(a.f.date!==b.f.date)return false;
  const left=Date.parse(ChartGraph.timeOf(a.f)),right=Date.parse(ChartGraph.timeOf(b.f));
  return !Number.isFinite(left)||!Number.isFinite(right)||left===right;
}
function trendCard(t,groups){
  if(!t)return '';
  const pts=t.points.slice(0,18).reverse();
  const val=p=>Measurements.approximate(p.value);
  const low=Math.min(...pts.map(p=>p.value)),high=Math.max(...pts.map(p=>p.value));
  const ambiguous=pts.some((p,i)=>i>0&&unknownOrder(p,pts[i-1]));
  const times=pts.map(p=>Date.parse(ChartGraph.timeOf(p.f)||p.f.date));
  const elapsed=times.at(-1)-times[0];
  const crowded=!elapsed||times.some((t,i)=>i>0&&544*(t-times[i-1])/elapsed<44);
  const coords=pts.map((p,i)=>[38+544*(crowded?i/(pts.length-1||1):(times[i]-times[0])/elapsed),high===low?77:117-76*(p.value-low)/(high-low)]);
  const locations=coords.map(p=>p.join(',')).join(' ');
  const select=groups?`<select id="series" aria-label="Measurement history">${groups.map((g,i)=>`<option value="${i}" ${g===t?'selected':''}>${e(g.title)} · ${e(g.unit)}</option>`).join('')}</select>`:'';
  return `<section class="card trendbox"><div class="heading"><h2>${icon('trend',20)}Measurement history</h2>${select}</div>
    <strong>${e(t.title)} · ${e(t.unit)}</strong>
    <svg class="series" viewBox="0 0 620 149" role="group" aria-label="Measurement history with linked sources">
    <path d="M38 41H582M38 79H582M38 117H582" stroke="#dfece7" stroke-dasharray="3 4" fill="none"/>
    ${ambiguous?'':`<polyline points="${locations}" stroke="#16826b" stroke-width="2.3" stroke-linejoin="round" fill="none"/>`}
    ${coords.map(([x,y],i)=>{
      const p=pts[i],legend=e(recordedAt(p.f)+' · '+val(p)+' '+t.unit);
      const space=Math.min(x-(coords[i-1]?.[0]??-50),(coords[i+1]?.[0]??670)-x);
      const target=Math.min(29,space/2);
      return `<g tabindex="0" role="button" class="vertex" data-a="source" data-id="${e(p.f.id)}" aria-label="${legend}"><title>${legend}</title>
      <rect x="${x-target}" y="${y-29}" width="${2*target}" height="58" fill="transparent"/>
      <circle cx="${x}" cy="${y}" r="6" fill="#087661" stroke="white" stroke-width="2"/>
      ${space>60?`<text x="${x}" y="${y-13}" text-anchor="middle">${e(val(p))}</text>`:''}</g>`;
    }).join('')}</svg>
    <div class="endpoints">${[pts[0],pts.at(-1)].map(p=>src(p.f,`<strong>${e(val(p))} ${e(t.unit)}</strong><small>${stamp(p.f)} ${icon('link',12)}</small>`,'reading')).join('')}</div>
    <small>${pts.length<t.points.length?'Latest '+pts.length+' of '+t.points.length:pts.length} dated observations · Select any point or reading for its source. ≈ marks a rounded value.${crowded?' Points are spaced evenly for readability.':''}${ambiguous?' Some same-day readings have no distinct recorded time. Their order is unknown.':''}</small>
    ${pts.length>2?`<details><summary>View all ${pts.length} plotted readings</summary>${pts.reverse().map(p=>fact(p.f)).join('')}</details>`:''}</section>`;
}
const sourcePageSize=24;
const fold=text=>String(text).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const sourceHints={
  RiskAssessment:'These are estimates recorded in the source. They do not confirm that an outcome occurred.',
  requests:'A request records an order or intention. Check the related results or administrations for evidence of completion.'
};
function sourceRow(n){
  const preview=n.type==='RiskAssessment'?n.facts.find(f=>!f.ai&&f.text.includes('Prediction')):
    requestType(n.type)?n.facts.find(f=>!f.ai):null;
  const label=n.title||n.kind;
  const meta=line(label!==n.kind?e(n.kind):'',!preview?e(n.state):'',n.inactive?'Excluded from facts':'',
    n.visits[0]?e(n.visits[0].title):'',n.row.versions.length>1?n.row.versions.length+' versions':'');
  return button('source',`<i class="square">${icon(sourceIcon(n.type))}</i>
    <span class="stretch"><strong>${e(label)}</strong>${preview?`<span class="source-preview">${e(preview.text)}</span>`:''}
    ${meta?`<small>${meta}</small>`:''}${extraction(n,true)}</span>
    <span class="source-date">${dt(n.date)}</span>${icon('next',15)}`,'entry source-row',n.key,`title="Open ${e(n.runtime?label:n.key)}"`);
}
function sourceResults(s,g){
  const kind=s.sourceKind||'',grouped=s.sourceOrder==='type';
  const terms=fold(s.sourceFilter||'').trim().split(/\s+/).filter(Boolean);
  const records=g.sources.filter(n=>{
    if(kind==='requests'?!requestType(n.type):kind&&kind!==n.type)return false;
    if(!terms.length)return true;
    const text=fold([n.key,n.kind,n.title,n.state,n.date,n.reason,n.who,n.runtime?n.body:"",...n.facts.map(f=>f.text)].join(' '));
    return terms.every(term=>text.includes(term));
  });
  if(grouped)records.sort((a,b)=>a.kind.localeCompare(b.kind)||ChartGraph.newest(a,b));
  if(s.sourceOrder==='oldest')records.sort((a,b)=>a.date&&b.date?ChartGraph.newest(b,a):(a.date||'9999').localeCompare(b.date||'9999'));
  const pages=Math.ceil(records.length/sourcePageSize);
  const page=Math.max(0,Math.min(s.sourcePage||0,pages-1)),start=page*sourcePageSize;
  const shown=records.slice(start,start+sourcePageSize);
  const hint=sourceHints[requestType(kind)?'requests':kind];
  const rows=shown.map((n,i)=>{
    const heading=grouped&&n.type!==shown[i-1]?.type?`<h3 class="source-section">${e(n.kind)}</h3>`:'';
    return heading+sourceRow(n);
  }).join('');
  return `<div class="source-summary"><span role="status">${shown.length?`${start+1}–${start+shown.length} of `:''}${records.length} source${records.length===1?'':'s'}</span>
    ${kind||terms.length?button('source-kind','Clear filters','inline'):''}</div>
    ${hint?`<div class="source-note">${icon('info',16)}<span>${hint}</span></div>`:''}
    ${rows||empty(g.sources.length?'No matching sources. Try a different type or filter.':'There are no source records for this chart.')}
    ${pages>1?`<div class="source-paging">
      ${button('source-page',icon('back',15)+'Previous','outline',page-1,page===0?'disabled':'')}
      <small>Page ${page+1} of ${pages}</small>
      ${button('source-page','Next'+icon('arrow',15),'outline',page+1,page+1>=pages?'disabled':'')}</div>`:''}`;
}
function sources(s,g){
  const {counts,requests}=sourceKinds(g);
  const options=[['','All types',g.sources.length]];
  if(requests)options.push(['requests','All requests',requests]);
  for(const {type,label,count} of [...counts.values()].sort((a,b)=>a.label.localeCompare(b.label)))options.push([type,label,count]);
  const order=[['newest','Newest first'],['oldest','Oldest first'],['type','Group by type']];
  return `<div class="intro"><span class="eyebrow">${e(s.smart?portalName(g.patient.r):g.patient.title)}</span><h1>All sources</h1>
    <p>${g.sources.length} record${g.sources.length===1?'':'s'} across ${counts.size} source type${counts.size===1?'':'s'}. Select a record to review the original fields and related visits.</p></div>
    <section class="card source-browser"><div class="source-tools">
      <label>Filter records<span>${icon('search',17)}<input id="source-filter" type="search" maxlength="160" autocomplete="off" placeholder="${g.runtime?'Title, type, date or text':'Title, type, date or ID'}" value="${e(s.sourceFilter)}"></span></label>
      <label>Source type<select id="source-kind">${options.map(([id,label,count])=>`<option value="${e(id)}"${id===(s.sourceKind||'')?' selected':''}>${e(label)} (${count})</option>`).join('')}</select></label>
      <label>Order<select id="source-order">${order.map(([id,label])=>`<option value="${id}"${id===(s.sourceOrder||'newest')?' selected':''}>${label}</option>`).join('')}</select></label>
    </div><div id="source-results" tabindex="-1">${sourceResults(s,g)}</div></section>`;
}
// Bound the initial reading and keyboard path without hiding older entries
// behind a separate search or requiring a script for paging.
function entries(list){
  const render=x=>x.source?fact(x):doc(x);
  if(list.length<=24)return list.map(render).join('');
  let html=`<div class="source-summary">Latest 10 of ${list.length} entries</div>`+list.slice(0,10).map(render).join('');
  for(let start=10;start<list.length;start+=24){
    const group=list.slice(start,start+24);
    const range=[...new Set([dt(group[0].date),dt(group.at(-1).date)])].join(' – ');
    html+=`<details><summary>${range} · ${group.length} ${group.length===1?'entry':'entries'}</summary>${group.map(render).join('')}</details>`;
  }
  return html;
}
function article(s,g) {
  const id=s.page;
  if(id==='overview')return overview(g,s);
  if(id==='sources')return sources(s,g);
  const intro={encounters:'Follow the visits in sequence. Select an encounter for its records and original sources.',documents:'Open a note or report to review the original text, extraction status and any linked results.',library:'These records are outside all patient charts. Search here or open a record to review its links.',all:'Structured entries and extracted mentions. Check whose history is described and whether the source records a denial, plan or uncertainty.'};
  if(g.runtime){
    intro.documents='Open a note or report to read the original text and view linked visits.';
    for(const k of Object.keys(categories))intro[k]='Select a record to see the original fields and date.';
    intro.notes='Notes and instructions attached to other records, including medication orders.';
  }
  const start=`<div class="intro"><span class="eyebrow">${id==='library'?'Workspace':e(s.smart?portalName(s.patient):name(s.patient))}</span><h1>${titles[id]||'Facts and mentions'}</h1><p>${intro[id]||'Includes chart entries and quoted mentions. AI labels can be wrong. Check the source for context, date and status.'}</p></div>`;
  if(id==='encounters')return start+timeline(g,s,false);
  const list=id==='documents'?g.docs:id==='library'?g.sources:g.buckets[id]||g.facts;
  if(g.runtime&&id==='documents'&&list.length){
    return start+[...new Set(list.map(n=>n.documentKind))].map(kind=>
      `<section class="card list"><h2>${e(kind)}</h2>${entries(list.filter(n=>n.documentKind===kind))}</section>`).join('');
  }
  const trend=id==='results'?trendCard(g.trends[s.series]||g.trends[0],g.trends):'';
  const allergyStatus=id==='allergies'?s.coverage?.find(x=>x.type==='AllergyIntolerance')?.status:'';
  const missing=id==='library'?'The library is empty. Add records without a patient ID from Patients.':
    id!=='allergies'?'No matching records available. Missing information cannot rule anything out.':
    allergyStatus==='failed'?'Allergy records could not be retrieved. Allergy status is unknown.':
    allergyStatus==='partial'?'Only part of the allergy history was available. Allergy status is unknown.':
    'No allergy information was found in the available records. Allergy status is unknown.';
  const generated=id==='all'?atlasRows(g.records.filter(r=>r.atlas&&r.kind==='fact')):'';
  return start+trend+generated+(generated&&!list.length?'':`<section class="card list">${list.length?entries(list):empty(missing)}</section>`);
}
function workspaceStatus(s){
  return `<section class="about-page">
    <div class="intro"><span class="eyebrow">Local research · ${s.stats?.workspace==='synthea'?'Synthea':'Demo charts'}</span>
      <h1>Workspace status</h1><p>Manage synthetic imports, note extraction and search indexing for this database. Records persist on this computer. The patient portal uses separate storage.</p></div>
    <div id="about-metrics"></div>
    <section class="card"><h2>Choose a research tool</h2>
      <p>Use <b>Ask all patients</b> on Patients to retrieve ranked sources from this workspace. Check each citation against the original chart. Library records stay outside patient searches. Ranked matches can miss patients.</p>
      <p>For aggregate queries, open the <a href="./research.html" target="_blank" rel="noopener noreferrer">cohort explorer</a>. Its fixed snapshot covers 625 fictional charts. New workspace imports do not change the published counts.</p>
    </section></section>`;
}
function main(s,g){
  if(s.smart){
    // A stale workspace route must never render the directory or Library
    // inside a patient session. Derive the displayed identity from this graph.
    if(!g?.patient||(s.pid&&g.patient.key!==s.pid)){
      return `<main class="launch"><div class="card" role="alert"><h1>Chart unavailable</h1>
        <p>Sign out and reconnect to the sandbox to open your chart.</p>${button('leave','Sign out','outline')}</div></main>`;
    }
    const allowed=['overview','encounters','documents','sources','all','about','table',...Object.keys(categories)];
    const known=allowed.includes(s.page);
    s={...s,page:known?s.page:'overview',query:known?s.query:'',chart:g,patient:g.patient.r};
  }
  const issues=s.coverage?.filter(i=>i.status!=='ok')||[];
  const provisional=g?.provisional&&!s.smart&&!['patients','library','about'].includes(s.page);
  return side(s,g)+`<div class="workspace">${header(s)}<main>
    ${provisional&&g.sourceOnly?`<div class="source-note indexing" role="status">${icon('clock',20)}<span class="stretch"><strong>Original records only</strong>${e(g.extractionNotice)} You can search and read the notes now. Generated facts and summaries will appear after processing.</span>${button('extractions','Note processing','inline')}${button('check-index','Check status','inline')}</div>`:
      provisional?`<div class="source-note indexing" role="status">${icon('clock',20)}<span class="stretch"><strong>Indexing this chart</strong>You can review the records now. Search may miss recent changes while indexing continues.</span>${button('check-index','Check status','inline')}</div>`:''}
    ${s.smart?'<div id="patient-progress" role="status" aria-live="polite" aria-atomic="true"></div>':''}
    ${s.failure?`<div class="warning">Refresh failed. This chart shows the previous snapshot. ${s.smart?button('sync','Retry refresh','inline'):button('go','Return to directory','inline','patients')}</div>`:''}
    ${issues.length?`<div class="warning">Some record types were unavailable or incomplete. ${button('settings','Check coverage','inline')}</div>`:''}
    ${s.query&&!(s.smart&&s.page==='overview')?'<div id="matches"></div>':s.smart&&s.page==='table'?'<div id="patient-table"></div>':s.page==='patients'?Directory.html(s):s.page==='about'?(s.smart?About.html(s):workspaceStatus(s)):article(s,g)}
    <footer>${icon('shield',15)} Synthetic data only. Records may be incomplete. For demonstration use.</footer>
    </main></div>`;
}

// Format the selected version's recorded values. A structured record is
// never presented as a quotation, a model answer or a rounded chart label.
const listOf=value=>Array.isArray(value)?value:value==null?[]:[value];
const scalar=v=>['string','number','boolean'].includes(typeof v)?String(v):'';
const coded=v=>scalar(v)||scalar(v?.text)||scalar(v?.display)||
  scalar(listOf(v?.coding).find(c=>c?.display)?.display)||scalar(v?.coding?.[0]?.code)||scalar(v?.code);
const concepts=v=>listOf(v).map(coded).filter(Boolean).join(', ');
const {quantity,limits}=Measurements;
function reading(r){
  if(!r)return '';
  return quantity(r.valueQuantity)||scalar(r.valueString)||coded(r.valueCodeableConcept)||
    (typeof r.valueBoolean==='boolean'?(r.valueBoolean?'Yes':'No'):'')||scalar(r.valueInteger)||
    limits(r.valueRange)||Measurements.ratio(r.valueRatio)||
    scalar(r.valueDateTime)||scalar(r.valueTime)||(coded(r.dataAbsentReason)?'Unavailable · '+coded(r.dataAbsentReason):'');
}
function readableFields(r,d,selected,stale,quote){
  const rows=[];
  const paths=new Set(selected?.paths||d.paths);
  const show=(label,value,key,cl='',important=paths.has(key),detail='')=>{
    if(!value)return;
    const highlight=!stale&&!quote&&important;
    rows.push('<div'+(cl?' class="'+cl+'"':'')+'><dt>'+e(label)+'</dt><dd>'+
      (highlight?'<mark>'+e(value)+'</mark>':e(value))+
      (detail?'<small>'+e(detail)+'</small>':'')+'</dd></div>');
  };
  function measurement(label,item){
    const exact=reading(item),q=item.valueQuantity;
    const display=q&&!q.comparator&&Number.isFinite(q.value)?
      quantity({...q,value:Measurements.approximate(q.value)}):exact;
    show(label,display,'','reading-value',true,exact!==display?'As recorded · '+exact:'');
  }
  const when=v=>scalar(v)?format(scalar(v).split('T')[0],true):'';
  const other=ExtraFHIR.types.includes(d.type);
  // Additional resource types have a path-backed display for each distinct
  // row (e.g. a single risk prediction or questionnaire answer).
  if(other){
    d.parts.forEach((item,i)=>{
      const match=selected?.id===d.key+'#'+i;
      show(d.parts.length===1?'Recorded entry':'Entry '+(i+1),item.text,'',match?'selected-entry':'',match);
    });
  }else{
    if(d.type==='Observation'){
      measurement('Result',r);
      for(const part of listOf(r.component)){
        if(!part)continue;
        measurement(coded(part.code)||'Component',part);
        for(const range of listOf(part.referenceRange))show('Reference range',limits(range)||scalar(range?.text),'');
      }
      for(const range of listOf(r.referenceRange))show('Reference range',limits(range)||scalar(range?.text),'');
      show('Interpretation',concepts(r.interpretation),'interpretation');
    }
    if(d.type==='Patient'){
      show('Date of birth',when(r.birthDate),'birthDate');
      show('Gender',scalar(r.gender),'gender');
    }
    show('Status',scalar(r.status),'status','field-status');
    show('Clinical status',coded(r.clinicalStatus),'clinicalStatus','field-status');
    show('Verification',coded(r.verificationStatus),'verificationStatus');
    show('Document status',scalar(r.docStatus),'docStatus');
    show('Category',concepts(r.category),'category','field-category',true);
    show('Started',when(r.onsetDateTime||r.onsetPeriod?.start||r.effectivePeriod?.start||r.period?.start),'onsetDateTime');
    show('Ended',when(r.abatementDateTime||r.abatementPeriod?.end||r.effectivePeriod?.end||r.period?.end||r.performedPeriod?.end),'abatementDateTime');
    show('Reason',concepts(r.reasonCode),'reasonCode');
    if(d.type==='Encounter'){
      show('Care team',listOf(r.participant).map(p=>scalar(p?.individual?.display)).filter(Boolean).join(', '),'participant');
      show('Provider',scalar(r.serviceProvider?.display),'serviceProvider');
      show('Location',listOf(r.location).map(p=>scalar(p?.location?.display)).filter(Boolean).join(', '),'location');
    }
    if(d.type==='MedicationRequest'||d.type==='MedicationStatement'){
      show('Medication',coded(r.medicationCodeableConcept)||scalar(r.medicationReference?.display),'medicationCodeableConcept','',true);
      show('Intent',scalar(r.intent),'intent');
      show('Prescriber',scalar(r.requester?.display),'requester');
      show('Reported by',scalar(r.informationSource?.display),'informationSource');
      for(const dose of listOf(r.dosage))show('Directions',scalar(dose?.text),'dosage');
    }
    for(const reaction of listOf(r.reaction)){
      show('Reaction',concepts(reaction?.manifestation),'reaction');
      show('Severity',scalar(reaction?.severity),'reaction');
    }
    if(d.type==='Procedure'||d.type==='Immunization'){
      show('Site',concepts(r.bodySite||r.site),'site');
      show('Dose',quantity(r.doseQuantity),'doseQuantity');
      show('Outcome',coded(r.outcome),'outcome');
    }
    if(d.type==='CarePlan'){
      show('Intent',scalar(r.intent),'intent');
      for(const item of listOf(r.activity))show('Planned activity',scalar(item?.detail?.description)||coded(item?.detail?.code),'activity');
    }
    if(d.type==='DiagnosticReport'){
      show('Reported by',listOf(r.performer).map(x=>scalar(x?.display)).filter(Boolean).join(', '),'performer');
      show('Conclusion',concepts(r.conclusionCode),'conclusionCode');
    }
    if(d.type==='DocumentReference')show('Description',r.description!==d.title?scalar(r.description):'','description');
    if(d.type==='ClinicalImpression')show('Description',scalar(r.description),'description');
  }
  return rows.length?'<dl class="record-fields" aria-label="Recorded values">'+rows.join('')+'</dl>':'';
}
function passageLabel(path){
  if(path==='conclusion')return 'Report conclusion';
  if(path==='summary')return 'Clinical summary';
  if(path.startsWith('presentedForm.'))return 'Report text';
  if(path.startsWith('content.'))return 'Attachment text';
  if(path.startsWith('dosageInstruction.'))return 'Dosage instructions';
  if(path.startsWith('section.'))return 'Document section';
  if(path.startsWith('note.'))return 'Note';
  if(path==='description')return 'Description';
  return 'Source passage';
}
// Include the other matched sentences supplied to the reranker. Invalid
// secondary ranges never expand a citation or conceal the original text.
function highlighted(body,span){
  if(!span||!Number.isInteger(span.start)||!Number.isInteger(span.end)||span.start<0||
    span.end<=span.start||span.end>body.length||body.slice(span.start,span.end)!==span.text)return e(body);
  const ranges=span.claimOf==null&&Array.isArray(span.matches)?span.matches:[];
  const ordered=[span,...ranges.filter(r=>r&&Number.isInteger(r.start)&&Number.isInteger(r.end)&&
    r.start>=0&&r.end<=body.length&&r.start<r.end&&(r.end<=span.start||r.start>=span.end))]
    .sort((a,b)=>a.start-b.start);
  let out='',offset=0;
  for(const {start,end} of ordered){
    if(start<offset)continue;
    out+=e(body.slice(offset,start))+'<mark>'+e(body.slice(start,end))+'</mark>';
    offset=end;
  }
  return out+e(body.slice(offset));
}
function matchesSource(n,span) {
  return span&&span.source===n.key&&span.patient===n.owner&&span.version===0&&
    Number.isInteger(span.start)&&Number.isInteger(span.end)&&span.start>=0&&span.end>span.start&&
    span.end<=n.body.length&&span.text===n.body.slice(span.start,span.end);
}
function procedureQuestion(n) {
  return n.type==='Procedure'&&n.r.status==='completed'?`<div class="scope-row">${button('focus-procedure',icon('sparkle',15)+' Ask about this procedure and linked visits','inline',n.key)}</div>`:'';
}
// A visit may name an earlier operation or diagnosis directly. Follow those
// references in the current chart only. Dates and similar titles cannot link visits.
function relatedVisits(g,n) {
  const current=v=>v&&v.owner===g.patient.key&&g.nodes.get(v.key)===v;
  const here=new Set((n.type==='Encounter'?[n]:n.visits).filter(current));
  function references(v){
    const targets=v.linked.filter(r=>r.type==='Procedure'||r.type==='Condition');
    const refs=[...listOf(v.r.reasonReference),...listOf(v.r.diagnosis).map(item=>item?.condition)];
    for(const ref of refs){
      const key=ChartGraph.ref(ref,'Procedure')||ChartGraph.ref(ref,'Condition');
      if(key)targets.push(g.nodes.get(key));
    }
    return new Set(targets.filter(current));
  }
  const anchors=new Map();
  if(n.type==='Procedure'||n.type==='Condition')anchors.set(n,[]);
  else for(const visit of here)for(const ref of references(visit))anchors.set(ref,[]);
  if(!anchors.size)return '';
  for(const visit of g.visits){
    if(here.has(visit)||!current(visit))continue;
    for(const ref of references(visit))anchors.get(ref)?.push(visit);
  }
  return [...anchors].map(([ref,visits])=>visits.length?`<section class="related-visits">
    <h3>Other visits linked to ${ref===n?e(ref.title):button('source',e(ref.title),'inline',ref.key)}</h3>
    ${visits.map(v=>button('visit',`${fileIcon(v)}<span class="stretch"><strong>${e(v.title)}</strong><small>${line(stamp(v),e(v.r.status))}</small></span>${icon('next',15)}`,'entry',v.key)).join('')}
    </section>`:'').join('');
}
function openVisits(n) {
  if(n.type==='Encounter')return button('visit','View linked records '+icon('arrow',15),'inline',n.key);
  return n.visits.filter(v=>v.owner===n.owner).map(v=>
    button('visit','Open visit · '+e(v.title)+' · '+dt(v.date)+' '+icon('arrow',15),'inline',v.key)).join('');
}
function reportLinks(g,n) {
  // A result belongs to a report only when DiagnosticReport.result names it.
  const keys=report=>listOf(report.r.result).map(ref=>ChartGraph.ref(ref,'Observation'));
  if(n.type==='DiagnosticReport'){
    const refs=new Set(keys(n));
    const entries=[...refs].map(k=>g.nodes.get(k)).filter(row=>row?.owner===n.owner);
    if(!refs.size)return '';
    return '<h3>Results in this report</h3>'+entries.map(r=>doc(r,true)).join('')+
      (entries.length<refs.size?'<p>Some results listed in this report are unavailable in your chart.</p>':'');
  }
  if(n.type==='Observation'){
    const reports=g.sources.filter(r=>r.type==='DiagnosticReport'&&r.owner===n.owner&&keys(r).includes(n.key));
    if(reports.length)return '<h3>Reports containing this result</h3>'+reports.map(r=>doc(r,true)).join('');
  }
  return '';
}
// A citation and the Documents list both resolve to this same original resource.
// Do not use an answer, a search snippet or the matching date to reconstruct it.
function recordReader(g,n,span) {
  if(!n?.runtime||n.owner!==g.patient.key||g.nodes.get(n.key)!==n||span&&!matchesSource(n,span))
    return empty('This record is no longer available. Reopen your chart and try again.');
  const r=n.r;
  const readable=text=>{
    if(!/^\s*[\[{]/.test(text))return true;
    try{JSON.parse(text);return false;}catch{return true;}
  };
  const original=SourceBody.fields(r).filter(f=>readable(f.text)).map(f=>f.text).join('\n\n');
  const narrative=r.text?.status==='empty'?'':SourceBody.markup(r.text?.div);
  const supplemental=narrative.trim()!==original.trim()&&readable(narrative)?narrative:'';
  const authors=listOf(r.author).map(item=>scalar(item?.display)).filter(Boolean);
  const detail=readableFields(r,n,null,false,true);
  // The index appends structured values after prose. Only highlight a validated
  // text range in its original position. A field match is labeled separately.
  const proseMatch=span&&n.body.startsWith(original)&&span.end<=original.length;
  const fieldMatch=span&&!proseMatch;
  const fields=fieldMatch?'<div class="bodytext"><mark>'+e(span.text)+'</mark></div>':
    !original&&!detail&&n.body?'<div class="bodytext">'+e(n.body)+'</div>':'';
  const visits=openVisits(n);
  const absent=!original&&['DocumentReference','Composition','ClinicalImpression'].includes(n.type);
  return `<article class="original-record" aria-labelledby="record-title">
    <div class="srcmeta">${tag(e(n.kind))} ${stamp(n)}</div>
    <h2 id="record-title">${e(n.originalTitle||n.title)}</h2>
    <div class="record-byline">${line(e(portalName(g.patient.r)),authors.length?'By '+e(authors.join(', ')):'')}</div>
    ${visits?'<div class="record-visits">'+visits+'</div>':''}
    ${procedureQuestion(n)}
    ${absent?'<p class="warning">No readable document text was included in this chart.</p>':''}
    ${original?'<div class="bodytext original-text">'+highlighted(original,proseMatch?span:null)+'</div>':''}
    ${supplemental?'<h3>Record narrative</h3><div class="bodytext">'+e(supplemental)+'</div>':''}
    ${fields||detail?'<h3>Record details</h3>'+fields+detail:''}
    ${reportLinks(g,n)}
    ${relatedVisits(g,n)}
  </article>`;
}
function evidence(n,entry,vi,span,smart=false) {
  if(n.runtime){
    const match=matchesSource(n,span);
    // Keep surrounding context in the citation. The full reader keeps the
    // original offsets even when the cited sentence is deep in a long note.
    const start=match?Math.max(0,span.start-180):0;
    const end=match?Math.min(n.body.length,span.end+180):n.body.length;
    const text=(start?'…':'')+highlighted(n.body.slice(start,end),match?
      {...span,start:span.start-start,end:span.end-start,matches:[]}:null)+(end<n.body.length?'…':'');
    const detail=readableFields(n.r,n,null,false,true);
    return `<div class="srcmeta">${tag(e(n.kind))} ${stamp(n)}</div><h2>${e(n.title)}</h2>
      ${span&&!match?'<p class="warning">The original text has changed. Ask your question again.</p>':''}
      ${text?'<div class="bodytext">'+text+'</div>':''}
      ${match?button('original',icon('file',16)+(n.documentKind?'Open original document':'Open full record')+icon('arrow',15),'primary open-original',n.key):
        detail&&text?'<details><summary>Record details</summary>'+detail+'</details>':detail}
      <div class="record-visits">${openVisits(n)}</div>
      ${smart?procedureQuestion(n):''}`;
  }
  const row=n.row, index=vi??row.current;
  if(!row.versions[index])return empty('This source version is unavailable. Run the search again.');
  const r=row.versions[index].raw, d=describe(r);
  const active=index===row.current;
  // A published note can have multiple mentions for one sentence. Its
  // indexed IDs, not a fresh sentence split, identify the cited mention.
  const parts=active&&Array.isArray(n.facts)?n.facts:d.parts.map((x,i)=>({...x,id:n.key+'#'+i}));
  const entries=parts.filter(x=>x.start==null||mention(x));
  const wanted=entry!=null?n.key+'#'+entry:n.key;
  let selected=parts.find(x=>x.id===wanted)||(active&&n.atlasQuotes?.get(wanted));
  // Older local links on plain notes named a source excerpt by position.
  // Preserve its highlight without creating a clinical entry for it.
  if(entry!=null&&!span&&!parts.length&&!n.extraction&&d.type==='Note'&&/^\d+$/.test(entry)){
    const range=d.excerpts?.[entry];
    if(range)selected={...range,text:d.body.slice(range.start,range.end)};
  }
  const supplied=span&&(!span.source||span.source===n.key||span.source===n)
    &&(span.version==null||span.version===index)&&(!span.id||span.id===wanted);
  const f=span?(supplied?span:null):selected;
  const mismatch=entry!=null&&(!selected||!f||span&&(
    (f.text!=null&&f.text!==selected.text)||(f.focus!=null&&f.focus!==selected.focus)||
    (f.start??null)!==(selected.start??null)||(f.end??null)!==(selected.end??null)));
  const exact=!mismatch&&f&&Number.isInteger(f.start)&&Number.isInteger(f.end)&&f.start>=0&&f.end>f.start&&
    f.end<=d.body.length&&d.body.slice(f.start,f.end)===f.text&&(!mention(f)||f.text.includes(f.focus));
  const stale=(span&&!supplied)||mismatch||((f?.start!=null||mention(f))&&!exact);
  const fields=exact?d.spans.filter(x=>x.start<f.end&&x.end>f.start):[];
  const recorded=readableFields(r,d,selected,stale,exact);
  const narrative=r.text?.div&&r.text?.status!=='empty'?SourceBody.markup(r.text.div):'';
  const converted=d.spans.some(x=>x.format==='text/html'||x.format==='application/xhtml+xml');
  const excerpt=exact?e(d.body.slice(0,f.start))+'<mark>'+focused(f.text,mention(f)?f.focus:'')+'</mark>'+e(d.body.slice(f.end)):e(d.body);
  const detail=exact&&mention(f)?`<h3>Selected mention</h3><b>${e(f.focus)}</b>
    <p>${qualifier(f)}<small>${line(e(topic(f)),dt(f.date),'AI · '+e(f.model||'model unavailable'))}</small></p>`:'';
  const entryList=entries.length?`<h3>Source entries · ${entries.length}</h3>${entries.map(x=>button('source',entryContent(x),'entry fact',x.id,'data-version="'+index+'"'+(x.id===wanted?' aria-current="true"':''))).join('')}`:'';
  const body=d.body?`<h3>${converted?'Text from the source':'Original text'}</h3>
    ${converted?'<small>HTML formatting has been removed for readability.</small>':''}
    <div class="bodytext">${excerpt}</div>${exact?`<small>${line(e(topic(f)),...new Set(fields.map(x=>passageLabel(x.path))),f.date?dt(f.date):'','characters '+(f.start+1)+'–'+f.end)}</small>`:''}`:'';
  const rev=row.versions.length>1?`<label>Source version<select id="version" data-key="${e(n.key)}">${row.versions.map(({raw},i)=>`<option value="${i}" ${i===index?'selected':''}>${i+1} · ${e(raw.meta?.lastUpdated||raw.meta?.versionId||'Import '+(i+1))} ${i===row.current?'(current)':''}</option>`).join('')}</select></label>`:'';
  return `<div class="srcmeta">${tag(e(d.kind))} ${stamp(d)}</div>
    <h2>${e(smart&&d.type==='Patient'?portalName(r):d.title)}</h2>${rev}
    ${d.inactive||!active?'<div class="warning">This version is excluded from current facts.</div>':''}
    ${stale?'<div class="warning">This citation could not be verified against the selected source version. Run the search again.</div>':''}
    ${detail}
    ${exact?body+recorded:recorded+body}
    ${narrative&&narrative.trim()!==d.body.trim()?`<h3>Record narrative</h3><div class="bodytext">${e(narrative)}</div>`:''}
    ${!d.body&&!narrative&&d.type==='DocumentReference'?'<div class="warning">No readable inline text. Only metadata is shown.</div>':''}
    ${active && !['Patient','Encounter'].includes(n.type)?`<div class="relation">${e(status(n))}
      ${n.visits.map(v=>button('visit','Open encounter '+icon('next',14),'inline',v.key)).join('')}
      ${!smart&&!ChartGraph.declared(r)&&!n.priorPatient?button('assign',icon('link',15)+(n.owner?'Change link':'Link to patient'),'inline',n.key):''}</div>`:''}
    ${active?extraction(n):''}
    ${active&&n.derived?atlasRows(n.derived):''}
    ${active&&n.type==='Encounter'?button('visit','Open encounter '+icon('arrow'),'inline',n.key):''}
    ${active&&n.results.length?'<h3>Linked results</h3>'+n.results.flatMap(o=>o.facts).map(f=>fact(f)).join(''):''}
    ${active&&n.type==='DiagnosticReport'&&n.results.length<(n.r.result?.length||0)?'<div class="warning">Some referenced observations are unavailable.</div>':''}
    ${active&&n.reports.length?'<h3>Linked reports</h3>'+n.reports.map(o=>doc(o)).join(''):''}
    ${entries.length===1&&!d.body&&recorded?'':entryList}
    `;
}
function visitPanel(v,g) {
  if(v.runtime)return `<div class="srcmeta">${stamp(v)} · ${e(v.r.status)}</div><h2>${e(v.title)}</h2>
    <p>${src(v,'View original encounter')}</p><h3>Records from this visit</h3>
    ${v.linked.filter(n=>n.owner===v.owner).map(n=>doc(n,true)).join('')||empty('No linked records.')}
    ${g?relatedVisits(g,v):''}`;
  const docs=v.linked.filter(documentNode);
  const facts=v.linked.flatMap(n=>n.facts).sort(ChartGraph.newest);
  const derived=[...new Set([v,...v.linked].flatMap(n=>n.derived||[]))];
  return `<div class="srcmeta">${stamp(v)} · ${e(v.r.status||'Status unavailable')}</div><h2>${e(v.title)}</h2>${src(v,line(e(v.who),e(v.reason),icon('link',16)),'byline')}
   <p>${src(v,'View original encounter')} </p>
   <h3>Linked documents</h3>${docs.map(n=>doc(n)).join('')||empty('No linked documents yet.')}
   ${atlasRows(derived)}
   <h3>Entries from this encounter</h3>${facts.map(f=>fact(f)).join('')||empty('No linked entries yet.')}`;
}
function results(s,g,scores,mode) {
  const lib=!s.smart&&s.page==='library';
  // Send the original question to the encoder. Keep conversational filler
  // out of the keyword ranking so "has" alone cannot pull in an unrelated note.
  const {packets,direct}=WikiSearch.rank(s.query,g.records,scores);
  const hits=packets.filter(x=>x.via.includes('Keyword'));
  const matches=(hits.length?hits:packets).slice(0,8);
  const related=hits.length?packets.filter(x=>!x.via.includes('Keyword')).slice(0,4):[];
  const render=({items,via})=>{
    const n=items[0].source;
    const seen=new Set();
    const matching=items.filter(i=>direct.has(i)&&i.kind!=='abstract');
    const shown=matching.length?matching:items;
    const excerpt=shown.flatMap(i=>i.items).filter(x=>!seen.has(x)&&seen.add(x)&&(!x.facts?.length||shown.length===1)).slice(0,3);
    return `<section class="card match"><div class="heading">${src(n,e(n.title),'visitname')}${tag(e(via))}</div><small>${line(dt(n.date),e(n.kind),n.visits[0]?button('visit',e(n.visits[0].title),'inline',n.visits[0].key):'')}</small>
    ${excerpt.map(x=>x.source?fact(x,false):src(x,e([x.title,x.reason,x.who,x.state].filter(Boolean).join(' · '))+' '+icon('link',15),'entry')).join('')}</section>`;
  };
  return `<div class="intro"><span class="eyebrow">${lib?'Library only':e(s.smart?portalName(s.patient):name(s.patient))+' · Patient only'}</span><h1>${lib?'Library search':'Chart search'}</h1>
    <p id="progress">${e(mode)}</p></div>
    ${trendCard(Measurements.match(g.trends,s.query))}
    ${!hits.length?'<div class="warning">No direct word matches. Related passages may be irrelevant.</div>':''}
    ${matches.map(render).join('')}
    ${related.length?'<details><summary>Related passages · '+related.length+'</summary><p>These are nearby in the graph or similar in wording. They may not answer the question.</p>'+related.map(render).join('')+'</details>':''}
    ${!matches.length?empty('Try a term used in the source records.'):''}`;
}
globalThis.Views={main,highlighted,readableFields,results,sourceResults,visitPanel,evidence,recordReader,network,e,format,button,tag,empty,dt,initial,doc,fact,src,trendCard,entryContent,mention,atlasLabel};
})();
