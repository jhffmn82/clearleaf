'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

// The former stories page only redirects old bookmarks. All chart controls
// are exercised against the actual patient entry point in patient-app.test.cjs.
const read=name=>readFileSync(require.resolve('../dist/'+name),'utf8');
const page='https://jhffmn82.github.io/clearleaf/stories.html';
function redirect(suffix){
  const location=new URL(page+suffix),calls=[];
  location.replace=dest=>calls.push(new URL(dest,location).href);
  runInNewContext(read('stories.js'),{location});
  assert.equal(calls.length,1);
  return calls[0];
}

test('the old story URL loads no records, credentials, questions, answer controls or AI runtime',()=>{
  const html=read('stories.html');
  const scripts=[...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m=>m[1].split('?')[0]);
  assert.deepEqual(scripts,['stories.js']);
  assert.match(html,/<a href="\.\/">Open the patient portal/);
  assert.doesNotMatch(html,/<form|<input|<textarea|<button|script\.google\.com|[?&]question=/i);
});

test('each legacy sample link forwards just its case ID to the same portal',()=>{
  for(const id of ['atlas','infection','treatment']){
    const destination=new URL('./#sample/'+id,page).href;
    assert.equal(redirect('#'+id),destination);
    assert.equal(redirect('?question=ignored&code=secret&state=ignored#'+id),destination);
  }
});

test('unknown and malformed bookmarks never become a sample, query or OAuth callback',()=>{
  const root=new URL('./',page).href;
  for(const suffix of ['','?sample=treatment','?code=not-forwarded&state=secret',
    '#ATLAS','#atlas/other','#atlas?question=ignored','#sample/infection','#patient',
    '#__proto__','#https://example.org/','#atlas%0a','#treatment&patient=another']){
    assert.equal(redirect(suffix),root);
  }
});
