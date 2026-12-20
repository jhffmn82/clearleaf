'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/vendor/mermaid.min.js');
require('../dist/about.js');

const definitions = html => [...html.matchAll(/<pre><code>([\s\S]+?)<\/code><\/pre>/g)]
  .map(([,text]) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));

test('About exposes five fixed diagrams without chart or session data', () => {
  const sample = About.html();
  const smart = About.html({smart:true,query:'PrivateQuestion',pid:'HiddenId',apiKey:'SecretKey'});
  assert.match(sample, /id="about-metrics"/);
  assert.match(smart, /one authorized patient/);
  assert.doesNotMatch(smart, /PrivateQuestion|HiddenId|SecretKey/);
  assert.equal(definitions(sample).length, 5);
  assert.deepEqual(definitions(sample), definitions(smart));
});

test('About separates the authored histories, local readmission review and older panel study', () => {
  const html=About.html({hosted:true});
  assert.match(html,/href="\.\/stories\.html"/);
  assert.match(html,/href="\.\/stories\.html#infection"/);
  assert.match(html,/127\.0\.0\.1:4177\/review\.html/);
  assert.match(html,/Earlier panel demonstration/);
  const [,history,atlas,ask,population]=definitions(html);
  assert.match(atlas,/Quoted facts/);
  assert.match(atlas,/Recheck or drop/);
  assert.match(atlas,/SQLite \+ BGE/);
  assert.match(history,/Reported use/);
  assert.match(ask,/Original passages/);
  assert.match(population,/Return within 30 days/);
  assert.match(population,/No usable notes/);
});

test('bundled Mermaid generates accessible SVG locally in both orientations', async () => {
  let count = 0;
  for (const definition of definitions(About.html())) {
    for (const direction of ['LR','TB']) {
      const code = definition.replace('flowchart LR','flowchart ' + direction);
      const {svg} = await mermaid.render('clearleafTest' + (++count), code);
      assert.match(svg, /^<svg /);
      assert.match(svg, /role="img"/);
      assert.match(svg, /viewBox="0 0 [1-9]\d+ [1-9]\d+"/);
      assert.doesNotMatch(svg, /<script|<foreignObject|<image|<iframe/i);
      assert.ok((svg.match(/class="node /g)||[]).length >= 6);
    }
  }
});

test('research is linked independently but only hosted Pages shows the narrated walkthrough', () => {
  for (const state of [{},{smart:true},{smart:false,hosted:false},{hosted:'false'},{hosted:true},{smart:true,hosted:true}]) {
    const html = About.html(state);
    assert.match(html,/href="\.\/research\.html" target="_blank" rel="noopener noreferrer"/);
    if (state.hosted === true) {
      assert.match(html,/href="\.\/Clearleaf-feedback\.mp4\?v=panels" target="_blank" rel="noopener noreferrer">Watch the narrated walkthrough/);
      assert.match(html,/temporary key/);
      assert.doesNotMatch(html,/Forget key/);
    } else {
      assert.doesNotMatch(html,/Clearleaf-feedback|narrated walkthrough/);
      assert.match(html,/temporary SQLite database/);
      assert.match(html,/Forget key/);
    }
  }
});

test('generic examples cannot disclose chart details and reflect current retrieval boundaries', () => {
  const html = About.html({hosted:true,smart:true});
  assert.equal(html, About.html({hosted:true,smart:true,pid:'private',query:'private',
    patient:{name:'Private sample'},chart:{records:[{text:'sensitive text'}]},key:'secret'}));
  assert.doesNotMatch(html,/Maya|Sullivan|Eli Brooks|133 mg|dec26|aug26|Index sandbox records|Ask all patients|Disconnect SMART|Connect SMART|Import and extract/i);
  for (const phrase of ['Synthetic data only','in-house language model','openrouter/free','20 distinct sources',
    '20 excerpts','13 related resource types','FHIR.oauth2.authorize()', 'FHIR.oauth2.ready()',
    '625 fictional Synthea charts','<code>pid</code>','<code>evidence</code>','distinct patients',
    'Sign out','15 minutes','Check the collection date','Fictional example']) assert.ok(html.includes(phrase), phrase);
  assert.match(html, /excludes SMART sessions/);
  assert.match(html, /15 minutes of inactivity/);
  assert.match(About.html(), /20 minutes/);
});
