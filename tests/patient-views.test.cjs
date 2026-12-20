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

test('signed-out landing has one connect action and no chart data, local workspace or video',()=>{
  const html=Welcome.html();
  one(html,/data-a="connect"/g);
  one(html,/class="primary\b/g);
  assert.match(html,/Sign in with SMART/);
  assert.match(html,/data-a="samples"[^>]*>Open a sample chart/);
  assert.doesNotMatch(html,/stories\.html|Try the AI demo|What changed|Which headache|What did I/);
  assert.ok(html.indexOf('data-a="connect"') < html.indexOf('data-a="samples"'));
  assert.match(html,/href="\.\/provider\.html">Open provider view/);
  assert.doesNotMatch(html,/Connect my health records|How to connect|Earlier panel walkthrough/);
  assert.match(html,/data-a="info"/);
  assert.match(html,/https:\/\/github\.com\/jhffmn82\/clearleaf/);
  assert.match(html,/Sign in with SMART Health IT/);
  assert.match(html,/Sandbox only/);
  assert.match(html,/one fictional chart/);
  assert.match(html,/Never enter a real password/);
  assert.ok(html.indexOf('read-only access')<html.indexOf('data-a="connect"'));
  assert.doesNotMatch(html,/Maya|Eli Brooks|data-a="patients"|directory|Library|<video|<input/i);
});

test('a saved local key displays an answer disclosure and errors are always escaped',()=>{
  for (const options of [{saved:true},{local:true},{local:false,saved:true}])
    assert.doesNotMatch(Welcome.html(options),/your saved key/);
  const html=Welcome.html({local:true,saved:true,error:'<img src=x onerror="bad()"> & \'danger\''});
  assert.match(html,/When you ask the agent a question.*OpenRouter/);
  assert.ok(html.indexOf('OpenRouter')<html.indexOf('data-a="connect"'));
  assert.match(html,/aria-describedby="sandbox-help welcome-disclosure"/);
  assert.match(html,/role="alert">&lt;img src=x onerror=&quot;bad\(\)&quot;&gt; &amp; &#39;danger&#39;/);
  assert.doesNotMatch(html,/<img|<script/);
});

test('a saved key never enables extraction at connection or refresh',()=>{
  const cfg={local:true,saved:true,threadatlas:true};
  const html=Welcome.html(cfg);
  assert.match(html,/When you ask the agent a question.*OpenRouter/);
  assert.doesNotMatch(html,/automatically sends|including earlier notes/);
  assert.doesNotMatch(Welcome.html({local:true,saved:true}),/ThreadAtlas/);
  assert.doesNotMatch(Welcome.html({...cfg,localModel:true}),/OpenRouter/);
  assert.doesNotMatch(Welcome.html(),/ThreadAtlas/);
  assert.match(Welcome.html(),/your own OpenRouter key/);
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
