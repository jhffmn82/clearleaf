// Single-patient application. The optional offline research workspace has a
// different page, controller, database, port and API.
(() => {
  'use strict';
  const {main,e,button,evidence,visitPanel,network,empty,dt}=Views;
  const $=q=>document.querySelector(q);
  const app=$('#app'),panel=$('#panel'),toast=$('#toast');
  const local=location.protocol==='http:'&&['localhost','127.0.0.1'].includes(location.hostname);
  const pages=new Set(['overview','all','sources','documents','table','encounters','about',...Object.keys(ChartGraph.categories)]);
  let s={},index=null,stack=[],saved=false,localModel=false,threadatlas=false,request,answerState,notice,idle,poll,lastActive=0,epoch=0,searchID=0;
  const visible=()=>s.smart&&!!s.chart;
  const loading=msg=>{app.innerHTML=`<div class="loading" role="status"><i class="leaf"></i>${e(msg)}</div>`;};
  function notify(message){
    clearTimeout(notice);toast.textContent=message;toast.hidden=false;
    notice=setTimeout(()=>toast.hidden=true,4300);
  }
  function discard(){searchID++;request?.abort();request=null;answerState=null;}
  function close(){panel.close();panel.innerHTML='';stack=[];panel.className='';}
  function clear(){
    epoch++;clearTimeout(idle);clearTimeout(poll);clearTimeout(notice);toast.hidden=true;toast.textContent='';
    discard();close();index?.close();index=null;s={};app.replaceChildren();
  }
  async function welcome(error=''){
    clear();const id=epoch;
    if(local){
      try{
        const config=await fetch('/api/patient/config',{credentials:'omit',cache:'no-store',redirect:'error'});
        if(!config.ok)throw Error();
        const cfg=await config.json();saved=cfg.keySaved===true;localModel=cfg.localModel===true;threadatlas=cfg.threadatlas===true;
      }catch{error='The local patient service is unavailable. Start Clearleaf and reload this page.';}
    }
    if(epoch!==id)return;
    app.innerHTML=Welcome.html({error,local,saved,localModel,threadatlas});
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
    if(!document.hidden&&visible()&&(!WikiSmart.active()||Date.now()-lastActive>=900000))leave(expired);
  });
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',ev=>{if(ev.persisted)leave();});
  async function connect(){
    if(location.protocol==='file:')return welcome('Open this app through the website or the local server to connect.');
    clear();loading('Opening the SMART Health IT sandbox…');
    try{await WikiSmart.connect();}catch{leave('The sandbox could not open. Check the connection and allow session storage.');}
  }
  function adopt(result){
    if(result.pid!==s.pid||result.chart.patient?.key!==s.pid)throw Error('context');
    Object.assign(s,result,{smart:true,patient:result.chart.patient.r});
  }
  async function refresh(first=false){
    if(s.syncing)return;
    const run=++epoch;s.syncing=true;
    clearTimeout(poll);discard();close();
    loading(first?'Reading the authorized patient and related records…':'Refreshing my chart…');
    try{
      const {patient,resources,coverage,granted}=await WikiSmart.complete();
      if(epoch!==run)return;
      const pid='Patient/'+patient.id;
      if(!first&&pid!==s.pid)throw Error('context');
      const list=[patient,...resources];
      if(PatientScope.validate(list)!==pid)throw Error('context');
      if(first){
        index=new PatientIndex(local);
        s={pid,hosted:!local,patientMode:true,page:'overview',series:0,query:'',syncing:true};
        lastActive=0;
      }
      WikiVectors.clear();
      loading('Building your chart and connecting the sources…');
      const result=await index.sync(list);
      if(run!==epoch)return;
      adopt(result);Object.assign(s,{coverage,granted,checked:new Date().toLocaleTimeString(),syncing:false,query:'',series:0});
      touch();render();schedule();
      if(!first)notify('Your chart now shows the current sandbox response.');
    }catch(err){
      if(run!==epoch)return;
      leave(err.message==='context'?'The patient context could not be verified. Reconnect and choose one fictional patient.':
        err.message==='patient'?'The authorized chart could not be read. Reconnect and grant read access.':
        err.message==='request'?'Could not build a private chart. Check the local patient service and reconnect.':
        'The SMART connection ended or permission was declined. Reconnect to try again.');
    }
  }
  function schedule(){
    clearTimeout(poll);
    if(!visible()||!(s.active||local&&s.stats.pending))return;
    const id=epoch;
    poll=setTimeout(async()=>{
      if(!visible()||epoch!==id)return;
      if(document.hidden||s.query||panel.open||s.page==='table'||s.page==='sources'||$('#search input')?.value||document.activeElement===$('#search input'))return schedule();
      try{
        const result=await index.chart();
        if(id!==epoch||s.query||panel.open)return;
        const changed=result.stats.extractions.complete!==s.stats.extractions.complete||result.stats.extractions.failed!==s.stats.extractions.failed;
        adopt(result);
        if(changed&&s.page!=='about')render();else progress();
      }catch{if(id===epoch)leave(expired);}
      finally{if(id===epoch)schedule();}
    },3500);
  }
  function progress(){
    const area=$('#patient-progress');if(!area)return;
    const {extractions:x,pending}=s.stats;
    const text=[];
    if(pending)text.push('Indexing '+pending+' items for semantic search');
    if(s.active)text.push('Reading synthetic notes · '+x.complete+' complete');
    else if(s.chart.atlas?.size)text.push(s.chart.atlas.size+' ThreadAtlas records · check against sources');
    else if(x.complete)text.push(s.stats.modelFacts+(s.stats.modelFacts===1?' AI mention':' AI mentions')+' · check against sources');
    if(x.failed)text.push(x.failed+(x.failed===1?' note':' notes')+' could not be extracted');
    if(x.pending&&!s.active)text.push(x.pending+(x.pending===1?' note':' notes')+' searchable without AI extraction');
    area.innerHTML=text.length?e(text.join(' · '))+' '+button('settings','Details','inline'):'';
  }
  function render(){
    if(!visible())return;
    discard();app.innerHTML=main(s,s.chart);progress();
    if(s.query)search();
    else if(s.page==='about')About.render();
    else if(s.page==='table')table();
    else if(s.page==='allergies'&&s.chart.buckets.allergies.length&&s.coverage.some(x=>x.type==='AllergyIntolerance'&&x.status!=='ok')){
      $('main .intro')?.insertAdjacentHTML('beforeend','<p class="warning">The allergy request was incomplete. Allergy status is unknown.</p>');
    }
    else if(s.page==='overview'){
      const g=s.chart;
      const prompts=[];
      if(g.buckets.medications.length||g.docs?.some(n=>n.body))prompts.push('Which medicines did I actually try, and why did I stop?');
      if(g.docs?.some(n=>n.body))prompts.push('What symptoms did I report, and what changed at later visits?');
      if(g.visits.some(v=>v.r.status==='finished'))prompts.push('What follow-up was planned, and what happened next?');
      if(!prompts.length)return;
      $('.patient-search')?.insertAdjacentHTML('afterend',`<div class="suggested">${prompts.map(q=>button('prompt',e(q),'inline',q)).join('')}</div>`);
    }
  }
  function go(page,query='',asking=false){
    if(!visible()||!pages.has(page))return;
    close();Object.assign(s,{page,query:query.trim(),asking});render();window.scrollTo(0,0);schedule();
  }
  function sources(kind=''){
    Object.assign(s,{sourceKind:kind,sourceFilter:'',sourceOrder:'newest',sourcePage:0});go('sources');
  }
  function updateSources(page=0,focus=false){
    const out=$('#source-results');if(!out)return;
    s.sourcePage=page;out.innerHTML=Views.sourceResults(s,s.chart);
    if(focus){out.focus();$('.source-browser').scrollIntoView({block:'start'});}
  }
  function table(){
    const g=s.chart,out=$('#patient-table');
    const labels={fact:'Fact or mention',cell:'Narrative',chunk:'Source passage',abstract:'Abstract'};
    out.innerHTML=`<div class="intro"><span class="eyebrow">My chart · ${g.records.length} indexed rows</span><h1>Evidence table</h1>
      <p>These are the rows searched when you ask a question. Several rows may describe the same event. Open a reference to check the source.</p></div>
      <section class="card"><div class="source-tools">
      <label>Contains<input type="search" id="row-filter" placeholder="Text, date or source type" autocomplete="off"></label>
      <label>Row type<select id="row-kind"><option value="">All rows</option>${Object.entries(labels).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Category<select id="row-category"><option value="">All categories</option>${Object.entries(ChartGraph.categories).map(([k,v])=>`<option value="${k}">${e(v)}</option>`).join('')}</select></label></div>
      <div id="row-results"></div></section>`;
    let page=0;
    function draw(){
      const q=$('#row-filter').value.toLowerCase().trim(),k=$('#row-kind').value,c=$('#row-category').value;
      const records=g.records.filter(r=>(!k||k===r.kind)&&(!c||r.items.some(x=>x.category===c))&&
        [r.text,r.source.type,r.source.date,r.source.title].join(' ').toLowerCase().includes(q));
      const count=records.length,total=Math.ceil(count/25);
      $('#row-results').innerHTML=`<div class="heading"><h2>${count.toLocaleString()} matching row${count===1?"":"s"}</h2>
        <div>${page?button('previous-row','Previous','inline'):''} ${page+1<total?button('next-row','Next','inline'):''}</div></div>
        <div class="row-scroll"><table class="my-evidence"><thead><tr><th>Date</th><th>Row type</th><th>Searchable text</th><th>Sources</th></tr></thead><tbody>${records.slice(page*25,page*25+25).map(r=>
          `<tr><td>${r.atlas&&!r.atlas.date?'See sources':dt(r.items[0]?.date||r.source.date)}</td><td>${r.atlas?e(Views.atlasLabel(r)):labels[r.kind]}</td><td>${e(r.text)}</td><td>${r.items.map((x,i)=>button('row-source',e((x.source||x).kind)+' ['+(i+1)+']','inline',r.id,'data-position="'+i+'"')).join(' ')}</td></tr>`).join('')}</tbody></table></div>`;
      for(const [a,delta] of [['previous-row',-1],['next-row',1]]){
        const control=out.querySelector('[data-a="'+a+'"]');
        if(control)control.onclick=()=>{page+=delta;draw();out.scrollIntoView({block:'start'});};
      }
    }
    out.oninput=()=>{page=0;draw();};draw();
  }
  function settings(){
    const info=WikiSmart.settings,x=s.stats.extractions,total=Object.values(x).reduce((a,b)=>a+b,0);
    return `<h2>Data & settings</h2><p>Standalone patient access · SMART Health IT R4 · Read only</p>
    <p>${local?'Your chart uses a temporary, separate SQLite database on this computer.':'Your chart is built in this tab.'} Refresh replaces it with the records the sandbox currently returns. Sign out to end this session.</p>
    <div class="actions">${button('sync','Refresh records','outline')}${button('leave','Sign out','outline')}</div>
    <h3>AI and search</h3><p>${total} eligible text sources · ${x.complete} extracted · ${x.failed} failed · ${s.threadatlas||s.chart.atlas?.size?(s.chart.atlas?.size||0)+' ThreadAtlas records':s.stats.modelFacts+' verified quotes'}. Structured facts and source text remain searchable without model access.</p>
    ${s.threadatlas?'<p>ThreadAtlas reads eligible notes together to extract relationships, narratives and abstracts. Search can find these generated records. Answers use the original source passages, which you can review before sending.</p>':''}
    ${s.localModel?'<p>Local model enabled. Synthetic note extraction and answers run on this computer. Review claims against the original passages.</p>':s.keySaved?'<p>Your saved Windows key automatically sends eligible synthetic text to OpenRouter. AI answers require a separate request.</p>':index.browserAI?'<p>OpenRouter is enabled in this tab until sign-out. Only use fictional records.</p>':local?'<p>No saved key. A one-time key can be used when asking a question.</p>':
    `<form id="enable-ai"><p>Optional for synthetic data only. Enable OpenRouter for this tab to extract all eligible text and use the same key for answers. Model providers receive note text. No paid fallback.</p>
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
    else if(page==='map')show('Record map',`<h2>${e(g.patient.title)}</h2>${network(g)}<p>Select a point to see its source. This map samples recent visits and records. All sources remain searchable.</p>`,true);
    else if(page==='about')show('About the abstract','<h2>How the abstract works</h2><p>Rules select dated conditions, your latest completed encounter and upcoming appointments, a note excerpt and a care plan when available. The result can be incomplete. Use each numbered citation to check the original source.</p>');
    else stack.pop();
  }
  async function search(){
    const id=searchID,out=$('#matches'),q=s.query;
    const task=request=new AbortController();
    const status=msg=>{if(id===searchID)out.innerHTML=`<h2>${icon('search')}${e(msg)}</h2>`;};
    status('Searching my chart…');
    try{
      const state=await index.search(q,s.chart,(n,total,stage)=>status(stage==='rerank'?'Reranking '+total+' sources on this device…':'Indexing my chart · '+n+' / '+total),task.signal);
      if(id!==searchID)return;
      state.localModel=s.localModel;state.keySaved=s.keySaved;state.browserAI=index.browserAI;answerState=state;
      const data=state.data;
      const allergyFailure=/allerg/i.test(q)&&s.coverage.some(x=>x.type==='AllergyIntolerance'&&x.status!=='ok');
      if(allergyFailure&&state.notice)state.notice='The allergy search was incomplete. Available records cannot establish allergy status.';
      out.innerHTML=`<div class="intro"><span class="eyebrow">My chart only · ${e(s.chart.patient.title)}</span><h1>Search results</h1>
      <p>${data.semantic?'Keyword + BGE semantic search':'Keyword search'} · ${data.hits.length} source record${data.hits.length===1?'':'s'}${AskView.rankingLabel(data)}</p>
      ${data.pending?'<p>Semantic indexing is still in progress. Some matches may be missing.</p>':''}</div>
      ${AskView.summary(state)}
      ${state.notice||state.panel?'':Views.trendCard(Measurements.match(s.chart.trends,q))}
      ${AskView.form(state,q,s.asking)}
      <div id="ranked">${AskView.listHTML(state)}</div>`;
    }catch(err){
      if(id!==searchID)return;
      if(['expired','context'].includes(err.message))return leave(expired);
      status('Search unavailable. Try again or open the Evidence table.');
    }finally{if(request===task)request=null;}
  }
  async function generate(form){
    const state=answerState;
    if(!state||state.scope!==s.pid||!state.evidence.length||request||!form.isConnected)return;
    const field=form.querySelector('#answer-key'),key=field?.value.trim(),submit=form.querySelector('button');
    if(field)field.value='';
    submit.disabled=true;submit.textContent='Generating…';
    const task=request=new AbortController();
    form.querySelector('.error').textContent='';
    try{
      const claims=await index.answer(s.query,state,key,task.signal);
      if(state===answerState&&form.isConnected){
        const box=$('#generated');
        box.innerHTML=AskView.answer(state,claims);
        box.scrollIntoView({block:'center',behavior:'smooth'});
      }
    }catch(err){
      if(!form.isConnected)return;
      if(['expired','context'].includes(err.message))return leave(expired);
      form.querySelector('.error').textContent=err.message==='request'?'No verified AI answer was returned. The model may be unavailable or its reply failed citation checks. Review the sources below.':err.message;
    }finally{
      if(request===task)request=null;
      submit.disabled=false;submit.textContent='Generate answer';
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
      if(a==='info'){show('About Clearleaf',About.html({patientMode:true,hosted:!local}),true);About.render();}
      return;
    }
    if(!WikiSmart.active())return leave(expired);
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
      case 'row-source':{
        const r=s.chart.records.find(r=>r.id===id),x=r?.items[Number(b.dataset.position)];
        if(!x)break;
        const raw=r.kind==='chunk'&&x===r.source&&r.start!=null;
        push('source',x.id||x.key,undefined,raw?{start:r.start,end:r.end,text:x.body.slice(r.start,r.end)}:undefined);break;
      }
      case 'evidence':{
        const x=answerState?.targets[Number(id)];
        if(x?.patient===s.pid&&s.chart.nodes.get(x.source)?.owner===s.pid)push('source',x.id,x.version,x);
        break;
      }
      case 'ask':{
        const input=$('#search input');
        if(!input.value.trim()){input.focus();notify('Enter a question in the search field first.');}
        else go(s.page,input.value,true);break;
      }
      case 'prompt':go(s.page,id,true);break;
      case 'sync':refresh();break;
      case 'settings':case 'map':case 'about':case 'visit':case 'source':
        push(a,id,version===undefined?undefined:Number(version));break;
    }
  });
  app.addEventListener('change',event=>{
    if(!visible())return;
    const {id,value}=event.target;
    if(id==='source-kind'){s.sourceKind=value;updateSources();}
    if(id==='source-order'){s.sourceOrder=value;updateSources();}
    if(id==='record-filter'&&answerState)$('#ranked').innerHTML=AskView.listHTML(answerState,value);
    if(id==='series'){s.series=Number(value);render();$('#series')?.focus({preventScroll:true});}
  });
  app.addEventListener('input',ev=>{if(ev.target.id==='source-filter'){s.sourceFilter=ev.target.value;updateSources();}});
  document.addEventListener('submit',event=>{
    event.preventDefault();const form=event.target;
    if(!visible()||!WikiSmart.active())return leave(expired);
    if(form.id==='search')go(s.page,form.query.value);
    if(form.id==='generate')generate(form);
    if(form.id==='enable-ai'){
      const key=$('#tab-key').value.trim();$('#tab-key').value='';
      if(!key)return;
      const run=epoch;index.extract(key);close();
      index.chart().then(result=>{if(run===epoch){adopt(result);render();schedule();notify('AI enabled for this tab.');}}).catch(()=>{if(run===epoch)leave(expired);});
    }
  });
  panel.addEventListener('cancel',event=>{event.preventDefault();close();});
  document.addEventListener('keydown',event=>{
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
      event.preventDefault();hideMenu();$('#search input')?.focus();
    }
    if(['Enter',' '].includes(event.key)&&event.target.matches('.vertex')){
      event.preventDefault();event.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    }
  });
  const params=new URLSearchParams(location.search);
  if(location.protocol!=='file:'&&(WikiSmart.active()||params.has('code')||params.has('error')||params.has('state')))refresh(true);
  else welcome();
})();
