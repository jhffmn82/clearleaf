'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {verify,aggregate,formFields}=require('./answer-review.cjs');
const {parse,score}=require('./answer-review/score.cjs');
const report=require('./answer-review/review.json');
const complete={skip:!report.complete&&'Waiting for all 48 generated outcomes'};
function read(name){return fs.readFileSync(path.join(__dirname,'answer-review',name),'utf8');}

test('partial reviews never silently omit planned wordings, nonanswers or missing prompts',()=>{
 const ids=[...report.rows,...report.unreviewed].map(x=>x.ordinal);
 assert.equal(ids.length,48);
 assert.equal(new Set(ids).size,48);
 assert.equal(report.complete,report.rows.length===48);
 assert.deepEqual(report.summary,aggregate(report.rows));
 for(const row of report.rows){
   assert.equal(row.modelCalled,!!row.evidence.length);
   if(!row.claims.length){
     assert.equal(row.pass,false);
     assert.equal(row.missingElements.length,row.audit.length);
   }
   for(const x of row.audit){
     assert.equal(x.quote.length,x.end-x.start);
     if(x.claim)assert.ok(x.cited.some(n=>row.claims[x.claim-1].sources.includes(n)));
   }
 }
});
test('blind packets preserve answer and evidence text without the key or stable identifiers',()=>{
 const seen=new Set();
 for(const group of ['A','B']){
   const sheet=parse(read(group+'.blank.csv')),pages=read(group+'.md');
   const ids=new Set();
   assert.doesNotMatch(pages,/qwen|local-history|clearleaf-ledger|observations\.cjs|fixture author/i);
   for(const form of sheet){
     assert.ok(!seen.has(form.packet));
     seen.add(form.packet);
     assert.ok(formFields.slice(1).every(k=>!form[k]));
     const row=report.rows.find(x=>x.packet===form.packet);
     assert.ok(row&&!ids.has(row.caseId));ids.add(row.caseId);
     const page=pages.split('## '+form.packet+' · ')[1].split('\n## ')[0];
     assert.ok(page.includes(row.question));
     for(const c of row.claims)assert.ok(page.includes(c.text));
     for(const e of row.evidence)assert.ok(page.includes(e.text));
     assert.ok(!pages.includes(row.caseId)&&!pages.includes(row.pid.slice(8)));
   }
   if(report.complete)assert.equal(ids.size,24);
 }
 assert.equal(seen.size,report.rows.length);
});
test('the frozen mappings reproduce and a modified draft or quotation cannot pass verification',complete,()=>{
 assert.deepEqual(verify(report),report.summary);
 for(const mutate of [
   r=>r.claims[0].text+=' sample change',
   r=>r.evidence[0].text+=' sample change',
   r=>r.audit[0].quote+=' sample change'
 ]){
   const copy=structuredClone(report);
   mutate(copy.rows.find(r=>r.claims.length));
   assert.throws(()=>verify(copy));
 }
});
test('the human score command rejects blanks, duplicate forms and repeated reviewer identities',complete,()=>{
 const a=read('A.blank.csv'),b=read('B.blank.csv');
 assert.throws(()=>score(report,[a,b]),/Incomplete sheet/);
 // In-memory form parsing checks only. These dummy values are never retained or reported.
 const dummy=(sheet,id)=>[formFields.join(','),...parse(sheet).map(r=>
   [r.packet,id,0,0,0,0,0,0,0,'"test, string"','"escaped ""test"""'].join(','))].join('\n');
 const first=dummy(a,'test-A');
 assert.throws(()=>score(report,[first,first]),/duplicated/);
 assert.throws(()=>score(report,[first,dummy(b,'test-A')]),/saw both/);
 assert.equal(score(report,[first,dummy(b,'test-B')]).ratings.length,48);
});
