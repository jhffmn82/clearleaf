'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
for(const name of ['ledger','measurements','wiki-text','graph','icons','views'])require('../dist/'+name+'.js');

const patient={resourceType:'Patient',id:'accuracy',name:[{text:'Example Patient'}]};
const pid='Patient/'+patient.id;
const subject={reference:pid};
const build=(...sources)=>ChartGraph.build(Ledger.ingest([],[patient,...sources]).rows,pid);
const render=(g,page,more={})=>Views.main({smart:true,pid,query:'',page,...more},g);
const lab=(id,day,value,fields={})=>({
  resourceType:'Observation',id,subject,status:'final',effectiveDateTime:day,
  code:{text:'LDL cholesterol',coding:[{system:'http://loinc.org',code:'13457-7'}]},
  valueQuantity:{value,unit:'mg/dL',code:'mg/dL',system:'http://unitsofmeasure.org'},...fields
});
const visit=(id,day,status)=>({resourceType:'Encounter',id,subject,status,
  type:[{text:'Visit '+id}],period:{start:day}});
const morning=lab('am','2026-06-11T07:15:00Z',139);
const evening=lab('pm','2026-06-11T19:45:00Z',134);
const older=lab('prior','2025-05-05',129);

test('same-day sorting uses instants and keeps the source day in the index',()=>{
  for(const labs of [[morning,evening,older],[evening,older,morning]]){
    const g=build(...labs);
    assert.deepEqual(g.trends[0].points.map(p=>p.value),[134,139,129]);
    assert.equal(g.facts[0].date,'2026-06-11');
    assert.equal(g.facts[0].timestamp,evening.effectiveDateTime);
    const summary=render(g,'overview');
    assert.doesNotMatch(summary,/Your health summary|Patient abstract|The chart lists/);
    assert.match(Views.trendCard(g.trends[0]),/Jun 11, 2026 · 07:15 UTC · 139 mg\/dL[\s\S]*Jun 11, 2026 · 19:45 UTC · 134 mg\/dL/);
    assert.match(Views.evidence(g.facts[0].source,0),/19:45 UTC/);
    const chart=Views.trendCard(g.trends[0]);
    const endpoints=chart.match(/<div class="endpoints">(.+?)<\/div>/)[1];
    assert.deepEqual([...endpoints.matchAll(/data-id="([^"]+)"/g)].map(m=>m[1]),['Observation/prior#0','Observation/pm#0']);
    assert.equal(new Set([...chart.matchAll(/<circle cx="([^"]+)"/g)].map(m=>m[1])).size,3);
  }
  const offset=lab('west','2026-06-11T14:46:00-05:00',145);
  const oneDay=build(morning,evening,offset);
  assert.equal(oneDay.facts[0].source.key,'Observation/west');
  assert.deepEqual(oneDay.trends[0].points.map(p=>p.value),[145,134,139]);
  assert.match(Views.trendCard(oneDay.trends[0]),/14:46 UTC-05:00/);
  const uncertain=build(older,evening,lab('unknown','2026-06-11',121));
  assert.match(Views.trendCard(uncertain.trends[0]),/order is unknown/);
  assert.doesNotMatch(Views.trendCard(uncertain.trends[0]),/<polyline/);
});

test('planned encounters remain separate from completed visits in the chart and search index',()=>{
  const g=build(visit('review','2025-04-14','finished'),visit('future','2027-01-04','planned'),
    visit('cancelled','2028-01-08','cancelled'),visit('prior','2024-01-01','finished'));
  const html=render(g,'overview');
  const recent=html.split('Recent completed visits').at(-1).split('</section>')[0];
  assert.match(recent,/Apr 14[\s\S]*2025[\s\S]*Visit review/);
  assert.doesNotMatch(recent,/Visit future|Visit cancelled/);
  assert.match(render(g,'encounters'),/Jan 4[\s\S]*2027[\s\S]*Visit future[\s\S]*planned/);
  const index=g.records.find(x=>x.kind==='abstract');
  assert.match(index.text,/finished · Visit review.*planned · Visit future/);
  assert.doesNotMatch(index.text,/Visit cancelled/);
  assert.match(render(g,'encounters'),/Visit cancelled/);
});

test('ranges, ratios and zero appear consistently in facts and highlighted source values',()=>{
  const units=value=>({value,unit:'units'});
  for(const [field,value,label] of [
    ['valueRange',{low:units(4),high:units(9)},'4 units – 9 units'],
    ['valueRange',{low:units(0)},'Low 0 units'],
    ['valueRange',{high:units(5)},'High 5 units'],
    ['valueRatio',{numerator:units(3),denominator:units(4)},'3 units / 4 units']
  ]){
    const g=build(lab('interval','2026-03-01',0,{valueQuantity:undefined,[field]:value}));
    const f=g.facts[0];
    assert.ok(f.paths.includes(field));
    assert.ok(f.record.text.includes(label));
    assert.ok(Views.evidence(f.source,0).includes('<mark>'+label+'</mark>'));
  }
});

test('trend identity depends on the requested test, even if there is only one chart series',()=>{
  const {trends}=build(older,morning,evening);
  assert.equal(Measurements.match(trends,'What was my HDL cholesterol?'),null);
  assert.equal(Measurements.match(trends,'Total cholesterol'),null);
  assert.equal(Measurements.match(trends,'How was my LDL cholesterol in October 2023?'),null);
  assert.equal(Measurements.match(trends,'LDL in June of 2026').points.length,2);
  assert.equal(Measurements.match(trends,'LDL cholesterol'),trends[0]);
  assert.equal(Measurements.matchesTest('LDL cholesterol',morning),true);
  assert.equal(Measurements.matchesTest('HDL cholesterol',morning),false);
  assert.equal(Measurements.matchesTest('HDL cholesterol',{resourceType:'Observation',code:{text:'Non-HDL cholesterol'}}),false);
  assert.deepEqual(Measurements.identities('Compare my LDL-C, HDL and total cholesterol'),['LDL cholesterol','HDL cholesterol','Total cholesterol']);
  for(const q of ['November 2018','Nov. 2018','November of 2018','2018-11']){
    assert.equal(Measurements.period(q),'2018-11');
  }
  for(const q of ['November 23, 2018','2018-11-23','11/23/2018','23 Nov 2018',Views.format('2018-11-23',true)]){
    assert.equal(Measurements.period(q),'2018-11-23');
  }
  assert.equal(Measurements.period('Compare 2021 and 2025'),'');
});

test('dense charts bound keyboard targets while preserving every source and the allergy coverage state',()=>{
  const rows=[];
  for(let i=0;i<16;i++){
    const day=(2025-i)+'-12-11';
    rows.push(visit('annual'+i,day,'finished'));
    for(let j=0;j<22;j++)rows.push(lab('a'+i+'-'+j,day,j,{encounter:{reference:'Encounter/annual'+i}}));
  }
  const g=build(...rows);
  assert.ok((Views.network(g).match(/tabindex="0"/g)||[]).length<=21);
  const list=render(g,'results').split('<section class="card list">')[1];
  assert.equal((list.split('<details>')[0].match(/class="entry fact"/g)||[]).length,10);
  assert.equal((list.match(/class="entry fact"/g)||[]).length,352);
  assert.match(render(g,'allergies'),/No allergy information was found.*status is unknown/);
  const coverage=[{type:'AllergyIntolerance',status:'failed'}];
  assert.match(render(g,'allergies',{coverage}),/Allergy records could not be retrieved/);
});

test('hosted and local chart implementations stay synchronized',()=>{
  for(const file of ['graph','views','measurements']){
    const read=dir=>fs.readFileSync(require.resolve('../'+dir+'/'+file+'.js'),'utf8').replaceAll('\r\n','\n');
    assert.equal(read('dist'),read('docs'));
  }
});
