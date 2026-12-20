'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {runInContext,createContext}=require('node:vm');

const read=name=>readFileSync(require.resolve('../dist/'+name),'utf8');
const scripts=[...read('index.html').matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m=>m[1].split('?')[0]);
const base='https://demo.invalid/clearleaf/';
const callback=base+'?code=sample-code&state=tab-state';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const token='dummy-sdk-session';
const id='fictional-1';
const patient=who=>({resourceType:'Patient',id:who,name:[{text:'Test Person '+who}]});
const report=who=>({resourceType:'DiagnosticReport',id:'report',status:'final',
  subject:{reference:'Patient/'+who},effectiveDateTime:'2026-12-01',conclusion:'No recent fever.'});

// Run the patient entry point and its real, ordered local modules. Stub only
// the environment, SMART SDK, remote transport and slow vector inference.
function element(){
  const events=new Map();
  return {
    events,open:false,value:'',innerHTML:'',textContent:'',hidden:false,isConnected:true,
    addEventListener(name,fn){if(!events.has(name))events.set(name,[]);events.get(name).push(fn);},
    fire(name,event={}){for(const fn of events.get(name)||[])fn(event);},
    close(){this.open=false;},showModal(){this.open=true;},contains(){return false;},
    replaceChildren(){this.innerHTML='';},querySelector(){return null;},querySelectorAll(){return [];},
    classList:{remove(){},toggle(){}},focus(){this.focused=true;},insertAdjacentHTML(){},scrollIntoView(){}
  };
}
async function boot({url=base,session=false,fixture={},localConfig}={}){
  const location=new URL(url),window=element(),document=element();
  const app=element(),panel=element(),toast=element(),timers=new Map();
  const calls={fetch:[],authorize:[],ready:[],read:[],request:[],clears:0};
  const storage=new Map(),hashes=[];
  if(session){
    storage.set('wiki.smart','tab-state');
    storage.set('tab-state','fake-sdk-record');
    storage.set('SMART_KEY',JSON.stringify('tab-state'));
  }
  const slots=new Map([['#app',app],['#panel',panel],['#toast',toast],['aside',element()]]);
  const slot=selector=>slots.get(selector);
  // The controller renders a new form for each query. Mirror the live
  // elements it looks up and detach previous forms when a chart is cleared.
  function mount(selector,id=selector.slice(1)){
    const node=Object.assign(element(),{id});
    slots.set(selector,node);
    return node;
  }
  function detach(...selectors){
    for(const selector of selectors){
      if(slot(selector))slot(selector).isConnected=false;
      slots.delete(selector);
    }
  }
  function observe(node,render){
    let html='';
    Object.defineProperty(node,'innerHTML',{get:()=>html,set:value=>{html=value;render(value);}});
  }
  const detachForm=()=>detach('#generate','#answer-key','#generate button','#generate .error');
  function renderResults(html){
    detachForm();detach('#generated');
    if(!html.includes('id="generated"'))return;
    observe(mount('#generated'),detachForm);
    if(!html.includes('id="generate"'))return;
    const form=mount('#generate');
    if(html.includes('id="answer-key"'))mount('#answer-key');
    mount('#generate button');mount('#generate .error');
    form.querySelector=q=>slot(q==='#answer-key'?q:'#generate '+q)||null;
  }
  observe(app,page=>{
    renderResults('');
    detach('#matches','#patient-progress','#patient-table','#search [name="query"]','.patient-search','#search [data-a="ask"]');
    if(page.includes('id="matches"'))observe(mount('#matches'),renderResults);
    if(page.includes('class="patient-search"'))mount('.patient-search');
    for(const id of ['patient-progress','patient-table'])if(page.includes('id="'+id+'"'))mount('#'+id);
    const input=page.match(/<input name="query"[^>]*?value="([^"]*)"/)||page.match(/<textarea name="query"[^>]*>([^<]*)<\/textarea>/);
    if(input){
      const query=mount('#search [name="query"]','');
      query.name='query';
      query.value=input[1].replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&amp;','&');
      mount('#search [data-a="ask"]','');
    }
  });
  document.querySelector=selector=>slot(selector)||null;
  window.scrollTo=()=>{};
  let serial=0;
  const context=createContext({
    window,document,location,URL,URLSearchParams,AbortController,AbortSignal,TextEncoder,TextDecoder,
    navigator:{onLine:fixture.online!==false},
    atob,btoa,structuredClone,crypto:{randomUUID:()=> 'generated-tab-state',
      subtle:{digest(...args){const job=webcrypto.subtle.digest(...args);hashes.push(job);return job;}}},
    history:{replaceState(_state,_title,path){location.href=new URL(path,location.href).href;}},
    sessionStorage:{
      getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value)),
      removeItem:key=>storage.delete(key)
    },
    setTimeout(fn,ms){timers.set(++serial,{fn,ms});return serial;},
    clearTimeout(handle){timers.delete(handle);},
    WikiVectors:{clear(){calls.clears++;},async score(...args){return fixture.score?.(...args)??null;}},
    async fetch(path,options){
      calls.fetch.push({path,options});
      if(path==='/api/patient/config'&&localConfig)return Response.json(localConfig);
      if(fixture.fetch)return fixture.fetch(path,options);
      throw Error('Network disabled in controller tests');
    },
    FHIR:{oauth2:{
      async authorize(options){
        calls.authorize.push(options);
        if(fixture.authorizeError)throw Error(token);
      },
      async ready(options){
        calls.ready.push(options);
        if(fixture.readyError)throw Error(token);
        const who=fixture.id||id;
        return {
          state:{serverUrl:context.WikiSmart.settings.iss,tokenResponse:{
            access_token:token,patient:fixture.tokenId||who,scope:'patient/Patient.read patient/DiagnosticReport.read'
          }},
          patient:{id:who,async read(){
            calls.read.push(who);
            if(fixture.readError)throw Error(token);
            if(fixture.read)return fixture.read(who);
            return patient(who);
          }},
          async request({url}){
            const u=new URL(url);
            calls.request.push(u);
            const type=u.pathname.split('/').at(-1);
            const rows=fixture.resources?fixture.resources.filter(row=>row.resourceType===type):
              type==='DiagnosticReport'?[report(fixture.reportId||who)]:[];
            return {resourceType:'Bundle',type:'searchset',entry:rows.map(resource=>({resource}))};
          }
        };
      }
    }}
  });
  for(const script of scripts){
    if(script==='patient.js'){
      context.ChartGraph.build=()=>assert.fail('Unexpected graph construction on sign-in');
    }
    if(script.startsWith('vendor/')||script==='wiki-vectors.js')continue;
    runInContext(read(script),context,{filename:script});
  }
  await flush();
  async function click(a,id=''){
    document.fire('click',{target:{closest:selector=>selector==='[data-a]'?{dataset:{a,id}}:null}});
    await flush();
  }
  function edit(value){
    const query=slot('#search [name="query"]');
    query.value=value;
    app.fire('input',{target:query});
    return query;
  }
  async function submit(target){
    document.fire('submit',{preventDefault(){},target});
    await flush();
    while(hashes.length){await Promise.all(hashes.splice(0));await flush();}
  }
  const ask=value=>submit({id:'search',query:edit(value)});
  return {app,panel,window,document,calls,storage,timers,slot,click,location,context,edit,submit,ask};
}

function signedOut(ui){
  assert.match(ui.app.innerHTML,/data-a="connect"[^>]*>Sign in with SMART/);
  assert.doesNotMatch(ui.app.innerHTML,/Test Person|sample-code|dummy-sdk-session|No recent fever|#?patient-table|dir-list|answer-key|patient\/Patient\.read|cohortAsk/);
  assert.equal(ui.panel.open,false);
  assert.equal(ui.panel.innerHTML,'');
}

test('direct launch and legacy links go to SMART without any chart or imported sample histories',async()=>{
  assert.ok(scripts.includes('patient.js'));
  assert.ok(scripts.includes('wiki-smart.js'));
  assert.ok(scripts.includes('provider-ai.js'));
  assert.equal(scripts.some(x=>['app.js','static-portal.js','cohort-counts.js','directory.js','histories.js',
    'sample-access.js','wiki-sample.js','panel.js','intake.js','provider.js'].includes(x)),false);
  for(const suffix of ['','#sample/atlas','#sample/infection','#sample/treatment','?workspace=synthea&patient=fictional-1#openrouter']){
    const ui=await boot({url:base+suffix});
    for(const action of ['importpatient','settings','source','sync','ask','patient','go','sample','samples'])await ui.click(action,'patients');
    assert.match(ui.app.innerHTML,/Opening the SMART/);
    assert.doesNotMatch(ui.app.innerHTML,/data-a="sample|<input|June Ellis|Mara Lake|Devon Park|patient\/Patient\.read|answer-key|library/);
    assert.equal(ui.panel.open,false);
    assert.equal(ui.calls.authorize.length,1);
    assert.equal(ui.location.href,base);
    for(const kind of ['ready','read','request','fetch'])assert.equal(ui.calls[kind].length,0);
  }
});

test('a file launch never exchanges OAuth codes, reads a patient or opens a sandbox',async()=>{
  const ui=await boot({url:'file:///offline/index.html?state=tab-state&code=sample-code',session:true});
  signedOut(ui);
  assert.match(ui.app.innerHTML,/website or the local server/);
  for(const kind of ['authorize','ready','read','request','fetch'])assert.equal(ui.calls[kind].length,0);
});

test('automatic connection starts a PKCE patient launch with fixed read scopes and a clean redirect',async()=>{
  const ui=await boot({url:base+'?iss=https://other.invalid&launch=ignored'});
  assert.equal(ui.calls.authorize.length,1);
  const args=ui.calls.authorize[0];
  assert.equal(args.pkceMode,'required');
  assert.equal(args.redirectUri,base);
  assert.equal(ui.location.href,base);
  assert.match(args.iss,/^https:\/\/launch\.smarthealthit\.org\//);
  assert.equal(ui.storage.get('wiki.smart'),args.stateKey);
  const scopes=args.scope.split(' ');
  assert.equal(scopes[0],'launch/patient');
  assert.equal(scopes.length,15);
  assert.ok(scopes.slice(1).every(v=>/^patient\/[A-Za-z]+\.read$/.test(v)));
  assert.equal(ui.calls.read.length,0);
  assert.equal(ui.calls.fetch.length,0);
});

test('authorized callback opens only one chart, all 13 scoped searches and source viewing are read only',async()=>{
  const ui=await boot({url:callback,session:true});
  assert.equal(ui.location.href,base);
  assert.equal(ui.calls.ready[0].stateKey,'tab-state');
  assert.deepEqual(ui.calls.read,[id]);
  assert.equal(new Set(ui.calls.request.map(u=>u.pathname)).size,13);
  assert.ok(ui.calls.request.every(u=>u.searchParams.get('patient')===id));
  assert.match(ui.app.innerHTML,/Test Person fictional-1/);
  assert.match(ui.app.innerHTML,/Sign out/);
  assert.doesNotMatch(ui.app.innerHTML,/dummy-sdk-session|sample-code|dir-list|findpatient|data-id="patients"|data-id="library"/);
  for(const page of ['patients','library'])await ui.click('go',page);
  assert.match(ui.app.innerHTML,/Test Person fictional-1/);
  await ui.click('source','DiagnosticReport/report');
  assert.ok(ui.panel.open);
  assert.match(ui.panel.innerHTML,/No recent fever/);
  assert.doesNotMatch(ui.panel.innerHTML,/data-a="assign"/);
  await ui.click('leave');
  signedOut(ui);
  assert.equal(ui.storage.size,0);
  assert.equal(ui.timers.size,0);
  assert.equal(ui.calls.fetch.length,0);
});

test('invalid callbacks and declined permissions clear the session without exposing SDK details',async()=>{
  for(const [query,session] of [['?code=sample-code',false],['?code=sample-code&state=wrong',true],
    ['?state=tab-state&state=tab-state&code=x',true],['?error=access_denied&state=tab-state',true]]){
    const ui=await boot({url:base+query,session});
    signedOut(ui);
    assert.equal(ui.location.href,base);
    assert.equal(ui.storage.size,0);
    assert.equal(ui.calls.ready.length,0);
    assert.equal(ui.calls.read.length,0);
    assert.match(ui.app.innerHTML,/role="alert"/);
  }
  for(const fixture of [{readyError:true},{readError:true},{tokenId:'foreign'},{read:()=>patient('other')}]){
    const ui=await boot({url:callback,session:true,fixture});
    signedOut(ui);
    assert.equal(ui.storage.size,0);
    assert.equal(ui.calls.request.length,0);
    assert.match(ui.app.innerHTML,/role="alert"/);
  }
  const ui=await boot({fixture:{authorizeError:true}});
  signedOut(ui);
  assert.equal(ui.calls.authorize.length,1);
  await ui.click('connect');
  signedOut(ui);
  assert.equal(ui.calls.authorize.length,2);
  assert.equal(ui.storage.size,0);
});

test('a mismatched resource is omitted and a refresh to a different patient ends the session',async()=>{
  const fixture={reportId:'other'};
  const ui=await boot({url:callback,session:true,fixture});
  assert.match(ui.app.innerHTML,/Check coverage/);
  assert.doesNotMatch(ui.app.innerHTML,/DiagnosticReport\/report|No recent fever/);
  fixture.id='other';
  await ui.click('sync');
  signedOut(ui);
  assert.match(ui.app.innerHTML,/context could not be verified/);
  assert.equal(ui.storage.size,0);
});

test('overlapping searches cannot overwrite newer results or restore the chart after sign-out',async()=>{
  const delayed=Promise.withResolvers(),last=Promise.withResolvers();
  const fixture={score:q=>q==='early'?delayed.promise:q==='late'?last.promise:null};
  const ui=await boot({session:true,fixture});
  async function ask(value){
    const query=ui.slot('#search [name="query"]');
    query.value=value;query.name='query';
    ui.app.fire('input',{target:query});
    ui.document.fire('submit',{preventDefault(){},target:{id:'search',query}});
    await flush();
  }
  await ask('early');
  await ask('fever');
  const latest=ui.slot('#matches');
  assert.match(latest.innerHTML,/One-time OpenRouter key/);
  assert.doesNotMatch(latest.innerHTML,/Search results|Retrieved records|id="ranked"/);
  assert.match(latest.innerHTML,/No recent fever/);
  const html=latest.innerHTML;
  delayed.resolve([]);
  await flush();
  assert.equal(latest.innerHTML,html);
  await ask('late');
  await ui.click('leave');
  last.resolve([]);
  await flush();
  signedOut(ui);
  assert.equal(ui.calls.fetch.length,0);
});

test('late SMART reads and back-forward cache restores cannot repopulate signed-out data',async()=>{
  const pending=Promise.withResolvers();
  const ui=await boot({url:callback,session:true,fixture:{read:()=>pending.promise}});
  assert.equal(ui.calls.read.length,1);
  await ui.click('leave');
  pending.resolve(patient(id));
  await flush();
  signedOut(ui);
  assert.equal(ui.calls.request.length,0);
  const restored=await boot({session:true});
  restored.window.fire('pagehide');
  assert.equal(restored.app.innerHTML,'');
  restored.window.fire('pageshow',{persisted:true});
  await flush();
  signedOut(restored);
  assert.equal(restored.storage.size,0);
});

test('idle timeout and revoked tab sessions close the chart and settings',async()=>{
  for(const reason of ['idle','revoked']){
    const ui=await boot({session:true});
    await ui.click('settings');
    assert.match(ui.panel.innerHTML,/Requested scopes/);
    if(reason==='idle'){
      const timer=[...ui.timers.values()].find(x=>x.ms===900000);
      assert.ok(timer);
      timer.fn();
    }else{
      ui.storage.clear();
      ui.document.fire('visibilitychange');
    }
    await flush();
    signedOut(ui);
    assert.equal(ui.storage.size,0);
    assert.match(ui.app.innerHTML,/session ended/);
  }
});

test('loopback checks configuration and starts sign-in without loading records or sending credentials',async()=>{
  const ui=await boot({url:'http://127.0.0.1:4176/',localConfig:{keySaved:true}});
  assert.equal(ui.calls.authorize.length,1);
  assert.match(ui.app.innerHTML,/Opening the SMART/);
  assert.equal(ui.calls.fetch.length,1);
  const {path,options}=ui.calls.fetch[0];
  assert.equal(path,'/api/patient/config');
  assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'error');
  assert.equal(options.body,undefined);
  assert.doesNotMatch(ui.app.innerHTML,/keySaved|Test Person|OpenRouter/);
  assert.equal(ui.calls.ready.length,0);
});

test('a SMART chart constructs a fresh in-memory index and refreshes without a model request',async()=>{
  const ui=await boot({url:callback,session:true,fixture:{missing:true}});
  assert.match(ui.app.innerHTML,/Recent documents/);
  assert.match(ui.app.innerHTML,/Ask an AI Agent/);
  assert.doesNotMatch(ui.app.innerHTML,/The chart lists|Patient abstract|Your health summary|Record map|Evidence table/);
  await ui.click('sync');
  assert.equal(ui.calls.read.length,2);
  assert.equal(ui.calls.fetch.length,0);
  await ui.click('leave');
  signedOut(ui);
});

const published='https://jhffmn82.github.io/clearleaf/';
const loopback='http://127.0.0.1:4176/';
const question='What did I stop taking and why?';
const answer='The patient stopped propranolol after feeling lightheaded.';
const claims=[{text:answer,sources:[1]}];
const reply=data=>async()=>Response.json(data);
const sharedReply=(text=answer,sources=[1])=>({answer:JSON.stringify({claims:[{text,sources}]})});
const rankAll=(_q,rows)=>rows.map(()=>.9);
function encounter(day,label,procedure=''){
  return {resourceType:'Encounter',id:'visit-'+day,subject:{reference:'Patient/'+id},status:'finished',
    type:[{text:label}],period:{start:day+'T13:00:00Z'},...(procedure?{reasonReference:[{reference:procedure}]}:{})};
}
function documentRecord(visit,body){
  return {resourceType:'DocumentReference',id:'doc-'+visit.id,status:'current',subject:visit.subject,
    type:visit.type,date:visit.period.start,context:{encounter:[{reference:'Encounter/'+visit.id}]},
    content:[{attachment:{contentType:'text/plain',data:Buffer.from(body).toString('base64')}}]};
}
const first=encounter('2026-04-19','Follow-up call');
const medication=documentRecord(first,'The patient took propranolol for nine days. The patient stopped propranolol after feeling lightheaded. She never picked up topiramate because of cost.');
const target='DocumentReference/'+medication.id;
const authorized=({fixture={},url=published,...options}={})=>boot({url:url+'?code=sample-code&state=tab-state',session:true,
  fixture:{resources:[first,medication],score:rankAll,...fixture},...options});

test('an existing SMART session overrides legacy sample hashes and signs out without redirecting again',async()=>{
  for(const query of ['','?code=sample-code&state=tab-state']){
    const ui=await boot({url:published+query+'#sample/atlas',session:true});
    assert.equal(ui.location.href,published);
    assert.deepEqual(ui.calls.read,[id]);
    assert.equal(ui.calls.authorize.length,0);
    await ui.click('sample','atlas');
    assert.match(ui.app.innerHTML,/Test Person fictional-1/);
    assert.doesNotMatch(ui.app.innerHTML,/Sample chart|Close chart|Mara Lake/);
    assert.equal(ui.slot('#search [name="query"]').value,'');
    await ui.click('settings');
    assert.match(ui.panel.innerHTML,/SMART configuration/);
    assert.match(ui.panel.innerHTML,/OpenRouter/);
    assert.doesNotMatch(ui.panel.innerHTML,/id="enable-ai"|id="tab-key"/);
    await ui.click('leave');
    signedOut(ui);
    assert.equal(ui.storage.size,0);
    assert.equal(ui.calls.authorize.length,0);
    assert.equal(ui.calls.fetch.length,0);
  }
});

test('hosted SMART answers use ordered, digest-bound records and the returned citation opens the correct highlighted original',async()=>{
  const ui=await authorized({fixture:{score:rankAll,fetch:async (_url,{body})=>{
    const index=JSON.parse(body).sources.findIndex(row=>row.source===target);
    return Response.json(sharedReply(answer,[index+1]));
  }}});
  await ui.ask(question);
  assert.equal(ui.calls.fetch.length,1);
  const [{path,options}]=ui.calls.fetch;
  assert.equal(path,ui.context.ClearleafDemoEndpoint);
  assert.equal(options.credentials,'omit');
  const body=JSON.parse(options.body);
  assert.deepEqual(Object.keys(body).sort(),['mode','question','sources']);
  assert.equal(body.mode,'patient');
  assert.equal(body.question,question);
  assert.ok(body.sources.some(row=>row.source===target));
  const contents=Buffer.from(medication.content[0].attachment.data,'base64').toString();
  const digest=createHash('sha256').update(JSON.stringify(['Document','2026-04-19',contents])).digest('hex');
  assert.deepEqual(body.sources.find(row=>row.source===target),{pid:id,source:target,digest});
  assert.ok(body.sources.every(row=>row.pid===id&&/^[a-f0-9]{64}$/.test(row.digest)));
  assert.doesNotMatch(options.body,/Mara|Patient\/|dummy-sdk-session|lightheaded/);
  const sources=ui.slot('#matches').innerHTML,html=ui.slot('#generated').innerHTML;
  assert.match(sources,/<details><summary>Sources \(\d+\)/);
  assert.doesNotMatch(sources,/answer-key|Search results|Retrieved records|Generated search match/);
  assert.ok(html.includes(answer));
  const [,index,number]=html.match(/data-a="evidence" data-id="(\d+)"[^>]*>\[(\d+)\]/);
  assert.equal(body.sources[Number(number)-1].source,target);
  await ui.click('evidence',index);
  assert.match(ui.panel.innerHTML,/Follow-up call/);
  assert.match(ui.panel.innerHTML,/<mark>[^<]+<\/mark>/);
  assert.match(ui.panel.innerHTML,/lightheaded/);
  await ui.click('clear');
  assert.equal(ui.panel.open,false);
  assert.equal(ui.slot('#matches'),undefined);
  assert.equal(ui.slot('#search [name="query"]').value,'');
  await ui.click('evidence',index);
  assert.equal(ui.panel.open,false);
  assert.equal(ui.calls.fetch.length,1);
});

test('answer → cited document → linked visit → second document preserves the answer and original procedure scope',async()=>{
  const op='Procedure/operation';
  const operation=encounter('2026-05-10','Procedure visit');
  const procedure={resourceType:'Procedure',id:'operation',subject:first.subject,status:'completed',
    encounter:{reference:'Encounter/'+operation.id},performedDateTime:operation.period.start,code:{text:'Knee arthroscopy'}};
  const phone=encounter('2026-05-14','Phone triage',op);
  const follow=encounter('2026-05-15','Wound review',op);
  const unrelated={...encounter('2026-05-15','Unrelated visit'),id:'unrelated'};
  const quote='The patient reported a wet patch on the dressing.';
  const call=documentRecord(phone,'Original opening paragraph.\n'+
    'They checked the appointment time. '.repeat(20)+quote+' '+'Contact information was reviewed. '.repeat(16)+'End of call.');
  call.author=[{display:'Nurse <A>'}];
  const exam=documentRecord(follow,'The nurse observed an intact incision and no drainage.');
  const resources=[procedure,operation,phone,call,follow,exam,unrelated,documentRecord(unrelated,'This document is unrelated.')];
  const ui=await authorized({fixture:{resources,fetch:async(_url,{body})=>{
    const i=JSON.parse(body).sources.findIndex(r=>r.source==='DocumentReference/'+call.id);
    return Response.json(sharedReply(quote,[i+1]));
  }}});
  await ui.click('source',op);
  await ui.click('focus-procedure',op);
  await ui.ask('What did I report about my dressing?');
  const answerNode=ui.slot('#generated');
  assert.ok(answerNode.innerHTML.includes(quote));
  const index=answerNode.innerHTML.match(/data-a="evidence" data-id="(\d+)"/)[1];
  await ui.click('evidence',index);
  const citation=ui.panel.innerHTML;
  assert.ok(citation.includes('<mark>'+quote+'</mark>'));
  assert.doesNotMatch(citation,/Original opening paragraph|End of call/);
  assert.match(citation,/Open original document/);
  await ui.click('original','DocumentReference/'+exam.id);
  assert.equal(ui.panel.innerHTML,citation,'a different chart item cannot be substituted for the active citation');
  await ui.click('original','DocumentReference/'+call.id);
  assert.equal(ui.panel.className,'record-reader');
  const full=ui.panel.innerHTML;
  assert.match(full,/Original opening paragraph[\s\S]*<mark>The patient reported a wet patch on the dressing\.<\/mark>[\s\S]*End of call/);
  assert.match(full,/May 14, 2026/);
  assert.match(full,/Test Person fictional-1/);
  assert.match(full,/Nurse &lt;A&gt;/);
  assert.match(full,/Back to citation/);
  assert.match(full,/Back to answer/);
  assert.match(full,/Other visits linked to/);
  assert.match(full,/Wound review/);
  assert.doesNotMatch(full,/Unrelated visit|This document is unrelated/);
  await ui.click('visit','Encounter/'+follow.id);
  assert.match(ui.panel.innerHTML,/Records from this visit/);
  assert.ok(ui.panel.innerHTML.includes('data-id="DocumentReference/'+exam.id+'"'));
  await ui.click('source','DocumentReference/'+exam.id);
  assert.match(ui.panel.innerHTML,/Back to visit/);
  assert.match(ui.panel.innerHTML,/The nurse observed an intact incision and no drainage/);
  assert.doesNotMatch(ui.panel.innerHTML,/<mark>/);
  await ui.click('back');
  assert.match(ui.panel.innerHTML,/Records from this visit/);
  await ui.click('back');
  assert.equal(ui.panel.innerHTML,full);
  await ui.click('back');
  assert.equal(ui.panel.innerHTML,citation);
  await ui.click('close');
  assert.equal(ui.slot('#generated'),answerNode);
  assert.match(ui.app.innerHTML,/Questions cover Knee arthroscopy/);
  assert.equal(ui.calls.fetch.length,1,'opening or closing sources never asks the model again');
  await ui.click('go','documents');
  assert.ok(ui.app.innerHTML.includes('data-id="DocumentReference/'+call.id+'"'));
  await ui.click('source','DocumentReference/'+call.id);
  assert.equal(ui.panel.className,'record-reader');
  assert.match(ui.panel.innerHTML,/Original opening paragraph[\s\S]*End of call/);
  assert.doesNotMatch(ui.panel.innerHTML,/<mark>|Back to answer/);
  await ui.click('leave');
  signedOut(ui);
  await ui.click('original','DocumentReference/'+call.id);
  assert.equal(ui.panel.open,false);
});

test('document reader handles missing dates, structured data and unavailable attachments without exposing links or JSON',async()=>{
  const bare={...documentRecord(first,'{"resourceType":"Patient","id":"hidden"}'),date:'',type:[{text:'Unattached note'}]};
  bare.content.push({attachment:{contentType:'application/pdf',url:'https://untrusted.invalid/file'}});
  bare.text={status:'additional',div:'<div><p>Readable &amp; original.</p><script>private()</script></div>'};
  const lab={resourceType:'Observation',id:'a',subject:first.subject,status:'final',
    code:{text:'Glucose'},valueQuantity:{value:92,unit:'mg/dL'}};
  const panel={...report(id),result:[{reference:'Observation/a'},{reference:'Observation/unavailable'}]};
  const other={...lab,id:'b',code:{text:'Unlinked result'}};
  const ui=await authorized({fixture:{resources:[first,bare,lab,panel,other]}});
  await ui.click('source','DocumentReference/'+bare.id);
  assert.match(ui.panel.innerHTML,/Date unavailable/);
  assert.match(ui.panel.innerHTML,/No readable document text/);
  assert.match(ui.panel.innerHTML,/Readable &amp; original/);
  assert.doesNotMatch(ui.panel.innerHTML,/resourceType|untrusted.invalid|private\(\)|<script>|Patient\/fictional/);
  await ui.click('close');
  await ui.click('source','Observation/a');
  assert.match(ui.panel.innerHTML,/Glucose/);
  assert.match(ui.panel.innerHTML,/92 mg\/dL/);
  assert.match(ui.panel.innerHTML,/Reports containing this result/);
  assert.match(ui.panel.innerHTML,/data-id="DiagnosticReport\/report"/);
  await ui.click('source','DiagnosticReport/report');
  assert.match(ui.panel.innerHTML,/Results in this report/);
  assert.match(ui.panel.innerHTML,/data-id="Observation\/a"/);
  assert.match(ui.panel.innerHTML,/Some results listed in this report are unavailable/);
  assert.doesNotMatch(ui.panel.innerHTML,/Unlinked result|Observation\/unavailable/);
  assert.equal(ui.calls.fetch.length,0);
});

test('procedure focus restricts the posted records to linked visits until the patient returns to the whole chart',async()=>{
  const op='Procedure/operation';
  const before=encounter('2026-01-04','Preoperative assessment');
  const surgery=encounter('2026-01-06','Arthroscopy');
  const after=encounter('2026-01-09','Wound review',op);
  const procedure={resourceType:'Procedure',id:'operation',subject:first.subject,status:'completed',
    encounter:{reference:'Encounter/'+surgery.id},performedDateTime:surgery.period.start,code:{text:'Right knee arthroscopy'}};
  const pre=documentRecord(before,'A left shin abrasion was noted before the operation.');
  const resources=[before,pre,surgery,procedure,after,documentRecord(after,'The right knee wound remained dry. The left shin was moist.')];
  const ui=await authorized({fixture:{resources,fetch:reply({answer:'{"claims":[]}'})}});
  await ui.click('go','procedures');
  assert.ok(ui.app.innerHTML.includes(op));
  await ui.click('source',op);
  assert.match(ui.panel.innerHTML,/data-a="focus-procedure"[^>]*operation/);
  await ui.click('focus-procedure',op);
  assert.match(ui.app.innerHTML,/Questions cover Right knee arthroscopy and linked visits/);
  assert.match(ui.app.innerHTML,/Use entire chart/);
  const ask='What changed in the right knee and left shin?';
  await ui.ask(ask);
  const linked=JSON.parse(ui.calls.fetch[0].options.body);
  assert.equal(linked.mode,'patient');
  assert.ok(linked.sources.some(row=>row.source===op));
  assert.ok(linked.sources.some(s=>s.source.includes('2026-01-09')));
  assert.ok(!linked.sources.some(s=>s.source.includes('2026-01-04')));
  assert.match(ui.slot('#generated').innerHTML,/find enough information/);
  await ui.click('unfocus');
  assert.doesNotMatch(ui.app.innerHTML,/Questions cover/);
  assert.equal(ui.slot('#matches'),undefined);
  await ui.ask(ask);
  assert.ok(JSON.parse(ui.calls.fetch[1].options.body).sources.some(row=>row.source==='DocumentReference/'+pre.id));
  await ui.click('focus-procedure',op);
  await ui.click('go','documents');
  await ui.click('go','overview');
  assert.doesNotMatch(ui.app.innerHTML,/Questions cover/);
  await ui.click('focus-procedure','Procedure/foreign');
  assert.doesNotMatch(ui.app.innerHTML,/Questions cover/);
});

test('local SMART sessions honor configured models without a browser key or Google request',async()=>{
  for(const localConfig of [{keySaved:true},{localModel:true,keySaved:false}]){
    const ui=await authorized({url:loopback,localConfig,fixture:{fetch:reply({claims})}});
    assert.equal(ui.location.href,loopback);
    assert.deepEqual(ui.calls.fetch.map(x=>x.path),['/api/patient/config']);
    assert.match(ui.app.innerHTML,/Test Person fictional-1/);
    await ui.ask(question);
    assert.deepEqual(ui.calls.fetch.map(x=>x.path),['/api/patient/config','/api/patient/notes']);
    const {options:init}=ui.calls.fetch[1];
    const body=JSON.parse(init.body);
    assert.deepEqual(Object.keys(body).sort(),['list','question']);
    assert.equal(body.question,question);
    assert.deepEqual(body.list[0],{resourceType:'Patient',id});
    assert.ok(body.list.length>1&&body.list.slice(1).every(r=>r.subject?.reference==='Patient/'+id));
    assert.doesNotMatch(init.body,/dummy-sdk-session|June Ellis|Devon Park/);
    assert.equal(init.headers.Authorization,undefined);
    assert.equal(ui.slot('#answer-key'),undefined);
    assert.ok(ui.slot('#generated').innerHTML.includes(answer));
    assert.deepEqual(ui.calls.read,[id]);
  }
});

test('a one-time key is requested only after retrieval on alternate hosts or unconfigured loopback',async()=>{
  for(const url of [base,loopback]){
    const ui=await authorized({url,localConfig:{keySaved:false},fixture:{
      score:rankAll,fetch:reply({choices:[{message:{content:JSON.stringify({claims})}}]})
    }});
    const count=ui.calls.fetch.length;
    assert.equal(ui.slot('#answer-key'),undefined);
    await ui.ask(question);
    assert.equal(ui.calls.fetch.length,count);
    assert.match(ui.slot('#matches').innerHTML,/One-time OpenRouter key/);
    assert.match(ui.slot('#matches').innerHTML,/<details><summary>Sources/);
    const field=ui.slot('#answer-key');
    assert.ok(field.focused);
    field.value='fixture-private-key';
    await ui.submit(ui.slot('#generate'));
    assert.equal(field.value,'');
    assert.equal(ui.calls.fetch.length,count+1);
    const {path,options}=ui.calls.fetch.at(-1);
    assert.equal(path,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer fixture-private-key');
    assert.doesNotMatch(options.body,/fixture-private-key|Patient\/|cldemo-/);
    assert.match(options.body,/The patient stopped propranolol/);
    assert.ok(ui.slot('#generated').innerHTML.includes(answer));
    await ui.ask('What did I never pick up?');
    assert.equal(ui.slot('#answer-key').value,'');
    assert.equal(ui.calls.fetch.length,count+1);
    assert.ok(![...ui.storage.values()].some(s=>s.includes('fixture-private-key')));
  }
});

test('editing the question or replacing its form prevents submission of stale evidence',async()=>{
  const ui=await authorized({url:base,fixture:{score:rankAll}});
  await ui.ask(question);
  const form=ui.slot('#generate');
  ui.slot('#answer-key').value='fixture-key';
  ui.slot('#search [name="query"]').value='A scripted edit without an input event';
  await ui.submit(form);
  assert.equal(ui.calls.fetch.length,0);
  ui.edit('Another question');
  assert.equal(form.isConnected,false);
  assert.equal(ui.slot('#matches').innerHTML,'');
  assert.equal(ui.slot('#answer-key'),undefined);
  await ui.ask(question);
  await ui.submit(form);
  assert.equal(ui.slot('#answer-key').value,'');
  assert.equal(ui.calls.fetch.length,0);
});

test('service failures keep SMART sources accessible without asking for keys, retrying or showing a draft',async()=>{
  for(const [replyBody,message] of [
    [{error:'limit'},/usage limit/],
    [{error:'provider'},/unavailable/],
    [{error:'invalid'},/could not be validated/],
    [{error:'unverified'},/citation/],
    [sharedReply('The record says 999 mg.'),/citation/],
    [sharedReply('Unverified answer.',[21]),/citation/],
    [new Response('untrusted diagnostic',{status:429}),/unavailable/]
  ]){
    const ui=await authorized({fixture:{score:rankAll,fetch:async()=>
      replyBody instanceof Response ? replyBody : Response.json(replyBody)}});
    await ui.ask(question);
    assert.equal(ui.calls.fetch.length,1);
    const error=ui.slot('#generate .error').textContent;
    assert.match(error,message);
    assert.doesNotMatch(error,/999 mg|untrusted diagnostic|Unverified answer/);
    assert.equal(ui.slot('#answer-key'),undefined);
    assert.equal(ui.slot('#generated').innerHTML,'');
    assert.match(ui.slot('#matches').innerHTML,/<details><summary>Sources/);
    assert.equal(ui.slot('#generate button').disabled,false);
    await ui.click('evidence','0');
    assert.match(ui.panel.innerHTML,/<mark>/);
  }
});

test('a pending shared answer cannot replace an edited question or survive sign-out',async()=>{
  for(const action of ['edit','leave']){
    const pending=Promise.withResolvers();
    const ui=await authorized({fixture:{score:rankAll,fetch:()=>pending.promise}});
    await ui.ask(question);
    const [{options}]=ui.calls.fetch;
    assert.equal(options.signal.aborted,false);
    const old=ui.slot('#generated');
    await ui.submit({id:'search',query:ui.slot('#search [name="query"]')});
    assert.equal(ui.calls.fetch.length,1);
    if(action==='edit')ui.edit('New question');
    else{
      await ui.click('leave');
      await ui.click('sample','infection');
      signedOut(ui);
    }
    assert.equal(options.signal.aborted,true);
    assert.equal(old.isConnected,false);
    pending.resolve(Response.json(sharedReply()));
    await flush();
    assert.equal(ui.slot('#generated'),undefined);
    assert.equal(old.innerHTML,'');
    await ui.click('evidence','0');
    assert.equal(ui.panel.open,false);
    assert.equal(ui.calls.fetch.length,1);
  }
});

test('idle expiry, revoked authorization and back-forward restoration discard the entire SMART chart',async()=>{
  for(const reason of ['idle','session','restore']){
    const ui=await authorized({fixture:{score:rankAll,fetch:reply(sharedReply())}});
    await ui.ask(question);
    assert.ok(ui.slot('#generated').innerHTML.includes(answer));
    await ui.click('evidence','0');
    assert.ok(ui.panel.open);
    const clears=ui.calls.clears;
    if(reason==='idle') [...ui.timers.values()].find(t=>t.ms===900000).fn();
    if(reason==='session'){
      ui.storage.clear();
      ui.document.fire('visibilitychange');
    }
    if(reason==='restore'){
      ui.window.fire('pagehide');
      assert.equal(ui.app.innerHTML,'');
      ui.window.fire('pageshow',{persisted:true});
    }
    await flush();
    signedOut(ui);
    assert.ok(ui.calls.clears>clears);
    assert.equal(ui.slot('#generated'),undefined);
    assert.equal(ui.slot('#matches'),undefined);
    assert.equal(ui.storage.size,0);
    assert.equal(ui.timers.size,0);
    assert.equal(ui.calls.fetch.length,1);
  }
});
