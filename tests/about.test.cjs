'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../dist/vendor/mermaid.min.js');
require('../dist/about.js');
require('../dist/wiki-sample.js');

const definitions = html => [...html.matchAll(/<pre><code>([\s\S]+?)<\/code><\/pre>/g)]
  .map(([,text]) => text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));

test('About exposes three fixed diagrams without chart or session data', () => {
  const sample = About.html();
  const smart = About.html({smart:true,query:'PrivateQuestion',pid:'HiddenId',apiKey:'SecretKey'});
  assert.match(sample, /id="about-metrics"/);
  assert.match(smart, /one authorized sandbox patient/);
  assert.doesNotMatch(smart, /PrivateQuestion|HiddenId|SecretKey/);
  assert.equal(definitions(sample).length, 3);
  assert.deepEqual(definitions(sample), definitions(smart));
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

test('the citation walkthrough agrees with both linked demo measurements and the original text', () => {
  const html = About.html();
  const record = key => {
    assert.ok(html.includes(key), key);
    return WikiSample.resources.find(r=>r.resourceType+'/'+r.id===key);
  };
  const doc = record('DocumentReference/dec26-results');
  const quote = html.match(/<blockquote[^>]*>“(.*?)”/)[1].replaceAll(/<\/?mark>/g, '');
  assert.ok(Buffer.from(doc.content[0].attachment.data,'base64').toString().startsWith(quote));
  assert.equal(doc.context.encounter[0].reference,'Encounter/dec26');
  const panel = record('DiagnosticReport/dec26-lipids');
  assert.equal(panel.encounter.reference, doc.context.encounter[0].reference);
  assert.ok(panel.result.some(x=>x.reference==='Observation/dec26-ldl'));
  for(const suffix of ['dec26','aug26']) {
    const {value,unit} = record('Observation/'+suffix+'-ldl').valueQuantity;
    assert.ok(quote.includes(value+' '+unit));
  }
});
