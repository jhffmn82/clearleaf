(() => {
  'use strict';
  const {main,results,visitPanel,evidence,network,e,format,button,tag,empty,dt,initial,doc,fact,src}=Views;
  const {build,name,categories}=ChartGraph;
  const $=q=>document.querySelector(q);
  const app=$('#app'),panel=$('#panel'),toast=$('#toast');

  const {api,hydrate}=Portal;
  const s={page:'patients',query:'',pid:'',rows:[],smart:false,coverage:[],stored:true};
  let stack=[],generation=0,timer,syncing=0,viewer=null,request=null,answerState=null,filterTimer,lookup=0,chartToken=0;
  function notify(message) {
    clearTimeout(timer);toast.textContent=message;toast.hidden=false;
    timer=setTimeout(()=>toast.hidden=true,4600);
  }
  const current=()=>s.page==='library'?s.library:s.chart;
  const choices=(items,selected)=>items.map(([id,label])=>`<option value="${e(id)}" ${id===selected?'selected':''}>${e(label)}</option>`).join('');
  function discard(){
    generation++;lookup++;chartToken++;clearTimeout(filterTimer);request?.abort();request=null;answerState=null;
  }
  function render(){
    discard();app.innerHTML=main(s,current());
    if($('#cohortAsk'))$('#cohortAsk').innerHTML=AskView.home(s);
    if(!s.smart&&!Portal.staticMode&&s.page==='patients')$('.dir-actions [data-a=importpatient]')?.insertAdjacentHTML('beforebegin',Intake.button(s.stats?.extractions));
    if(s.query)runSearch().catch(()=>{if($('#matches'))$('#matches').textContent='Search unavailable. Reload to retry.';});
    if(s.page==='about'){
      if(s.stats&&!s.smart){
        const box=$('#about-metrics')||$('main .intro');
        box.insertAdjacentHTML('beforeend','<div id="portal-status">'+statsLine()+'</div>');
      }
      if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>About.render(),{once:true});
      else About.render();
    }
  }
  function statsLine(){
    const m=s.stats;
    if(Portal.staticMode)return `<section class="card"><h2>Browser edition</h2><p>${m.patients} synthetic charts. This GitHub Pages edition searches a static snapshot in the browser. Your added records last for this tab. SQLite, the Python worker and batch extraction run only in the downloadable local edition.</p></section>`;
    return Intake.status(m)+`<section class="card"><h2>${icon('source')}SQLite index</h2><p>${m.patients} patients · ${m.fact} facts · ${m.cell} narratives · ${m.chunk} passages · ${m.abstract} abstracts</p>
      <small>${m.pending} records awaiting vectors · ${m.unpublished} wiki pages awaiting publication · ${m.python?'ThreadAtlas worker connected':'Keyword fallback'}</small></section>`;
  }
  function extractionStatus(counts){
    if(s.smart||!s.stats||JSON.stringify(counts)===JSON.stringify(s.stats.extractions))return;
    s.stats.extractions=counts;
    const launcher=app.querySelector('.dir-actions .job-launch');
    if(launcher)launcher.outerHTML=Intake.button(counts);
    const box=$('#portal-status');
    if(box){
      box.innerHTML=statsLine();
      api('status').then(stats=>{if(box.isConnected){s.stats=stats;box.innerHTML=statsLine();}}).catch(()=>{});
    }
  }
  function rebuild(){
    s.chart=build(s.rows,s.pid);s.library=build(s.rows,'');s.patient=s.chart.patient.r;
  }
  function close(){
    panel.close();panel.innerHTML='';stack=[];panel.className='';viewer=null;
  }
  async function directory(q='',after=''){
    const id=++lookup;
    const result=await api('directory',{q,after,limit:30});
    if(id!==lookup||s.smart||s.page!=='patients')return;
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
    if(!s.smart&&!s.query&&['patients','about','library'].includes(page)){
      try{
        const [stats,dir,library]=await Promise.all([api('status'),api('directory'),page==='library'?api('chart',{pid:''}):null]);
        if(id!==generation||s.smart)return;
        s.stats=stats;s.directory=dir;s.filter='';s.cursor='';
        if(library){s.rows=library.rows;s.library=build(s.rows,'');}
      }catch{
        if(id===generation)app.innerHTML=`<main class="launch"><div class="brand"><i class="leaf"></i>Clearleaf</div><div class="card"><h2>Could not load the demo</h2><p>Check your connection and reload the page.</p>${button('go','Retry','primary','patients')}</div></main>`;
        return;
      }
    }
    render();window.scrollTo(0,0);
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
    s.chart={...chart,provisional:!!(page.provisional||page.graph?.provisional||chart.provisional)};
    s.rows=page.rows;s.pid=pid;s.patient=chart.patient.r;
  }
  async function checkIndex(control){
    const {pid}=s,id=chartToken;
    if(!s.chart?.provisional||s.smart)return;
    control.disabled=true;
    try{
      const page=await api('wiki',{pid});
      if(id!==chartToken||!control.isConnected||s.smart)return;
      if(!page.ready||page.provisional||page.graph?.provisional)return notify('Indexing is still in progress.');
      setChart(page,pid);
      render();
      notify('Chart index updated.');
    }catch{if(control.isConnected)notify('Could not check indexing. Your current chart is still available.');}
    finally{control.disabled=false;}
  }
  async function choose(pid){
    if(s.smart){
      if(s.pid&&s.pid!==pid)return;
      s.pid=pid;rebuild();return go('overview');
    }
    close();discard();const id=chartToken;
    WikiVectors.clear();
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
    }catch{if(id===chartToken){go('patients');notify('Chart unavailable or still indexing. Check About for progress.');}}
  }
  function demo(){
    syncing++;WikiVectors.clear();
    Object.assign(s,{smart:false,pid:'',failure:false,syncing:false,coverage:[],granted:'',rows:[],chart:null,patient:null});
    go('patients').then(openExtractionLink);
  }
  function openExtractionLink(){
    if(location.hash!=='#openrouter'||Portal.staticMode||s.smart||s.syncing||WikiSmart.active())return;
    history.replaceState(null,'',location.pathname+location.search);
    if(!$('#jobs'))push('extractions','Choose the synthetic notes to extract, then paste your key below. It is cleared when you start.');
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
    const mark=panel.querySelector('details[open] mark, .bodytext mark');
    if(mark)requestAnimationFrame(()=>{if(!mark.isConnected)return;
      const pre=mark.closest('pre');if(pre)pre.scrollTop=Math.max(0,mark.offsetTop-70);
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
    const info=WikiSmart.settings;
    return `<h2>Data & settings</h2><h3>${s.smart?'SMART Health IT · R4':'Synthetic workspace'}</h3>
      <p>${s.smart?'Read-only. Clearleaf checks for updates every three minutes while this tab is visible. Imports and snapshots last until reload or disconnect.':'This browser demo uses fictional records. Added records disappear on reload.'}</p>
      ${s.smart?button('leave',icon('exit')+'Disconnect SMART','outline'):button('connect',icon('connect')+'Connect SMART','primary')}
      ${s.smart?`<h3>Last check · ${e(s.checked)}</h3><p>Counts reflect the last request. Earlier records stay in this session if a later search omits them.</p>${s.coverage.map(x=>`<div class="coverage">${e(x.type)}<span>${x.count} · ${e(x.status)}</span></div>`).join('')}`:''}
      <details><summary>SMART configuration</summary><p>Patient standalone · authorization code with PKCE</p>
      <h4>FHIR base URL</h4><code>${e(info.iss)}</code><h4>Public client ID</h4><code>${e(info.clientId)}</code>
      <h4>Redirect URI</h4><code>${location.protocol==='file:'?'Requires HTTP or HTTPS':e(info.redirectUri)}</code>
      <h4>Requested scopes</h4><code>${e(info.scope)}</code>${s.smart?'<h4>Granted scopes</h4><code>'+e(s.granted||'Not returned')+'</code>':''}</details>
      <h3>About this prototype</h3><p>Use synthetic data only. No clinical advice. Missing records cannot rule out a condition or allergy. An order does not establish medication use.</p>
      <p>Search runs locally. Optional answers send the selected evidence and question to OpenRouter. Batch note extraction and persistent storage require the local edition.</p>
      `;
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
    <div id="destination"></div>${Intake.fields(true)}<div class="error" role="alert"></div><div class="actions">${button('close','Cancel','outline')}<button class="primary" type="submit">Import records</button></div></form>`;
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
    if(s.smart||s.page!=='patients')return;
    const key=Intake.take(form);if(key===null)return;
    Intake.refreshImport(form);
    const submit=form.querySelector('[type=submit]');submit.disabled=true;
    try{
      const list=incoming();
      if(!list.length)throw Error('blank');
      const result=await api('ingest',{list});
      if(!form.isConnected)return;
      const jobs=result.jobs||[],saved=result.added+' added · '+result.revised+' revised · '+result.ignored+' unchanged.';
      let message='';
      if(key&&jobs.length){
        try{message=await Intake.start(jobs,key);}
        catch{message='Records saved. Check the queue before retrying extraction.';}
      }
      if(!form.isConnected)return;
      await go('patients');
      if(s.smart||s.page!=='patients'||panel.open)return;
      if(message)push('extractions',saved+' '+message);
      else notify(saved+(jobs.length?' '+jobs.length+' awaiting extraction. Choose Extract notes to run.':' Added records last until reload.'));
    }catch(err){
      submit.disabled=false;form.querySelector('.error').textContent=err.message==='conflict'?'The record ID conflicts with an existing patient. No changes imported.':'Check the file type, IDs and content. Use supported FHIR JSON or text. The upload limit is 10 MB.';
    }
  }
  async function assign(form){
    const patient=$('#owner').value.trim();
    if(patient&&!/^Patient\/[A-Za-z0-9.-]+$/.test(patient)){notify('Use Patient/id as shown in the directory.');return;}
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
      case 'importpatient':if(!s.smart&&s.page==='patients')show('Portal intake',entryForm());break;
      case 'extractions':if(!Portal.staticMode&&!s.smart){
        show('Note processing',Intake.dialog(id),true);
        Intake.open(extractionStatus);
      }break;
      case 'copy-smart':if(!Portal.staticMode&&s.smart&&s.page==='patients'){
        show('SMART Health IT',`<h2>Index this synthetic chart locally?</h2>
        <p>Save ${s.rows.length} resources for ${e(name(s.patient))} to the shared SQLite demo workspace. This will make the chart searchable across patients after indexing and keep it after disconnect. The local database has no sign-in.</p>
        <p>Only current FHIR records are copied. Eligible notes queue locally. This transfer sends nothing to OpenRouter. Credentials stay in the SMART session. This ends the session and returns to Patients.</p>
        <div class="actions">${button('close','Cancel','outline')}${button('store-smart','Save and disconnect','primary')}</div><p class="error"></p>`);
      }break;
      case 'assign':if(n&&!ChartGraph.declared(n.r))show('Library',`<h2>Review patient link</h2>
        <p>${e(n.title)} · ${dt(n.date)}</p><div class="bodytext">${e(n.body||n.title)}</div>
        <form id="assign" data-id="${e(n.key)}"><label>Existing patient reference<input id="owner" value="${e(n.owner)}" placeholder="Patient/maya"></label>
        <p>Use the exact patient ID from the directory. An empty field returns a document to the Library.</p>
        <label class="check"><input type="checkbox" required>I verified this selection against the source.</label>
        <div class="error"></div><button class="primary">Save link</button></form>`);break;
    }
  }
  function localHits(g,scores){
    const {packets}=WikiSearch.rank(s.query,g.records,scores);
    return {semantic:!!scores,hits:packets.flatMap(p=>p.items.map(r=>({
      pid:s.pid,name:g.patient.title,kind:r.kind,rid:r.id,via:p.via,body:r.text,
      evidence:r.items.map((x,i)=>{
        const n=x.source||x;
        const raw=i===0&&r.kind==='chunk'&&Number.isInteger(r.start)&&Number.isInteger(r.end)&&r.start>=0&&r.end>r.start&&r.end<=n.body?.length;
        const text=raw?n.body.slice(r.start,r.end):x.text||[n.title,n.reason,n.who,n.state].filter(Boolean).join(' · ');
        return {source:n.key,id:x.id||n.key,kind:n.kind,date:x.date,text,version:n.row.current,start:raw?r.start:x.start,end:raw?r.end:x.end,category:x.category};
      })
    })))};
  }
  async function runSearch(){
    const id=generation,out=$('#matches'),q=s.query;
    const scope=s.page==='patients'?null:s.page==='library'?'':s.pid;
    out.innerHTML=`<h2>${icon('search')}Searching ${scope===null?'all indexed patients':scope?'this patient':'the library'}…</h2>`;
    let data;
    if(s.smart){
      const g=s.chart;let scores=null;
      try{scores=await WikiVectors.score(q,g.records);}catch{}
      if(id!==generation)return;
      data=localHits(g,scores);
    }else data=await api('search',{question:q,pid:scope});
    if(id!==generation)return;
    answerState=AskView.build(data,scope,q);
    const summary=scope===null?'All patients':scope===''?'Library only':name(s.patient);
    out.innerHTML=`<div class="intro"><span class="eyebrow">${e(summary)}</span><h1>${scope===null?'Across the directory':'Search results'}</h1>
      ${scope===null?AskView.home(s)+button('go',icon('back',15)+'Return to directory','inline','patients'):''}
      <p>${data.semantic?'Keyword + BGE semantic retrieval':'Keyword retrieval'}${data.approximate?' · Approximate vector candidates':''} · Ranked matches, not a census.</p>
      ${data.pending?'<div class="warning">'+data.pending+' records still being embedded. Search again once indexing completes.</div>':''}</div>
      ${AskView.form(answerState,q,s.asking)}
      ${scope?Views.trendCard(Measurements.match(s.chart.trends,q)):''}
      <div id="ranked">${AskView.listHTML(answerState)}</div>`;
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
  async function generate(form){
    const state=answerState;
    if(!state||state.scope===''||!state.evidence.length||request)return;
    const field=$('#answer-key'),key=field.value.trim(),submit=form.querySelector('button');
    field.value='';submit.disabled=true;submit.textContent='Generating…';
    const task=new AbortController();request=task;
    form.querySelector('.error').textContent='';
    try{
      const claims=await WikiAnswers.ask(s.query,state.evidence,key,task.signal);
      if(state===answerState&&form.isConnected)$('#generated').innerHTML=AskView.answer(state,claims);
    }catch(err){
      if(form.isConnected)form.querySelector('.error').textContent=err.message;
    }finally{
      if(request===task)request=null;
      submit.disabled=false;submit.textContent='Generate answer';
    }
  }

  const loading=msg=>{app.innerHTML=`<div class="loading"><i class="leaf"></i>${e(msg)}</div>`;};
  function failed(error){
    close();
    const reason=error==='context'?'A valid patient context was not returned.':error==='patient'?'The authorized patient could not be read.':'Authorization did not complete or the session expired.';
    app.innerHTML=`<main class="launch"><div class="brand"><i class="leaf"></i>Clearleaf</div><div class="card"><h2>Connection unavailable</h2><p>${reason} Use the same browser tab and allow session storage.</p>
      <div class="actions">${button('leave','Return to demo','outline')}${button('connect','Connect SMART','primary')}</div></div></main>`;
  }
  async function connect(){
    if(location.protocol==='file:'){
      show('SMART Health IT',`<h2>Launch with the local server</h2><p>SMART sign-in needs a web address for the return from the sandbox. From the extracted Clearleaf source folder, run <code>node serve.cjs</code>.</p>
      <p>Then open <a href="http://127.0.0.1:4176/">http://127.0.0.1:4176/</a> and choose Connect SMART.</p>`);return;
    }
    close();WikiVectors.clear();discard();loading('Opening the SMART sandbox…');
    try{await WikiSmart.connect();}catch{failed('auth');}
  }
  function leave(){
    try{WikiSmart.disconnect();}catch{}
    if(location.protocol!=='file:')history.replaceState(null,'',location.pathname);
    close();demo();
  }
  async function refresh(first=false,manual=false){
    if(s.syncing)return;
    const check=++syncing;
    s.syncing=true;
    if(first)loading('Retrieving authorized records…');
    else if(manual)notify('Checking the sandbox…');
    try{
      const {patient,resources,granted,coverage}=await WikiSmart.complete();
      if(check!==syncing)return;
      const pid='Patient/'+patient.id;
      if(!first&&pid!==s.pid)throw Error('context');
      const list=[patient,...resources];
      const result=Ledger.ingest(first?[]:s.rows,list);
      if(result.rejected)throw Error('context');
      s.smart=true;s.failure=false;s.stored=true;s.granted=granted;s.coverage=coverage;s.checked=new Date().toLocaleTimeString();
      if(first)s.serverKeys=new Set();
      for(const x of list)s.serverKeys.add(x.resourceType+'/'+x.id);
      s.rows=result.rows;s.syncing=false;
      if(first){s.directory=null;s.pid='';choose(pid);}
      else {
        rebuild();render();
        if(manual||result.added+result.revised)notify(result.added+' new records · '+result.revised+' revisions');
      }
    }catch(err){
      if(check!==syncing)return;
      s.syncing=false;
      if(first||err.message==='context'){WikiVectors.clear();s.smart=false;failed(err.message);}
      else{s.failure=true;render();notify('Could not refresh. Check the connection.');}
    }
  }

  document.addEventListener('click',event=>{
    const b=event.target.closest('[data-a]');
    if(!b){if(event.target===panel)close();if(!event.target.closest('aside'))$('aside')?.classList.remove('open');return;}
    const {a,id,version}=b.dataset;
    if(a!=='menu')$('aside')?.classList.remove('open');
    switch(a){
      case 'menu':$('aside').classList.toggle('open');break;
      case 'pages-video':
        go('about').then(()=>{
          const video=$('#pages-demo');
          if(video){video.focus({preventScroll:true});video.scrollIntoView({block:'center'});}
        });
        break;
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
      case 'ask':{
        const input=$('#search input');
        if(!input.value.trim()){input.focus();notify('Enter a question in the search field first.');}
        else go(s.page,input.value,true);break;
      }

      case 'connect':connect();break;
      case 'store-smart':if(!Portal.staticMode&&s.smart&&s.page==='patients'){
        b.disabled=true;
        const list=s.rows.map(Ledger.raw).filter(x=>x.resourceType==='Patient'?'Patient/'+x.id===s.pid:ChartGraph.patientRef(x)===s.pid);
        api('ingest',{list}).then(r=>{
          if(!b.isConnected)return;
          leave();notify(r.added+' added · '+r.revised+' updated · '+r.ignored+' unchanged. '+(r.jobs?.length||0)+' awaiting extraction.');
        }).catch(()=>{if(b.isConnected){b.disabled=false;panel.querySelector('.error').textContent='The transfer failed. Check the local server, conflicting IDs or the 10 MB upload limit.';}});
      }break;
      case 'sync':refresh(false,true);break;
      case 'leave':leave();break;
      case 'tab':show('Record intake',entryForm(id));break;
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
    if(event.target.id==='source-filter'){s.sourceFilter=event.target.value;updateSources();return;}
    if(event.target.id!=='findpatient')return;
    if(s.smart){Directory.filter(event.target.value);return;}
    clearTimeout(filterTimer);
    filterTimer=setTimeout(()=>directory(event.target.value).catch(()=>notify('Directory unavailable.')),180);
  });
  document.addEventListener('submit',event=>{
    event.preventDefault();const form=event.target;
    if(form.id==='population'){if(form.question.value.trim())go('patients',form.question.value,true);return;}
    if(form.id==='search'){go(s.page,form.query.value);return;}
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
  setInterval(()=>{if(s.smart&&!s.failure&&!document.hidden&&!panel.open&&!s.query)refresh();},180000);
  const params=new URLSearchParams(location.search);
  if(location.protocol!=='file:'&&(WikiSmart.active()||params.has('code')||params.has('error')||params.has('state')))refresh(true);
  else demo();
})();
