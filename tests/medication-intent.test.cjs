'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const histories=require('../dist/histories.js');
for(const name of ['wiki-text','ledger','source-body','measurements','graph','wiki-search','icons','views',
  'answers','ask-view','patient-scope','patient-index'])require('../dist/'+name+'.js');
globalThis.WikiVectors={score:async()=>null,clear(){}};

async function excerpts(history,question){
  const index=new PatientIndex(false);
  try{
    const {chart}=await index.sync([history.patient,...history.resources]);
    const {evidence}=await index.search(question,chart);
    return evidence.map(x=>x.text).join('\n');
  }finally{index.close();}
}

test('medication history without drug names retrieves prescriptions, actual use and missed pickup by keyword',async()=>{
  for(const question of ['Which medicines did I try and why did I stop?','What meds have I taken?']){
    const text=await excerpts(histories.patient,question);
    assert.match(text,/prescribed propranolol/);
    assert.match(text,/took propranolol for nine days.*stopped it because I felt lightheaded/);
    assert.match(text,/prescription for topiramate/);
    assert.match(text,/never picked up the topiramate because the copay/);
    assert.doesNotMatch(text,/headache diary|Pharmacy follow-up · finished/);
  }
});

test('a different drug can link a use report to its order without a matching diagnosis',async()=>{
  const patient={resourceType:'Patient',id:'course'};
  const resources=['The clinic prescribed gabapentin.','I took gabapentin but stopped it after a week.',
    'I stopped running in the rain.','I picked up the car.'].map((text,i)=>({
    resourceType:'DocumentReference',id:'visit-'+i,subject:{reference:'Patient/course'},status:'current',date:'2025-05-0'+(i+1),
    content:[{attachment:{contentType:'text/plain',data:Buffer.from(text).toString('base64')}}]
  }));
  const text=await excerpts({patient,resources},'Which medications have I stopped?');
  assert.match(text,/prescribed gabapentin/);
  assert.match(text,/took gabapentin but stopped/);
  assert.doesNotMatch(text,/running|picked up the car/);
});

test('an unrelated symptom diary in the candidate list is not medication use evidence',async t=>{
  t.mock.method(WikiVectors,'score',async (_,records)=>records.map(r=>r.text.includes('diary')?1:0.5));
  const text=await excerpts(histories.patient,'What medication have I tried?');
  assert.match(text,/stopped it because I felt lightheaded/);
  assert.doesNotMatch(text,/headache diary/);
});

test('other topics do not trigger medication history expansion',()=>{
  for(const q of ['Why did I stop physical therapy?','Am I allergic to any medications I have taken?','When was my last prescription?'])
    assert.equal(AskView.searchText(q),q);
});
