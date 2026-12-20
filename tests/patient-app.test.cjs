'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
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
    events,open:false,value:'',innerHTML:'',textContent:'',hidden:false,
    addEventListener(name,fn){if(!events.has(name))events.set(name,[]);events.get(name).push(fn);},
    fire(name,event={}){for(const fn of events.get(name)||[])fn(event);},
    close(){this.open=false;},showModal(){this.open=true;},contains(){return false;},
    replaceChildren(){this.innerHTML='';},querySelector(){return null;},querySelectorAll(){return [];},
    classList:{remove(){},toggle(){}},focus(){},insertAdjacentHTML(){},scrollIntoView(){}
  };
}
async function boot({url=base,session=false,fixture={},localConfig}={}){
  const location=new URL(url),window=element(),document=element();
  const app=element(),panel=element(),toast=element(),timers=new Map();
  const calls={fetch:[],authorize:[],ready:[],read:[],request:[],clears:0};
  const storage=new Map();
  if(session){
    storage.set('wiki.smart','tab-state');
    storage.set('tab-state','fake-sdk-record');
    storage.set('SMART_KEY',JSON.stringify('tab-state'));
  }
  const slots=new Map([['#app',app],['#panel',panel],['#toast',toast],['aside',element()]]);
  const slot=selector=>slots.get(selector);
  let page='';
  Object.defineProperty(app,'innerHTML',{get:()=>page,set:value=>{
    page=value;
    for(const selector of ['#matches','#patient-progress','#patient-table','#search input','.patient-search']){
      slots.delete(selector);
      const marker=selector==='#search input'?'id="search"':selector==='.patient-search'?'class="patient-search"':
        'id="'+selector.slice(1)+'"';
      if(page.includes(marker))slots.set(selector,element());
    }
  }});
  document.querySelector=selector=>slot(selector)||null;
  window.scrollTo=()=>{};
  let serial=0;
  const context=createContext({
    window,document,location,URL,URLSearchParams,AbortController,AbortSignal,TextEncoder,TextDecoder,
    atob,btoa,structuredClone,crypto:{randomUUID:()=> 'generated-tab-state'},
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
            const rows=type==='DiagnosticReport'?[report(fixture.reportId||who)]:[];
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
  return {app,panel,window,document,calls,storage,timers,slot,click,location,context};
}

function signedOut(ui){
  assert.match(ui.app.innerHTML,/Open SMART sandbox/);
  assert.doesNotMatch(ui.app.innerHTML,/Test Person|sample-code|dummy-sdk-session|No recent fever|#?patient-table|dir-list|answer-key|patient\/Patient\.read|cohortAsk/);
  assert.equal(ui.panel.open,false);
  assert.equal(ui.panel.innerHTML,'');
}

test('hosted startup exposes no fixtures, storage access forms, patient data or workspace routes',async()=>{
  assert.ok(scripts.includes('patient.js'));
  assert.ok(scripts.includes('wiki-smart.js'));
  assert.equal(scripts.some(x=>['app.js','static-portal.js','cohort-counts.js','directory.js','wiki-sample.js','intake.js'].includes(x)),false);
  const ui=await boot({url:base+'?workspace=synthea&patient=fictional-1#openrouter'});
  for(const action of ['importpatient','settings','source','sync','ask','patient','go'])await ui.click(action,'patients');
  signedOut(ui);
  for(const kind of ['authorize','ready','read','request','fetch'])assert.equal(ui.calls[kind].length,0);
  assert.equal(ui.storage.size,0);
});

test('a file launch never exchanges OAuth codes, reads a patient or opens a sandbox',async()=>{
  const ui=await boot({url:'file:///offline/index.html?state=tab-state&code=sample-code',session:true});
  await ui.click('connect');
  signedOut(ui);
  assert.match(ui.app.innerHTML,/website or the local server/);
  for(const kind of ['authorize','ready','read','request','fetch'])assert.equal(ui.calls[kind].length,0);
});

test('only explicit connect starts a PKCE patient launch with fixed read scopes and a clean redirect',async()=>{
  const ui=await boot({url:base+'?iss=https://other.invalid&launch=ignored'});
  await ui.click('connect');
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
  await ui.click('connect');
  signedOut(ui);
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
    const query=ui.slot('#search input');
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

test('signed-out loopback startup requests configuration only, with no records or credentials',async()=>{
  const ui=await boot({url:'http://127.0.0.1:4176/',localConfig:{keySaved:true}});
  signedOut(ui);
  assert.equal(ui.calls.fetch.length,1);
  const {path,options}=ui.calls.fetch[0];
  assert.equal(path,'/api/patient/config');
  assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'error');
  assert.equal(options.body,undefined);
  assert.match(ui.app.innerHTML,/When you ask the agent a question.*OpenRouter/);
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
