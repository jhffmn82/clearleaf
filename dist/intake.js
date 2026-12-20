// Saved credentials stay on the local server. The queue below is read-only.
(() => {
  'use strict';
  const states={pending:'Queued',running:'Running',complete:'Complete',failed:'Failed'};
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
    if(Portal.staticMode)return '<section class="card"><h2>Browser edition</h2><p>This edition can display previously labeled mentions. Automatic extraction requires the local service.</p></section>';
    const heading=stats.threadatlas?'ThreadAtlas extraction':'Legacy mention extraction';
    const totals=stats.threadatlas?count(Number(stats.atlasPackages)||0,'current package')+' · '+count(Number(stats.modelFacts)||0,'extracted fact')
      :count(Number(stats.modelFacts)||0,'labeled mention');
    return `<section class="card job-status"><div class="heading"><h2>${icon('sparkle',20)}${heading}</h2>${button(stats.extractions)}</div>
      ${summary(stats.extractions)}<small>${totals}. Verify each result against its source.</small></section>`;
  }
  function scope(localModel,threadatlas){
    if(threadatlas)return 'ThreadAtlas processes each patient’s eligible notes together and each unassigned note separately. Changes to notes or patient links can '+
      (localModel?'reprocess earlier notes on this computer.':'send all eligible notes in affected charts, including earlier notes, to OpenRouter and its model providers.');
    return localModel?'The local model labels mentions in individual notes.':'OpenRouter and its model providers receive eligible synthetic text to label mentions in individual notes.';
  }
  function fields(importing=false,saved=false,localModel=false,threadatlas=false){
    if(Portal.staticMode)return '<p>Browser edition · Imports last until reload. Use the local edition for automatic extraction.</p>';
    if(localModel)return '<div class="job-auth"><strong>Local note extraction</strong><p>Extraction runs automatically on import. '+scope(true,threadatlas)+' No API key is needed.</p></div>';
    if(importing&&saved)return '<div class="job-auth"><strong>Automatic extraction is on</strong><p>Imports use your saved key. '+scope(false,threadatlas)+'</p></div>';
    return `<div class="job-auth">
      ${importing?'<strong>Optional note extraction</strong><p>Leave blank to queue eligible text locally. With a key, '+scope(false,threadatlas)+'</p>':''}
      <label>OpenRouter API key${importing?' (optional)':''}<input type="password" id="job-key" autocomplete="new-password" spellcheck="false" maxlength="1024" placeholder="sk-or-…" ${importing?'':'required'}></label>
      <small class="job-storage">On Windows, Clearleaf encrypts your key for your account and uses it automatically for future imports.</small>
    </div>`;
  }
  function take(form){
    if(Portal.staticMode)return '';
    const input=form.querySelector('#job-key');
    if(!input||input.disabled)return '';
    const key=input.value.trim();
    input.value='';
    return key;
  }
  function refreshImport(form){
    if(Portal.staticMode)return;
    const field=form.querySelector('#job-key');
    form.querySelector('[type=submit]').textContent=!field||field.value.trim()?'Import and extract':'Import records';
  }
  function dialog(message='',localModel=false,threadatlas=false){
    const target=localModel?'on this computer':'through OpenRouter and its model providers';
    return `<h2>${threadatlas?'ThreadAtlas extraction':'Legacy mention extraction'}</h2>
      <form id="jobs">
        <div role="status" id="job-message">${Views.e(message)}</div>
        <div id="job-counts"></div>
        ${localModel?'':'<div class="job-saved" hidden><strong>Automatic extraction is on</strong><button type="button" class="inline" id="job-forget">Forget key</button></div>'}
        ${fields(false,false,localModel,threadatlas)}
        <p id="job-scope">Extract all processes every queued and failed note in ${Portal.cohort?'Synthea':'this workspace'}, including unassigned notes, ${target}. ${localModel?'':scope(false,threadatlas)+' '}Synthetic data only.</p>
        <div class="error" role="alert"></div>
        <div class="actions">
          <span id="job-progress" role="status">Checking the queue…</span>
          <button type="submit" class="primary" id="job-run" disabled>Extract all</button>
          <button type="button" class="outline" id="job-stop" hidden>Stop after this ${threadatlas?'package':'note'}</button>
        </div>
        <details id="job-log"><summary>Processing history</summary>
          ${threadatlas?'<p>Counts above refer to notes. Each package reports requests on its first note. Each fact counts once, under the first source it cites.</p>':''}
          <div class="job-nav"><button type="button" class="inline" id="job-prev" disabled>Previous</button>
          <span id="job-page"></span><button type="button" class="inline" id="job-next" disabled>Next</button></div>
          <div id="job-list"></div>
        </details>
      </form>`;
  }
  function row(job){
    const {e}=Views,state=Object.hasOwn(states,job.state)?job.state:'unknown';
    return `<div class="job-row" data-state="${state}">
      <span><strong>${e(job.title||job.key)}</strong>
        <small>${e(job.key.split('/')[0])} · ${e(job.pid||'Library')} · ${e(job.date||'Undated')} · ${Number(job.chars).toLocaleString()} characters</small>
        <small>${e((job.models||[]).join(', '))}${job.requests?' · '+count(Number(job.requests),'request'):''}${state==='complete'?' · '+count(Number(job.count),'fact'):''}</small>
        ${job.error?`<span class="error">${e(job.error)}</span>`:''}</span>
      <span class="job-state">${states[state]||'Unknown'}</span></div>`;
  }
  function open(onUpdate,localModel=false,threadatlas=false){
    const unit=threadatlas?'package':'note';
    const form=document.querySelector('#jobs'),get=q=>form.querySelector(q);
    const list=get('#job-list'),submit=get('#job-run'),stop=get('#job-stop'),forget=get('#job-forget');
    const progress=get('#job-progress'),message=get('#job-message'),input=get('#job-key');
    let data,sending=false,timer,stamp='',pollId=0;
    const pages=[0];
    function controls(){
      const active=!!data?.active,saved=!!data?.keySaved,eligible=data?.eligible||0;
      const changed=data&&(!!data.localModel!==localModel||!!data.threadatlas!==threadatlas);
      get('#job-next').disabled=sending||!data?.next;
      get('#job-prev').disabled=sending||pages.length<2;
      get('.job-auth').hidden=!!changed||(!localModel&&(saved||active));
      get('#job-scope').hidden=!!changed;
      if(!localModel){
        get('.job-saved').hidden=!!changed||!saved;
        if(saved||changed)input.value='';
        input.disabled=sending||saved||active||!!changed;
        forget.disabled=sending||!!changed;
      }
      submit.hidden=active||!!changed||((saved||localModel)&&eligible===0);
      submit.disabled=sending||!data||active||!!changed||(!eligible&&(saved||localModel));
      submit.textContent=sending?'Working…':eligible?(saved||localModel?'Extract all ':'Save & extract all ')+eligible.toLocaleString()+(eligible===1?' note':' notes'):localModel?'Extract all':'Save key';
      if(!localModel&&!changed&&data?.canSaveKey===false&&!saved){
        get('.job-storage').textContent='Saving requires Windows. This key is used for one run only.';
        submit.textContent='Extract all '+count(eligible,'note');
        submit.disabled=submit.disabled||!eligible;
      }
      stop.hidden=!active;
      stop.disabled=sending||!!data?.stopping;
      stop.textContent=data?.stopping?'Stopping…':'Stop after this '+unit;
      if(data)progress.textContent=active?(data.stopping?'Finishing the current '+unit:'Extracting · '+data.counts.complete.toLocaleString()+' complete'):eligible?eligible.toLocaleString()+' ready to extract':'Queue empty';
      const limited=!active&&data?.items?.find(item=>item.state==='failed'&&item.error?.startsWith('Rate limited.'));
      if(limited)progress.textContent=limited.error+' Completed OpenRouter calls are saved.';
      if(changed)progress.textContent='Extraction settings changed. Reopen this panel before continuing.';
    }
    async function poll(){
      clearTimeout(timer);
      if(!form.isConnected||sending)return;
      const id=++pollId;
      try{
        const result=await Portal.api('extractions',{after:pages.at(-1)});
        if(!form.isConnected||id!==pollId)return;
        if(data?.active&&!result.active)message.textContent=data.stopping?'Stopped. Remaining notes stay queued.':result.eligible?'Run ended. Check processing history for any failures.':'Extraction complete.';
        data=result;
        const items=JSON.stringify(data.items);
        if(stamp!==items){
          stamp=items;
          list.innerHTML=data.items.map(row).join('')||'<p class="job-empty">No notes yet.</p>';
        }
        get('#job-counts').innerHTML=summary(data.counts);
        get('#job-page').textContent='Page '+pages.length;
        onUpdate(data.counts,data.keySaved,data.canSaveKey,!!data.localModel,!!data.threadatlas);
      }catch{
        if(id===pollId){data=null;progress.textContent='Cannot reach the local service. Reconnecting…';}
      }finally{
        if(id===pollId){controls();if(form.isConnected)timer=setTimeout(poll,data?.active?1500:6000);}
      }
    }
    async function action(fn){
      if(sending||!data)return;
      sending=true;pollId++;clearTimeout(timer);controls();
      const error=get('.error');error.textContent='';message.textContent='';
      try{message.textContent=await fn();}
      catch(err){error.textContent=err.message==='stale'?'The queue changed. Review the new count and try again.':err.message==='credentials'?'Could not use the key. Check or replace it.':'Could not confirm the request. Check the queue and try again.';}
      finally{sending=false;await poll();}
    }
    get('#job-next').onclick=()=>{if(data?.next){pages.push(data.next);get('#job-next').disabled=true;poll();}};
    get('#job-prev').onclick=()=>{if(pages.length>1){pages.pop();get('#job-prev').disabled=true;poll();}};
    stop.onclick=()=>action(async()=>{await Portal.api('stop-extraction');return 'Stopping after the current '+unit+'.';});
    if(!localModel)forget.onclick=()=>action(async()=>{await Portal.api('forget-key');return 'Key removed. New notes will wait in the local queue.';});
    form.onsubmit=event=>{
      event.preventDefault();
      if(submit.disabled||!data||data.active)return;
      const key=localModel?'':take(form),{eligible,through,keySaved,canSaveKey}=data;
      if(!localModel&&!keySaved&&!key){input.focus();return;}
      action(async()=>{
        const res=key&&canSaveKey?await Portal.api('save-key',{key}):await Portal.api('run-extraction',{all:true,through,expected:eligible,...(key?{key}:{})});
        if(!eligible)return 'Key saved. New files will be processed automatically.';
        return count(res.accepted,'note')+' accepted. You can close this panel.';
      });
    };
    poll();
  }
  globalThis.Intake={button,status,scope,fields,take,refreshImport,dialog,open};
})();
