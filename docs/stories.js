// Fixed, standalone synthetic cases. Never read SMART storage, patient IDs or authentication state.
(()=>{
 'use strict';
 const $=id=>document.getElementById(id), e=Views.e;
 const cases={
  atlas:{data:ClearleafHistories.atlas,role:'Patient · Medication history',title:'What happened after my visit?',
   intro:'Compare Mara’s prescription with her follow-up call. Check what she took, what she stopped and whose experience with nausea the note describes.',
   prompts:['After I was prescribed propranolol for headaches, what did I actually take, what did I stop, and why?','What happened with the topiramate prescription, and who experienced nausea?','What did I actually try for my headaches, why did I stop, and what kept me from trying the other medicine?']},
  treatment:{data:ClearleafHistories.patient,role:'Patient · Preparing for a specialist visit',title:'What did I actually try?',
   intro:'A prescription shows what was ordered. The phone calls tell a different part of the story. See what June took, what she stopped and what she never picked up.',
   prompts:['What does my chart say about propranolol and topiramate, including what I took, stopped or never picked up?','Which headache medicines did I actually take, and why did I stop or skip them?','When did I first mention feeling lightheaded, and what did I report later?']},
  infection:{data:ClearleafHistories.infection,role:'Analyst · Review of a flagged procedure',title:'What changed after surgery?',
   intro:'Follow a right knee operation across three follow-ups. Separate the patient’s report from staff observations. Watch for another wound on the opposite leg.',
   prompts:['What did the patient report about the right knee incision after surgery, and what did staff observe at later visits?','Was a swab planned, and is there evidence of a completed swab or a result?'],anchor:'Procedure/cldemo-op'}
 };
 let item,index,view,found,seq=0,more=0,timer,request;
 function controls(busy){$('search').disabled=busy;$('alternate').disabled=busy}
 function invalidate(){
  request?.abort();request=null;found=null;
  if($('key'))$('key').value='';
  $('results').replaceChildren();
  controls(!view);
 }
 function anchor(){return item.anchor&&$('scope')?.value!=='chart'?item.anchor:null}
 function renderHistory(){
  const procedure=anchor()&&view.chart.nodes.get(anchor());
  const linked=n=>n.visits.some(v=>procedure.visits.includes(v)||
    v.r.reasonReference?.some(r=>ChartGraph.ref(r,'Procedure')===procedure.key));
  if($('scope-note'))$('scope-note').textContent=procedure?
   'Only the operation and notes from visits explicitly linked to it can be selected. Those notes may also discuss other wounds.':
   'Search the whole chart, including the preoperative visit. Check the site and date in each excerpt.';
  $('history').innerHTML=docs().map((n,i)=>'<button class="event" data-doc="'+i+'"><span>'+fmt(n.date)+
   (procedure?(linked(n)?' · Linked visit':' · Outside selected visits'):'')+'</span><b>'+e(n.title)+'</b><small>'+e(n.body)+'</small></button>').join('');
 }
 const fmt=day=>new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
 const docs=()=>view.chart.docs.filter(n=>n.body).sort((a,b)=>a.date.localeCompare(b.date));
 function showProgress(){
  const {extractions:x,pending,modelFacts}=view.stats;
  $('status').textContent=[view.localModel?'Local Qwen':view.keySaved?'Saved OpenRouter key':'Source search',
   pending?pending+' rows awaiting embeddings':'', x.complete+' notes extracted',modelFacts+' proposed mentions',x.failed?x.failed+' failed':'', x.pending+x.running?(x.pending+x.running)+' without completed extraction':''].filter(Boolean).join('  ·  ');
 }
 async function refresh(run){
  if(run!==seq)return;
  const current=await index.chart();
  if(run!==seq)return;
  view=current;showProgress();
  if(view.active||view.stats.pending)timer=setTimeout(()=>refresh(run).catch(()=>{}),1400);
 }
 async function load(){
  const run=++seq;more=0;clearTimeout(timer);index?.close();view=null;invalidate();
  $('source').close();$('original').replaceChildren();$('history').replaceChildren();$('visit-scope')?.remove();
  const key=location.hash==='#atlas'?'atlas':location.hash==='#infection'?'infection':'treatment';
  for(const k of Object.keys(cases))$(k).setAttribute('aria-current',k===key?'page':'false');
  item=cases[key];$('context').textContent=item.role;$('title').textContent=item.title;$('intro').textContent=item.intro;
  $('question').value=item.prompts[0];$('who').textContent=item.data.patient.name[0].text;
  $('status').textContent='Loading the fictional chart…';
  if(item.anchor){
   $('ask').insertAdjacentHTML('afterbegin','<div id="visit-scope"><label for="scope">Evidence scope</label><select id="scope" aria-describedby="scope-note"><option value="linked">Right knee surgery and linked visits</option><option value="chart">Entire patient chart</option></select><p id="scope-note" class="fine"></p></div>');
   $('scope').onchange=()=>{invalidate();if(view)renderHistory()};
  }
  let local=false;
  try{
   if(['localhost','127.0.0.1'].includes(location.hostname)){
    const r=await fetch('/api/patient/config',{credentials:'omit',cache:'no-store'});
    if(r.ok){
     const cfg=await r.json();
     local=cfg.localModel===true; // do not auto-send bundled examples to a saved cloud key
    }
   }
   if(run!==seq)return;
   index=new PatientIndex(local);
   const data=await index.sync([item.data.patient,...item.data.resources]);
   if(run!==seq)return;
   view=data;showProgress();
   $('mode').textContent='Authored example outside SMART. '+(local?'Extraction and answers run on the local model.':'Search runs in this browser. Optional generation uses a free OpenRouter model.');
   renderHistory();
   controls(false);refresh(run).catch(()=>{});
  }catch{if(run===seq)$('status').textContent='Unable to index this example. Reload to retry.'}
 }
 function link(i){return '<button class="cite" data-evidence="'+i+'">['+(i+1)+']</button>'}
 function open(n,x){
  if(!n||n.owner!==view.pid||x&&n.row.current!==x.version)return;
  let html=n.body?e(n.body):x?'<mark>'+e(x.text)+'</mark>':e(n.title);
  if(x&&n.body){
   let start=x.start??n.body.indexOf(x.text),end=x.end??start+x.text.length;
   if(start>=0&&end>start&&end<=n.body.length)html=e(n.body.slice(0,start))+'<mark>'+e(n.body.slice(start,end))+'</mark>'+e(n.body.slice(end));
  }
  $('original').innerHTML='<div class="kicker">'+e(n.date)+' · '+e(n.kind)+'</div><h2>'+e(n.title)+'</h2><p class="full">'+html+'</p><small>'+e(n.key)+' · version '+(n.row.current+1)+'</small>';
  $('source').showModal();
 }
 async function search(ev){
  ev.preventDefault();invalidate();
  const text=$('question').value.trim(),scope=anchor();if(!view||!text)return;
  const task=new AbortController();request=task;
  controls(true);$('results').innerHTML='<div class="box">Searching notes and reranking sources…</div>';
  try{
   const state=await index.search(text,view.chart,undefined,task.signal,scope?{anchor:scope}:{});
   if(task!==request)return;
   if(text!==$('question').value.trim()||scope!==anchor())return invalidate();
   state.localModel=view.localModel;
   found={state,text,scope};
   const rows=state.evidence;
   if(!rows.length){$('results').innerHTML='<div class="box">'+e(state.notice||'No supported answer in this chart.')+'</div>';return}
   const order=new Map(state.data.hits.map((h,i)=>[h.bundle,h.priorRank?h.priorRank+' → '+(i+1):String(i+1)]));
   $('results').innerHTML='<div class="box"><div class="kicker">Review before generation</div><h2>'+rows.length+(rows.length===1?' selected excerpt':' selected excerpts')+'</h2><p class="fine">'+(state.data.semantic?'Keyword and BGE search':'Keyword search only')+(state.data.reranked?' · MiniLM reranked':' · Original order')+'</p><div id="answer"></div>'+
    '<form id="generate">'+(view.localModel?'<p class="fine">The local model receives the question and these numbered excerpts.</p>':'<label>One-time OpenRouter key<input type="password" id="key" required autocomplete="off"></label><p class="fine">Generation sends the displayed question and excerpts to OpenRouter and a free model provider. Use synthetic text only. The key is not saved.</p>')+
    '<button>Generate answer</button></form><p class="fine">'+e(text)+'</p>'+
    rows.map((x,i)=>'<article>'+link(i)+' <b>'+e(x.date)+'</b> · '+e(x.kind)+'<p class="full">'+e(x.text)+'</p><small>'+e([x.origin,order.has(x.source)?'Source rank '+order.get(x.source):'Outside ranked matches'].filter(Boolean).join(' · '))+'</small></article>').join('')+'</div>';
   $('generate').onsubmit=generate;
  }catch{if(task===request)$('results').innerHTML='<div class="box">Unable to search the chart. Reload to retry.</div>'}
  finally{if(task===request)controls(false)}
 }
 async function generate(ev){
  ev.preventDefault();const form=ev.target,prev=found;
  if(!prev||form!==$('generate')||form.hidden||form.querySelector('button').disabled)return;
  if(prev.text!==$('question').value.trim()||prev.scope!==anchor())return invalidate();
  const key=$('key')?.value.trim()||'';
  if($('key'))$('key').value='';
  form.querySelector('button').disabled=true;$('answer').textContent='Reading the selected passages…';
  try{
   const rows=await index.answer(prev.text,prev.state,key,request.signal);
   if(found!==prev)return;
   $('answer').innerHTML='<div class="draft"><div class="kicker">Model draft · verify every claim</div>'+
   (rows.length?rows.map(x=>'<p>'+e(x.text)+' '+x.sources.map(i=>link(i-1)).join(' ')+'</p>').join(''):'No supported claim returned. Review the notes.')+'</div>';
   form.hidden=true;
  }catch(error){if(found===prev){$('answer').textContent=error?.status===429?'OpenRouter’s free route is rate limited. Your evidence is still available. Try again later.':'No verified response. The request or citation checks failed. Your evidence is still available.';form.querySelector('button').disabled=false}}
 }
 document.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b||!view)return;
  if(b.dataset.doc!==undefined)open(docs()[+b.dataset.doc]);
  if(b.dataset.evidence!==undefined&&found){const x=found.state.evidence[+b.dataset.evidence];open(view.chart.nodes.get(x.source),x)}
 });
 $('alternate').onclick=()=>{$('question').value=item.prompts[++more%item.prompts.length];$('ask').requestSubmit()};
 $('question').oninput=invalidate;
 $('ask').onsubmit=search;window.addEventListener('hashchange',load);
 window.addEventListener('pagehide',()=>{seq++;clearTimeout(timer);view=null;invalidate();index?.close()});window.addEventListener('pageshow',ev=>{if(ev.persisted)load()});
 load();
})();
