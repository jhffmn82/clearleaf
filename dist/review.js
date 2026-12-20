(() => {
 'use strict';
 const $=id=>document.getElementById(id),e=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
 const bulk=new URLSearchParams(location.search).get('workspace')==='synthea';
 const route=bulk?'/api/synthea/review':'/api/review';
 if(bulk)$('home').href+='?workspace=synthea';
 const label={supported:'Supported',negative:'Explicit denial',conflict:'Conflicting',unknown:'Unknown',pending:'Pending'};
 let report,active,filter='',busy=false,stop=false,request=0;
 const fmt=x=>new Date(x).toISOString().slice(0,10);
 function status(msg){$('status').textContent=msg}
 function spec(){return {month:report.month,question:report.question}}
 const key=r=>({...spec(),pid:r.pid,id:r.id});
 async function send(action,input={}){
  const res=await fetch(route,{method:'POST',cache:'no-store',redirect:'error',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...input})});
  if(!res.ok)throw Error(res.status===403?'This feature requires the local model.':'Request could not be verified. Rebuild the cohort and check the workspace.');
  return res.json();
 }
 function lock(yes){
  busy=yes;
  for(const x of $('cohort').querySelectorAll('button,input,textarea'))x.disabled=yes&&x.id!=='cancel';
  $('report').inert=yes;
 }
 async function work(callback){
  if(busy)return;
  lock(true);
  try{await callback()}
  catch(err){status(err.message||'Review interrupted. Your existing decisions are stored in SQLite.')}
  finally{lock(false);$('cancel').hidden=true}
 }
 async function load(newQuestion=false){
  const params=newQuestion?{month:$('month').value,question:$('question').value}:spec();
  report=await send('list',params);
  if(newQuestion){active=null;filter=''}
  $('sample').hidden=bulk||!report.localModel||report.rows.some(x=>x.pid.startsWith('Patient/cldemo-review-'));
  $('assess').hidden=!report.total||!(report.localModel||report.free);
  $('assess').textContent=report.free?'Send synthetic notes to OpenRouter':'Run local model';
  status(report.total+' eligible · '+report.reviewed+' reviewed · '+report.problems+' flagged gaps or processing issues · '+(report.localModel?'local Qwen enabled':report.free?'Optional free model sends the question and dated synthetic notes to OpenRouter and its providers using the saved key.':'manual review only'));
  draw();
 }
 function draw(){
  request++;
  const {counts,total,reviewed,confirmed,drafts}=report;
  const totals=t=>Object.keys(t).map(k=>label[k]+' '+t[k]).join(' · ');
  const rows=report.rows.filter(x=>!filter||x.category===filter);
  active=rows.find(x=>x.id===active?.id)||rows[0];
  $('report').innerHTML='<div class="box"><div class="kicker">'+e(report.month)+' · First readmission per patient</div><h2>'+e(report.question)+'</h2>'+
    '<p><b>Reviewed · '+reviewed+' of '+total+'</b><br>'+totals(confirmed)+'</p>'+
    (report.rows.some(x=>x.automatic)?'<p><b>Model drafts · before review</b><br>'+totals(drafts)+'</p>':'')+
    '<p class="fine">Patients with no usable notes · '+report.noNotes+' &nbsp; With excluded records · '+report.excluded+' &nbsp; Model errors · '+report.failures+'</p>'+
    (report.localModel||report.free||report.rows.some(x=>x.automatic)?'<p class="flag">Drafts can be wrong. The local model performed poorly in testing. Review the sources before reporting any finding. A new model run replaces outdated drafts for unreviewed cases.</p>':'')+
    '<p class="fine">Filter the worklist below. Each eligible patient appears once. A saved review takes priority over a draft. Unknown and pending cases stay in the denominator.</p></div>'+
    '<div class="counts">'+Object.keys(label).map(k=>'<button data-filter="'+k+'" class="'+(k===filter?'chosen':'')+'"><b>'+counts[k]+'</b>'+label[k]+'</button>').join('')+'</div>'+
    '<div class="columns"><section class="box"><div class="between"><h2>'+rows.length+' cases</h2><button class="plain" data-filter="">Show all</button></div><div class="list">'+
    (rows.map(x=>'<button class="case '+(x===active?'chosen':'')+'" data-id="'+x.id+'"><b>'+e(x.name)+'</b><small>'+fmt(x.discharge)+' → '+fmt(x.readmission)+'</small><span class="verdict">'+label[x.category]+' · '+(x.reviewed?'Reviewed':x.automatic?'Draft':'Unreviewed')+'</span></button>').join('')||'<p>No cases here. Check your month or filter.</p>')+'</div></section><section class="box" id="panel"></section></div>';
  detail();
 }
 function detail(){
  request++;
  const r=active;
  if(!r){$('panel').textContent=report.total?'Select another group.':'No eligible readmissions. Load the sample or choose a month with inpatient data.';return}
  const choice=r.reviewed||r.automatic;
  const checked=i=>choice?.sources.includes(i+1);
  $('panel').innerHTML='<div class="kicker">'+(r.reviewed?'Reviewed':'Awaiting review')+'</div><h2>'+e(r.name)+'</h2><details><summary>Eligibility and dates</summary><p>Discharged '+e(r.discharge)+' · '+e(r.dischargeVisit)+'</p><p>Readmitted '+e(r.readmission)+' · '+e(r.returnVisit)+'</p></details>'+
   (r.excluded?'<p class="flag">'+r.excluded+' documents excluded due to status or ambiguous dates.</p>':'')+
   (r.automatic?'<p class="flag">Provisional label · '+label[r.automatic.category]+' · '+e(r.automatic.model)+' · '+e(r.automatic.version||'earlier version')+(r.automatic.issue?' · '+e(r.automatic.issue):'')+'</p>':'')+
   (r.reviewed?'<p>Review note · '+e(r.reviewed.reason)+'</p>':'')+
   '<p class="fine">Check every relevant passage below. Save your own decision and its sources. A model label can be wrong.</p>'+
   '<form id="decision">'+(r.passages.map((p,i)=>'<article><small>['+(i+1)+'] '+fmt(p.date)+' · '+e(p.title)+'</small><label><input type="checkbox" name="source" value="'+(i+1)+'" '+(checked(i)?'checked':'')+'><span class="full">'+(checked(i)?'<mark>'+e(p.text)+'</mark>':e(p.text))+'</span></label><small>'+e(p.source)+' · version '+(p.version+1)+'</small></article>').join('')||'<p class="flag">No eligible notes in this interval. The answer is unknown.</p>')+
   '<div class="sub"><label>Review decision<select name="category">'+['unknown','supported','negative','conflict'].map(k=>'<option value="'+k+'" '+(r.category===k?'selected':'')+'>'+label[k]+'</option>').join('')+'</select></label>'+
   '<label>Reason for decision<textarea rows="2" maxlength="800" name="reason" required>'+e(r.reviewed?.reason)+'</textarea></label><button>Save review</button></div></form>'+
   (r.passages.length?'<div class="sub"><button class="plain" id="similar">Find similar histories</button><div id="peers"></div></div>':'');
  $('decision').onsubmit=ev=>{
   ev.preventDefault();
   const f=new FormData(ev.target),sources=f.getAll('source').map(Number),category=f.get('category');
   if(category!=='unknown'&&!sources.length){status('Select supporting evidence before saving.');$('status').scrollIntoView();return}
   work(async()=>{await send('decide',{...key(r),decision:{sources,category,reason:f.get('reason')}});await load()});
  };
  if($('similar'))$('similar').onclick=async()=>{
   const id=++request; $('peers').textContent='Comparing embedded passages…';
   try{
    const value=await send('similar',key(r));if(id!==request)return;
    $('peers').innerHTML='<p>'+value.indexed+' of '+value.eligible+' other eligible patients had indexed notes. Check both passages for each suggested match.</p>'+value.matches.map(x=>{
     const peer=report.rows.find(row=>row.id===x.id);
     if(!peer)return '<p>Chart changed. Rebuild the cohort.</p>';
     return '<article><button class="plain" data-id="'+x.id+'">'+e(peer.name)+'</button><p class="fine">Semantic similarity '+x.likeness.toFixed(2)+' · question relevance '+x.relevance.toFixed(2)+'</p><p>Selected history · '+e(r.passages[x.anchor-1].text)+'</p><p>Other history · <mark>'+e(peer.passages[x.source-1].text)+'</mark></p></article>';
    }).join('');
   }catch{if(id===request)$('peers').textContent='Unable to compare. Wait for indexing or rebuild the cohort.'}
  };
 }
 $('report').onclick=ev=>{
  const x=ev.target.closest('button');if(!x||busy)return;
  if(x.hasAttribute('data-filter')){filter=x.dataset.filter;draw()}
  if(x.dataset.id){
   active=report.rows.find(r=>r.id===x.dataset.id);
   if(filter&&active?.category!==filter){filter='';draw()}else{
    for(const b of document.querySelectorAll('button.case'))b.classList.toggle('chosen',b.dataset.id===x.dataset.id);
    detail();
   }
   $('panel').scrollIntoView({block:'start'});
  }
 };
 $('cohort').onsubmit=ev=>{ev.preventDefault();work(()=>load(true))};
 $('cohort').oninput=()=>{request++;$('assess').hidden=true;$('report').replaceChildren();status('Rebuild the cohort to apply these changes.')};
 $('sample').onclick=()=>work(async()=>{await send('sample');$('month').value='2026-01';await load(true)});
 $('cancel').onclick=()=>{stop=true;status('Finishing this case…')};
 $('assess').onclick=()=>work(async()=>{
  stop=false;$('cancel').hidden=false;
  const provider=report.free?'openrouter/free':'qwen2.5-0.5b-instruct';
  const items=report.rows.filter(x=>!x.reviewed&&(!x.automatic||x.automatic.issue||x.automatic.version!==report.promptVersion||x.automatic.model!==provider)&&x.passages.length);
  const gaps=report.rows.filter(x=>!x.passages.length&&!x.reviewed&&!x.automatic);
  const action=report.free?'assess-free':'assess';
  for(const r of gaps)await send(action,key(r));
  for(const [i,r] of items.entries()){
   if(stop)break;
   status((report.free?'OpenRouter':'Local model')+' · Reviewing '+(i+1)+' of '+items.length+' · Each draft is saved as it completes.');
   const result=await send(action,key(r));
   if(result.issue==='Rate limit reached')break;
  }
  await load();
 });
 work(()=>load(true));
})();
