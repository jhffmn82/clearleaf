'use strict';
const {test,mock}=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {runInNewContext}=require('node:vm');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');

// No sockets or model processes. Exercise the production request listener,
// SQLite evidence checks, model adapters, response validator and UI events.
const worker=mock.method(require('../backend/pool.cjs'),'pool',(_,store)=>({
  store,close(){},
  search(question,pid){
    const words=question.match(/[A-Za-z]+/g).map(w=>'"'+w+'"').join(' OR ');
    const rows=store.stmt("SELECT r.rid,r.pid,r.kind,'Keyword' AS via FROM search JOIN record r ON search.rowid=r.id WHERE r.pid=? AND search MATCH ?").all(pid,words);
    return {hits:store.hits(rows)};
  }
}));
const {createServer,createPatientServer}=require('../serve.cjs');
worker.mock.restore();
for(const file of ['icons','views','answers','ask-view','patient-index','portal'])require('../dist/'+file+'.js');
const pid='Patient/one',other='Patient/two',source='DiagnosticReport/r-one';
const quote='Avoiding direct sunlight helped the rash.',question='What improved my photosensitivity?';
const report=(id,version=1)=>({resourceType:'DiagnosticReport',id:'r-'+id,status:'final',
  meta:{versionId:String(version)},effectiveDateTime:'2025-10-12',conclusion:quote,
  ...(id==='none'?{}:{subject:{reference:'Patient/'+id}})});
const inputs=['one','two'].flatMap(id=>[{resourceType:'Patient',id},report(id)]).concat(report('none'));
const host='127.0.0.1:4187',endpoint='ask-local-chart',savedEndpoint='ask-saved-chart';
const savedKey='synthetic-placeholder-for-offline-tests';
const saved={localModel:false,credentials:{saved:()=>true,read:async()=>savedKey}};
function post(server,body,route=endpoint,headers={},remoteAddress='127.0.0.1'){
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{
    socket:{remoteAddress,localPort:4187},headers:{host,origin:'http://'+host,'content-type':'application/json',...headers},
    url:'/api/'+route,method:'POST'});
  return new Promise(resolve=>server.emit('request',req,{
    setHeader(){},writeHead(status){this.status=status;},end(data){resolve({status:this.status,body:JSON.parse(data)});}
  }));
}
function setup(t,options={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'clearleaf-atlas-ask-'));
  const server=createServer({localModel:true,threadatlas:true,...options,file:path.join(dir,'chart.sqlite'),
    credentials:options.credentials||{saved:()=>false,read:()=>assert.fail('local generation cannot read cloud credentials')}});
  t.after(()=>{server.emit('close');fs.rmSync(dir,{recursive:true,force:true});});
  const db=worker.mock.calls.at(-1).result.store;
  db.input(inputs);
  const item=JSON.parse(db.stmt("SELECT evidence FROM record WHERE pid=? AND bundle=? AND kind='chunk'").get(pid,source).evidence)[0];
  const {version,id,start,end}=item;
  const body={pid,scope:'chart',question,refs:[{source,version,id,start,end}],evidence:[WikiAnswers.excerpt(item)]};
  return {server,db,body};
}
function stubQwen(t,beforeReply=()=>{}){
  return t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'http://127.0.0.1:47907/v1/chat/completions');
    assert.equal(options.headers.Authorization,undefined);
    const {model,messages}=JSON.parse(options.body);
    assert.equal(model,'qwen2.5-0.5b-instruct');
    const input=JSON.parse(messages[1].content);
    assert.equal(input.question,question);
    assert.equal(input.excerpts[0].text,quote);
    assert.doesNotMatch(messages[1].content,/Patient\/|DiagnosticReport\/|version|sk-or-|Generated relation/);
    await beforeReply();
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({claims:[{text:quote,source:1}]})}}]});
  });
}
function stubRouter(t,beforeReply=()=>{}){
  return t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer '+savedKey);
    const {model,messages}=JSON.parse(options.body);
    assert.equal(model,'openrouter/free');
    const input=JSON.parse(messages[1].content);
    assert.equal(input.question,question);
    assert.deepEqual(input.evidence,[{number:1,alias:'P1',date:'2025-10-12',kind:input.evidence[0].kind,text:quote}]);
    assert.doesNotMatch(messages[1].content,/Patient\/|DiagnosticReport\/|version|synthetic-placeholder|Generated relation/);
    if(await beforeReply()===429)return Response.json({error:{message:savedKey}},{status:429});
    return Response.json({choices:[{message:{content:JSON.stringify({claims:[{text:quote,sources:[1]}]})}}]});
  });
}
test('local workspace validates the reviewed excerpt before sending only dated evidence to Qwen',async t=>{
  const {server,body}=setup(t),model=stubQwen(t);
  const response=await post(server,body);
  assert.deepEqual(response,{status:200,body:{claims:[{text:quote,sources:[1]}]}});
  assert.equal(model.mock.callCount(),1);
  assert.equal((await post(server,body,'ask-saved')).status,403);
});
test('reject wrong chart with identical text, Library, directory, forged refs, cloud settings and stale versions',async t=>{
  const {server,db,body}=setup(t),model=stubQwen(t);
  for(const payload of [
    {pid:other},{pid:''},{pid:null},{scope:'directory'},{question:''},{key:'do-not-route'},
    {refs:[{...body.refs[0],version:1}]},{refs:[{...body.refs[0],end:2}]},
    {refs:[{...body.refs[0],source:'DiagnosticReport/r-two'}]},
    {evidence:[{...body.evidence[0],alias:'P2'}]},{evidence:[{...body.evidence[0],text:'Generated summary.'}]},
    {evidence:[{...body.evidence[0],date:'2025-11-20'}]},{evidence:[]},{refs:[]},
    {panel:[source]},{refs:Array(21).fill(body.refs[0]),evidence:Array(21).fill(body.evidence[0])}
  ])assert.ok([400,409].includes((await post(server,{...body,...payload})).status));
  for(const headers of [{authorization:'Bearer test'},{'x-clearleaf-session':'wrong-service'},{origin:'null'}])
    assert.equal((await post(server,body,endpoint,headers)).status,403);
  assert.equal((await post(server,body,endpoint,{},'192.0.2.1')).status,403);
  db.input([report('one',2)]);
  assert.equal((await post(server,body)).status,409);
  assert.equal(model.mock.callCount(),0);
});
test('suppress a response when the chart changed while Qwen was generating',async t=>{
  const {server,db,body}=setup(t),model=stubQwen(t,()=>db.input([report('one',2)]));
  assert.equal((await post(server,body)).status,409);
  assert.equal(model.mock.callCount(),1);
});
test('local chart endpoint does not exist on SMART, legacy workspace, Synthea or cloud services',async t=>{
  const model=stubQwen(t);
  for(const options of [{localModel:false},{threadatlas:false}]){
    const {server,body}=setup(t,options);
    assert.equal((await post(server,body)).status,404);
  }
  const {server,body}=setup(t);
  assert.equal((await post(server,body,'synthea/'+endpoint)).status,404);
  const smart=createPatientServer({threadatlas:true,localModel:true});
  t.after(()=>{smart.emit('close');return smart.cleaned;});
  assert.equal((await post(smart,body)).status,404);
  assert.equal((await post(smart,body,savedEndpoint)).status,404);
  assert.equal(model.mock.callCount(),0);
});
test('saved-key chart route rejects stale and foreign references before any transfer and suppresses raced responses',async t=>{
  const {server,db,body}=setup(t,saved);
  let revise=false;
  const model=stubRouter(t,()=>{if(revise)db.input([report('one',2)]);});
  const send=patch=>post(server,{...body,...patch},savedEndpoint);
  assert.equal((await post(server,body,endpoint)).status,404);
  assert.equal((await post(server,{question,evidence:body.evidence,scope:'chart'},'ask-saved')).status,403);
  for(const patch of [{pid:other},{pid:''},{pid:null},{scope:'directory'},{key:'no'},{refs:[]},
    {refs:[{...body.refs[0],start:1}]},{refs:[{...body.refs[0],version:1}]},
    {evidence:[{...body.evidence[0],text:'Unverified claim'}]}]){
    assert.ok([400,409].includes((await send(patch)).status));
  }
  assert.equal(model.mock.callCount(),0);
  assert.equal((await send({})).status,200);
  revise=true;
  assert.equal((await send({})).status,409);
  assert.equal((await send({})).status,409);
  assert.equal(model.mock.callCount(),2);
});
test('do not send a corrected chart if the source changes while unlocking a saved key',async t=>{
  const {server,db,body}=setup(t,{localModel:false,credentials:{saved:()=>true,async read(){
    db.input([report('one',2)]);return savedKey;
  }}});
  const model=stubRouter(t);
  assert.equal((await post(server,body,savedEndpoint)).status,409);
  assert.equal(model.mock.callCount(),0);
});
test('directory requests keep their existing saved-key route while scoped requests require source references',async t=>{
  const {server,body}=setup(t,saved),model=stubRouter(t);
  const reviewed={scope:'directory',question,evidence:body.evidence};
  assert.equal((await post(server,reviewed,'ask-saved')).status,200);
  assert.equal((await post(server,reviewed,savedEndpoint)).status,400);
  assert.equal((await post(server,{...reviewed,scope:'chart'},savedEndpoint)).status,400);
  assert.equal(model.mock.callCount(),1);
});
test('saved-key chart route requires the correct mode and propagates a sanitized 429',async t=>{
  const model=stubRouter(t,()=>429);
  for(const options of [{},{...saved,threadatlas:false},{localModel:false}]){
    const {server,body}=setup(t,options);
    assert.ok([403,404].includes((await post(server,body,savedEndpoint)).status));
  }
  assert.equal(model.mock.callCount(),0);
  const {server,body}=setup(t,saved);
  assert.deepEqual(await post(server,body,savedEndpoint),{status:429,body:{error:'rate_limit'}});
  assert.equal(model.mock.callCount(),1);
});
for(const cloud of [false,true])test('workspace controller uses only its selected '+(cloud?'saved-key':'local')+' chart route',async t=>{
  const {server,db,body}=setup(t,cloud?saved:{});
  let limited=false;
  const model=cloud?stubRouter(t,()=>limited?429:200):stubQwen(t);
  // Only this synthetic ThreadAtlas relation contains the search term.
  // The reviewed quotation itself must be the sole model evidence.
  const packageId='b'.repeat(64);
  const relation={kind:'fact',type:'fact',entity:'Photosensitivity',text:'Generated relation about photosensitivity.',
    id:'ta:'+packageId+':fixture',date:body.evidence[0].date,evidence:[{...body.evidence[0],...body.refs[0]}],links:[]};
  db.extraction.attach=rows=>rows.map(row=>row.key!==source?row:{...row,
    extraction:{state:'complete',atlas:{packageId,records:[relation]},models:['fixture'],count:1}});
  db.index(pid,db.rows(pid));
  const node=()=>({events:{},addEventListener(k,f){this.events[k]=f;},querySelector(){return null;}});
  const app=node(),panel={...node(),close(){}},out={},generated={},options={},error={},button={};
  const form={id:'generate',isConnected:true,querySelector:k=>({button,'.error':error})[k],closest:()=>options};
  const input={name:'query',value:question,form:{id:'search'}};
  const document={...node(),querySelector:k=>({'#app':app,'#panel':panel,'#toast':{},'#matches':out,'#generated':generated,
    '#search input':input,'#generate':out.innerHTML?.includes('id="generate"')?form:null})[k]||null};
  let changed=false;
  const ctx={window:{...node(),scrollTo(){}},document,location:{hash:'',search:''},URLSearchParams,AbortController,
    setTimeout(){},clearTimeout(){},ChartGraph,Views:{...Views,main:()=>''},AskView,PatientIndex,Measurements,icon,
    WikiAnswers:{...WikiAnswers,ask:()=>assert.fail('cloud route'),askSaved:()=>assert.fail('saved route')},
    Portal:{...Portal,api:async(route,payload={})=>{
      if(route==='wiki')return {ready:true,graph:db.projection(pid),rows:db.chart(pid)};
      if(route==='status'&&changed)return {keySaved:false};
      const result=await post(server,payload,route);
      if(result.status!==200)throw Error(result.body.error);
      return result.body;
    }}};
  runInNewContext(fs.readFileSync(require.resolve('../dist/app.js'),'utf8'),ctx);
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const submit=async target=>{document.events.submit({target,preventDefault(){}});await tick();};
  await tick();
  document.events.click({target:{closest:()=>({dataset:{a:'patient',id:pid}})}});
  await tick();
  // A click triggers the browser's native form submission once. No second
  // click on a generated answer control is needed.
  document.events.click({target:{closest:()=>({dataset:{a:'ask'}})}});
  await submit({id:'search',query:input});
  assert.equal(model.mock.callCount(),1);
  assert.match(out.innerHTML,/id="generate"/);
  assert.doesNotMatch(out.innerHTML,/id="answer-key"|id="ranked"|Retrieved records|Matching evidence/);
  assert.match(generated.innerHTML,/data-a="evidence"/);
  assert.ok(generated.innerHTML.includes(quote));
  document.events.click({target:{closest:()=>({dataset:{a:'order'}})}});
  await tick();
  assert.equal(model.mock.callCount(),1,'passive renders must not send a second prompt');
  if(cloud){
    limited=true;
    await submit({id:'search',query:input});
    assert.match(error.textContent,/OpenRouter.*HTTP 429/);
    assert.doesNotMatch(error.textContent,/synthetic-placeholder/);
  }
  changed=true;
  await submit({id:'search',query:input});
  assert.match(out.textContent,/settings changed/);
  assert.equal(model.mock.callCount(),cloud?2:1);
});
