// Standalone synthetic cases. Never read SMART storage, session tokens or saved cloud keys.
(()=>{
 'use strict';
 const $=id=>document.getElementById(id), e=Views.e;
 const cases={
  atlas:{data:ClearleafHistories.atlas,role:'Patient · Medication history',title:'What happened after my visit?',
   intro:'Compare Mara’s prescription with her follow-up call. Check what she took, what she stopped and whose experience with nausea the note describes.'},
  treatment:{data:ClearleafHistories.patient,role:'Patient · Preparing for a specialist visit',title:'What did I actually try?',
   intro:'A prescription shows what was ordered. The phone calls tell a different part of the story. See what June took, what she stopped and what she never picked up.'},
  infection:{data:ClearleafHistories.infection,role:'Analyst · Review of a flagged procedure',title:'What changed after surgery?',
   intro:'Follow a right knee operation across three follow-ups. Separate the patient’s report from staff observations. Watch for another wound on the opposite leg.',
   anchor:'Procedure/cldemo-op'}
 };
 const loopback=['localhost','127.0.0.1'].includes(location.hostname);
 // A local copy, alternate host or fork must not inherit a public deployment.
 const endpoint=globalThis.ClearleafDemoEndpoint;
 const hosted=location.origin==='https://jhffmn82.github.io'&&location.pathname==='/clearleaf/stories.html'&&
  typeof endpoint==='string'&&/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint);
 const cloudNotice=$('privacy').textContent;
 let item,caseId,index,view,found,seq=0,request,checkLocal;
 function controls(busy){
  $('search').disabled=busy;
  $('key').disabled=hosted||busy;
 }
 function invalidate(){
  request?.abort();request=null;found=null;
  $('key').value='';
  $('access').open=false;
  $('results').replaceChildren();
  controls(!view);
 }
 function anchor(){return item.anchor&&$('scope')?.value!=='chart'?item.anchor:null}
 function renderHistory(){
  const procedure=anchor()&&view.chart.nodes.get(anchor());
  const linked=n=>n.visits.some(v=>procedure.visits.includes(v)||
    v.r.reasonReference?.some(r=>ChartGraph.ref(r,'Procedure')===procedure.key));
  if($('scope-note'))$('scope-note').textContent=procedure?
   'Only the operation and visits linked to it are included. Those notes can mention other wounds.':
   'All visits are included, including the preoperative exam.';
  $('history').innerHTML=docs().map((n,i)=>'<button class="event" data-doc="'+i+'"><span>'+fmt(n.date)+
   (procedure?(linked(n)?' · Linked visit':' · Outside selected visits'):'')+'</span><b>'+e(n.title)+'</b><small>'+e(n.body).replace(/\n/g,'<br>')+'</small></button>').join('');
 }
 const fmt=day=>new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
 const docs=()=>view.chart.sources.filter(n=>n.body&&(n.hasNote||n.type==='MedicationRequest'||n.type==='Observation')).sort((a,b)=>a.date.localeCompare(b.date));
 const records=()=>[item.data.patient,...item.data.resources];
 async function load(){
  const run=++seq;index?.close();view=null;invalidate();
  $('source').close();$('original').replaceChildren();$('history').replaceChildren();$('visit-scope')?.remove();
  const key=location.hash==='#atlas'?'atlas':location.hash==='#infection'?'infection':'treatment';
  for(const k of Object.keys(cases))$(k).setAttribute('aria-current',k===key?'page':'false');
  caseId=key;item=cases[key];$('context').textContent=item.role;$('title').textContent=item.title;$('intro').textContent=item.intro;
  $('question').value='';$('who').textContent=item.data.patient.name[0].text;
  $('status').textContent='Loading the fictional chart…';
  checkLocal=loopback;
  $('access').hidden=checkLocal||hosted;
  $('privacy').textContent=hosted?'Use fictional details only. Google Apps Script sends your question and selected complete fictional records to OpenRouter and a free model provider.':
   checkLocal?'Use fictional details only. Clearleaf will check for a model on this computer when you ask.':cloudNotice;
  if(item.anchor){
   $('ask').insertAdjacentHTML('afterbegin','<div id="visit-scope"><label for="scope">Which visits should I include?</label><select id="scope" aria-describedby="scope-note"><option value="linked">Right knee surgery and linked visits</option><option value="chart">Entire patient chart</option></select><p id="scope-note" class="fine"></p></div>');
   $('scope').onchange=()=>{invalidate();if(view)renderHistory()};
  }
  try{
   // Index only the current fictional example in tab memory.
   index=new NoteIndex();
   const data=await index.sync(records());
   if(run!==seq)return;
   if(!data.chart)throw Error('unprepared');
   view=data;renderHistory();
   $('status').textContent='';
   controls(false);
  }catch{if(run===seq)$('status').textContent='Unable to load this example. Reload to retry.'}
 }
 async function useLocalModel(task){
  let cfg;
  try{
   const r=await fetch('/api/patient/config',{credentials:'omit',cache:'no-store',redirect:'error',signal:task.signal});
   if(r.ok)cfg=await r.json();
  }catch{}
  if(request!==task)return;
  if(cfg?.localModel!==true||cfg.keySaved===true){
   checkLocal=false;
   $('access').hidden=false;
   $('privacy').textContent=cloudNotice;
   return;
  }
  const local=new NoteIndex({localModel:true});
  try{
   const next=await local.sync(records());
   if(request!==task)return;
   if(!next.localModel||next.keySaved||next.pid!==view.pid)throw Error('context');
   index.close();index=local;view=next;
   checkLocal=false;
   $('privacy').textContent='Your question and fictional chart stay on this computer.';
   renderHistory();
  }finally{if(index!==local)local.close()}
 }
 function link(i){return '<button type="button" class="cite" data-evidence="'+i+'" aria-label="Read source '+(i+1)+'">['+(i+1)+']</button>'}
 function open(n,x){
  if(!n||n.owner!==view.pid||x&&n.row.current!==x.version)return;
  let html=n.body?e(n.body):x?'<mark>'+e(x.text)+'</mark>':e(n.title);
  if(x&&n.body){
   const start=x.start??n.body.indexOf(x.text),end=x.end??start+x.text.length;
   if(start>=0&&end>start&&end<=n.body.length&&n.body.slice(start,end)===x.text)
    html=e(n.body.slice(0,start))+'<mark>'+e(n.body.slice(start,end))+'</mark>'+e(n.body.slice(end));
  }
  $('original').innerHTML='<div class="kicker">'+e(n.date)+' · '+e(n.kind)+'</div><h2>'+e(n.title)+'</h2><p class="full">'+html+'</p>';
  $('source').showModal();
 }
 function show(message,answer=[]){
  const sources=found?.state.evidence||[];
  const body=answer.length?'<div class="draft"><h2>Answer</h2>'+
   answer.map(x=>'<p>'+e(x.text)+' '+x.sources.map(i=>link(i-1)).join(' ')+'</p>').join('')+'</div>':'<p>'+e(message)+'</p>';
  const details=sources.length?'<details class="sub"><summary>Sources</summary>'+
   sources.map((x,i)=>'<article>'+link(i)+' <b>'+e(x.date)+'</b> · '+e(view.chart.nodes.get(x.source)?.title||x.kind)+
    '<p class="full">'+e(x.text)+'</p></article>').join('')+'</details>':'';
  $('results').innerHTML='<div class="box">'+body+details+'</div>';
 }
 function needKey(message){
  show(message);
  $('access').open=true;
  $('key').disabled=false;
  $('key').focus();
 }
 async function askDemo(question,state,signal){
  if(question.length>480||state.scope!==view.pid||state.evidence.length>20)throw Error('context');
  // Preserve citation order. Apps Script resolves these IDs against its own
  // copy of the fictional charts, never accepting raw records from the page.
  const sources=state.evidence.map(x=>{
   const n=view.chart.nodes.get(x.source);
   if(!n||x.patient!==view.pid||n.owner!==view.pid||x.version!==n.row.current)throw Error('context');
   if(x.id!==x.source||n.body!==x.text)throw Error('context');
   return x.id;
  });
  let data;
  try{
   // ContentService redirects to Google's one-time response URL. A simple
   // POST avoids an OPTIONS preflight, which Apps Script does not handle.
   const response=await fetch(endpoint,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
    headers:{'Content-Type':'text/plain;charset=UTF-8'},signal:AbortSignal.any([signal,AbortSignal.timeout(85000)]),
    body:JSON.stringify({caseId,question,sources})});
   // Apps Script reports an OpenRouter 429 in JSON. A failure from the
   // Google endpoint itself does not establish an OpenRouter rate limit.
   data=response.ok?await response.json():{error:'provider'};
  }catch{data={error:'provider'}}
  if(data?.error)throw Object.assign(Error('demo'),{demo:data.error});
  return WikiAnswers.parse(data.answer,state.evidence);
 }
 async function ask(ev){
  ev.preventDefault();
  if(request||!view)return;
  const text=$('question').value.trim(),scope=anchor();
  if(!text)return invalidate();
  if(found&&(found.text!==text||found.scope!==scope))return invalidate();
  const key=$('access').hidden?'':$('key').value.trim();
  $('key').value='';
  $('access').open=false;
  const task=request=new AbortController();
  const current=()=>task===request&&text===$('question').value.trim()&&scope===anchor();
  controls(true);
  $('results').innerHTML='<div class="box">Reading the chart…</div>';
  try{
   if(checkLocal)await useLocalModel(task);
   if(!current())return;
   if(!found){
    const state=await index.search(text,view.chart,undefined,task.signal,scope?{anchor:scope}:{});
    if(!current())return;
    state.localModel=!!view.localModel;
    found={state,text,scope};
   }
   const {state}=found;
   if(!state.evidence.length)return show('I couldn’t find supporting notes for that question.');
   if(!hosted&&!state.localModel&&!key)return needKey('Enter a one-time key above to get an answer. You can read the sources without a key.');
   if(hosted&&globalThis.navigator?.onLine===false)return show('You’re offline. Reconnect to ask the AI agent or read the sources below.');
   const answer=hosted?await askDemo(text,state,task.signal):await index.answer(text,state,key,task.signal);
   if(current())show('The model returned no supported answer. You can review the sources below.',answer);
  }catch(error){
   if(!current())return;
   if(hosted&&error?.demo==='limit')show('OpenRouter is limiting free requests. Try again later or read the sources below.');
   else if(hosted&&error?.demo==='invalid')show('The demo could not match this question to the case. Reload the page and try again.');
   else if(hosted&&error?.demo&&error.demo!=='unverified')show('The AI agent is temporarily unavailable. Try again later or read the sources below.');
   else if(error?.status===429||/rate limit/i.test(error?.message))show('OpenRouter’s free model is rate limited (HTTP 429). Try later. Your sources are still available.');
   else if(!hosted&&!view.localModel&&/OpenRouter (?:rejected|key)/i.test(error?.message))needKey('Check your OpenRouter key and try again.');
   else show(found?'An answer could not be verified. Review the sources or try again.':'Unable to read this chart. Please try again.');
  }finally{
   if(task===request){
    if(!current())invalidate();
    else{request=null;controls(false)}
   }
  }
 }
 document.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b||!view)return;
  if(b.dataset.doc!==undefined)open(docs()[+b.dataset.doc]);
  if(b.dataset.evidence!==undefined&&found){
   const x=found.state.evidence[+b.dataset.evidence];
   if(x)open(view.chart.nodes.get(x.source),found.state.targets[x.index]);
  }
 });
 $('question').oninput=invalidate;
 $('question').onkeydown=ev=>{
  if(ev.key!=='Enter'||ev.shiftKey||ev.isComposing)return;
  ev.preventDefault();
  if(!ev.repeat&&!$('search').disabled)$('ask').requestSubmit();
 };
 $('ask').onsubmit=ask;window.addEventListener('hashchange',load);
 window.addEventListener('pagehide',()=>{seq++;view=null;invalidate();index?.close()});
 window.addEventListener('pageshow',ev=>{if(ev.persisted)load()});
 load();
})();
