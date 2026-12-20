// Private synthetic research workspace. The patient portal has its own controller.
(() => {
  'use strict';
  const {main,visitPanel,evidence,network,e,button,dt,doc}=Views;
  const {build}=ChartGraph;
  const $=q=>document.querySelector(q);
  const app=$('#app'),panel=$('#panel'),toast=$('#toast');

  const {api,hydrate}=Portal;
  const s={page:'patients',query:'',pid:'',rows:[],smart:false};
  let stack=[],generation=0,timer,viewer=null,request=null,answerState=null,filterTimer,lookup=0,chartToken=0;
  function notify(message) {
    clearTimeout(timer);toast.textContent=message;toast.hidden=false;
    timer=setTimeout(()=>toast.hidden=true,4600);
  }
  const current=()=>s.page==='library'?s.library:s.chart;
  function discard(){
    generation++;lookup++;chartToken++;clearTimeout(filterTimer);request?.abort();request=null;answerState=null;
  }
  // Only a single selected chart can use local free-form generation.
  const localNotice='Search and note extraction run on this computer. Free-form answers are unavailable in the local research workspace.';
  const atlasNotice='Free-form answers are unavailable across charts or in the Library. Open one patient to ask the local Qwen model and check citations.';
  const noticeFor=status=>status?.threadatlas?atlasNotice:localNotice;
  function chartRoute(status,scope){
    if(Portal.staticMode||Portal.cohort||status?.threadatlas!==true||!scope||
      ['patients','library','about'].includes(s.page)||scope!==s.pid||scope!==s.chart?.patient?.key)return '';
    if(status.localModel===true&&status.keySaved===false)return 'ask-local-chart';
    if(!status.localModel&&status.keySaved===true)return 'ask-saved-chart';
    return '';
  }
  const localChart=(status,scope)=>chartRoute(status,scope)==='ask-local-chart';
  const unknownNotice='Could not verify model settings. Ask again to retry.';
  const changedNotice='Model or key settings changed. Ask again to use the current settings.';
  const mode=status=>JSON.stringify([!!status?.threadatlas,!!status?.localModel,status?.keySaved]);
  const scoped=()=>!!s.pid&&s.chart?.patient?.key===s.pid&&!['patients','library','about'].includes(s.page);
  const currentQuestion=q=>scoped()&&s.query===q&&($('#search input')?.value?.trim()??q)===q;
  function searchLabels(notice){
    if(!notice)return;
    const hint=app.querySelector('.askHome small');
    if(hint)hint.textContent=notice;
    const ask=app.querySelector('[data-a="ask"]');
    if(ask)ask.textContent='Find evidence';
    const input=app.querySelector('#search input');
    if(input&&s.page!=='library'){
      input.placeholder='Search this chart…';
      input.setAttribute('aria-label','Search this chart');
    }
  }
  function render(askNow=false){
    discard();app.innerHTML=main(s,current());
    if($('#cohortAsk'))$('#cohortAsk').innerHTML=AskView.home(s);
    if(s.stats?.localModel&&!localChart(s.stats,s.pid))searchLabels(noticeFor(s.stats));
    if(!Portal.staticMode&&s.page==='patients')$('.dir-actions [data-a=importpatient]')?.insertAdjacentHTML('beforebegin',Intake.button(s.stats?.extractions));
    if(s.query){
      const id=generation;
      if(scoped()&&!askNow)$('#matches').textContent='The chart was refreshed. Ask again to use the updated records.';
      else runSearch().catch(()=>{
        if(id===generation&&$('#matches'))$('#matches').textContent='Search unavailable. Check the local server.';
      });
    }
    if(s.page==='about'&&s.stats){
      $('#about-metrics')?.insertAdjacentHTML('beforeend','<div id="portal-status">'+statsLine()+'</div>');
    }
  }
  function statsLine(){
    const m=s.stats;
    if(Portal.staticMode)return Intake.status(m);
    return Intake.status(m)+`<section class="card"><h2>${icon('source')}SQLite index</h2><p>${m.patients} patients · ${m.fact} facts · ${m.cell} narratives · ${m.chunk} passages · ${m.abstract} abstracts</p>
      <small>${m.pending} records awaiting vectors · ${m.unpublished} wiki pages awaiting publication · ${m.python?'Search worker connected':'Keyword fallback'}</small></section>`;
  }
  function extractionStatus(counts,saved,canSaveKey,localModel,threadatlas){
    if(s.stats){
      s.stats.keySaved=saved;s.stats.canSaveKey=canSaveKey;s.stats.localModel=localModel;s.stats.threadatlas=threadatlas;
      if(localModel&&!localChart(s.stats,s.pid))searchLabels(noticeFor(s.stats));
    }
    if(!s.stats||JSON.stringify(counts)===JSON.stringify(s.stats.extractions))return;
    s.stats.extractions=counts;
    const launcher=app.querySelector('.dir-actions .job-launch');
    if(launcher)launcher.outerHTML=Intake.button(counts);
    const box=$('#portal-status');
    if(box){
      box.innerHTML=statsLine();
      api('status').then(stats=>{if(box.isConnected){s.stats=stats;box.innerHTML=statsLine();}}).catch(()=>{});
    }
  }
  function close(){
    panel.close();panel.innerHTML='';stack=[];panel.className='';viewer=null;
  }
  async function directory(q='',after=''){
    const id=++lookup;
    const result=await api('directory',{q,after,limit:30});
    if(id!==lookup||s.page!=='patients')return;
    s.directory=result;s.cursor=after;s.filter=q;
    if($('#dir-list')){
      const template=document.createElement('template');template.innerHTML=Directory.html(s);
      for(const name of ['#dir-list','#dir-empty','.directory>.dir-tools:last-child']){
        $(name)?.replaceWith(template.content.querySelector(name));
      }
    }
  }
  async function go(page,query='',asking=false){
    discard();close();const id=generation;
    s.page=page;s.query=query.trim();s.asking=asking;
    if(!s.query&&['patients','about','library'].includes(page)){
      try{
        const [stats,dir,library]=await Promise.all([api('status'),api('directory'),page==='library'?api('chart',{pid:''}):null]);
        if(id!==generation)return;
        s.stats=stats;s.directory=dir;s.filter='';s.cursor='';
        if(library){s.rows=library.rows;s.library=build(s.rows,'');}
      }catch{
        if(id===generation)app.innerHTML=`<main class="launch"><div class="brand"><i class="leaf"></i>Clearleaf</div><div class="card"><h2>Open the research workspace</h2><p>Run <code>node serve.cjs --workspace</code> in the project folder, then open <a href="http://127.0.0.1:4177/">Clearleaf on port 4177</a>. The Synthea tab requires its own database.</p>${button('go','Retry','primary','patients')}</div></main>`;
        return;
      }
    }
    render(asking);window.scrollTo(0,0);
  }
  function sourceList(kind=''){
    Object.assign(s,{sourceKind:kind,sourceFilter:'',sourceOrder:'newest',sourcePage:0});
    return go('sources');
  }
  function updateSources(page=0,focus=false){
    const out=$('#source-results');
    if(!out||!s.chart||s.page!=='sources')return;
    s.sourcePage=page;
    out.innerHTML=Views.sourceResults(s,s.chart);
    if(focus){
      out.focus({preventScroll:true});
      $('.source-browser').scrollIntoView({block:'start'});
    }
  }
  function setChart(page,pid){
    const chart=hydrate(page);
    s.chart={...chart,provisional:!!(page.provisional||page.graph?.provisional||chart.provisional),
      sourceOnly:!!page.sourceOnly,extractionNotice:page.extractionNotice};
    s.rows=page.rows;s.pid=pid;s.patient=chart.patient.r;
  }
  async function checkIndex(control){
    const {pid}=s,id=chartToken;
    if(!s.chart?.provisional)return;
    control.disabled=true;
    try{
      const page=await api('wiki',{pid});
      if(id!==chartToken||!control.isConnected)return;
      if(page.sourceOnly){setChart(page,pid);render();return notify(page.extractionNotice);}
      if(!page.ready||page.provisional||page.graph?.provisional)return notify('Indexing is still in progress.');
      setChart(page,pid);
      render();
      notify('Chart index updated.');
    }catch{if(control.isConnected)notify('Could not check indexing. Your current chart is still available.');}
    finally{control.disabled=false;}
  }
  async function choose(pid){
    close();discard();const id=chartToken;
    try{
      let page=await api('wiki',{pid});
      if(id!==chartToken)return;
      if(!page.ready&&page.pending)app.innerHTML=`<main class="launch"><div class="card"><h2>Indexing this chart</h2><p>Building its wiki after the indexed graph is complete…</p>${button('go','Back to patients','outline','patients')}</div></main>`;
      for(let i=0;!page.ready&&page.pending&&i<120;i++){
        await new Promise(resolve=>setTimeout(resolve,800));
        if(id!==chartToken)return;
        page=await api('wiki',{pid});
      }
      if(id!==chartToken)return;
      if(!page.ready)throw Error();
      setChart(page,pid);s.series=0;
      go('overview');
    }catch{if(id===chartToken){go('patients');notify('Chart unavailable or still indexing. Check Workspace status for progress.');}}
  }
  function openExtractionLink(){
    if(location.hash!=='#openrouter'||Portal.staticMode||!s.stats)return;
    history.replaceState(null,'',location.pathname+location.search);
    if(s.stats.localModel)return notify('Local extraction is active. No API key is needed.');
    if(!$('#jobs'))push('extractions');
    const field=$('#job-key');
    field?.scrollIntoView({block:'center'});
    field?.focus();
  }
  window.addEventListener('hashchange',openExtractionLink);

  function show(label,body,wide=false){
    panel.className=wide?'wide':'';
    panel.innerHTML=`<div class="bar">${stack.length>1?button('back',icon('back',16)+'Back','inline'):'<span>'+e(label)+'</span>'}
    ${button('close',icon('close',22),'mini','','aria-label="Close"')}</div><div class="inside">${body}</div>`;
    if(!panel.open)panel.showModal();
    panel.scrollTop=0;
    const mark=panel.querySelector('.bodytext mark')||panel.querySelector('.record-fields mark');
    if(mark)requestAnimationFrame(()=>{if(!mark.isConnected)return;
      if(mark.getBoundingClientRect().bottom>innerHeight-80)mark.scrollIntoView({block:'center'});
    });
  }
  function push(page,id='',v,x){
    stack.push({page,id,v,x});drawPanel(page,id,v,x);
  }
  function back(){
    stack.pop();const item=stack.at(-1);
    if(item)drawPanel(item.page,item.id,item.v,item.x);else close();
  }

  function settings(){
    if(Portal.staticMode)return '<h2>Data & settings</h2>'+Intake.fields();
    const atlas=!!s.stats?.threadatlas;
    const title=atlas?'ThreadAtlas':Portal.cohort?'Synthea · Legacy mentions':'Demo charts · Legacy mentions';
    if(s.stats?.localModel)return `<h2>Data & settings</h2><h3>Local research · ${title}</h3>
      <p>Use synthetic data only. This single-user SQLite workspace keeps records and indexes on disk. Anyone with access to the local service can read the data. Keep the service private.</p>
      ${Intake.fields(true,false,true,atlas)}
      <p>Open processing history to inspect failures or retry queued notes.</p>
      ${Intake.button(s.stats.extractions)}
      <h3>Search and answers</h3><p>${atlas?'Qwen runs on this computer. Open one patient’s chart and select Ask an AI Agent. Follow the numbered citations to check the original records. Directory and Library searches only return evidence.':localNotice}</p>`;
    const saved=s.stats?.keySaved;
    return `<h2>Data & settings</h2><h3>Local research · ${title}</h3>
      <p>Use synthetic data only. This single-user SQLite workspace keeps imports and indexes on disk. Anyone with access to the local service can use its data and saved key. Keep the service private.</p>
      <h3>${saved?'Automatic extraction is on':'No saved OpenRouter key'}</h3>
      <p>${saved?'Imports use the saved key. Use Extract notes → Forget key to remove the shared key.':'Eligible text waits in the local queue. Structured fields and original passages remain searchable without a key.'}</p>
      <p>With a key, ${Intake.scope(false,atlas)}</p>
      ${s.stats?.canSaveKey?'<p>'+keyStorage+'</p>':'<p>Key storage requires Windows. Here a supplied extraction key lasts for one run.</p>'}
      <p><b>Processing history</b> shows status and errors. Use <b>Stop after this ${atlas?'package':'note'}</b> to pause a run. Removing a key cannot recall text already sent.</p>
      ${Intake.button(s.stats?.extractions)}
      <h3>Search and answers</h3>
      <p>Search runs locally. In one chart, <b>Ask an AI Agent</b> sends your question and selected excerpts to OpenRouter and its providers ${saved?'using the saved key':'after you supply a key for that request'}. Excerpts can contain names. Use synthetic data only. Both AI features use <code>openrouter/free</code> with no paid fallback.</p>
      <p><a href="./research.html" target="_blank" rel="noopener noreferrer">Query aggregate counts</a> from the separate Synthea snapshot. For education only. No clinical advice.</p>`;
  }
  const keyStorage='Windows protects the saved key for your account across restarts. Saving it starts all queued and failed notes here, including Library, and enables automatic extraction on future imports. Other local workspaces and the patient service share this key. Connecting or refreshing a patient chart can send all its eligible synthetic notes to OpenRouter and its model providers.';
  function importKey(){
    const atlas=!!s.stats?.threadatlas;
    if(Portal.staticMode||s.stats?.localModel||s.stats?.keySaved)return Intake.fields(true,!!s.stats?.keySaved,!!s.stats?.localModel,atlas);
    const note=s.stats?.canSaveKey
      ?keyStorage
      :'This key applies to one extraction run. This system does not support Windows key storage.';
    return `<div class="job-auth"><strong>Optional note extraction</strong><p>Leave blank to queue eligible text locally. With a key, ${Intake.scope(false,atlas)}</p>
      <label>OpenRouter API key (optional)<input type="password" id="job-key" autocomplete="new-password" spellcheck="false" maxlength="1024" placeholder="sk-or-…"></label>
      <small class="job-storage">${note}</small></div>`;
  }
  async function openControls(page){
    const id=generation;
    try{
      const status=await api('status');
      if(id!==generation||panel.open)return;
      s.stats=status;
      push(page);
    }catch{notify('Cannot check extraction settings. Check the local service and try again.');}
  }
  function entryForm(type='note'){
    const raw=type==='json';
    return `<h2>Add records</h2><div class="tabs">${button('tab','Document',raw?'':'active','note')}${button('tab','FHIR JSON',raw?'active':'','json')}</div>
    <form id="import" data-kind="${type}">
    <p class="muted">Synthetic data only. ${raw?'Import FHIR resources or Bundles. Patient IDs determine ownership, including when an encounter arrives later.':'Start a note with “Patient ID: example123” to create or update a chart. A name alone stays unassigned.'}</p>
    <label>Choose one or more ${raw?'JSON':'text or Markdown'} files<input id="file" type="file" multiple accept="${raw?'.json,application/json':'.txt,.md,text/plain,text/markdown'}"></label>
    <div id="single-entry">${raw?'':`<label>Document title<input id="title" maxlength="160" placeholder="Consultation note"></label>
      <label>Document date (optional)<input id="day" type="date"></label>`}
    <label>${raw?'FHIR JSON':'Original text'}<textarea id="body" spellcheck="false" rows="6" placeholder="Paste ${raw?'FHIR JSON':'a note'} here…"></textarea></label>
    ${raw?'':'<div class="actions">'+button('sample','Use example','inline')+'</div>'}</div>
    <div id="destination"></div>${importKey()}<div class="error" role="alert"></div><div class="actions">${button('close','Cancel','outline')}<button class="primary" type="submit">${s.stats?.localModel||s.stats?.keySaved?'Import and extract':'Import records'}</button></div></form>`;
  }
  function incoming(){
    const form=$('#import');
    if(form.batch)return form.batch;
    const text=$('#body').value;
    if(!text.trim())throw Error('blank');
    if(form.dataset.kind==='json')return Ledger.parse(text);
    return [{resourceType:'Note',text,title:$('#title').value.trim()||'Imported note',date:$('#day').value}];
  }
  function destinations(){
    const box=$('#destination');if(!box)return;
    Intake.refreshImport($('#import'),true);
    try{
      const list=incoming(), ids=new Set();let unassigned=0;
      for(const r of list){
        const id=r.resourceType==='Patient'?'Patient/'+r.id:r.resourceType==='Note'?Identity.fromText(r.text).patient:ChartGraph.patientRef(r);
        if(id)ids.add(id);else unassigned++;
      }
      box.innerHTML=`<div class="relation">${list.length} records · ${ids.size} patient IDs · ${unassigned} unassigned<br>${e([...ids].slice(0,5).join(', '))}</div>`;
    }catch{box.innerHTML='';}
  }
  async function save(form){
    if(s.page!=='patients')return;
    const key=s.stats?.localModel?'':Intake.take(form);if(key===null)return;
    Intake.refreshImport(form);
    const submit=form.querySelector('[type=submit]');submit.disabled=true;
    try{
      const list=incoming();
      if(!list.length)throw Error('blank');
      // Another local tab can change the shared key while a file is open.
      const status=await api('status');
      if(!form.isConnected)return;
      if(!!s.stats?.localModel!==!!status.localModel||!!s.stats?.keySaved!==!!status.keySaved||
         !!s.stats?.threadatlas!==!!status.threadatlas||!!s.stats?.canSaveKey!==!!status.canSaveKey){
        s.stats=status;
        form.querySelector('.job-auth').outerHTML=importKey();
        Intake.refreshImport(form);
        submit.disabled=false;
        form.querySelector('.error').textContent='Extraction settings changed. Review them before importing.';
        return;
      }
      const persist=key&&status.canSaveKey;
      if(persist){
        await api('save-key',{key});
        s.stats.keySaved=true;
        if(!form.isConnected)return;
        form.querySelector('.job-auth').outerHTML=importKey();
        Intake.refreshImport(form);
      }
      const result=await api('ingest',{list});
      if(!form.isConnected)return;
      const jobs=result.jobs||[],saved=result.added+' added · '+result.revised+' revised · '+result.ignored+' unchanged.';
      let message='';
      if(result.autoError)message=status.localModel?'Records saved. Check the local model and extraction queue.':'Records saved. The saved key could not be read. Replace it to retry.';
      else if(key&&!persist&&jobs.length){
        try{await api('run-extraction',{ids:jobs,key});result.autoQueued=jobs.length;}
        catch{message='Records saved. Check the extraction queue.';}
      }
      if(!form.isConnected)return;
      await go('patients');
      if(s.page!=='patients'||panel.open)return;
      if(message)push('extractions',saved+' '+message);
      else notify(saved+(result.autoQueued?' Automatic extraction started for '+result.autoQueued+' notes.':jobs.length?' '+jobs.length+' awaiting extraction.':' No pending notes from this import.'));
    }catch(err){
      submit.disabled=false;form.querySelector('.error').textContent=err.message==='credentials'?'Could not save the key. Check it and retry.':err.message==='conflict'?'The record ID conflicts with an existing patient. No changes imported.':'Check the file type, IDs and content. Use supported FHIR JSON or text. The upload limit is 10 MB.';
    }
  }
  async function assign(form){
    const patient=$('#owner').value.trim();
    if(patient&&!/^Patient\/[A-Za-z0-9.-]+$/.test(patient)){notify('Use Patient/id as shown in the directory.');return;}
    if(!Portal.staticMode){
      const status=await api('status');
      if(!form.isConnected)return;
      if(!!s.stats?.threadatlas!==!!status.threadatlas||!!s.stats?.localModel!==!!status.localModel||!!s.stats?.keySaved!==!!status.keySaved){
        s.stats=status;
        form.querySelector('.error').textContent='Extraction settings changed. Reopen this panel to review them before saving.';
        form.querySelector('button').disabled=true;
        return;
      }
    }
    await api('link',{key:form.dataset.id,patient});
    await go('patients');notify('Record assignment updated.');
  }

  function drawPanel(page,id,v,x){
    const [key,index]=id.split('#'),n=(viewer||current())?.nodes.get(key);
    switch(page){

      case 'settings':show('Workspace',settings());break;

      case 'about':show('About the abstract',`<h2>How the abstract works</h2><p>This is a selection of chart entries. It highlights up to three dated conditions, the most recent encounter, a note excerpt and a care plan when available. It does not resolve contradictions or determine which problems are current.</p><p>Numbers lead to highlighted passages or structured FHIR fields. Note categories can include family history or a negative statement. Check the source before interpreting a result.</p>`);break;
      case 'map':show('Record map',`<h2>${e(s.chart.patient.title)}</h2>${network(s.chart)}<p>Select any point to inspect it. Green marks encounters, purple marks documents and blue marks other source records.</p><small>Preview of up to ten encounters and eighteen linked sources per visit. The full chart remains searchable.</small>`,true);break;
      case 'source':if(n){
        if(n.type==='Patient'&&n.r.generated&&Array.isArray(n.r.derivedFrom)){
          const graph=viewer||current();
          show('Source evidence',`<h2>${e(n.title)}</h2><p>Chart created from the patient reference in these records. A matching Patient resource has not arrived.</p>${n.r.conflict?'<div class="warning">Names disagree for this identifier. Verify the sources.</div>':''}${n.r.derivedFrom.map(k=>graph.nodes.get(k)).filter(Boolean).map(x=>doc(x)).join('')}`);
        }else show('Source evidence',evidence(n,index,v,x));
      }break;
      case 'visit':if(n)show('Encounter',visitPanel(n));break;
      case 'importpatient':if(s.page==='patients')show('Research intake',entryForm());break;
      case 'extractions':{
        const local=!!s.stats?.localModel,atlas=!!s.stats?.threadatlas;
        show('Note processing',Intake.dialog(id,local,atlas),true);
        const storage=panel.querySelector('.job-storage');
        if(storage&&s.stats?.canSaveKey)storage.textContent=keyStorage;
        Intake.open(extractionStatus,local,atlas);
      }break;
      case 'assign':if(n&&!ChartGraph.declared(n.r))show('Library',`<h2>Review patient link</h2>
        <p>${e(n.title)} · ${dt(n.date)}</p><div class="bodytext">${e(n.body||n.title)}</div>
        <form id="assign" data-id="${e(n.key)}"><label>Existing patient reference<input id="owner" value="${e(n.owner)}" placeholder="Patient/maya"></label>
        <p>Use the exact patient ID from the directory. An empty field returns a document to the Library.</p>
        ${s.stats?.threadatlas?'<p>'+(s.stats.localModel||s.stats.keySaved?'Saving triggers automatic extraction. '+Intake.scope(!!s.stats.localModel,true):'Saving queues all eligible notes in affected charts for extraction.')+'</p>':''}
        <label class="check"><input type="checkbox" required>I verified this selection against the source.</label>
        <div class="error"></div><button class="primary">Save link</button></form>`);break;
    }
  }
  async function runSearch(){
    const id=generation,out=$('#matches'),q=s.query;
    const scope=s.page==='patients'?null:s.page==='library'?'':s.pid;
    const expectedMode=mode(s.stats);
    // A service restart can change the model while this tab stays open.
    const settings=scope!==''&&!Portal.staticMode?api('status').catch(()=>null):s.stats;
    out.innerHTML=scope?`<p role="status">${icon('sparkle')}Reading the chart…</p>`:
      `<h2>${icon('search')}Searching ${scope===null?'all indexed patients':'the library'}…</h2>`;
    let data=await api('search',{question:scope?AskView.searchText(q):q,pid:scope});
    const status=await settings;
    if(id!==generation||scope&&!currentQuestion(q))return;
    const changed=scope&&!Portal.staticMode&&(expectedMode!==mode(status)||expectedMode!==mode(s.stats));
    if(status)s.stats=status;
    if(changed){out.textContent=status?changedNotice:unknownNotice;return;}
    // Reuse the patient portal's version checks and local cross-encoder only
    // inside one selected chart. Directory and library retain separate scopes.
    const chart=scope?s.chart:null;
    if(scope){
      if(chart?.patient?.key!==scope)throw Error('context');
      const hits=PatientIndex.shortlist(data.hits,chart);
      const task=request=new AbortController();
      try{
        const order=await PatientIndex.rerank(q,hits,task.signal);
        if(id!==generation||task.signal.aborted||!currentQuestion(q))return;
        if(expectedMode!==mode(s.stats)){out.textContent=changedNotice;return;}
        data={...data,...order};
      }catch(error){
        if(id!==generation||task.signal.aborted)return;
        throw error;
      }finally{if(request===task)request=null;}
    }
    answerState=AskView.build(data,scope,q,chart);
    answerState.keySaved=status?.keySaved===true;
    answerState.localModel=!!status?.localModel;
    answerState.chartRoute=chartRoute(status,scope);
    answerState.blocked=answerState.localModel&&!localChart(status,scope)?noticeFor(status):
      !Portal.staticMode&&typeof status?.keySaved!=='boolean'?unknownNotice:'';
    if(scope){
      if(answerState.blocked){out.textContent=answerState.blocked;return;}
      Object.assign(answerState,{question:q,expectedMode});
      out.innerHTML=AskView.agent(answerState,q);
      const form=$('#generate');
      if(form&&answerState.evidence.length&&(answerState.localModel||answerState.keySaved&&!Portal.staticMode))await generate(form);
      return;
    }
    out.innerHTML=`<div class="intro"><span class="eyebrow">${scope===null?'All patients':'Library only'}</span><h1>${scope===null?'Across the directory':'Search results'}</h1>
      ${scope===null?AskView.home(s)+button('go',icon('back',15)+'Return to directory','inline','patients'):''}
      <p>${data.semantic?'Keyword + BGE semantic retrieval':'Keyword retrieval'}${data.approximate?' · Approximate vector candidates':''} · Ranked matches can miss ${scope===null?'patients':'records'}.</p>
      ${data.pending?'<div class="warning">'+data.pending+' records still being embedded. Search again once indexing completes.</div>':''}</div>
      ${!answerState.blocked?AskView.form(answerState,q,s.asking):''}
      <div id="ranked">${AskView.listHTML(answerState)}</div>`;
    searchLabels(answerState.blocked);
  }
  async function openCitation(index){
    const state=answerState, x=state?.targets[index];
    if(!x)return;
    let g=current();
    if(state.scope===null){
      const page=await api('wiki',{pid:x.patient});
      if(!page.ready){notify('Wiki is being indexed. Try again shortly.');return;}
      g=hydrate(page);
    }
    if(answerState!==state)return;
    const n=g?.nodes.get(x.source);
    if(!n||n.owner!==x.patient||!n.row.versions[x.version]){notify('Source changed. Run the search again.');return;}
    viewer=g;
    push('source',x.id,x.version,x);
  }
  async function askVerifiedChart(state,question){
    if(state.chartRoute!==chartRoute(s.stats,state.scope)||state.evidence.some(x=>x.patient!==state.scope||x.alias!=='P1'||
      s.chart.nodes.get(x.source)?.row.current!==x.version))throw Error('stale');
    const evidence=state.evidence.map(WikiAnswers.excerpt);
    const refs=state.evidence.map(({source,version,id,start,end})=>({source,version,id,start:start??null,end:end??null}));
    const body={pid:state.scope,scope:'chart',question,evidence,refs};
    if(state.panel)body.panel=refs.map(x=>x.source);
    const result=await api(state.chartRoute,body);
    return WikiAnswers.parse(JSON.stringify(result),evidence);
  }
  async function generate(form){
    const state=answerState;
    if(!state||state.blocked||state.scope===''||!state.evidence.length||request||!form.isConnected)return;
    const current=()=>state===answerState&&form.isConnected&&(!state.scope||state.scope===s.pid&&currentQuestion(state.question));
    if(!current())return;
    if(state.localModel?!localChart(s.stats,state.scope):s.stats?.localModel)return;
    const saved=state.keySaved===true&&!Portal.staticMode;
    const field=form.querySelector('#answer-key'),key=field?.value.trim(),submit=form.querySelector('button');
    if(field)field.value='';
    const label=submit.textContent;
    submit.disabled=true;submit.textContent='Generating…';
    const task=new AbortController();request=task;
    form.querySelector('.error').textContent='';
    try{
      if(!Portal.staticMode){
        const status=await api('status').catch(()=>null);
        if(request!==task||!current())return;
        const changed=state.localModel?!localChart(status,state.scope)||!localChart(s.stats,state.scope):
          status?.localModel||s.stats?.localModel||status?.keySaved!==saved;
        if(changed||state.chartRoute!==chartRoute(status,state.scope)||state.chartRoute!==chartRoute(s.stats,state.scope)||
          state.scope&&(state.expectedMode!==mode(status)||state.expectedMode!==mode(s.stats))){
          state.blocked=typeof status?.keySaved==='boolean'?changedNotice:unknownNotice;
          if(status)s.stats=status;
          form.closest('.answerOptions').textContent=state.blocked;
          if(!state.scope)searchLabels(state.blocked);
          return;
        }
      }
      const claims=state.chartRoute?await askVerifiedChart(state,s.query):saved?await WikiAnswers.askSaved(s.query,state.evidence,state.scope,task.signal)
        :await WikiAnswers.ask(s.query,state.evidence,key,task.signal);
      if(request===task&&current())$('#generated').innerHTML=state.scope?AskView.agentAnswer(state,claims):AskView.answer(state,claims);
    }catch(err){
      if(current()){
        let message=err.message;
        if(state.chartRoute){
          if(message==='stale')message='The chart changed. Reopen it and search again.';
          else if(state.localModel)message='The local model did not return a verified answer. Check the selected sources or try again.';
          else if(message==='rate_limit')message='OpenRouter rate limited this free model request (HTTP 429). Try again later. Your reviewed sources are still available.';
          else if(message==='credentials')message='Could not read the saved OpenRouter key. Check Data & settings and search again.';
          else message='OpenRouter did not return a verified answer. Check the selected sources or try again.';
        }
        form.querySelector('.error').textContent=message;
      }
    }finally{
      if(request===task)request=null;
      submit.disabled=false;submit.textContent=label;
    }
  }

  document.addEventListener('click',event=>{
    const b=event.target.closest('[data-a]');
    if(!b){if(event.target===panel)close();if(!event.target.closest('aside'))$('aside')?.classList.remove('open');return;}
    const {a,id,version}=b.dataset;
    if(a!=='menu')$('aside')?.classList.remove('open');
    switch(a){
      case 'menu':$('aside').classList.toggle('open');break;
      case 'go':if(id==='sources')sourceList();else go(id);break;
      case 'source-kind':sourceList(id);break;
      case 'source-page':updateSources(Number(id),true);break;
      case 'check-index':checkIndex(b);break;
      case 'patient':choose(id);break;
      case 'order':s.oldest=!s.oldest;render();break;
      case 'clear':go(s.page);break;
      case 'back':back();break;
      case 'close':close();break;

      case 'first':directory(s.filter||'');break;
      case 'nextdir':directory(s.filter||'',s.directory.next);break;
      case 'evidence':openCitation(Number(id)).catch(()=>notify('Source unavailable.'));break;
      case 'ask':break; // Native form submission handles both clicks and Enter once.

      case 'settings':case 'importpatient':case 'extractions':
        if(panel.open)push(a);else openControls(a);
        break;
      case 'tab':show('Research intake',entryForm(id));break;
      case 'sample':
        $('#title').value='Consultation summary';
        $('#day').value='2026-12-16';
        $('#body').value='Patient ID: demo-river\nPatient name: River Chen\nDocument date: 2026-12-16\n\nAllergies: The patient described hives after exposure to latex.\nResults: Home blood pressure was 116/72 mmHg.\nFollow-up: Bring the reading log to the next appointment.';
        destinations();break;
      default:push(a,id,version===undefined?undefined:Number(version));
    }
  });

  app.addEventListener('change',event=>{
    if(event.target.id==='source-kind'){s.sourceKind=event.target.value;updateSources();}
    if(event.target.id==='source-order'){s.sourceOrder=event.target.value;updateSources();}
    if(event.target.id==='record-filter'&&answerState)$('#ranked').innerHTML=AskView.listHTML(answerState,event.target.value);
    if(event.target.id==='series'){s.series=Number(event.target.value);render();$('#series')?.focus({preventScroll:true});}
  });
  app.addEventListener('input',event=>{
    if(scoped()&&s.query&&event.target===$('#search input')&&event.target.value.trim()!==s.query){
      discard();
      s.query=event.target.value;
      const out=$('#matches');if(out)out.textContent='';
      return;
    }
    if(event.target.id==='source-filter'){s.sourceFilter=event.target.value;updateSources();return;}
    if(event.target.id!=='findpatient')return;
    clearTimeout(filterTimer);
    filterTimer=setTimeout(()=>directory(event.target.value).catch(()=>notify('Directory unavailable.')),180);
  });
  document.addEventListener('submit',event=>{
    event.preventDefault();const form=event.target;
    if(form.id==='population'){if(form.question.value.trim())go('patients',form.question.value,true);return;}
    if(form.id==='search'){
      if(scoped()&&!form.query.value.trim()){form.query.focus();return;}
      go(s.page,form.query.value,scoped());return;
    }
    if(form.id==='generate')generate(form);
    if(form.id==='import')save(form);
    if(form.id==='assign')assign(form).catch(()=>{form.querySelector('.error').textContent='Check the patient ID against your directory.';});
  });
  panel.addEventListener('input',event=>{
    if(['body','day','title'].includes(event.target.id))destinations();
    if(event.target.id==='job-key'&&$('#import'))Intake.refreshImport($('#import'));
  });
  panel.addEventListener('change',async event=>{
    const t=event.target;
    if(t.id==='version')push('source',t.dataset.key,Number(t.value));
    if(t.id==='file'&&t.files.length){
      const files=[...t.files],form=$('#import'),json=form.dataset.kind==='json';
      const feedback=panel.querySelector('.error');
      const submit=form.querySelector('[type=submit]');submit.disabled=true;
      form.batch=null;$('#body').value='';Intake.refreshImport(form,true);
      try{
        if(files.reduce((n,f)=>n+f.size,0)>9e6)throw Error();
        const batch=[];
        for(const file of files){
          const text=await file.text();
          if(!form.isConnected)return;
          if(!text.trim()||text.includes('\u0000'))throw Error();
          if(json)batch.push(...Ledger.parse(text));
          else batch.push({resourceType:'Note',title:file.name.replace(/\.(txt|md)$/i,''),text});
          if(files.length===1){
            $('#body').value=text;
            if(!json)$('#title').value=batch[0].title;
          }
        }
        Intake.refreshImport(form,true);
        if(files.length>1)form.batch=batch;
        $('#single-entry').hidden=!!form.batch;
        feedback.textContent='';destinations();submit.disabled=false;
      }catch{feedback.textContent='Select supported files again. Keep a batch under 9 MB.';}
    }
  });

  panel.addEventListener('cancel',event=>{event.preventDefault();close();});
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape')$('aside')?.classList.remove('open');
    if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&!panel.open){
      event.preventDefault();($('#search input')||$('#findpatient'))?.focus();
    }
    if(['Enter',' '].includes(event.key)&&event.target.matches('.vertex')){
      event.preventDefault();event.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));
    }
  });
  // This page never handles OAuth responses. Only retain the local dataset choice.
  const params=new URLSearchParams(location.search);
  if([...params.keys()].some(k=>k!=='workspace')){
    history.replaceState(null,'',location.pathname+(Portal.cohort?'?workspace=synthea':''));
  }
  go('patients').then(openExtractionLink);
})();
