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
  function build(data,scope,question=''){
    const labels=new Map(),groups=new Map(),targets=[],byKey=new Map();
    const terms=new Set(tokens(question).filter(w=>w.length>1&&!filler.has(w)));
    const list=[];
    for(const h of data.hits){
      if(scope===null?!h.pid:h.pid!==scope)continue;
      const pid=h.pid;
      if(!labels.has(pid))labels.set(pid,'P'+(labels.size+1));
      const alias=labels.get(pid);
      const entries=h.evidence.filter(x=>x.text&&x.text.length<2000);
      if(!entries.length)continue;
      const indices=[];
      for(const x of entries){
        // One sentence may support several distinct mentions. A document can
        // also have several unannotated passages with the same source ID.
        const key=JSON.stringify([pid,x.source,x.version,x.id,x.start,x.end,x.focus,x.subject,x.assertion,x.category]);
        let target=byKey.get(key);
        if(!target){
          target={...x,key,alias,patient:pid,name:h.name||pid,index:targets.length};
          targets.push(target);byKey.set(key,target);
        }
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
    return {targets,evidence,list,scope,data,labels,directEvidence};
  }
  function cite(t,label,cl='inline'){
    return button('evidence',label,cl,String(t.index),'title="Open highlighted source"');
  }
  function listHTML(state,filter=''){
    const records=state.list.filter(r=>!filter||r.h.kind===filter);
    return `<div class="heading"><h2>Retrieved records</h2><select id="record-filter" aria-label="Filter ranked records">
      <option value="">All types</option>${Object.entries(names).map(([k,n])=>`<option value="${k}" ${filter===k?'selected':''}>${n}</option>`).join('')}</select></div>`+
      (records.map(({h,indices})=>{
        const t=state.targets[indices[0]];
        const title=h.kind==='fact'?(mention(t)?'AI mention':t.start!=null?'Source excerpt':'Structured fact'):names[h.kind];
        return `<section class="card match"><div class="heading"><div>${h.pid?button('patient',e(t.name)+' '+icon('arrow',13),'inline',h.pid):'Library'} · ${e(title)}</div>${tag(e(h.via))}</div>
          ${h.kind==='chunk'&&t.start==null?'<p class="passage">'+e(h.body)+'</p>':''}
          ${indices.map(i=>{
            const x=state.targets[i];return cite(x,entryContent(x,x.kind),'entry fact');
          }).join('')}</section>`;
      }).join('')||Views.empty('No matching records in this selection.'));
  }
  function form(state,question,open=false){
    if(!state.evidence.length||state.scope==='')return '';
    const saved=state.localModel||state.browserAI||state.keySaved===true&&!globalThis.Portal?.staticMode;
    const count=new Set(state.evidence.map(x=>x.patient)).size;
    return `<section class="card askBox"><div class="heading"><h2>${icon('sparkle',21)}Ask AI</h2>${tag(state.localModel?'Local model · Qwen':'OpenRouter · free')}</div>
      <p>${e(question)}</p><small>${state.evidence.length} excerpt${state.evidence.length===1?'':'s'} from ${count} chart${count===1?'':'s'}. ${state.directEvidence?'Answer excerpts match a search term. Related results are listed below.':'Check these ranked excerpts for relevance.'} Matches can be incomplete.</small>
      <details id="review-answer" ${open?'open':''}><summary>Review ${state.evidence.length} source excerpt${state.evidence.length===1?'':'s'} before sending</summary>
      ${state.evidence.map((x,i)=>cite(x,entryContent(state.targets[x.index],[x.alias,x.name,x.kind].join(' · '),(i+1)+'. '),'entry fact')).join('')}
      </details>
      <div id="generated"><form id="generate"><p class="muted">Synthetic data only. ${state.localModel?'Generate answer uses a model on this computer. It receives your question and dated excerpts and selects a single supporting source.':'Generate answer sends the question, aliases, dates, source types, excerpts and any AI mention labels to OpenRouter and a free model provider. Names can occur in text. '+(state.browserAI?'Clearleaf will use the key in this tab.':saved?'Your local server will use your saved OpenRouter key.':'The browser uses this key for one request and does not save it.')}</p>
      <div class="generateLine">${saved?'':'<input type="password" aria-label="OpenRouter API key" placeholder="OpenRouter API key" autocomplete="off" spellcheck="false" required id="answer-key">'}<button class="primary">Generate answer</button></div>
      <div class="error" role="alert"></div></form></div></section>`;
  }
  function answer(state,claims){
    return `<div class="answer"><h3>Answer from the selected records</h3>${claims.map(c=>{
      const first=state.evidence[c.sources[0]-1];
      return `<p>${button('patient',e(first.name),'inline',first.patient)} · ${e(c.text)} ${c.sources.map(i=>cite(state.evidence[i-1],'['+i+']','inline ref')).join(' ')}</p>`;
    }).join('')||'<p>There was insufficient evidence in these passages to answer the question.</p>'}
      <small>AI-generated. Verify each statement using its citations. Missing information does not rule out a condition.</small></div>`;
  }
  globalThis.AskView={build,home,form,answer,listHTML};
})();
