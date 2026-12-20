(() => {
  'use strict';
  const {button,e,tag,entryContent,mention}=Views;
  const names={cell:'Visit narrative',fact:'Facts and mentions',abstract:'Patient abstract',chunk:'Source passage'};
  function home(s){
    if(s.smart)return '';
    return `<section class="card askHome"><div class="heading"><h2>${icon('sparkle',20)}Ask all patients</h2>${tag('Library excluded')}</div>
      <form id="population"><input name="question" maxlength="1200" required autocomplete="off" aria-label="Question about all patients" placeholder="Which patients have a documented allergy?" value="${e(s.query)}"><button class="primary">Find evidence ${icon('arrow',16)}</button></form>
      <small>Search the indexed charts, then review the sources before asking OpenRouter.</small></section>`;
  }
  const tokens=s=>(s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])
    .map(w=>w.replace(/ies$/,'y').replace(/s$/,''));
  const filler=new Set(tokens('a the of an my which what how are is about i who have has this patients records reported documented the for during to in from was had any of at mention show chart find did do and or record most last first with when why on patient history there were that'));
  function context(x){
    if(!mention(x))return x;
    // Preserve the untouched text and offsets in targets for source selection.
    // Only the reviewed model input receives the explicitly separate labels.
    const labels=`AI labels · subject ${x.subject||'unclear'} · assertion ${x.assertion||'unclear'} · focus “${x.focus}”`;
    return {...x,text:labels+'\nSource quote · '+x.text};
  }
  // For an explicit single measurement and month, keep unrelated tests and
  // other dates out of the model prompt. Keep the full ranking visible.
  function relevant(entries,question){
    const q=question.toLowerCase();
    const names='january february march april may june july august september october november december'.split(' ');
    if(/\b(compare|vs|versus|before|after|since|between|until|change|changed|trend|through|from|to|or|and|prior|earlier|later|previous|first|last)\b/.test(q))return entries;
    const dates=q.match(/\b(?:19|20)\d\d(?:-\d\d(?:-\d\d)?)?\b/g)||[];
    if(dates.length!==1)return entries;
    const month=names.findIndex(x=>q.includes(x+' '+dates[0]));
    const date=month<0?dates[0]:dates[0]+'-'+String(month+1).padStart(2,'0');
    const dated=entries.filter(x=>x.date?.startsWith(date)||x.text.includes(date));
    if(!dated.length)return [];
    const exact=dated.filter(x=>{
      const name=x.text.split(' — ')[0].trim().toLowerCase();
      return x.kind==='Observation'&&name.length>3&&x.text.includes(' — ')&&q.includes(name);
    });
    return exact.length?exact:dated;
  }
  // Resolve explicit clinical intent against the same patient snapshot used for ranking.
  // A same-day observation is not, by itself, evidence that two tests belong together.
  const allergy=/\ballerg(?:y|ies|ic|ens?|yintolerance)\b/i;
  const infarction=/\b(?:heart attacks?|myocardial infarct(?:ion)?s?|STEMI|NSTEMI)\b/i;
  const stroke=/\b(?:strokes?|cerebrovascular accidents?|cerebral infarction)\b/i;
  const useAction=/\b(?:tr(?:y|ied)|tak(?:e|en|ing)|took|start(?:ed)?|stop(?:ped)?|discontinu(?:e|ed)|pick(?:ed)? up|quit)\b/i;
  const medicationHistory=q=>!allergy.test(q)&&/\b(?:meds?|medicines?|medications?|pills?|drugs?|prescriptions?)\b/i.test(q)&&useAction.test(q);
  function searchText(question){
    if(infarction.test(question))return question.replace(infarction,'myocardial infarction heart attack');
    // Orders, reported use and missed pickups often use different vocabulary.
    // Expand retrieval only. The reranker and answer model keep the question.
    return medicationHistory(question)?
      question+' medicine medication prescription prescribed pharmacy refill took taking stopped discontinued picked':question;
  }

  // A ranked source identifies a document, not necessarily the best passage
  // in it. Revisit the indexed spans on the same version of that document.
  // Keep source identities separate even for repeated or conflicting notes.
  const broad=new Set(tokens('notes reports tests testing visit visits results log after before between follow up checkup care each next year days time once twice one two change changed tell remember want need get got give say see someone things actually following mention mentioned information documents summary review patient clinical symptoms treatment'));
  const words=text=>tokens(text.replace(/\bx[\s-]?ray/gi,'xray')).filter(w=>w.length>1&&!filler.has(w)&&!broad.has(w)&&!(/^\d+$/.test(w)));
  // A longitudinal question may use different words for an intervention, its
  // delivery and its outcome. Require shared concepts or a distinctive anchor
  // in a ranked passage. Temporal proximity alone is insufficient.
  const course=/\b(?:before|after(?:ward)?s?|later|next|then|since|still|originally|history|follow[- ]?up|changed?|improv\w*|recover\w*|stop\w*|quit|ended?|kept|continu\w*)\b/i;
  const medication=/\b(?:meds?|medicin\w*|medication\w*|drug\w*|dose\w*|tablet\w*|pill\w*|capsule\w*|prescri\w*|pharmac\w*|dispens\w*|refill\w*|pick[- ]?up|spray\w*|mg)\b/i;
  const themes=[
    medication,
    /\b(?:therap\w*|rehab\w*|sessions?|exercis\w*|stretch\w*|strengthen\w*|mobility|functional|range of motion)\b/i,
    /\b(?:device\w*|equipment|machine\w*|fitting\w*|appliance\w*|mask\w*)\b/i,
    /\b(?:appointment\w*|schedul\w*|cancel\w*|visits?|attend\w*)\b/i
  ];
  function relatedNotes(question,ranked,selected,add){
    const medHistory=medicationHistory(question);
    if(!medHistory&&(!course.test(question)||!/\b(?:and|why|how|whether|compare|history|since)\b/i.test(question)))return;
    const narrative=n=>['DocumentReference','Composition','ClinicalImpression'].includes(n.type)&&n.chunks?.length;
    const anchors=[...selected.keys()].filter(narrative);
    const anchorText=anchors.slice(0,4).map(n=>n.body.slice(0,1600)).join(' ');
    const common=/^(?:patient|report\w*|clinic\w*|visit\w*|record\w*|recent\w*|month\w*|week\w*|return\w*|review\w*|continue\w*|because|before|after|state\w*|other|without|still|start\w*|about|their|during|noted|remain\w*|difficulty|routine\w*|available|normal|different|problem\w*)$/;
    const clues=new Set(words(anchorText).filter(t=>t.length>=6&&!common.test(t)));
    const related=themes.filter(t=>t.test(question)||t.test(anchorText));
    let left=3;
    for(const [n] of [...ranked].slice(0,10)){
      if(!narrative(n)||selected.has(n))continue;
      // A family member's experience cannot be the only connection to
      // the patient's treatment. Keep the full original quote if selected.
      const family=/\b(?:mother|father|parent|sister|brother|sibling|daughter|son|family|relative)s?\b/i;
      const text=n.body.slice(0,1600).split(/[.!?\n]/).filter(s=>family.test(question)||!family.test(s)).join(' ');
      // Shared symptoms alone do not connect a follow-up to medication use.
      if(medHistory&&!medication.test(text)&&!useAction.test(text))continue;
      if(!words(text).some(w=>clues.has(w))&&!related.some(t=>t.test(text)))continue;
      add(n,'Related language in a ranked note');
      if(!--left)break;
    }
  }
  function procedureContext(g,key,current){
    const procedure=g.nodes.get(key);
    if(!current(procedure)||procedure.type!=='Procedure'||procedure.r.status!=='completed')throw Error('context');
    const visits=new Set(procedure.visits.filter(current));
    for(const visit of g.visits){
      const refs=visit.r.reasonReference;
      if(current(visit)&&Array.isArray(refs)&&refs.some(ref=>ChartGraph.ref(ref,'Procedure')===key))visits.add(visit);
    }
    const episode=new Set([procedure]);
    for(const visit of visits)for(const source of visit.linked){
      if(current(source)&&source.chunks?.length)episode.add(source);
    }
    return episode;
  }
  function sourceEvidence(state,g,question,register,current,inPeriod,factTarget,options){
    const medHistory=medicationHistory(question);
    const terms=new Set(words(question).filter(t=>!medHistory||!useAction.test(t)));
    if(!terms.size&&!options.episode)return false;
    const topic=allergy.test(question)?allergy:null;
    const matches=text=>words(text).some(t=>terms.has(t))||!!topic?.test(text)||medHistory&&medication.test(text);
    const allowed=n=>current(n)&&inPeriod(n)&&n.type!=='Patient';
    const ranked=new Map(),selected=new Map(),derived=new Map();
    function support(h,record,targets,extra){
      for(const t of targets){
        const source=g.nodes.get(t.source);
        if(!allowed(source)||options.episode&&!options.episode.has(source))continue;
        if(!derived.has(source))derived.set(source,new Map());
        const entries=derived.get(source);
        if(!entries.has(t.index)){
          entries.set(t.index,{target:t,origin:Views.atlasLabel(record),priority:record.kind==='fact'?-2:-1,extra});
          // Keep the search explanation separate from answer-model input.
          (state.atlasRoutes??=new Map()).set(t.index,{text:record.text,bundle:h.bundle});
        }
        if(!ranked.has(source))ranked.set(source,h);
      }
    }
    for(const {h,indices} of state.list){
      const n=g.nodes.get(h.bundle);
      // The extracted entity or a relationship can be the only occurrence
      // of the query term. Check the date and ownership of each cited source
      // individually, including evidence outside the anchor document.
      const record=g.atlas?.get(h.rid);
      if(record&&matches(record.text)){
        support(h,record,indices.map(i=>state.targets[i]),false);
      }
      if(!allowed(n)||!indices.some(i=>{
        const t=state.targets[i],owner=g.nodes.get(t.source);
        return current(owner)&&t.version===owner.row.current;
      }))continue;
      ranked.set(n,h);
      // The top item in a source bundle may be its original text. Its
      // extracted facts remain reachable through the source → claim edges.
      // Only follow an explicit link with matching terms. An unrelated
      // sentence elsewhere on the same date is insufficient.
      if(options.expand!==false&&n.derived&&!derived.has(n)){
        const related=n.derived.filter(r=>matches(r.text));
        const best=['fact','cell','abstract'].find(k=>related.some(r=>r.kind===k));
        for(const r of related.filter(r=>r.kind===best)){
          const targets=r.items.filter(x=>x.text.length<=4096).map(factTarget);
          support(h,r,targets,true);
        }
      }
    }
    // Match the title and the source text independently. The title can
    // identify a test, but a title on its own is never a report finding.
    const relevant=n=>((!medHistory||n.type!=='Encounter')&&matches([n.title,n.reason].filter(Boolean).join(' ')))||
      (n.chunks||[]).some(c=>matches(n.body.slice(c.start,c.end)))||
      n.facts.some(f=>!f.ai&&(matches(f.text)||topic&&f.category==='allergies'));
    if(options.episode){
      for(const n of options.episode){
        if(!allowed(n)||(!ranked.has(n)&&options.expand===false))continue;
        selected.set(n,n.key===options.anchor?'Selected procedure':'Visit linked to procedure');
      }
      if(!selected.size){state.evidence=[];state.notice='No matching records for this procedure.';return true;}
    }else{
      for(const n of ranked.keys())if(derived.has(n)||relevant(n))selected.set(n,'Source match');
      if(!options.pilot&&options.expand!==false&&!topic){
        relatedNotes(question,ranked,selected,(n,route)=>selected.set(n,route));
      }
      if(!selected.size)return false;
    }

    if(!options.episode&&options.expand!==false){
      // Expand only explicit clinical relationships. A shared date, an
      // adjacent visit or an abstract does not establish a common diagnosis.
      const byId=new Map(g.records.map(r=>[r.id,r.source]));
      const conditions=new Set(),visits=new Set();
      const add=(n,route)=>{if(allowed(n)&&!selected.has(n))selected.set(n,route);};
      for(const n of selected.keys()){
        if(selected.get(n)==='Related language in a ranked note')continue;
        if(n.type==='Condition')conditions.add(n);
        if(n.type==='Encounter')visits.add(n);
        for(const v of n.visits)if(allowed(v))visits.add(v);
        for(const id of n.record?.edges.conditions||[]){
          const condition=byId.get(id);
          if(current(condition))conditions.add(condition);
        }
      }
      // Follow an explicit note → visit → single diagnosis path. Multiple
      // diagnoses at the same visit cannot identify the topic of the note.
      if(!options.pilot)for(const visit of visits){
        const links=[...new Set(visit.record?.edges.conditions||[])];
        const condition=links.length===1&&byId.get(links[0]);
        if(current(condition))conditions.add(condition);
      }
      for(const condition of conditions){
        for(const id of condition.record?.edges.related||[]){
          const related=byId.get(id);
          if(!allowed(related))continue;
          if(related.type==='CarePlan')add(related,'Plan linked to diagnosis');
          if(related.type==='Encounter'&&related.record.edges.conditions.length===1)visits.add(related);
        }
      }
      for(const visit of visits){
        for(const n of visit.linked){
          if(!allowed(n)||!n.chunks?.length)continue;
          if(relevant(n))add(n,'Matching passage at linked visit');
          // A shared diagnosis alone does not indicate medication use.
          else if(!medHistory&&visit.record.edges.conditions?.length===1&&
            conditions.has(byId.get(visit.record.edges.conditions[0]))&&
            ['DocumentReference','Composition','ClinicalImpression'].includes(n.type)){
            add(n,'Note at visit linked to diagnosis');
          }
        }
      }
    }
    const rows=[];
    for(const [n,origin] of selected){
      // Keep the original offsets and citation IDs. A summary is a retrieval
      // path, never independent corroboration of the claims in its source.
      if(derived.has(n)){
        rows.push(...derived.get(n).values());
        continue;
      }
      const chunks=n.chunks||[],hit=ranked.get(n);
      const passages=chunks.map(c=>({start:c.start,end:c.end,text:n.body.slice(c.start,c.end)}));
      const matched=passages.filter(p=>matches(p.text));
      const first=passages.find(p=>hit?.evidence.some(x=>x.source===n.key&&x.start>=p.start&&x.start<p.end));
      // Include the adjacent continuation of a short multi-part report. The
      // section with the plan or result can use different words from the history.
      const spans=[...new Set([...matched,first,...(passages.length<=3?passages:[])].filter(Boolean))];
      if(passages.length&&!spans.length)spans.push(passages[0]);
      for(const p of spans.slice(0,3)){
        const fields=n.spans.filter(x=>x.start<p.end&&x.end>p.start);
        const target=register({...p,source:n.key,id:n.key,version:n.row.current,date:n.date,kind:n.kind,
          paths:fields.map(x=>x.path)},state.scope,g.patient.title);
        const extra=!hit?.evidence.some(x=>x.source===n.key&&x.start===p.start&&x.end===p.end);
        rows.push({target,origin,extra,priority:matched.includes(p)?0:1});
      }
      if(spans.length)continue;
      if(n.type==='Encounter'){
        const text=[n.title,n.reason,n.who,n.state].filter(Boolean).join(' · ');
        const target=register({source:n.key,id:n.key,version:n.row.current,date:n.date,kind:n.kind,text},state.scope,g.patient.title);
        rows.push({target,origin,priority:2});
      }else{
        for(const f of n.facts){
          if(f.ai||f.start!=null||!inPeriod(f))continue;
          rows.push({target:factTarget(f),origin,priority:n.type==='CarePlan'||n.type==='Condition'?1:2});
        }
      }
    }
    if(!rows.length&&!options.episode)return false;
    rows.sort((a,b)=>a.priority-b.priority);
    const chosen=rows.filter(({target:t})=>t.text&&t.text.length<=4096);
    state.evidence=WikiAnswers.combine([chosen.map(({target,origin,extra})=>({...context(target),origin,extra:!!extra}))]);
    state.directEvidence=true;
    return true;
  }
  function chartEvidence(state,g,question,register,options){
    const {scope,targets}=state;
    const period=Measurements.period(question);
    const tests=Measurements.identities(question);
    const samePanel=/\b(?:same (?:lab |blood |lipid )?(?:panel|report)|panel|other (?:tests|measurements|results) (?:in|on|from|with))\b/i.test(question)&&
      /\b(?:other|also|else|together|same|included|alongside|belong|grouped|part of|which tests|what tests|what measurements)\b/i.test(question);
    const current=n=>n&&n.owner===scope&&g.nodes.get(n.key)===n&&!n.inactive&&n.r.status!=='cancelled';
    const inPeriod=x=>!period||x.date?.startsWith(period);
    const empty=message=>{state.notice=message;state.evidence=[];};
    const select=items=>{state.evidence=WikiAnswers.combine([items.map(context)]);};
    const factTarget=f=>{
      const n=f.source;
      return register({source:n.key,id:f.id,kind:n.kind,date:f.date,text:f.text,version:n.row.current,
        category:f.category,paths:f.paths,start:f.start,end:f.end,ai:f.ai,model:f.model,focus:f.focus,
        assertion:f.assertion,subject:f.subject},scope,g.patient.title);
    };
    if(options.anchor!=null){
      const episode=procedureContext(g,options.anchor,current);
      return sourceEvidence(state,g,question,register,current,inPeriod,factTarget,{...options,episode});
    }
    const observation=f=>f.category==='results'&&!f.ai&&f.start==null&&f.source.type==='Observation'&&current(f.source);
    const all=g.buckets.results.filter(observation);
    const dateLabel=period?' for '+period:'';
    const noMatch=what=>empty('I couldn’t find '+what+dateLabel+' in the available records. Other matches may refer to a different test or date.');
    if(/\b(?:non[\s‑–—-]*hdl|vldl|very[ -]low[ -]density|ratio|ldl\s*\/\s*hdl|hdl\s*\/\s*ldl)\b/i.test(question)){
      return empty('This search cannot reliably identify that measurement or ratio. Open the original report to check its exact label and units.');
    }
    if(samePanel&&tests.length!==1){
      return empty('Name one test from the panel and its date to find the other results linked to that report.');
    }
    const prose=/\b(notes?|narratives?|documents?|summar(?:y|ies)|letters?)\b/i.test(question);
    if(tests.length&&(samePanel||!prose||options.legacy)){
      const matches=tests.map(test=>all.filter(f=>Measurements.matchesTest(test,f.source.r)&&inPeriod(f)));
      const missing=matches.findIndex(items=>!items.length);
      if(missing>=0)return noMatch('a result for '+tests[missing]);
      // The ranked packet can miss an exact code/date match on a long chart.
      // Keep the graph lookup visible independently of the keyword/vector list.
      const selected=new Set(matches.flat());
      const chosen=all.filter(f=>selected.has(f));
      if(!samePanel&&/\b(?:which|what)\s+(?:office |lab |clinical )?(?:visit|encounter)\b/i.test(question)){
        if(chosen.length!==1)return empty('Add the date and name of one result to find its linked visit.');
        const n=chosen[0].source;
        const visits=[...new Set([...n.visits,...n.reports.filter(current).flatMap(r=>r.visits)])].filter(current);
        if(visits.length!==1)return empty('This result has no single confirmed visit. Open the report to check the source links.');
        const v=visits[0];
        const encounter=register({source:v.key,id:v.key,kind:v.kind,date:v.date,version:v.row.current,
          text:[v.title,v.reason,v.who,v.state].filter(Boolean).join(' · ')},scope,g.patient.title);
        select([factTarget(chosen[0]),encounter]);
        state.visit=v.key;
        return;
      }
      if(!samePanel){
        select(chosen.slice(0,20).map(factTarget));
        state.matched=chosen.length;
        return;
      }
      if(chosen.length!==1)return empty('More than one result matches this test. Add an exact date to identify a single panel.');
      const anchor=chosen[0],node=anchor.source;
      const reports=[...new Set(node.reports.filter(r=>current(r)&&r.type==='DiagnosticReport'&&r.results.includes(node)))];
      if(!reports.length)return empty('That result has no available report link. Tests on the same date may belong to another panel.');
      if(reports.length!==1)return empty('Several reports link to this result. Open the result and choose the report to inspect.');
      const report=reports[0];
      const others=[...new Set(report.results)].filter(n=>n!==node&&current(n)&&n.reports.includes(report))
        .map(n=>n.facts.find(observation)).filter(Boolean);
      if(!others.length)return empty('The report has no other available linked measurements. Some results may be missing.');
      // Match the exact row that the server can verify. A report with narrative text
      // is stored as a source passage, while an empty-body report has a metadata row.
      const chunk=report.chunks?.[0];
      const r={source:report.key,id:report.key,date:report.date,version:report.row.current,kind:report.kind,
        text:[report.title,report.reason,report.who,report.state].filter(Boolean).join(' · ')};
      if(chunk)Object.assign(r,{start:chunk.start,end:chunk.end,text:report.body.slice(chunk.start,chunk.end)});
      const graphRows=[factTarget(anchor),register(r,scope,g.patient.title),...others.slice(0,18).map(factTarget)];
      if(graphRows.some(t=>!t.text||t.text.length>4096))return empty('A result is too long for a reliable preview. Open the report to inspect it.');
      select(graphRows);
      if(state.evidence.length!==graphRows.length)return empty('These results exceed the answer limit. Open the report to review the whole panel.');
      const [first,second,...rest]=state.evidence;
      const ranked=new Set(state.data.hits.map(h=>h.bundle));
      state.panel={anchor:first,report:second,others:rest,title:report.title,anchorTitle:node.title,
        linkedOnly:rest.filter(t=>!ranked.has(t.source)).length,
        truncated:others.length>rest.length,partial:report.results.length<(report.r.result?.length||0)||others.length<new Set(report.results).size-1};
      return;
    }

    // Keep only topic-specific evidence when common words collide, e.g. "heart
    // attack" and "heart rate". Preserve all ranked records for manual checking.
    const matcher=allergy.test(question)?allergy:infarction.test(question)?infarction:stroke.test(question)?stroke:null;
    if(!options.legacy&&(!matcher||matcher===allergy)&&
      sourceEvidence(state,g,question,register,current,inPeriod,factTarget,options))return;
    if(matcher){
      const phrase=matcher===allergy?'allergy information':matcher===stroke?'a mention of stroke':'a mention of heart attack or myocardial infarction';
      const matches=x=>matcher.test(x.text)||(matcher===allergy&&x.category==='allergies');
      const linked=new Set(state.list.filter(({record})=>record&&matches(record)).flatMap(({indices})=>indices));
      const candidates=targets.filter(x=>(matches(x)||linked.has(x.index))&&inPeriod(x)&&(x.category||x.start!=null)&&current(g.nodes.get(x.source)));
      const found=new Set(candidates.map(x=>x.id));
      for(const f of g.facts){
        if(candidates.length>=20)break;
        if(matches(f)&&inPeriod(f)&&current(f.source)&&!found.has(f.id))candidates.push(factTarget(f));
      }
      select(candidates.slice(0,20));
      if(!state.evidence.length)empty('I couldn’t find '+phrase+dateLabel+' in these records. Missing information cannot rule anything out.');
      return;
    }
    // Never silently transfer an unrelated collection of vector neighbors.
    if(!state.directEvidence)return empty('No direct evidence found. Check the related records below or try another term.');
    state.evidence=state.evidence.filter(t=>inPeriod(t)&&current(g.nodes.get(t.source)));
    if(!state.evidence.length)noMatch('matching evidence');
  }
  function build(data,scope,question='',chart=null,options={}){
    const labels=new Map(),groups=new Map(),targets=[],byKey=new Map();
    const terms=new Set(tokens(question).filter(w=>w.length>1&&!filler.has(w)));
    function register(x,pid,name){
      if(!labels.has(pid))labels.set(pid,'P'+(labels.size+1));
      const alias=labels.get(pid);
      const key=JSON.stringify([pid,x.source,x.version,x.id,x.start,x.end,x.focus,x.subject,x.assertion,x.category]);
      let target=byKey.get(key);
      if(!target){
        target={...x,key,alias,patient:pid,name:name||pid,index:targets.length};
        targets.push(target);byKey.set(key,target);
      }
      return target;
    }
    const list=[];
    for(const h of data.hits){
      if(scope===null?!h.pid:h.pid!==scope)continue;
      const pid=h.pid;
      const derived=h.rid?.startsWith('ta:');
      if(derived&&chart&&!ChartGraph.currentAtlasHit(chart,h))continue;
      const entries=h.evidence.filter(x=>x.text&&(derived?x.text.length<=4096:x.text.length<2000));
      if(!entries.length)continue;
      const indices=[];
      for(const x of entries){
        // One sentence may support several distinct mentions. A document can
        // also have several unannotated passages with the same source ID.
        const target=register(x,pid,h.name);
        indices.push(target.index);
      }
      list.push({h,indices,record:derived&&chart?.atlas?.get(h.rid)});
      if(scope==='')continue;
      if(!groups.has(pid))groups.set(pid,new Map());
      const group=groups.get(pid);
      const matches=text=>tokens(text).some(w=>terms.has(w));
      const generatedMatch=derived&&matches(h.body);
      for(const i of indices){
        const t=targets[i];
        if(h.kind==='abstract'&&!derived)continue;
        // Titles alone provide no clinical evidence. Use an original passage
        // when there are no more specific linked entries for that passage.
        const document=h.kind==='chunk'&&t.id===t.source;
        if(document&&(t.start==null||indices.length>1))continue;
        const visit=h.kind==='cell'&&t.id===t.source;
        const matched=generatedMatch||matches([t.text,t.kind,t.category].filter(Boolean).join(' '));
        if(visit&&!matched)continue;
        const direct=h.kind==='fact';
        const specific=mention(t)?matches(t.focus):direct&&t.start==null;
        const priority=(matched?10:0)+(specific?2:0)+(visit?0:document?1:direct?3:2);
        if(!group.has(i)||priority>group.get(i).priority)group.set(i,{target:t,priority});
      }
    }
    // Keep retrieval rank within each priority, then balance the patient groups.
    // When a direct match exists, do not send unrelated neighbors just
    // because the chart was represented in a broad vector candidate set.
    const directEvidence=[...groups.values()].some(g=>[...g.values()].some(x=>x.priority>=10));
    const all=[...groups.values()].map(g=>[...g.values()]
      .filter(x=>!directEvidence||x.priority>=10)
      .sort((a,b)=>b.priority-a.priority)
      .slice(0,scope===null?6:20).map(({target})=>context(target)));
    const combined=WikiAnswers.combine(all);
    const evidence=scope?relevant(combined,question):combined;
    const state={targets,evidence,list,scope,data,labels,directEvidence};
    if(chart&&scope&&chart.patient?.key===scope){
      chartEvidence(state,chart,question,register,options);
      const ranked=new Set(state.list.map(({h})=>h.bundle));
      const selected=new Set(state.evidence.map(t=>t.source));
      state.retrieval={ranked:ranked.size,selected:selected.size,excerpts:state.evidence.length,
        outsideRanked:[...selected].filter(k=>!ranked.has(k)).length,
        linked:state.evidence.filter(t=>t.origin&&t.origin!=='Source match'&&t.origin!=='Related language in a ranked note').length,
        ...(!options.pilot&&{backfilled:state.evidence.filter(t=>t.origin==='Related language in a ranked note').length}),
        additionalPassages:state.evidence.filter(t=>t.extra).length};
    }
    return state;
  }
  function cite(t,label,cl='inline'){
    return button('evidence',label,cl,String(t.index),'title="Open highlighted source"');
  }
  function rankingLabel(data){
    if(!data.reranked)return data.hits.length>1?' · Original order (reranker unavailable)':'';
    return ' · Reranked on this device with MiniLM'+(data.tiered&&data.hits.length>5?' (first five and remaining sources ranked separately)':'');
  }
  function summary(state){
    if(!state.scope)return '';
    if(state.notice)return `<section class="card evidenceSummary" role="status"><h2>No confirmed match</h2><p>${e(state.notice)}</p></section>`;
    const rows=state.evidence;
    if(!rows.length)return '';
    const positions=new Map(state.data.hits.map((h,i)=>[h.bundle,{rank:i+1,prior:h.priorRank,route:h.via}]));
    const preview=(x,i)=>cite(x,entryContent(state.targets[x.index],x.kind,'['+(i+1)+'] '),'entry fact');
    const panel=state.panel;
    const origin=x=>{
      const hit=positions.get(state.atlasRoutes?.get(x.index)?.bundle||x.source);
      if(hit)return 'Rank '+(state.data.reranked?hit.prior+' → ':'')+hit.rank+' · '+hit.route+
        (x.extra?' · Additional passage':'')+(x.origin&&x.origin!=='Source match'?' · '+x.origin:'');
      if(panel&&x===panel.report)return 'Report reference';
      if(panel&&panel.others.includes(x))return 'Linked by report only';
      return x.origin||'Chart lookup';
    };
    const trail=`<details class="evidenceTrail"><summary>How the evidence was found</summary>
      <p>${state.data.semantic?'Keyword and BGE semantic search ranked':'Keyword search ranked'} ${positions.size} source record${positions.size===1?'':'s'} from this chart.${state.data.reranked?' MiniLM scored each source together with your question. Ranks show the original position → reranked position.':''}${panel?
      ' The test and date identified one observation. Its panel report explicitly references each other test below. '+panel.linkedOnly+' of '+panel.others.length+' other results came from outside the ranked list.':
      ' The preview keeps evidence matching the requested topic or date. A chart lookup can add exact matches beyond the ranked list.'}</p>
      <ol class="evidencePrompt">${rows.map(x=>{
        const route=state.atlasRoutes?.get(x.index);
        const explanation=route?`<details><summary>Generated search match</summary>${e(route.text)}<p>The answer model receives the quoted source below.</p></details>`:'';
        return `<li>${explanation}${cite(x,e(x.text))}<br><small>${e(origin(x))} · ${e(x.source)}</small></li>`;
      }).join('')}</ol>
      </details>`;
    if(panel){
      const {anchor,report,others}=panel;
      return `<section class="card evidenceSummary">
        <div class="heading"><h2>Other tests on the same panel</h2>${tag(Views.dt(anchor.date))}</div>
        <div class="evidencePath">${cite(anchor,e(panel.anchorTitle)+' [1]')} → ${cite(report,e(panel.title)+' [2]')} → ${others.length} linked result${others.length===1?'':'s'}</div>
        <div class="evidenceResults">${others.map((x,i)=>preview(x,i+2)).join('')}</div>
        ${panel.truncated||panel.partial?'<p>Showing available linked results within the 20-source limit. Check the report for additional entries.</p>':''}
        ${trail}</section>`;
    }
    return `<section class="card evidenceSummary">
      <div class="heading"><h2>${state.visit?'Result and linked visit':'Matching evidence'}</h2>${tag(rows.length+' selected')}</div>
      ${state.visit?'<p>The source links this result to the visit. It may not explain why the test was ordered.</p>':''}
      <div class="evidenceResults">${rows.slice(0,2).map(preview).join('')}</div>
      ${rows.length>2?`<details><summary>Show ${rows.length-2} more selected excerpts</summary>${rows.slice(2).map((x,i)=>preview(x,i+2)).join('')}</details>`:''}
      ${state.matched>rows.length?'<small>Only the most recent matching results that fit the answer limit are included.</small>':''}
      ${trail}</section>`;
  }
  function listHTML(state,filter=''){
    const records=state.list.filter(r=>!filter||r.h.kind===filter);
    const kinds=state.list.some(r=>r.h.rid?.startsWith('ta:'))?{...names,cell:'Narratives and summaries',abstract:'Abstracts'}:names;
    const html=`<div class="heading"><h2>Retrieved records</h2><select id="record-filter" aria-label="Filter ranked records">
      <option value="">All types</option>${Object.entries(kinds).map(([k,n])=>`<option value="${k}" ${filter===k?'selected':''}>${n}</option>`).join('')}</select></div>`+
      (records.map(({h,indices,record})=>{
        const t=state.targets[indices[0]];
        const derived=h.rid?.startsWith('ta:');
        const title=derived?Views.atlasLabel(record||h):h.kind==='fact'?(mention(t)?'AI mention':t.start!=null?'Source excerpt':'Structured fact'):names[h.kind];
        return `<section class="card match"><div class="heading"><div>${h.pid?button('patient',e(t.name)+' '+icon('arrow',13),'inline',h.pid):'Library'} · ${e(title)}</div>${tag(e((state.data.reranked?'Rank '+h.priorRank+' → '+(state.data.hits.indexOf(h)+1)+' · ':'')+h.via))}</div>
          ${derived?'<p class="passage">'+e(h.body)+'</p><small>Generated from the original text below. Check the sources.</small>':''}
          ${h.kind==='chunk'&&t.start==null?'<p class="passage">'+e(h.body)+'</p>':''}
          ${indices.map(i=>{
            const x=state.targets[i];return cite(x,entryContent(x,x.kind),'entry fact');
          }).join('')}</section>`;
      }).join('')||Views.empty('No matching records in this selection.'));
    if(state.notice&&state.scope)return state.list.length?`<details class="card" ${filter?'open':''}><summary>Other search results · may be unrelated</summary>${html}</details>`:'';
    return html;
  }
  function form(state,question,open=false){
    if(!state.evidence.length||state.scope==='')return '';
    const saved=state.localModel||state.browserAI||state.keySaved===true&&!globalThis.Portal?.staticMode;
    const count=new Set(state.evidence.map(x=>x.patient)).size;
    return `<details class="card askBox answerOptions" ${open?'open':''}><summary>${icon('sparkle',18)} Ask AI about this evidence · ${state.localModel?'Local model · Qwen':'OpenRouter · free'}</summary>
      <p>${e(question)}</p><small>${state.evidence.length} excerpt${state.evidence.length===1?'':'s'} from ${count} chart${count===1?'':'s'}. ${state.panel?'The first result and its linked report establish which tests belong together.':'Check the selected excerpts for relevance.'} Matches can be incomplete.</small>
      <details id="review-answer" ${open?'open':''}><summary>Review ${state.evidence.length} source excerpt${state.evidence.length===1?'':'s'} before sending</summary>
      ${state.evidence.map((x,i)=>cite(x,entryContent(state.targets[x.index],[x.alias,x.name,x.kind].join(' · '),(i+1)+'. '),'entry fact')).join('')}
      <details><summary>View exact evidence text</summary><ol class="evidencePrompt">${state.evidence.map(x=>`<li>${e(x.date||'')} · ${e(x.kind)}<br>${e(x.text)}</li>`).join('')}</ol></details>
      </details>
      <div id="generated"><form id="generate"><p class="muted">Synthetic data only. ${state.localModel?'Generate answer uses a model on this computer. It receives your question and the numbered, dated evidence shown here.':'Generate answer sends the question, aliases, dates, source types, excerpts and any AI mention labels to OpenRouter and a free model provider. Names can occur in text. '+(state.browserAI?'Clearleaf will use the key in this tab.':saved?'Your local server will use your saved OpenRouter key.':'The browser uses this key for one request and does not save it.')}</p>
      <div class="generateLine">${saved?'':'<input type="password" aria-label="OpenRouter API key" placeholder="OpenRouter API key" autocomplete="off" spellcheck="false" required id="answer-key">'}<button class="primary">Generate answer</button></div>
      <div class="error" role="alert"></div></form></div></details>`;
  }
  // Give an exact, unique sentence its own link inside an already authorized
  // source span. The ranked row, preview, and all other claims keep their links.
  function claimTarget(state,number,text){
    const original=state.evidence[number-1],t=state.targets[original.index];
    // A sentence retrieves the whole document. Use the generated statement to
    // locate its supporting passage, without changing the source list or index.
    if(state.wholeNotes&&t&&original.text?.slice(t.start,t.end)===t.text&&globalThis.Intl?.Segmenter){
      const meaningful=s=>new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(w=>
        w.length>=4&&!/^(that|this|they|were|been|after|during|then|their|from|with|have|said|reported|patient|about|also|there|record|notes|noted|which|when|while|before|later)$/.test(w)));
      const wanted=meaningful(text);
      const parts=Array.from(new Intl.Segmenter('en',{granularity:'sentence'}).segment(original.text),x=>{
        const value=x.segment.trim(),start=x.index+x.segment.indexOf(value);
        const hits=[...meaningful(value)].filter(word=>wanted.has(word));
        return {start,end:start+value.length,hits};
      });
      const max=Math.max(0,...parts.map(p=>p.hits.length));
      const best=parts.findIndex(p=>p.hits.length===max);
      if(max>=2&&best!==-1){
        let {start,end}=parts[best];
        for(const j of [best-1,best+1]){
          const other=parts[j];
          if(other&&other.hits.some(w=>!parts[best].hits.includes(w))&&Math.max(end,other.end)-Math.min(start,other.start)<=650){
            start=Math.min(start,other.start);end=Math.max(end,other.end);
          }
        }
        if(start===t.start&&end===t.end)return original;
        const prior=state.targets.find(x=>x.claimOf===t.index&&x.start===start&&x.end===end);
        if(prior)return prior;
        const target={...t,id:t.source,claimOf:t.index,index:state.targets.length,start,end,text:original.text.slice(start,end)};
        state.targets.push(target);
        return target;
      }
    }
    if(!t||t.ai||!Number.isInteger(t.start)||t.end-t.start!==t.text.length||
      !text||text.length>=t.text.length||!globalThis.Intl?.Segmenter)return original;
    const at=t.text.indexOf(text);
    if(at<0||at!==t.text.lastIndexOf(text))return original;
    const sentences=[...new Intl.Segmenter('en',{granularity:'sentence'}).segment(t.text)];
    if(!sentences.some(x=>x.index===at)||!sentences.some(x=>x.index+x.segment.trimEnd().length===at+text.length))return original;
    const start=t.start+at,end=start+text.length;
    const prior=state.targets.find(x=>x.claimOf===t.index&&x.start===start&&x.end===end);
    if(prior)return prior;
    const target={...t,id:t.source,claimOf:t.index,index:state.targets.length,start,end,text};
    state.targets.push(target);
    return target;
  }
  function answer(state,claims){
    return `<div class="answer"><h3>Answer from the selected records</h3>${claims.map(c=>{
      const first=state.evidence[c.sources[0]-1];
        const label=state.scope?(first.date&&c.sources.length===1?e(first.date.slice(0,10))+' · ':''):button('patient',e(first.name),'inline',first.patient)+' · ';
        return `<p>${label}${e(c.text)} ${c.sources.map(i=>cite(claimTarget(state,i,c.text),'['+i+']','inline ref')).join(' ')}</p>`;
    }).join('')||'<p>There was insufficient evidence in these passages to answer the question.</p>'}
      <small>AI-generated. Verify each statement using its citations. Missing information does not rule out a condition.</small></div>`;
  }
  function agent(state,question){
    const rows=state.evidence;
    if(!state.scope||!rows.length||state.notice)return `<section class="card agent-card" role="status">${e(state.notice||'I couldn’t find enough information in this chart to answer that question.')}</section>`;
    const ready=state.localModel||state.browserAI||state.keySaved;
    const sourceList=rows.map((x,i)=>cite(x,entryContent(state.targets[x.index],x.kind,'['+(i+1)+'] '),'entry fact')).join('');
    return `<section class="card agent-card answerOptions"><div id="generated" aria-live="polite">
      <form id="generate">
        ${ready?'':'<h2>Connect to OpenRouter</h2><p class="muted">Use a one-time key to send your question and the selected complete fictional records to OpenRouter. Your key won’t be saved.</p>'}
        <div class="generateLine">${ready?'':'<input required id="answer-key" type="password" aria-label="One-time OpenRouter key" placeholder="One-time OpenRouter key" autocomplete="off" spellcheck="false">'}
          <button type="submit" class="primary">${ready?'Try again':'Send question'}</button></div>
        <div class="error" role="alert"></div>
      </form></div>
      ${state.wholeNotes&&state.omitted?'<p class="muted">Some matching records did not fit in this answer. Only complete records were included.</p>':''}
      <details><summary>Sources (${rows.length})</summary><small class="retrieval-info">Keyword search${state.semantic?' · BGE semantic search':' · Semantic search unavailable'}${state.reranked?' · MiniLM reranking':' · Reranking unavailable'}</small>${sourceList}</details>
    </section>`;
  }
  function agentAnswer(state,claims){
    if(!claims.length)return '<p>I couldn’t find enough information in this chart to answer that question.</p>';
    return `<h2>${icon('sparkle',18)}AI Agent</h2>${claims.map(c=>{
      const links=c.sources.map(i=>cite(claimTarget(state,i,c.text),'['+i+']','inline ref')).join(' ');
      return '<p>'+e(c.text)+' '+links+'</p>';
    }).join('')}<small>AI can make mistakes. Select a citation to check the original record.</small>`;
  }
  globalThis.AskView={build,home,form,answer,agent,agentAnswer,listHTML,summary,searchText,rankingLabel};
})();
