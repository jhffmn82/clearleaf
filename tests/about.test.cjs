'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/vendor/mermaid.min.js');
require('../dist/about.js');

const definitions = html => [...html.matchAll(/<pre><code>([\s\S]+?)<\/code><\/pre>/g)]
  .map(([,text]) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));

test('About keeps diagrams independent of the chart and the session', () => {
  const sample = About.html();
  const smart = About.html({smart:true,hosted:true,query:'PrivateQuestion',pid:'HiddenId',
    apiKey:'SecretKey',patient:{name:'Sensitive person'},chart:{records:[{text:'PrivateText'}]}});
  assert.match(sample,/id="about-metrics"/);
  assert.equal(smart,sample);
  assert.doesNotMatch(smart,/PrivateQuestion|HiddenId|SecretKey|Sensitive person|PrivateText/);
  const diagrams=definitions(smart);
  assert.equal(diagrams.length,3);
  const [connect,retrieve,answer]=diagrams;
  assert.match(connect,/Check ownership/);
  assert.match(connect,/One chart in this tab/);
  for (const phrase of ['Note sentences','Record fields','Keywords','BGE similarity','Group matches by source','MiniLM'])
    assert.ok(retrieve.includes(phrase),phrase);
  assert.match(answer,/Whole sources/);
  assert.match(answer,/Verify public records/);
  assert.match(answer,/Check citations/);
  assert.match(answer,/Read in context/);
});

test('About explains patient scope, complete sources, privacy, and procedure scope', () => {
  const html=About.html({hosted:true});
  for (const phrase of ['Synthetic data only','one authorized patient','13 related resource types',
    'FHIR.oauth2.authorize()', 'FHIR.oauth2.ready()', 'Sign out','20 sources','60,000 characters',
    'skipped whole','highlighted match','openrouter/free','Google Apps Script','in-house language model',
    'no-training agreement','SMART Health IT simulator','Ask about this procedure and linked visits',
    'Open original document','Open full record','Open visit','retrieval-augmented generation (RAG)',
    'https://jhffmn82.github.io/clearleaf/provider.html','public synthetic directory','Find evidence'])
    assert.ok(html.includes(phrase),phrase);
  assert.doesNotMatch(html,/sample chart|11 fictional histories|stories\.html|Which headache medicines|ThreadAtlas|knowledge graph|extracted facts|prepared chart|Clearleaf-feedback|127\.0\.0\.1|SQLite|graph traversal/i);
});

test('both sites serve the same patient-facing About page', () => {
  const read = folder => require('node:fs').readFileSync(require.resolve('../'+folder+'/about.js'),'utf8').replace(/\r\n/g,'\n');
  assert.equal(read('dist'),read('docs'));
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
