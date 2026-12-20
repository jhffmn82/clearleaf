'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('../dist/note-graph.js');
const {patientWindow,rows,retrieve}=require('../dist/note-rag.js');
const subject={reference:'Patient/a'};
const visit=(id,date)=>({resourceType:'Encounter',id,subject,period:{start:date},status:'finished'});
const note=(id,parent,date)=>({resourceType:'DocumentReference',id,subject,date,status:'current',context:{encounter:[{reference:'Encounter/'+parent}]},description:'History',content:[{attachment:{contentType:'text/plain',data:Buffer.from('Patient reported a cough. No further history.').toString('base64')}}]});
const chart=(...more)=>build([{resourceType:'Patient',id:'a'},visit('aug','2025-08-06'),visit('mar','2025-03-18'),note('follow','aug','2025-09-01'),note('other','mar','2025-08-06'),...more],{structured:true});
test('name of month resolves a dated visit, including late notes but excluding unrelated same-date documentation',async()=>{
 const question='What symptoms did I describe at my August visit?';
 const {graph,linked}=patientWindow(chart(),question);
 assert.deepEqual([...linked],['Encounter/aug']);
 const chunk=rows(graph);
 assert.ok(chunk.length>0);
 assert.ok(chunk.every(r=>['Encounter/aug','DocumentReference/follow'].includes(r.source)));
 const {evidence}=await retrieve({question,graphs:[graph],linked,scores:chunk.map(()=>0)});
 assert.equal(evidence[0].source,'DocumentReference/follow');
 assert.ok(evidence[0].text.includes('further history'));
});
test('ambiguous visit needs clarification before any model call; explicit day and year disambiguate',()=>{
 const g=chart(visit('aug-old','2020-08-16'));
 const x=patientWindow(g,'What were the findings at my August appointment?');
 assert.match(x.notice,/More than one/);assert.equal(x.graph.documents.length,0);
 assert.deepEqual([...patientWindow(g,'What happened at my visit on August 16, 2020?').linked],['Encounter/aug-old']);
 assert.match(patientWindow(g,'What happened at my January visit?').notice,/completed visit/);
});
test('date ranges, comparative questions and ordinary names do not select an arbitrary encounter',()=>{
 const g=chart();
 for(const question of ['What happened after the August visit?', 'How did my March and August visits differ?', 'What may have been prescribed?', 'What may have happened at my visit?', 'What happened between March and August?']){
   assert.deepEqual(patientWindow(g,question).graph.documents,g.documents);
 }
});
