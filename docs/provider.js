(() => {
  'use strict';
  // Slice the original text with the exact UTF-16 offsets used by retrieval.
  // Keep all note content as text nodes, including markup in the source.
  function fragments(text,matches=[],preview=false) {
    const spans = [...matches].sort((a,b) => a.start-b.start);
    const start = preview ? Math.max(0,(spans[0]?.start || 0)-70) : 0;
    const end = preview ? Math.min(text.length,start+360) : text.length;
    const parts = [];
    if (start) parts.push({text:'…'});
    let pos = start;
    for (const span of spans) {
      if (span.end <= pos || span.start >= end) continue;
      if (pos < span.start) parts.push({text:text.slice(pos,span.start)});
      parts.push({text:text.slice(Math.max(pos,span.start),Math.min(end,span.end)),mark:true});
      pos = Math.min(end,span.end);
    }
    if (pos < end) parts.push({text:text.slice(pos,end)});
    if (end < text.length) parts.push({text:'…'});
    return parts;
  }
  // A citation points to the same verified record as the search hit, but
  // the model may have used another sentence in that record. These marks
  // are navigation aids only. They cannot establish that a claim is true.
  function claimMatches(text,claim,fallback) {
    if(!claim || !text || !globalThis.Intl?.Segmenter) return fallback;
    const ignore=/^(also|about|after|before|been|could|date|dated|documented|during|from|given|have|noted|notes|patient|reported|said|that|their|then|there|they|this|were|when|which|while|with|would)$/;
    const datePattern=/\b\d{4}-\d{2}-\d{2}\b/g;
    const dates=new Set(claim.match(datePattern));
    // Tokenize a copy, never the original from which we take offsets.
    // Local negation only affects ranking. Reset it at clause boundaries.
    function terms(value) {
      const tokens=new Set();
      let negative=0;
      const words=value.toLowerCase().replace(datePattern,' ').match(/\d+(?:\.\d+)?|[\p{L}]+\d*|[,;.!?\n]/gu)||[];
      for(const word of words){
        if(/^(?:but|however|yet|except|[,;.!?\n])$/.test(word)){negative=0;continue;}
        if(/^(?:no|not|never|without|denies|denied|negative|absent)$/.test(word)){
          negative=5;continue;
        }
        if(!ignore.test(word) && (word.length>=4 || /^(?:bp|hr|rr|wbc|o2|spo2|lab|ed|\d)/.test(word)))
          tokens.add((negative?'!':'')+word);
        if(negative)negative--;
      }
      return tokens;
    }
    const wanted=terms(claim), candidates=[];
    const sentences=new Intl.Segmenter('en',{granularity:'sentence'});
    for(const {segment,index} of sentences.segment(text)){
      const value=segment.trim();
      if(!value)continue;
      const ownDates=value.match(datePattern)||[];
      if(dates.size && ownDates.length && !ownDates.some(d=>dates.has(d))) continue;
      const tokens=[...terms(value)];
      const hits=tokens.filter(w=>wanted.has(w));
      const negation=hits.some(w=>w.startsWith('!'));
      const conflict=tokens.some(w=>!wanted.has(w) && wanted.has(w.startsWith('!')?w.slice(1):'!'+w));
      if(conflict || (hits.length<2 && !negation) || !hits.some(w=>!/^[!]?\d/.test(w)))continue;
      const start=index+segment.indexOf(value);
      candidates.push({start,end:start+value.length,hits,score:hits.length+
        (negation?1:0)+(dates.size&&ownDates.length?2:0)});
    }
    const matches=[],seen=new Set();
    for(const {start,end,hits} of candidates.sort((a,b)=>b.score-a.score||a.start-b.start)){
      if(!hits.some(w=>!seen.has(w)))continue;
      hits.forEach(w=>seen.add(w));
      matches.push({start,end});
      if(matches.length===4)break;
    }
    return matches.length?matches.sort((a,b)=>a.start-b.start):fallback;
  }
  // Used both by the loopback server and the in-tab demo. Resolve against
  // the entire directory before ranking, never against the top search hits.
  function patientRouter(directory) {
    const tokens = text => [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map(m => ({
      word:m[0].normalize('NFD').replace(/\p{M}/gu,'').toLowerCase(),start:m.index,end:m.index+m[0].length
    }));
    const names = new Map();
    for (const {pid,name} of directory) {
      const words = tokens(name || '').map(t => t.word);
      if (words.length < 2) continue;
      if (!names.has(words[0])) names.set(words[0],[]);
      names.get(words[0]).push({words,pid,name});
    }
    return (question,pid='') => {
      const parts = tokens(question), hits = [];
      parts.forEach(({word,start},i) => {
        for (const person of names.get(word) || []) {
          if (person.words.every((w,j) => parts[i+j]?.word === w))
            hits.push({...person,start,end:parts[i+person.words.length-1].end});
        }
      });
      const normalized = parts.map(p => p.word).join(' ');
      const cohort = /\b(?:patients|people|cohort|population|everyone|everybody|others|all charts|across charts|anyone else)\b/.test(normalized);
      const lookup = normalized.match(/\b(?:tell me (?:more )?about|who is(?! \w+ing\b)|what do you know about|(?:patient|person) named|(?:chart|records?) for|(?:summary|overview) of) (.+)/)?.[1];
      const stop = error => ({error,evidence:[]});
      if (!hits.length) {
        // A person lookup that fails must not degrade into similarity search.
        const group = /^(?:(?:all|my|the|these|other|our) )*(?:patients|people|cohort|population|everyone|everybody)\b/.test(lookup);
        const selected = pid && /^(?:his|her|their|this patient|the patient|the selected patient)\b/.test(lookup);
        if (lookup && !group && !selected && (!cohort || /\b(?:or|and|with other|versus|vs|compared?)\b/.test(lookup)))
          return stop('unknown_patient');
        if (pid && cohort) return stop('mixed_scope');
        return {pid,question};
      }
      const person = hits[0];
      if (hits.some(h => h.pid !== person.pid)) return stop('ambiguous_patient');
      if (pid && pid !== person.pid) return stop('different_patient');
      if (cohort || /\b(?:versus|vs|compared? (?:to|with)|everyone else)\b/i.test(question))
        return stop('mixed_scope');
      let query = question;
      for (const {start,end} of hits.reverse()) query = query.slice(0,start)+'this patient'+query.slice(end);
      if (/\b(?:or|and)\s+this patient\b|\bthis patient\s+(?:or|and)\s+(?!(?:his|her|their|the|what|when|why|how|which|whether|show|list|summarize)\b)\p{L}+\s+\p{L}+/iu.test(query))
        return stop('ambiguous_patient');
      if (/^(?:please\s+)?(?:(?:tell me (?:more )?about|who is|what do you know about|what can you tell me about|summarize|(?:give me )?(?:a )?(?:summary|overview) of)\s+)?(?:patient\s+)?this patient(?:['’]s (?:chart|history|records))?[\s.?!]*$/i.test(query))
        query = 'Summarize this patient’s documented clinical history, including symptoms, conditions, medications, procedures, test results and follow-up. Mention gaps in the selected evidence.';
      return {pid:person.pid,name:person.name,question:query};
    };
  }
  // The two provider deployments use the same scope, including the list
  // page, eligibility of each source, and the data sent for inference.
  function filterSpec(filters={}) {
    const check = yes => { if (!yes) throw Object.assign(Error('Invalid filter'),{status:400}); };
    const allowed = ['name','kind','contains','from','to','selected','excluded'];
    check(filters && typeof filters==='object' && !Array.isArray(filters) &&
      Object.keys(filters).every(k => allowed.includes(k)));
    const {name='',kind='',contains='',from='',to='',selected,excluded} = filters;
    check([name,kind,contains].every(v => typeof v==='string' && v.length<=200));
    for (const value of [from,to]) {
      if (value==='') continue;
      check(typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value);
    }
    check(!(from && to && from>to) && !(selected!==undefined && excluded!==undefined));
    const people = selected===undefined ? excluded : selected;
    check(people===undefined || (Array.isArray(people) &&
      people.every(x => typeof x==='string' && /^Patient\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(x))));
    const ids = new Set(people);
    const terms = name.trim().toLowerCase().split(/\s+/);
    const text = contains.trim().toLowerCase();
    return {
      enabled: pid => selected===undefined ? !ids.has(pid) : ids.has(pid),
      named: g => terms.every(t => (g.name||'').toLowerCase().includes(t)),
      matches: doc => (!kind || (kind==='notes' ? !!doc.hasNote : doc.kind===kind)) &&
        (!(from || to) || (/^\d{4}-\d\d-\d\d$/.test(doc.date) && (!from || doc.date>=from) && (!to || doc.date<=to))) &&
        (!text || (doc.title||'').toLowerCase().includes(text) || doc.body.toLowerCase().includes(text)),
      allRecords: !(kind||text||from||to)
    };
  }
  function subset(graph,spec) {
    if (spec.allRecords) return graph;
    const documents = graph.documents.filter(spec.matches);
    const linked = new Set(documents.flatMap(d=>d.visits||[]));
    return {...graph,documents,visits:(graph.visits||[]).filter(v=>linked.has(v.id)),
      procedures:(graph.procedures||[]).filter(p=>documents.some(d=>d.id===p.id))};
  }
  function scopeCharts(charts,filters,pid='') {
    const spec=filterSpec(filters);
    return charts.filter(g=>(!pid || g.pid===pid) && spec.enabled(g.pid) && spec.named(g))
      .map(g=>subset(g,spec)).filter(g=>g.documents.length);
  }
  function directoryPage(charts,{q='',filters={},sort='name',desc=false,offset=0}={}) {
    if (!['name','latest','documents','visits','notes'].includes(sort) || typeof desc!=='boolean' ||
      !Number.isSafeInteger(offset) || offset<0) throw Object.assign(Error('Invalid page'),{status:400});
    const spec=filterSpec(filters), kinds=new Set(), items=[];
    const name = q && filterSpec({name:q});
    let patients=0,records=0,available=0;
    for (const graph of charts) {
      for(const d of graph.documents)if(d.kind)kinds.add(d.kind);
      if (!spec.named(graph) || name && !name.named(graph)) continue;
      const g=subset(graph,spec);
      if (!g.documents.length && !spec.allRecords) continue;
      const {pid}=g, enabled=spec.enabled(pid);
      const latest=g.documents.reduce((a,d)=>d.date>a?d.date:a,'');
      const notes=g.documents.filter(d=>d.hasNote).length;
      if(enabled){patients++;records+=g.documents.length;if(g.documents.length)available++;}
      items.push({pid,name:g.name,documents:g.documents.length,visits:g.visits?.length||0,notes,latest,enabled});
    }
    const compare=(a,b)=>typeof a==='number'?a-b:String(a||'').localeCompare(String(b||''));
    items.sort((a,b)=>(desc?-1:1)*compare(a[sort],b[sort]) ||
      compare(a.name,b.name) || compare(a.pid,b.pid));
    return {items:items.slice(offset,offset+30),total:items.length,kinds:[...kinds].sort(),patients,records,available};
  }

  // Retain lexical retrieval over the entire filtered set. On large scopes,
  // embed a bounded set of distinct passages for the semantic ranking, with
  // most slots going to BM25 hits and a remainder spread across the corpus.
  // Repeated readings of the same test share an embedding only, never text.
  function semanticBatch(question,rows,limit=128) {
    const unique=[...new Map(rows.map(r=>[r.text,r])).values()];
    if (unique.length<=limit) return {batch:rows,expand:v=>v,limited:false};
    const words=question.replace(/\b(the|if|and|from|that|this|any|did|do|a|an|on|in|or|all|which|who|what|was|were|when|why|please|show|find|records?|patients?|has|have|reported|notes?|for|to|about|with|of)\b/gi,' ');
    const pool=new Set(WikiSearch.keyword(words,unique).slice(0,Math.floor(limit*.8)));
    const stride=unique.length/(limit-pool.size);
    for (let p=0;p<unique.length&&pool.size<limit;p+=stride) pool.add(unique[Math.floor(p)]);
    for (const row of unique) {
      if (pool.size===limit) break;
      pool.add(row);
    }
    const batch=[...pool];
    return {batch,limited:true,expand(values){
      if(values?.length!==batch.length) return null;
      const scores=new Map(batch.map((r,i)=>[r.text,values[i]]));
      return rows.map(r=>scores.get(r.text)??-1);
    }};
  }

  function createDemo(histories,score,rerank,chartLoader) {
    const records = Array.isArray(histories) ? histories :
      [histories.patient,histories.atlas,histories.infection,...histories.population];
    const charts = records.map(({patient,resources}) => {
      const name=patient.name?.[0];
      return {...NoteGraph.build([patient,...resources],{structured:true}),
        name:name?.text || [...(name?.given||[]),name?.family].filter(Boolean).join(' ') || 'Name unavailable'};
    });
    const byId = new Map(charts.map(g => [g.pid,g]));
    if (byId.size!==charts.length) throw Error('Duplicate patient');
    const resolve = patientRouter(charts);
    // Keep only the most recently opened chart. Directory retrieval always
    // uses its own fixed panel, even after a larger chart has been opened.
    let expanded;
    async function chart(pid,signal) {
      if (!chartLoader) return byId.get(pid);
      if (expanded?.pid===pid) return expanded;
      const {patient,resources,warning} = await chartLoader(pid,signal);
      signal.throwIfAborted();
      const g=NoteGraph.build([patient,...resources],{structured:true});
      if (g.pid!==pid) throw Error('stale');
      expanded={...g,name:byId.get(pid).name,warning};
      return expanded;
    }
    return async (action,options,signal,key) => {
      signal.throwIfAborted();
      let {pid='',question,filters}=options;
      if (action === 'directory') return directoryPage(charts,options);
      if (pid !== '' && !byId.has(pid)) throw Error('unavailable');
      if (action === 'chart' && pid) return options.indexOnly ? byId.get(pid) : chart(pid,signal);
      if (action !== 'search' && action !== 'ask') throw Error('unavailable');
      const route = resolve(question,pid);
      if (route.error) return route;
      ({pid,question} = route);
      const graphs = scopeCharts(pid ? [options.pid ? await chart(pid,signal) : byId.get(pid)] : charts,filters,pid);
      if (!graphs.length) return {evidence:[],error:'empty_scope'};
      const rows = graphs.flatMap(g => NoteGraph.embeddingRows(g,NoteRAG.rows(g)));
      const pool=semanticBatch(question,rows);
      let scores = null;
      if (rows.length) try { scores = pool.expand(await score(question,pool.batch,signal)); } catch {}
      signal.throwIfAborted();
      const result = await NoteRAG.retrieve({question,graphs,scores,rerank,signal});
      signal.throwIfAborted();
      result.semantic = !!scores;
      result.limited = pool.limited;
      result.scope = pid;
      result.scopeName = route.name;
      const aliases = new Map(), allowed = new Map(graphs.map(g=>[g.pid,g]));
      for (const row of result.evidence) {
        const graph = allowed.get(row.patient);
        const record = graph?.documents.find(d => d.id === row.source);
        if (!aliases.has(row.patient)) aliases.set(row.patient,'P'+(aliases.size+1));
        if (!record || (pid && row.patient !== pid) || row.alias !== aliases.get(row.patient) ||
          record.pid !== row.patient || record.version !== row.version || record.body !== row.text ||
          record.kind !== row.kind || record.date !== row.date) throw Error('stale');
        row.name = graph.name;
      }
      if (action === 'ask' && result.evidence.length) {
        try {
          if (key?.trim()) result.claims=await WikiAnswers.ask(question,result.evidence,key,signal);
          else if(globalThis.ProviderAI?.enabled()) result.claims=await ProviderAI.ask(question,result.evidence,signal);
          else return {...result,error:'credentials'};
        } catch (error) { result.error = error?.status === 429 ? 'rate_limit' : error?.code==='coverage' ? 'coverage' : 'answer'; }
        signal.throwIfAborted();
      }
      return result;
    };
  }
  if (typeof module !== 'undefined') {
    module.exports = {fragments,claimMatches,createDemo,patientRouter,scopeCharts,directoryPage,filterSpec,semanticBatch};
    return;
  }

  const $ = id => document.getElementById(id);
  const hosted = !document.body.hasAttribute('data-local');
  const count = (n,unit) => n.toLocaleString()+' '+unit+(n===1?'':'s');
  const title = row => row.title || row.kind || 'Clinical record';
  const date = value => value || 'Date unavailable';
  function el(tag,text,cls) {
    const node=document.createElement(tag);
    if (text!=null) node.textContent=text;
    if (cls) node.className=cls;
    return node;
  }
  function button(label,action,cls='inline') {
    const node=el('button',label,cls);
    node.type='button';
    node.onclick=action;
    return node;
  }
  function renderText(parent,row,preview=false) {
    const parts=fragments(row.text??row.body,row.matches,preview);
    parent.replaceChildren(...parts.map(p=>p.mark?el('mark',p.text):p.text));
  }
  function table(parent,cls,columns,sort,onSort) {
    const container=el('div','','table-wrap');
    const grid=el('table','',cls);
    const header=grid.createTHead().insertRow();
    for (const [key,label,className] of columns) {
      const cell=el('th','',className);
      cell.scope='col';
      if (!key) cell.append(label);
      else {
        cell.setAttribute('aria-sort',sort.key===key ? sort.desc?'descending':'ascending' : 'none');
        cell.append(button(label,()=>onSort({key,desc:sort.key===key?!sort.desc:key!=='name' && key!=='title'}),''));
      }
      header.append(cell);
    }
    const rows=grid.createTBody();
    container.append(grid);parent.append(container);
    return (...values)=>{
      const row=rows.insertRow();
      values.forEach((value,i)=>{
        const c=row.insertCell();
        c.className=columns[i][2]||'';
        c.append(...(Array.isArray(value)?value:[value]));
      });
      return row;
    };
  }

  let demo, runtime, panelWarning='', load;
  async function loadPanel(signal) {
    await Promise.all(['patient-scope','extra-fhir','source-body','measurements','wiki-search',
      'wiki-vectors','reranker','note-graph','note-rag','answers'].map(name=>import('./'+name+'.js?v=clinic1')));
    const panel=await ClearleafPanel.load(message=>{
      if(!signal.aborted) $('list').textContent=message;
    },signal);
    signal.throwIfAborted();
    panelWarning=panel.warning||'';
    return createDemo(panel.items,async (question,rows,querySignal)=>{
      runtime??=new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src='./vendor/ort.wasm.min.js';
        script.onload=resolve;script.onerror=reject;
        document.head.append(script);
      });
      await runtime;
      querySignal.throwIfAborted();
      return WikiVectors.score(question,rows,(done,total)=>{
        if (!querySignal.aborted) $('status').textContent='Comparing passages… '+done+' of '+total;
      });
    },PatientReranker.score,(pid,s)=>ClearleafPanel.chart(pid,s));
  }
  async function post(action,body,signal,key) {
    if (hosted) {
      if (!demo) {
        load=new AbortController();
        demo=loadPanel(load.signal).catch(err=>{demo=null;throw err;});
      }
      return (await demo)(action,body,signal,key);
    }
    const response=await fetch('/api/provider/'+action,{
      method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
      cache:'no-store',redirect:'error',signal,body:JSON.stringify(body)
    });
    if (!response.ok) throw Error(response.status===409?'stale':'unavailable');
    return response.json();
  }

  let pid='', chart, view, directory, active, listRequest, noteRequest, timer;
  let canAsk=hosted, ready=false;
  const defaults=()=>({offset:0,sort:{key:'notes',desc:true},chosen:new Set(),defaultOn:true});
  view=directory=defaults();
  const fields=['name','contains','kind','from','to'];
  function filters() {
    const values=Object.fromEntries(fields.map(id=>[id,$(id).value.trim()]));
    if (!pid) values[view.defaultOn?'excluded':'selected']=[...view.chosen];
    return values;
  }
  function kinds(options,selected) {
    const items=[['','All types'],['notes','With narrative text'],...options.sort().map(k=>[k,k])];
    if (selected && !items.some(([k])=>k===selected)) items.push([selected,selected]);
    $('kind').replaceChildren(...items.map(([value,name])=>new Option(name,value,false,value===selected)));
  }
  function controls() {
    $('ask').disabled=!!active||!ready||!canAsk;
    $('find').disabled=!!active||!ready;
    $('cancel').hidden=!active;
    $('question').readOnly=!!active;
  }
  function resetResults() {
    if (active) {
      active.abort();
      if (hosted) globalThis.WikiVectors?.clear();
    }
    active=null;
    $('source').close();
    $('agent').close();
    $('results').hidden=true;
    $('results').replaceChildren();
    $('status').textContent='';
    controls();
  }
  $('cancel').onclick=resetResults;
  $('question').oninput=()=>{ if(!active && !$('results').hidden) resetResults(); };
  function changed(delay=0,resetPage=true) {
    clearTimeout(timer);
    if(resetPage) view.offset=0;
    ready=false;
    listRequest?.abort();
    resetResults();
    $('list').replaceChildren();$('pages').hidden=true;
    $('totals').textContent='';$('selection').textContent='';
    const {from,to}=filters();
    if ((from && to && from>to) || !$('from').validity.valid || !$('to').validity.valid) {
      $('list').textContent='Enter a valid start and end date in chronological order.';
      return;
    }
    if (delay) timer=setTimeout(list,delay);
    else list();
  }
  $('filter').onsubmit=event=>{event.preventDefault();changed();};
  for(const id of fields) $(id).oninput=()=>changed(id==='name'||id==='contains'?180:0);
  function selectAll(on) {
    view.defaultOn=on;
    view.chosen.clear();
    changed(0,false);
  }
  $('reset').onclick=()=>{
    for(const field of fields) $(field).value='';
    view.offset=0;selectAll(true);
  };
  $('select-all').onclick=()=>selectAll(true);
  $('select-none').onclick=()=>selectAll(false);

  function scope(patient,label) {
    if (!pid && patient) directory.filters=filters();
    pid=patient;chart=null;
    view=pid?{...defaults(),sort:{key:'date',desc:true}}:directory;
    const prior=pid?{}:directory.filters||{};
    for (const field of fields) if(field!=='kind') $(field).value=prior[field]||'';
    kinds([],prior.kind||'');
    $('by-name').hidden=$('selection-tools').hidden=!!pid;
    $('all').hidden=!pid;
    $('scope').textContent=pid ? label||'Patient records' : 'Patients';
    $('scope-info').textContent=pid ? 'Search and Ask use only the matching records in this chart.' :
      hosted ? 'Search indexed notes and linked visits. Open a patient to review their full available chart.' :
        'Search the clinical notes and structured records available on this computer.';
    $('list-title').textContent=pid?'Patient records':'Patient list';
    $('question').value='';
    changed(0,false);
    window.scrollTo(0,0);
  }
  $('all').onclick=()=>scope('');
  function page(delta) {
    view.offset=Math.max(0,view.offset+delta);
    list();
    $('list-title').scrollIntoView({block:'start'});
  }
  $('previous').onclick=()=>page(-30);
  $('next').onclick=()=>page(30);
  function pageSort(sort) {view.sort=sort;view.offset=0;list();}
  function pager(total) {
    const start=view.offset;
    $('range').textContent=(start+1)+'–'+Math.min(start+30,total)+' of '+total.toLocaleString();
    $('previous').disabled=start===0;
    $('next').disabled=start+30>=total;
    $('pages').hidden=total<=30;
  }
  function drawDirectory(data) {
    const {items,total,patients,records,available}=data;
    canAsk=hosted||data.keySaved;
    $('key').hidden=canAsk;
    $('totals').textContent=count(total,'patient')+' matched';
    $('selection').textContent=count(patients,'patient')+' selected · '+count(records,'searchable record')+' across '+count(available,'chart');
    $('list-title').textContent='Patient list';
    $('select-all').disabled=patients===total;
    $('select-none').disabled=!patients;
    if (!total) {
      $('list').textContent='No patients match these filters.';
      return false;
    }
    const toggle=el('input');
    toggle.type='checkbox';toggle.setAttribute('aria-label','Include all matching patients');
    toggle.checked=patients===total;toggle.indeterminate=patients>0&&patients<total;
    toggle.onchange=()=>selectAll(toggle.checked);
    const add=table($('list'),'patients',[[null,toggle],['name','Patient','patient'],['latest','Latest record','match-date'],
      ['visits',hosted?'Linked visits':'Visits','metric'],['notes','Notes','metric'],['documents','Records','metric']],view.sort,pageSort);
    for(const person of items) {
      const pick=el('input');
      pick.type='checkbox';
      pick.checked=person.enabled;
      const name=person.name||'Name unavailable';
      pick.setAttribute('aria-label','Include '+name);
      pick.onchange=()=>{
        if (pick.checked===view.defaultOn) view.chosen.delete(person.pid);
        else view.chosen.add(person.pid);
        changed(0,false);
      };
      const identity=[button(name,()=>scope(person.pid,name))];
      if (!person.notes) identity.push(el('small','No indexed notes'));
      const row=add(pick,identity,person.latest||'—',person.visits,person.notes,person.documents);
      if (!person.enabled) row.className='unchecked';
    }
    return records>0;
  }
  function drawChart(g,spec) {
    const docs=subset(g,spec).documents.slice();
    const {key,desc}=view.sort;
    docs.sort((a,b)=>(desc?-1:1)*(a[key]||'').localeCompare(b[key]||'') || a.id.localeCompare(b.id));
    $('scope').textContent=g.name||'Patient records';
    $('totals').textContent=count(docs.length,'matching record');
    $('selection').textContent='Searching this chart only.';
    pager(docs.length);
    if(!docs.length) {
      $('list').textContent=g.documents.length?'No records match these filters.':'No readable records were returned for this chart.';
      return false;
    }
    const add=table($('list'),'chart-records',[['date','Date','match-date'],['title','Record'],['kind','Type'],[null,'Visit']],view.sort,pageSort);
    const byId=new Map(g.documents.map(d=>[d.id,d]));
    for(const note of docs.slice(view.offset,view.offset+30)){
      const linked=(note.visits||[]).filter(id=>id!==note.id).map(id=>byId.get(id)).filter(Boolean);
      add(date(note.date),button(title(note),()=>show(note,g)),note.kind,
        linked.length?linked.map(v=>button(title(v),()=>show(v,g))):'—');
    }
    return true;
  }

  async function list() {
    const controller=new AbortController();
    listRequest?.abort();
    listRequest=controller;
    const f=filters();
    $('list').textContent=pid?'Loading chart…':'Loading patients…';
    $('pages').hidden=true;
    try {
      const data=pid ? (chart||await post('chart',{pid},controller.signal)) :
        await post('directory',{filters:f,offset:view.offset,sort:view.sort.key,desc:view.sort.desc},controller.signal);
      if (controller.signal.aborted) return;
      $('list').replaceChildren();
      $('coverage').textContent=pid?data.warning||'':panelWarning;
      $('coverage').hidden=!$('coverage').textContent;
      if(pid){
        chart=data;
        kinds([...new Set(data.documents.map(d=>d.kind))],f.kind);
        ready=drawChart(data,filterSpec(f));
      } else {
        kinds(data.kinds,f.kind);
        pager(data.total);
        ready=drawDirectory(data);
      }
      controls();
    } catch {
      if (controller.signal.aborted) return;
      ready=false;controls();
      $('list').replaceChildren(el('p',hosted ? 'The health records server could not load this view.' :
        'Could not open the local records. Check the provider server.'),button('Try again',()=>list()));
    }
  }

  // Resolve an answer link against the same immutable chart version used for
  // retrieval. Only explicit references can lead to another source or visit.
  let history=[], context, returnLabel;
  const jump=button('Related records ↓',()=>$('related').scrollIntoView({block:'center'}));
  $('close').before(jump);jump.hidden=true;
  function renderDocument() {
    const {note,matches,why}=history.at(-1);
    $('back').hidden=history.length<2;
    $('record-label').hidden=!$('back').hidden;
    $('record-label').textContent=note.hasNote?'Original document':'Source record';
    $('close').textContent=returnLabel;
    $('byline').textContent=[context.name,note.kind,date(note.date)].join(' · ');
    $('source-title').textContent=title(note);
    $('match').textContent=why||'';
    renderText($('note'),{body:note.body,matches});
    const target=$('related');
    target.replaceChildren();
    const visitIds=new Set(note.visits||[]);
    if(note.kind==='Encounter') visitIds.add(note.id);
    const siblings=context.documents.filter(d=>d.id!==note.id &&
      (visitIds.has(d.id) || (d.visits||[]).some(id=>visitIds.has(id))));
    const grouped=[
      ['Linked visit',siblings.filter(d=>d.kind==='Encounter')],
      ['Other records from the same visit',siblings.filter(d=>d.kind!=='Encounter')]
    ];
    for (const [label,docs] of grouped) {
      if (!docs.length) continue;
      target.append(el('h3',label));
      for(const linked of docs) {
        const label=(linked.kind==='Encounter'?'Open visit · ':'')+title(linked)+' · '+date(linked.date);
        target.append(button(label,()=>{
          history.at(-1).position=$('source').scrollTop;
          history.push({note:linked});
          renderDocument();
          $('back').focus({preventScroll:true});
        }));
      }
    }
    if (!siblings.length) target.append(el('small','No additional records linked to this visit in the current index.'));
    if (!pid) target.append(button('Open full chart for '+context.name,()=>{
      const {pid,name}=context;
      scope(pid,name);
    },'outline'));
    $('source').scrollTop=0;
    jump.hidden=!siblings.length || target.getBoundingClientRect().top<innerHeight-70;
    if (history.at(-1).position!==undefined) {
      $('source').scrollTop=history.at(-1).position;
      return;
    }
    const first=$('note').querySelector('mark');
    if (first && first.getBoundingClientRect().top>innerHeight-70) first.scrollIntoView({block:'center'});
  }
  function show(note,g,match,answer=false,claim='') {
    if (!g||!note||note.pid!==g.pid) return;
    context=g;
    const matches=claimMatches(note.body,claim,match?.matches);
    const why=claim ? (matches===match.matches?'Highlighted search matches.':'Highlighted wording overlaps the answer.')+
      ' Read the original in context.' : match?.via ? match.via+' match' : '';
    history=[{note,matches,why}];
    returnLabel=answer?'Back to answer':match?'Back to evidence':'Back to records';
    if (!$('source').open) $('source').showModal();
    renderDocument();
  }
  $('back').onclick=()=>{history.pop();renderDocument();};
  $('close').onclick=()=>$('source').close();
  $('source').onclose=()=>{
    if ($('source').open) return;
    noteRequest?.abort();
    context=null;history=[];jump.hidden=true;
    for(const key of ['byline','source-title','match','note','related']) $(key).replaceChildren();
  };
  async function openCitation(row,answer,claim) {
    noteRequest?.abort();
    const current=noteRequest=new AbortController();
    $('source-title').textContent='Opening record…';
    $('byline').textContent=$('match').textContent='';
    $('note').replaceChildren();$('related').replaceChildren();
    $('back').hidden=true;
    $('close').textContent=answer?'Back to answer':'Back to evidence';
    $('source').showModal();
    try {
      const request={pid:row.patient};
      if(hosted) request.indexOnly=true;
      const graph=pid?chart:await post('chart',request,current.signal);
      current.signal.throwIfAborted();
      const note=graph.documents.find(d=>d.id===row.source);
      if (!note||graph.pid!==row.patient||note.pid!==row.patient||note.version!==row.version||
          note.body!==row.text||note.kind!==row.kind||note.date!==row.date) throw Error('stale');
      show(note,graph,row,answer,claim);
    } catch {
      if (!current.signal.aborted) $('source-title').textContent='The original could not be verified. Run the question again.';
    }
  }
  function evidenceTable(box,evidence,answer) {
    const head=el('div','','row matched'),summary=el('h3'),search=el('input');
    search.type='search';search.id='evidence-filter';search.placeholder='Filter these results';
    search.setAttribute('aria-label','Filter results by patient, date or text');
    head.append(summary,search);
    const target=el('div');
    box.append(head,target);
    const source=evidence.map((row,index)=>({...row,index}));
    let order={key:'index',desc:false};
    function draw() {
      target.replaceChildren();
      const term=search.value.trim().toLowerCase();
      const rows=source.filter(r=>[r.name,r.date,r.kind,r.title,r.text].some(t=>t?.toLowerCase().includes(term)));
      summary.textContent='Evidence · '+rows.length+' of '+evidence.length;
      if (!rows.length) {
        target.append(el('p','No evidence matches this filter.'));
        return;
      }
      rows.sort((a,b)=>(order.desc?-1:1)*(order.key==='index'?a.index-b.index:
        (a[order.key]||'').localeCompare(b[order.key]||'')) || a.index-b.index);
      const add=table(target,'evidence',[['index','Rank'],['name','Patient','patient'],['date','Date','match-date'],
        ['title','Matching passage','excerpt']],order,next=>{
        order=next;draw();
      });
      for (const row of rows) {
        const open=()=>openCitation(row,answer);
        const passage=el('p');renderText(passage,row,true);
        const number=button('['+(row.index+1)+']',open);
        number.setAttribute('aria-label','Open record '+(row.index+1));
        add(number,row.name||'Name unavailable',[date(row.date),el('small',row.kind)],
          [el('strong',title(row)),passage,button('Read full record',open)]);
      }
    }
    search.oninput=draw;draw();
  }
  function results(data,question) {
    const {evidence,claims,reranked,omitted,error,semantic,limited}=data;
    const box=$('results'),top=el('div','','row');
    top.append(el('h2',claims?'Agent answer':'Search results'),button('Clear results',resetResults));
    box.append(top);
    box.hidden=false;
    if(data.scopeName && !pid) box.append(el('p','Limited to '+data.scopeName+' within the current selection.'));
    if(!evidence.length){
      box.append(el('p','No matching records found. Try a different phrase or broaden the filters.'));
      return;
    }
    if(error) {
      box.append(el('p',({
        coverage:'The answer did not cite both ends of the comparison. Check the dated records below.',
        credentials:'No model key is available. You can still review the matching records.',
        rate_limit:'The model is rate limited. Review the records below or try again later.'
      })[error]||'The agent could not provide a verified answer. Review the matching records below.','notice'));
    }
    const people=new Set(evidence.map(row=>row.patient));
    const cited=new Map();
    if(claims) {
      const answers=el('div');
      if(!claims.length) answers.append(el('p','The agent could not support an answer from these records.'));
      for(const claim of claims){
        const first=evidence[claim.sources[0]-1];
        if(!first||!claim.sources.every(i=>evidence[i-1]?.patient===first.patient)) throw Error('stale');
        if(!cited.has(first.patient)){
          const group=el('div','','claim'),body=el('div');
          group.append(el('strong',first.name||'Name unavailable'),body);
          answers.append(group);
          cited.set(first.patient,body);
        }
        const text=el('p',claim.text);
        for(const i of claim.sources) {
          const row=evidence[i-1];
          const link=button('['+i+']',()=>openCitation(row,true,claim.text),'reference');
          link.setAttribute('aria-label','Read source '+i);
          link.title=title(row)+' · '+date(row.date);
          text.append(' ',link);
        }
        cited.get(first.patient).append(text);
      }
      box.append(answers);
      if(claims.length) box.append(el('small','Select a citation to check the original record. The agent can make mistakes.'));
    }
    const how=semantic===false?'Keyword search only':limited?
      'Keyword search with semantic comparison of shortlisted passages':'Keyword and semantic search';
    box.append(el('p',[count(evidence.length,'record')+' from '+count(people.size,'patient'),how,
      reranked?'Reranked with MiniLM':'',omitted?omitted+(omitted===1?' match':' matches')+' omitted':''].filter(Boolean).join(' · '),'muted'));
    if (!pid && !data.scope) box.append(el('small','Ranked evidence can miss patients. Do not use the number of matches as a cohort total.'));
    evidenceTable(box,evidence,!!claims?.length);
  }
  async function run(ask,key) {
    const question=$('question').value.trim();
    if(active||!ready||!question) return;
    resetResults();
    const controller=active=new AbortController();
    controls();
    $('status').textContent=ask?'Retrieving records and preparing a cited answer…':'Finding relevant passages…';
    const body={pid,question,filters:filters()};
    try {
      const data=await post(ask?'ask':'search',body,controller.signal,key);
      if(controller.signal.aborted)return;
      const notice={
        empty_scope:'The requested chart has no records in this selection. Check your filters.',
        unknown_patient:'No exact patient name matched. Check the full name or select a patient below.',
        ambiguous_patient:'That name is ambiguous. Open a single chart or ask about the filtered group.',
        different_patient:'That name differs from the open chart. Return to Patients to choose another chart.',
        mixed_scope:'Ask about a named patient or the selected group separately.'
      }[data.error];
      $('status').textContent=notice||'';
      if(!notice) results(data,question);
    } catch(error) {
      if(controller.signal.aborted)return;
      resetResults();
      $('status').textContent=error.message==='stale'?'The records changed. Please run the search again.':
        'The records could not be searched. Please try again.';
    } finally {
      if(active===controller){active=null;controls();}
    }
  }
  $('question').onkeydown=ev=>{
    if(ev.key==='Enter'&&!ev.shiftKey&&!ev.isComposing) {
      ev.preventDefault();
      const target=$('ask').disabled?$('find'):$('ask');
      if(!target.disabled)$('query').requestSubmit(target);
    }
  };
  $('query').onsubmit=event=>{
    event.preventDefault();
    if (!ready||active||!$('question').value.trim()) return;
    const ask=event.submitter===$('ask');
    if (ask && hosted && !globalThis.ProviderAI?.enabled()) {
      $('agent').showModal();$('token').focus();
    } else run(ask);
  };
  $('dismiss').onclick=()=>$('agent').close();
  $('agent').onclose=()=>{ $('token').value = ''; };
  $('confirm').onsubmit=event=>{
    event.preventDefault();
    if(!hosted||!$('agent').open)return;
    const key=$('token').value.trim();
    $('token').value = '';
    $('agent').close();
    if(key)run(true,key);
  };
  if(hosted && globalThis.ProviderAI?.enabled())
    $('service').textContent='The shared Google Apps Script service processes the question and selected sources.';
  if(!hosted){
    $('home').hidden=true;
    $('mode').textContent='Local synthetic records';
  }
  window.addEventListener('pagehide',()=>{
    $('token').value = '';
    active?.abort();listRequest?.abort();noteRequest?.abort();load?.abort();
    if(hosted)globalThis.WikiVectors?.clear();
  });
  scope('');
})();
