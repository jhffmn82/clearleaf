// Records are always imported locally. Only an explicit submission can start a remote batch.
(() => {
  'use strict';
  const states={pending:'Queued',running:'Running',complete:'Complete',failed:'Failed'};
  const ready=x=>x.state==='pending'||x.state==='failed';
  const count=(n,label)=>n+' '+label+(n===1?'':'s');
  function button(counts={}){
    const n=(counts.pending||0)+(counts.failed||0);
    return Views.button('extractions',icon('sparkle',17)+'Extract notes'+(n?' <span class="job-badge">'+n+'</span>':''),'outline job-launch');
  }
  function summary(counts={}){
    return `<div class="job-summary">${Object.entries(states).map(([state,label])=>
      `<div data-state="${state}"><strong>${Number(counts[state])||0}</strong>${label}</div>`).join('')}</div>`;
  }
  function status(stats){
    return `<section class="card job-status"><div class="heading"><h2>${icon('sparkle',20)}Note extraction</h2>${button(stats.extractions)}</div>
      ${summary(stats.extractions)}<small>${Number(stats.modelFacts)||0} of ${Number(stats.fact)||0} indexed facts came from model extraction. Verify each against its source.</small></section>`;
  }
  function fields(importing=false){
    if(Portal.staticMode)return '<p>Browser edition · Imports last until reload. Use the local edition to extract notes.</p>';
    return `<div class="job-auth">
      ${importing?'<strong>Extract notes on import</strong><p>Leave the key blank to save locally and queue eligible notes for later. Choose <b>Extract notes</b> on Patients when ready.</p>':''}
      <label>OpenRouter API key${importing?' (optional)':''}<input type="password" id="job-key" autocomplete="off" spellcheck="false" placeholder="sk-or-…" ${importing?'':'required'}></label>
      <small>The local service holds your key in memory only for this run. Each note can take several requests through openrouter/free.</small>
      <label class="check"><input type="checkbox" id="job-consent" autocomplete="off" ${importing?'':'required'}>I confirm these records are synthetic and authorize sending ${importing?'eligible notes in this import':'the selected notes'} to OpenRouter and its model providers.</label>
    </div>`;
  }
  function take(form){
    if(Portal.staticMode)return '';
    const input=form.querySelector('#job-key'),consent=form.querySelector('#job-consent');
    const key=input.value.trim();
    if((key&&!consent.checked)||(!key&&consent.checked)){
      form.querySelector('.error').textContent=key?'Confirm synthetic data and authorize sending, or clear the key to queue locally.':'Enter your key or clear the authorization to queue locally.';
      (key?consent:input).focus();
      return null;
    }
    input.value='';consent.checked=false;
    form.querySelector('.error').textContent='';
    return key;
  }
  function refreshImport(form,changed){
    if(Portal.staticMode)return;
    if(changed)form.querySelector('#job-consent').checked=false;
    form.querySelector('[type=submit]').textContent=form.querySelector('#job-key').value.trim()?'Import and extract':'Import records';
  }
  async function start(ids,key){
    if(!key||!ids.length)throw Error('missing selection');
    const {accepted}=await Portal.api('run-extraction',{ids:[...new Set(ids)],key});
    return accepted?count(accepted,'note')+' accepted. Follow progress below.':'No jobs started. Review the queue and try again.';
  }
  function dialog(message=''){
    return `<h2>Extract notes</h2>
      <p>Extraction runs one synthetic note at a time and continues if you close this panel. The local database keeps source records and failed jobs. Select a failed job to retry.</p>
      <form id="jobs">
        <div role="status" id="job-message">${Views.e(message)}</div>
        <div id="job-counts"></div>
        <label>Source type <select id="job-kind"><option value="">All types</option></select></label>
        <div id="job-progress" role="status">Loading queue…</div>
        <div class="job-nav"><button type="button" class="inline" id="job-select" disabled>Select available on page</button>
          <div><button type="button" class="inline" id="job-prev" disabled>Previous</button>
          <button type="button" class="inline" id="job-next" disabled>Next</button></div></div>
        <div id="job-list"></div>
        ${fields()}
        <div class="error" role="alert"></div>
        <div class="actions"><span id="job-selected">0 selected</span><button type="submit" class="primary" disabled>Extract selected</button></div>
      </form>`;
  }
  function row(job,selected){
    const {e}=Views,enabled=ready(job),state=Object.hasOwn(states,job.state)?job.state:'unknown';
    return `<label class="job-row" data-state="${state}">
      <input type="checkbox" value="${Number(job.id)}" ${enabled?'':'disabled'} ${selected.has(job.id)?'checked':''}>
      <span><strong>${e(job.title||job.key)}</strong>
        <small>${e(job.key.split('/')[0])} · ${e(job.pid||'Library')} · ${e(job.date||'Undated')} · ${Number(job.chars).toLocaleString()} characters</small>
        <small>${e((job.models||[]).join(', '))}${job.requests?' · '+count(Number(job.requests),'request'):''}${state==='complete'?' · '+count(Number(job.count),'fact'):''}</small>
        ${job.error?`<span class="error">${e(job.error)}</span>`:''}</span>
      <span class="job-state">${states[state]||'Unknown'}</span></label>`;
  }
  function open(onUpdate){
    const form=document.querySelector('#jobs'),get=q=>form.querySelector(q);
    const list=get('#job-list'),consent=get('#job-consent'),submit=get('[type=submit]');
    let data,loading=false,sending=false,timer,stamp='',previousActive=false;
    const pages=[0],selected=new Set();
    const available=()=>data?.items.filter(ready)||[];
    function controls(){
      const waiting=loading||sending,locked=sending||!!data?.active;
      get('#job-next').disabled=waiting||!data?.next;
      get('#job-kind').disabled=waiting;
      get('#job-prev').disabled=waiting||pages.length<2;
      get('#job-select').disabled=locked||!available().length;
      get('#job-select').textContent=selected.size&&selected.size===available().length?'Clear selection':'Select available on page';
      get('#job-selected').textContent=selected.size+' selected';
      get('#job-key').disabled=consent.disabled=locked;
      submit.disabled=locked||!selected.size;
      submit.textContent=sending?'Starting…':data?.active?'Run in progress':'Extract selected';
      for(const box of list.querySelectorAll('input')){
        box.disabled=locked||!available().some(job=>job.id===Number(box.value));
        box.checked=selected.has(Number(box.value));
      }
    }
    async function poll(){
      clearTimeout(timer);
      if(!form.isConnected||loading)return;
      loading=true;controls();
      try{
        const filter=get('#job-kind');
        const result=await Portal.api('extractions',{after:pages.at(-1),kind:filter.value});
        if(!form.isConnected)return;
        if(filter.options.length===1)for(const {kind,n} of result.kinds||[])filter.add(new Option(kind+' ('+n+')',kind));
        data=result;
        const items=JSON.stringify(data.items);
        if(stamp!==items){
          stamp=items;
          for(const id of selected)if(!available().some(j=>j.id===id))selected.delete(id);
          consent.checked=false;
          list.innerHTML=data.items.map(j=>row(j,selected)).join('')||'<p class="job-empty">No notes on this page. Import a synthetic document to queue it.</p>';
        }
        get('#job-counts').innerHTML=summary(data.counts);
        get('#job-progress').textContent=(data.active?'Run in progress · ':'')+'Page '+pages.length+' · '+count(data.items.length,'note');
        if(previousActive&&!data.active)get('#job-message').textContent='Run ended. Review the results and any remaining queued notes below.';
        previousActive=!!data.active;
        onUpdate(data.counts);
      }catch{
        get('#job-progress').textContent='Queue unavailable. Reconnecting to the local service…';
      }finally{
        loading=false;controls();
        if(form.isConnected)timer=setTimeout(poll,data?.active?1500:6000);
      }
    }
    function changePage(){
      consent.checked=false;selected.clear();data=null;stamp='';list.innerHTML='';poll();
    }
    get('#job-kind').onchange=()=>{pages.splice(1);changePage();};
    get('#job-next').onclick=()=>{pages.push(data.next);changePage();};
    get('#job-prev').onclick=()=>{pages.pop();changePage();};
    get('#job-select').onclick=()=>{
      if(selected.size===available().length)selected.clear();
      else for(const job of available())selected.add(job.id);
      consent.checked=false;controls();
    };
    list.onchange=event=>{
      const id=Number(event.target.value);
      if(event.target.checked)selected.add(id);else selected.delete(id);
      consent.checked=false;controls();
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled||!consent.checked)return;
      const key=take(form);if(!key)return;
      sending=true;controls();
      const message=get('#job-message');
      try{message.textContent=await start([...selected],key);selected.clear();}
      catch{get('.error').textContent='Could not confirm the run. Check the queue before retrying. Your records are saved.';}
      finally{sending=false;controls();poll();}
    };
    poll();
  }
  globalThis.Intake={button,status,fields,take,refreshImport,start,dialog,open};
})();
