'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const file of ['wiki-text','wiki-sample','ledger','source-body','measurements','graph','icons','views','directory','welcome']) {
  require('../dist/'+file+'.js');
}
const rows = Ledger.ingest([], WikiExamples.flatMap(({patient,resources})=>[patient,...resources])).rows;
const pid = 'Patient/maya';
const chart = ChartGraph.build(rows,pid);
const state = {smart:true,query:'',pid,chart,page:'overview',patient:chart.patient.r,rows};
const render = overrides => Views.main({...state,...overrides},chart);
const one = (html,pattern) => assert.equal((html.match(pattern)||[]).length,1);
const patientOnly = html => {
  assert.doesNotMatch(html,/data-id="(?:patients|library)"|data-a="(?:assign|patient|importpatient|copy-smart|connect|extractions)"|cohortAsk|findpatient|All patients|Eli Brooks|Return to demo|Patient\/eli/i);
  assert.match(html,/data-a="go" data-id="overview"/);
  assert.match(html,/data-a="go" data-id="table"[^>]*>[\s\S]*?Evidence table/);
  assert.match(html,/data-a="go" data-id="about"/);
  assert.match(html,/data-a="sync"/);
  assert.match(html,/data-a="settings"/);
  one(html,/id="patient-progress" role="status" aria-live="polite"/g);
  one(html,/data-a="leave"/g);
  assert.match(html,/<header\b[\s\S]*?Sign out[\s\S]*?<\/header>/);
};

test('signed out or declined login offers a single retry and no chart, tutorial or local workspace',()=>{
  const html=Welcome.html();
  one(html,/data-a="connect"/g);
  one(html,/class="primary\b/g);
  assert.match(html,/Sign in with SMART/);
  assert.match(html,/signed out/);
  assert.doesNotMatch(html,/data-a="sample|stories\.html|provider\.html|OpenRouter|Maya|Eli Brooks|directory|Library|<video|<input/i);
});

test('a connection failure is readable and encoded as text',()=>{
  const html=Welcome.html({error:'<img src=x onerror="bad()"> & \'danger\''});
  assert.match(html,/role="alert">&lt;img src=x onerror=&quot;bad\(\)&quot;&gt; &amp; &#39;danger&#39;/);
  assert.doesNotMatch(html,/<img|<script/);
});

test('hosted questions disclose sharing below the entry field, while local charts have no hosted notice',()=>{
  const overview=render({shared:true});
  assert.match(overview,/class="chart-identity"><h1>Maya Sullivan<\/h1>/);
  assert.doesNotMatch(overview,/class="hero"|sample-bio|Sample chart|ID maya/);
  for(const page of ['overview','encounters','sources']){
    const hosted=render({page,shared:true});
    one(hosted,/id="agent-notice"/g);
    assert.match(hosted,/aria-describedby="agent-notice"/);
    assert.match(hosted,/<\/form><small id="agent-notice">Use fictional details only\..*selected records/);
    assert.match(hosted,/name="query"[^>]*maxlength="480"/);
    assert.doesNotMatch(render({page,shared:false}),/id="agent-notice"/);
  }
});
test('patient navigation and search stay scoped on the active chart and on old workspace routes',()=>{
  for (const page of ['overview','encounters','documents','sources','all','patients','library','table',...Object.keys(ChartGraph.categories)]) {
    const html=render({page,patient:WikiExamples[1].patient});
    patientOnly(html);
    assert.match(html,/Maya Sullivan/);
    assert.match(html,/My chart/);
    one(html,/id="search"/g);
    one(html,/data-a="ask"/g);
    assert.match(html,/Ask about my chart/);
    assert.match(html,/Ask an AI Agent/);
  }
  const html=render({failure:true,coverage:[{status:'partial'}]});
  patientOnly(html);
  assert.match(html,/Retry refresh/);
  assert.match(html,/Check coverage/);
  const mismatch=Views.main(state,ChartGraph.build(rows,'Patient/eli'));
  assert.match(mismatch,/Chart unavailable/);
  assert.doesNotMatch(mismatch,/Maya|Eli|data-a="source"/);
});

test('the evidence table and search targets are mutually exclusive, while About retains patient navigation',t=>{
  const table=render({page:'table'});
  assert.match(table,/<div id="patient-table"><\/div>/);
  assert.doesNotMatch(table,/id="matches"/);
  const result=render({page:'table',query:'<LDL> "review" & dates'});
  patientOnly(result);
  assert.match(result,/value="&lt;LDL&gt; &quot;review&quot; &amp; dates"/);
  one(result,/id="matches"/g);
  assert.doesNotMatch(result,/id="patient-table"/);
  const prior=globalThis.About;
  t.after(()=>{if(prior)globalThis.About=prior;else delete globalThis.About;});
  globalThis.About={html:s=>s.smart?'<h1>Patient explanation</h1>':'Wrong mode'};
  const about=render({page:'about'});
  patientOnly(about);
  assert.match(about,/Patient explanation/);
});

test('read-only source mode suppresses assignment without changing the offline workspace',()=>{
  const extra=Ledger.ingest(rows,[{resourceType:'Note',id:'floating',text:'A synthetic sentence.'}]).rows;
  const n=ChartGraph.build(extra,'').nodes.get('Note/floating');
  assert.match(Views.evidence(n),/data-a="assign"/);
  assert.doesNotMatch(Views.evidence(n,undefined,undefined,undefined,true),/data-a="assign"/);
  const demo=render({smart:false,page:'patients'});
  assert.match(demo,/id="findpatient"/);
  assert.match(demo,/id="cohortAsk"/);
  assert.doesNotMatch(demo,/id="patient-progress"/);
});
