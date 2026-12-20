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
  function searchText(question){
    return infarction.test(question)?question.replace(infarction,'myocardial infarction heart attack'):question;
  }
  function chartEvidence(state,g,question,register){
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
    if(tests.length){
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
    if(matcher){
      const phrase=matcher===allergy?'allergy information':matcher===stroke?'a mention of stroke':'a mention of heart attack or myocardial infarction';
      const matches=x=>matcher.test(x.text)||(matcher===allergy&&x.category==='allergies');
      const candidates=targets.filter(x=>matches(x)&&inPeriod(x)&&(x.category||x.start!=null)&&current(g.nodes.get(x.source)));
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
  function build(data,scope,question='',chart=null){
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
      const entries=h.evidence.filter(x=>x.text&&x.text.length<2000);
      if(!entries.length)continue;
      const indices=[];
      for(const x of entries){
        // One sentence may support several distinct mentions. A document can
        // also have several unannotated passages with the same source ID.
        const target=register(x,pid,h.name);
        indices.push(target.index);
      }
      list.push({h,indices});
      if(scope==='')continue;
      if(!groups.has(pid))groups.set(pid,new Map());
      const group=groups.get(pid);
      for(const i of indices){
        const t=targets[i];
        if(h.kind==='abstract')continue;
        // Titles alone provide no clinical evidence. Use an original passage
        // when there are no more specific linked entries for that passage.
        const document=h.kind==='chunk'&&t.id===t.source;
        if(document&&(t.start==null||indices.length>1))continue;
        const visit=h.kind==='cell'&&t.id===t.source;
        const matches=text=>tokens(text).some(w=>terms.has(w));
        const matched=matches([t.text,t.kind,t.category].filter(Boolean).join(' '));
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
    if(chart&&scope&&chart.patient?.key===scope)chartEvidence(state,chart,question,register);
    return state;
  }
  function cite(t,label,cl='inline'){
    return button('evidence',label,cl,String(t.index),'title="Open highlighted source"');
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
      const hit=positions.get(x.source);
      if(hit)return 'Rank '+(state.data.reranked?hit.prior+' → ':'')+hit.rank+' · '+hit.route;
      if(panel&&x===panel.report)return 'Report reference';
      if(panel&&panel.others.includes(x))return 'Linked by report only';
      return 'Chart lookup';
    };
    const trail=`<details class="evidenceTrail"><summary>How the evidence was found</summary>
      <p>${state.data.semantic?'Keyword and BGE semantic search ranked':'Keyword search ranked'} ${positions.size} source record${positions.size===1?'':'s'} from this chart.${state.data.reranked?' MiniLM scored each source together with your question. Ranks show the original position → reranked position.':''}${panel?
      ' The test and date identified one observation. Its panel report explicitly references each other test below. '+panel.linkedOnly+' of '+panel.others.length+' other results came from outside the ranked list.':
      ' The preview keeps evidence matching the requested topic or date. A chart lookup can add exact matches beyond the ranked list.'}</p>
      <ol class="evidencePrompt">${rows.map(x=>`<li>${cite(x,e(x.text))}<br><small>${e(origin(x))} · ${e(x.source)}</small></li>`).join('')}</ol>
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
    const html=`<div class="heading"><h2>Retrieved records</h2><select id="record-filter" aria-label="Filter ranked records">
      <option value="">All types</option>${Object.entries(names).map(([k,n])=>`<option value="${k}" ${filter===k?'selected':''}>${n}</option>`).join('')}</select></div>`+
      (records.map(({h,indices})=>{
        const t=state.targets[indices[0]];
        const title=h.kind==='fact'?(mention(t)?'AI mention':t.start!=null?'Source excerpt':'Structured fact'):names[h.kind];
        return `<section class="card match"><div class="heading"><div>${h.pid?button('patient',e(t.name)+' '+icon('arrow',13),'inline',h.pid):'Library'} · ${e(title)}</div>${tag(e((state.data.reranked?'Rank '+h.priorRank+' → '+(state.data.hits.indexOf(h)+1)+' · ':'')+h.via))}</div>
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
  function answer(state,claims){
    return `<div class="answer"><h3>Answer from the selected records</h3>${claims.map(c=>{
      const first=state.evidence[c.sources[0]-1];
      return `<p>${button('patient',e(first.name),'inline',first.patient)} · ${e(c.text)} ${c.sources.map(i=>cite(state.evidence[i-1],'['+i+']','inline ref')).join(' ')}</p>`;
    }).join('')||'<p>There was insufficient evidence in these passages to answer the question.</p>'}
      <small>AI-generated. Verify each statement using its citations. Missing information does not rule out a condition.</small></div>`;
  }
  globalThis.AskView={build,home,form,answer,listHTML,summary,searchText};
})();
