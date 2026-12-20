// Single-patient application. The optional offline research workspace has a
// different page, controller, database, port and API.
(() => {
  'use strict';
  const {main,e,button,evidence,visitPanel}=Views;
  const $=q=>document.querySelector(q);
  const app=$('#app'),panel=$('#panel'),toast=$('#toast');
  const local=location.protocol==='http:'&&['localhost','127.0.0.1'].includes(location.hostname);
  const pages=new Set(['overview','sources','documents','encounters','about',...Object.keys(ChartGraph.categories)]);
  let s={},index=null,stack=[],saved=false,localModel=false,request,answerState,notice,idle,lastActive=0,epoch=0,searchID=0;
  const visible=()=>s.smart&&!!s.chart;
  const active=()=>s.sample ? visible() && s.pid===s.chart.patient.key && !WikiSmart.active() : WikiSmart.active();
  const loading=msg=>{app.innerHTML=`<div class="loading" role="status"><i class="leaf"></i>${e(msg)}</div>`;};
  function notify(message){
    clearTimeout(notice);toast.textContent=message;toast.hidden=false;
    notice=setTimeout(()=>toast.hidden=true,4300);
  }
  function discard(){searchID++;request?.abort();request=null;answerState=null;}
  function close(){panel.close();panel.innerHTML='';stack=[];panel.className='';}
  function clear(){
    epoch++;clearTimeout(idle);clearTimeout(notice);toast.hidden=true;toast.textContent='';
    discard();close();index?.close();index=null;s={};app.replaceChildren();
  }
  async function welcome(error='',sampleId=''){
    clear();const id=epoch;
    if(local){
      try{
        const config=await fetch('/api/patient/config',{credentials:'omit',cache:'no-store',redirect:'error'});
        if(!config.ok)throw Error();
        const cfg=await config.json();saved=cfg.keySaved===true;localModel=cfg.localModel===true;
      }catch{error='The local patient service is unavailable. Start Clearleaf and reload this page.';}
    }
    if(epoch!==id)return;
    if(sampleId&&!error)return openSample(sampleId);
    app.innerHTML=Welcome.html({error,local,saved,localModel});
    window.scrollTo(0,0);
  }
  function leave(message=''){
    try{WikiSmart.disconnect();}catch{}
    if(location.protocol!=='file:')history.replaceState(null,'',location.pathname);
    welcome(message);
  }
  const expired='Your session ended. Reconnect to see your records.';
  function touch(){
    if(!visible())return;
    if(lastActive&&Date.now()-lastActive>=900000)return leave(expired);
    lastActive=Date.now();clearTimeout(idle);idle=setTimeout(()=>leave(expired),900000);
  }
  for(const action of ['pointerdown','keydown','input','wheel'])document.addEventListener(action,touch,{passive:true});
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&visible()&&(!active()||Date.now()-lastActive>=900000))leave(expired);
  });
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',ev=>{if(ev.persisted)leave();});
  async function connect(){
    if(location.protocol==='file:')return welcome('Open this app through the website or the local server to connect.');
    clear();loading('Opening the SMART Health IT sandbox…');
    try{await WikiSmart.connect();}catch{leave('The sandbox could not open. Check the connection and allow session storage.');}
  }
  async function openSample(id){
    if(visible()||WikiSmart.active())return;
    const sample=SampleAccess.get(id);
    if(!sample)return;
    clear();
    const run=epoch;
    loading('Opening sample chart…');
    try{
      const list=[sample.patient,...sample.resources];
      const pid=PatientScope.validate(list);
      const shared=SampleAccess.hosted();
      index=new NoteIndex({saved:local&&saved,localModel:local&&localModel});
      s={pid,sample:id,shared,patientMode:true,hosted:!local,page:'overview',series:0,query:'',coverage:[]};
      lastActive=0;
      const result=await index.sync(list);
      if(run!==epoch)return;
      adopt(result);
      touch();render();window.scrollTo(0,0);
    }catch{
      if(run===epoch)leave('Unable to open this sample chart. Reload to try again.');
    }
  }
  function adopt(result){
    if(result.pid!==s.pid||result.chart.patient?.key!==s.pid)throw Error('context');
    Object.assign(s,result,{smart:true,patient:result.chart.patient.r});
  }
  async function refresh(first=false){
    if(s.syncing||s.sample)return;
    const run=++epoch;s.syncing=true;
    discard();close();s.anchor=null;
    loading(first?'Reading the authorized patient and related records…':'Refreshing my chart…');
    try{
      const {patient,resources,coverage,granted}=await WikiSmart.complete();
      if(epoch!==run)return;
      const pid='Patient/'+patient.id;
      if(!first&&pid!==s.pid)throw Error('context');
      const list=[patient,...resources];
      if(PatientScope.validate(list)!==pid)throw Error('context');
      if(first){
        index=new NoteIndex({saved,localModel});
        s={pid,hosted:!local,patientMode:true,page:'overview',series:0,query:'',syncing:true};
        lastActive=0;
      }
      WikiVectors.clear();
      loading('Indexing the records available in this session…');
      const result=await index.sync(list);
      if(run!==epoch)return;
      adopt(result);Object.assign(s,{coverage,granted,checked:new Date().toLocaleTimeString(),syncing:false,query:'',series:0});
      touch();render();
      if(!first)notify('Your chart now shows the current sandbox response.');
    }catch(err){
      if(run!==epoch)return;
      leave(err.message==='context'?'The patient context could not be verified. Reconnect and choose one fictional patient.':
        err.message==='patient'?'The authorized chart could not be read. Reconnect and grant read access.':
        err.message==='request'?'Unable to read these records. Reconnect and try again.':
        'The SMART connection ended or permission was declined. Reconnect to try again.');
    }
  }
  function render(askNow=false){
    if(!visible())return;
    discard();app.innerHTML=main(s,s.chart);
    resizeQuestion($('#search textarea'));
    if(s.query)search(askNow);
    else if(s.page==='about')About.render();
    else if(s.page==='allergies'&&s.chart.buckets.allergies.length&&s.coverage.some(x=>x.type==='AllergyIntolerance'&&x.status!=='ok')){
      $('main .intro')?.insertAdjacentHTML('beforeend','<p class="warning">The allergy request was incomplete. Allergy status is unknown.</p>');
    }
  }
  function go(page,query='',asking=false){
    if(!visible()||!pages.has(page))return;
    close();if(page!=='overview')s.anchor=null;
    Object.assign(s,{page,query:query.trim()});render(asking);window.scrollTo(0,0);
  }
  function sources(kind=''){
    Object.assign(s,{sourceKind:kind,sourceFilter:'',sourceOrder:'newest',sourcePage:0});go('sources');
  }
  function updateSources(page=0,focus=false){
    const out=$('#source-results');if(!out)return;
    s.sourcePage=page;out.innerHTML=Views.sourceResults(s,s.chart);
    if(focus){out.focus();$('.source-browser').scrollIntoView({block:'start'});}
  }
  function settings(){
    if(s.sample)return `<h2>Sample chart</h2>
      <p>${e(s.chart.patient.title)} is fictional. This chart has ${s.chart.visits.length} visits, ${s.chart.docs.length} documents and ${s.chart.indexed} searchable records. It is separate from the SMART sandbox.</p>
      <h3>AI and privacy</h3><p>${s.shared?'Google Apps Script receives your question and selected record IDs. OpenRouter and its model provider receive the question and corresponding fictional records.':s.localModel?'Your question stays on this computer.':'With a key, OpenRouter and its model provider receive your question and the selected records.'} Use fictional details only.</p>
      <p>Closing this chart clears the index and your current answer. It does not delete any information already sent to model providers.</p>
      ${button('leave','Close chart','outline')}`;
    const info=WikiSmart.settings;
    return `<h2>Data & settings</h2><p>Standalone patient access · SMART Health IT R4 · Read only</p>
    <p>Clearleaf builds the index in memory from the records returned for this session. Refresh replaces it. Sign out to clear it.</p>
    <div class="actions">${button('sync','Refresh records','outline')}${button('leave','Sign out','outline')}</div>
    <h3>AI and search</h3><p>${s.chart.indexed} searchable records, including ${s.chart.docs.length} with free text. Clearleaf combines keyword and semantic search, then reads the complete records selected for your question. Open a citation to see the matching text.</p>
    ${s.localModel?'<p>Local model enabled. Your questions are answered on this computer. Review claims against the original passages.</p>':s.keySaved?'<p>When you ask the agent a question, your saved Windows key sends the question and selected complete fictional records to OpenRouter and its model provider.</p>':index.browserAI?'<p>OpenRouter is enabled in this tab until sign-out. Only use fictional records.</p>':local?'<p>No saved key. A one-time key can be used when asking a question.</p>':
    `<form id="enable-ai"><p>Optional for synthetic data only. Use OpenRouter for answers until you sign out. When you ask a question, model providers receive your question and selected complete fictional records.</p>
    <label>OpenRouter API key<input type="password" required autocomplete="off" id="tab-key"></label><button class="primary">Enable AI for this tab</button></form>`}
    <h3>Last check · ${e(s.checked)}</h3><p>${s.chart.sources.length} related records returned. Missing data cannot rule anything out.</p>
    ${s.coverage.map(x=>`<div class="coverage">${e(x.type)}<span>${x.count} · ${e(x.status)}</span></div>`).join('')}
    <details><summary>SMART configuration</summary><h4>FHIR server (iss)</h4><code>${e(info.iss)}</code><h4>Public client ID</h4><code>${e(info.clientId)}</code><h4>Redirect URI</h4><code>${e(info.redirectUri)}</code>
    <h4>Requested scopes</h4><code>${e(info.scope)}</code><h4>Granted scopes</h4><code>${e(s.granted||'Not returned')}</code></details>`;
  }
  function show(label,body,wide=false){
    panel.className=wide?'wide':'';
    panel.innerHTML=`<div class="bar">${stack.length>1?button('back',icon('back',16)+'Back','inline'):'<span>'+e(label)+'</span>'}
      ${button('close',icon('close',22),'mini','','aria-label="Close"')}</div><div class="inside">${body}</div>`;
    if(!panel.open)panel.showModal();panel.scrollTop=0;
    const mark=panel.querySelector('.bodytext mark')||panel.querySelector('.record-fields mark');
    if(mark)requestAnimationFrame(()=>{
      if(mark.isConnected&&mark.getBoundingClientRect().bottom>innerHeight-75)mark.scrollIntoView({block:'center'});
    });
  }
  function push(page,id='',version,x){
    const [key,i]=id.split('#'),g=s.chart,n=g?.nodes.get(key);
    if(!g||n&&n.owner!==s.pid)return;
    stack.push({page,id,version,x});
    if(page==='source'&&n)show('Source evidence',evidence(n,i,version,x,true));
    else if(page==='visit'&&n)show('Encounter',visitPanel(n));
    else if(page==='settings')show('My chart',settings());
    else stack.pop();
  }
  async function search(askNow){
    const id=searchID,out=$('#matches'),q=s.query;
    const task=request=new AbortController();
    const status=msg=>{if(id===searchID)out.innerHTML=`<section class="card agent-card" role="status">${e(msg)}</section>`;};
    const ask=$('#search [data-a="ask"]');
    if(ask)ask.disabled=true;
    status('Reading your chart…');
    try{
      const state=await index.search(q,s.chart,undefined,task.signal,{anchor:s.anchor});
      if(id!==searchID)return;
      state.localModel=s.localModel;state.keySaved=s.keySaved;state.browserAI=!!(index.browserAI||s.shared);answerState=state;
      if(!active())return leave(expired);
      const allergyFailure=/allerg/i.test(q)&&s.coverage.some(x=>x.type==='AllergyIntolerance'&&x.status!=='ok');
      if(allergyFailure&&state.notice)state.notice='The allergy search was incomplete. Available records cannot establish allergy status.';
      out.innerHTML=AskView.agent(state,q);
      const form=$('#generate');
      if(form&&askNow&&active()&&$('#search [name="query"]')?.value.trim()===q){
        if(state.keySaved||state.localModel||state.browserAI){
          request=null;
          await generate(form);
        }else $('#answer-key')?.focus({preventScroll:true});
      }
    }catch(err){
      if(id!==searchID)return;
      if(['expired','context'].includes(err.message))return leave(expired);
      status('I couldn’t read the chart. Please try again.');
    }finally{if(request===task)request=null;if(id===searchID&&ask)ask.disabled=false;}
  }
  async function generate(form){
    const state=answerState;
    if(!state||state.scope!==s.pid||!state.evidence.length||request||!form.isConnected||
       !active()||$('#search [name="query"]')?.value.trim()!==s.query)return;
    const field=form.querySelector('#answer-key'),key=field?.value.trim(),submit=form.querySelector('button');
    if(field)field.value='';
    const label=submit.textContent,ask=$('#search [data-a="ask"]');
    if(ask)ask.disabled=true;
    submit.disabled=true;submit.textContent='Writing an answer…';
    const task=request=new AbortController();
    form.querySelector('.error').textContent='';
    try{
      if(s.shared&&globalThis.navigator?.onLine===false)throw Error('You’re offline. Reconnect to ask again or review the sources below.');
      const question=s.query;
      let claims=s.shared ? await SampleAccess.answer(s.sample,question,state,task.signal)
        :await index.answer(question,state,key,task.signal);
      // One retry for a mismatched free-route answer only. Do not repeat
      // a user's keyed request or allow stale results to cross chart changes.
      if(s.shared&&state===answerState&&form.isConnected&&active()&&WikiAnswers.offTopic(question,claims,state.evidence)){
        submit.textContent='Checking the answer against your records…';
        claims=await SampleAccess.answer(s.sample,question,state,task.signal);
      }
      if(state===answerState&&WikiAnswers.offTopic(question,claims,state.evidence)){
        throw Error('The response may have missed your question. Check the original sources below or ask again.');
      }
      if(state===answerState&&form.isConnected&&active()){
        const box=$('#generated');
        box.innerHTML=AskView.agentAnswer(state,claims);
        box.scrollIntoView({block:'nearest',behavior:'smooth'});
      }
    }catch(err){
      if(!form.isConnected)return;
      if(['expired','context'].includes(err.message))return leave(expired);
      form.querySelector('.error').textContent=err.message==='request'?'No verified AI answer was returned. The model may be unavailable or its reply failed citation checks. Review the sources below.':err.message;
    }finally{
      if(request===task)request=null;
      if(ask&&state===answerState)ask.disabled=false;
      submit.disabled=false;submit.textContent=label;
    }
  }
  function hideMenu(){
    const side=$('aside.open');
    if(!side)return;
    side.classList.remove('open');
    $('[data-a="menu"]')?.setAttribute('aria-expanded','false');
  }
  document.addEventListener('click',event=>{
    const b=event.target.closest('[data-a]');
    if(!b){if(event.target===panel)close();if(!event.target.closest('aside'))hideMenu();return;}
    const {a,id,version}=b.dataset;
    if(a!=='menu')hideMenu();
    if(a==='close')return close();
    if(a==='leave')return leave();
    if(!visible()){
      if(a==='connect')return connect();
      if(a==='samples')return show('Sample charts',Welcome.samples());
      if(a==='sample')return openSample(id);
      if(a==='info'){show('About Clearleaf',About.html({patientMode:true,hosted:!local}),true);About.render();}
      return;
    }
    if(!active())return leave(expired);
    switch(a){
      case 'menu':{
        const side=$('aside');
        if(!side)break;
        const opened=side.classList.toggle('open');
        b.setAttribute('aria-expanded',String(opened));
        if(opened)side.querySelector('button')?.focus();
        break;
      }
      case 'go':if(id==='sources')sources();else go(id);break;
      case 'patient':if(id===s.pid)go('overview');break;
      case 'source-kind':sources(id);break;
      case 'source-page':updateSources(Number(id),true);break;
      case 'order':s.oldest=!s.oldest;render();break;
      case 'clear':go(s.page);break;
      case 'back':{
        stack.pop();const prev=stack.pop();if(prev)push(prev.page,prev.id,prev.version,prev.x);else close();break;
      }
      case 'evidence':{
        const x=answerState?.targets[Number(id)];
        if(x?.patient===s.pid&&s.chart.nodes.get(x.source)?.owner===s.pid)push('source',x.id,x.version,x);
        break;
      }
      case 'sync':if(!s.sample)refresh();break;
      case 'focus-procedure':{
        const op=s.chart.nodes.get(id);
        if(op?.type==='Procedure'&&op.owner===s.pid&&op.r.status==='completed'){
          s.anchor=id;go('overview');$('#search [name="query"]')?.focus({preventScroll:true});
        }
        break;
      }
      case 'unfocus':s.anchor=null;go('overview');$('#search [name="query"]')?.focus({preventScroll:true});break;
      case 'settings':case 'visit':case 'source':
        push(a,id,version===undefined?undefined:Number(version));break;
    }
  });
  app.addEventListener('change',event=>{
    if(!visible())return;
    const {id,value}=event.target;
    if(id==='source-kind'){s.sourceKind=value;updateSources();}
    if(id==='source-order'){s.sourceOrder=value;updateSources();}
    if(id==='series'){s.series=Number(value);render();$('#series')?.focus({preventScroll:true});}
  });
  function resizeQuestion(field){
    if(!field||field.tagName!=='TEXTAREA')return;
    field.style.height='auto';
    field.style.height=Math.min(200,field.scrollHeight)+'px';
  }
  window.addEventListener('resize',()=>resizeQuestion($('#search textarea')));
  app.addEventListener('input',ev=>{
    if(ev.target.name==='query')resizeQuestion(ev.target);
    if(ev.target.id==='source-filter'){s.sourceFilter=ev.target.value;updateSources();}
    if(ev.target.name==='query'&&s.query){
      discard();$('#matches')?.replaceChildren();
      const ask=$('#search [data-a="ask"]');if(ask)ask.disabled=false;
    }
  });
  document.addEventListener('submit',event=>{
    event.preventDefault();const form=event.target;
    if(!visible()||!active())return leave(expired);
    if(form.id==='search'&&form.query.value.trim()&&!request)go(s.page,form.query.value,true);
    if(form.id==='generate')generate(form);
    if(form.id==='enable-ai'&&!s.sample){
      const key=$('#tab-key').value.trim();$('#tab-key').value='';
      if(!key)return;
      index.enableAnswers(key);close();notify('AI answers enabled for this tab.');
    }
  });
  panel.addEventListener('cancel',event=>{event.preventDefault();close();});
  document.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&event.target?.name==='query'&&event.target.tagName==='TEXTAREA'){
      event.preventDefault();event.target.form.requestSubmit();return;
    }
    const drawer=$('aside.open');
    if(drawer&&event.key==='Escape'){hideMenu();$('[data-a="menu"]')?.focus();return;}
    if(drawer&&event.key==='Tab'){
      const items=[...drawer.querySelectorAll('a[href],button:not([disabled])')].filter(x=>x.getClientRects().length);
      const first=items[0],last=items.at(-1);
      if(items.length&&(!drawer.contains(document.activeElement)||document.activeElement===(event.shiftKey?first:last))){
        event.preventDefault();(event.shiftKey?last:first).focus();
      }
      return;
    }
    if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&!panel.open){
      event.preventDefault();hideMenu();$('#search [name="query"]')?.focus();
    }
    if(['Enter',' '].includes(event.key)&&event.target.matches('.vertex')){
      event.preventDefault();event.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    }
  });
  const params=new URLSearchParams(location.search);
  if(location.protocol!=='file:'&&(WikiSmart.active()||params.has('code')||params.has('error')||params.has('state')))refresh(true);
  else if(!params.toString()&&/^#sample\/(treatment|infection|atlas)$/.test(location.hash)){
    const sampleId=location.hash.split('/')[1];
    history.replaceState(null,'',location.pathname);
    welcome('',sampleId);
  }else welcome();
})();
