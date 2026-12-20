'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {checkCitations}=require('../backend/local-model.cjs');
const {notes}=require('../evaluation/atlas-fixture.cjs');
for(const script of ['ledger','wiki-text','measurements','graph','patient-scope','icons','views','answers','ask-view'])require('../dist/'+script+'.js');

test('claims get unique sentence links while the reviewed note retains its full text',()=>{
  const text=notes[1][2],span={text,source:'Note/call',id:'Note/call#ta:123',patient:'Patient/one',
    date:'2026-04-19',name:'Mara Lake',version:2,start:11,end:11+text.length,index:0};
  const state={scope:span.patient,evidence:[span],targets:[span]};
  const claim=text=>({text,sources:[1]});
  const exact='Mara Lake never picked up topiramate because of the copay.';
  const html=AskView.answer(state,[claim(exact),claim('picked up topiramate because of the copay.')]);
  assert.match(html,/data-a="evidence" data-id="1"/);
  assert.match(html,/data-a="evidence" data-id="0"/);
  const [,target]=state.targets;
  assert.equal(state.targets.length,2);
  assert.equal(target.text,exact);
  assert.equal(target.id,span.source);
  assert.equal(target.version,span.version);
  assert.equal(text.slice(target.start-11,target.end-11),exact);
  assert.equal(state.evidence[0].text,text);
  AskView.answer(state,[claim(exact)]);
  assert.equal(state.targets.length,2);
});
test('exact source sentences preserve the patient, family member and separate negative',()=>{
  const evidence=[{text:notes[1][2]}];
  const check=text=>checkCitations([{text,sources:[1]}],evidence);
  for(const text of ['Mara Lake never picked up topiramate because of the copay.',
    'Mara Lake took propranolol for nine days. Mara Lake stopped propranolol because she felt lightheaded.',
    'Her sister had nausea while taking topiramate.'])assert.doesNotThrow(()=>check(text));
  for(const text of ['Mara Lake had nausea while taking topiramate.','Mara Lake picked up topiramate because of the copay.',
    'picked up topiramate because of the copay.','had nausea while taking topiramate.'])assert.throws(()=>check(text),/validation/);
});

