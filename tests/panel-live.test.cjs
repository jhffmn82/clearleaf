'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const panel=require('../dist/panel.js');
const root='https://r4.smarthealthit.org';
const person=(id,name)=>({resourceType:'Patient',id,...(name?{name:[name]}:{})});
const doc=(type,id,pid,other={})=>({resourceType:type,id,subject:{reference:'Patient/'+pid},...other});
const bundle=(rows=[],next='',total)=>({resourceType:'Bundle',type:'searchset',total,
  entry:rows.map(resource=>({resource})),link:next?[{relation:'next',url:next}]:[]});
function mock(t,handler) {
  const requests=[];
  const original=global.fetch;
  t.after(()=>{global.fetch=original;});
  global.fetch=async(input,options)=>{
    const url=new URL(input);
    requests.push({url,options});
    const result=await handler(url.pathname.slice(1),url.searchParams,options);
    if(result instanceof Response)return result;
    return Response.json(result ?? bundle());
  };
  return requests;
}
function checkCalls(requests) {
  assert.ok(requests.length);
  for(const {url,options} of requests) {
    assert.equal(url.origin,root);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.cache,'no-store');
    assert.equal(options.method,'GET');
    assert.deepEqual(options.headers,{Accept:'application/fhir+json'});
    if(!url.searchParams.has('_getpages')&&!url.pathname.startsWith('/Patient/'))
      assert.equal(url.searchParams.get('_count'),'250');
  }
}

test('deployed provider loader matches maintained source',()=>{
  const read=kind=>readFileSync(resolve(__dirname,'..',kind,'panel.js'),'utf8').replace(/\r\n/g,'\n');
  assert.equal(read('docs'),read('dist'));
});

test('loads complete paginated directory, includes empty charts, verifies links and preserves original documents',async t=>{
  const a=person('a',{given:['Anne','M.'],family:'Gray'});
  const v=doc('Encounter','visit','a',{status:'finished'});
  const source=doc('DocumentReference','note','a',{content:[{attachment:{url:'https://example.invalid/ignore'}}],
    context:{encounter:[{reference:'Encounter/visit'}]}});
  const calls=mock(t,(path,query)=>{
    if(path==='Patient')return bundle([a],'/?_getpages=p',3);
    if(!path&&query.get('_getpages')==='p')return bundle([person('b'),person('c',{text:'Patient/c'})],'',3);
    if(path==='DocumentReference')return bundle([source,v,doc('Encounter','unrelated','a')],'',1);
    if(path==='ClinicalImpression')return bundle([],root+'/?_getpages=n',1);
    if(!path&&query.get('_getpages')==='n')return bundle([doc('ClinicalImpression','assess','a',
      {summary:'Seen again.',encounter:{reference:root+'/Encounter/visit/_history/3'}}),v],'',1);
  });
  const progress=[];
  const {items,coverage,warning}=await panel.load(s=>progress.push(s));
  assert.equal(items.length,3);
  assert.deepEqual(items.map(i=>i.patient.name[0].text),['Anne M. Gray','Name unavailable','Name unavailable']);
  assert.deepEqual(items.map(i=>i.resources.length),[3,0,0]);
  assert.deepEqual(items[0].resources[0],source);
  assert.deepEqual(items[0].resources[2],v);
  assert.equal(coverage.length,5);
  assert.ok(coverage.every(c=>c.status==='ok'));
  assert.equal(warning,'');
  assert.ok(progress.every(s=>typeof s==='string'));
  assert.ok(progress.length>2);
  checkCalls(calls);
  assert.equal(calls.find(({url})=>url.pathname==='/Patient').url.searchParams.get('_elements'),'id,name,birthDate,gender');
  assert.equal(calls.filter(({url})=>url.searchParams.has('_include')).length,3);
  assert.equal(calls.length,6);
});

test('unowned, ambiguous and mismatched visit rows stay unlinked, with explicit coverage',async t=>{
  const calls=mock(t,(path,query)=>{
    if(path==='Patient')return bundle([person('a',{text:'Ada G.'}),person('b')]);
    if(path==='Composition')return bundle([
      doc('Composition','bad','unknown'),{resourceType:'Composition',id:'missing'},
      doc('Composition','mixed','a',{section:[{focus:{reference:'Patient/b'}}]}),
      doc('Composition','kept','a',{encounter:{reference:'Encounter/wrong'}}),
      doc('Encounter','wrong','b')]);
    if(path==='DocumentReference')return bundle([doc('DocumentReference','found','a',{context:{encounter:[{reference:'Encounter/right'}]}})]);
    if(path==='Encounter')return bundle([doc('Encounter','right','a'),doc('Encounter','wrong','b')]);
  });
  const {items,warning,coverage}=await panel.load();
  checkCalls(calls);
  assert.match(warning,/3 records without a verified patient/);
  assert.match(warning,/1 linked visit unavailable/);
  assert.equal(coverage.find(c=>c.type==='Composition').skipped,3);
  assert.deepEqual(items[0].resources.map(r=>r.id),['found','kept','right']);
  assert.deepEqual(items[1].resources,[]);
  assert.equal(calls.filter(c=>c.url.pathname==='/Encounter').length,1);
});

test('a truncated patient directory never masquerades as the full panel',async t=>{
  let next;
  const calls=mock(t,path=>path==='Patient'?bundle([person('a')],next,2):bundle());
  for(next of ['','https://other.invalid/Patient?_count=250','http://r4.smarthealthit.org/Patient',
    root+'/Observation?patient=b','/?_getpages=cycle',root+'/#anchor','https://viewer@r4.smarthealthit.org/Patient']) {
    await assert.rejects(panel.load(),/complete patient directory/);
  }
  checkCalls(calls);
  assert.ok(calls.every(({url})=>!url.username&&!url.hash&&url.pathname!=='/Observation'));
});

test('a failed narrative page retains verified records, clearly labeled partial',async t=>{
  const calls=mock(t,path=>{
    if(path==='Patient')return bundle([person('a')]);
    if(path==='ClinicalImpression')return bundle([doc('ClinicalImpression','n','a')],'/?_getpages=next',2);
    if(!path)throw Error('timeout');
    if(path==='DocumentReference')return new Response(null,{status:503});
  });
  const {items,warning,coverage}=await panel.load();
  assert.equal(items[0].resources.length,1);
  assert.equal(coverage.find(c=>c.type==='ClinicalImpression').status,'partial');
  assert.equal(coverage.find(c=>c.type==='DocumentReference').status,'failed');
  assert.match(warning,/ClinicalImpression/);
  assert.match(warning,/DocumentReference/);
  checkCalls(calls);
});

test('full chart gets all 13 patient-scoped search types, pages, and rejects mixed owners',async t=>{
  const calls=mock(t,(path,q)=>{
    if(path==='Patient/a')return person('a',{given:['Jo'],family:'G.'});
    if(path==='Observation')return bundle([doc('Observation','1','a')],'/?_getpages=obs',2);
    if(q.get('_getpages')==='obs')return bundle([doc('Observation','2','a')],'',2);
    if(path==='ClinicalImpression')return bundle([doc('ClinicalImpression','bad','b')]);
    if(path==='Composition')return bundle([doc('Composition','x','a')],'/Composition?patient=b&page=2');
    if(path==='Immunization')return bundle([{resourceType:path,id:'shot',patient:{reference:'Patient/a'}}]);
  });
  const {patient,resources,coverage,warning}=await panel.chart('Patient/a');
  assert.equal(patient.name[0].text,'Jo G.');
  assert.equal(coverage.length,13);
  assert.ok(calls.filter(c=>c.url.searchParams.has('patient')).every(c=>c.url.searchParams.get('patient')==='a'));
  assert.equal(calls.filter(c=>c.url.searchParams.has('patient')).length,13);
  assert.deepEqual(resources.map(r=>r.id),['1','2','shot','x']);
  assert.match(warning,/ClinicalImpression/);
  assert.match(warning,/Composition/);
  checkCalls(calls);
});

test('invalid chart requests, mismatches, cancellation, and redirects fail before further network reads',async t=>{
  const calls=mock(t,path=>{
    if(path==='Patient/a')return person('b');
    if(path==='Patient/c')return Response.redirect('https://example.invalid/');
  });
  for(const pid of ['Patient/..','Patient/a?b','https://example.invalid/Patient/1','Patient/1/2','Patient/.']) {
    await assert.rejects(panel.chart(pid),/Invalid patient/);
  }
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(panel.load(null,controller.signal),{name:'AbortError'});
  await assert.rejects(panel.chart('Patient/a',controller.signal),{name:'AbortError'});
  assert.equal(calls.length,0);
  await assert.rejects(panel.chart('Patient/a'),/verify/);
  await assert.rejects(panel.chart('Patient/c'),/verify/);
  assert.equal(calls.length,2);
  checkCalls(calls);
});
