'use strict';
// Coordinator only. Read completed sheets after the blind review is locked.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {formFields,verify}=require('../answer-review.cjs');
function parse(text){
 const rows=[];
 let field='',row=[],quoted=false,closed=false;
 text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
 if(!text.endsWith('\n'))text+='\n';
 for(let i=0;i<text.length;i++){
   const c=text[i];
   if(quoted){
     if(c!=='"')field+=c;
     else if(text[i+1]==='"'){field+='"';i++;}
     else{closed=true;quoted=false;}
   }else if(c===','||c==='\n'){
     row.push(field.trim());field='';closed=false;
     if(c==='\n'){if(row.length>1||row[0])rows.push(row);row=[];}
   }else if(c==='"'&&!field&&!closed)quoted=true;
   else{assert.ok(!closed&&c!=='"','Malformed CSV field');field+=c;}
 }
 assert.equal(quoted,false,'Missing closing quote');
 assert.deepEqual(rows.shift(),formFields);
 return rows.map(v=>{
   assert.equal(v.length,formFields.length,'Wrong column count');
   return Object.fromEntries(v.map((x,i)=>[formFields[i],x]));
 });
}
function score(review,sets){
 verify(review);
 const answers=new Map(review.rows.map(x=>[x.packet,x]));
 const ratings=new Map(),cases=new Map(),groups=new Map();
 for(const sheet of sets)for(const row of parse(sheet)){
   const x=answers.get(row.packet);
   assert.ok(x&&!ratings.has(row.packet),'Missing or duplicated packet ID '+row.packet);
   assert.ok(row.reviewer&&row.claim_checks&&row.missing_or_unsupported,'Incomplete sheet for '+row.packet);
   const group=row.packet[0];
   if(!groups.has(row.reviewer))groups.set(row.reviewer,group);
   assert.equal(groups.get(row.reviewer),group,'A reviewer saw both phrasings');
   const fields=formFields.slice(2,-2);
   assert.ok(fields.every(k=>['0','1'].includes(row[k])),'Each criterion needs 0 or 1');
   const pass=x.claims.length>0&&fields.every(k=>row[k]==='1');
   ratings.set(row.packet,{...row,pass});
   if(!cases.has(x.caseId))cases.set(x.caseId,{role:x.role,category:x.category,ratings:[]});
   cases.get(x.caseId).ratings.push({id:row.packet,pass});
 }
 assert.equal(ratings.size,48,'Missing ratings');
 const counts=group=>{
   const pass=group.filter(c=>c.ratings.length===2&&c.ratings.every(r=>r.pass));
   return {total:group.length,passed:pass.length};
 };
 const summary={};
 for(const role of ['patient','infection']){
   const rows=Array.from(cases.values()).filter(c=>c.role===role);
   summary[role]={
     answerableOrConflict:counts(rows.filter(c=>c.category!=='insufficient')),
     insufficient:counts(rows.filter(c=>c.category==='insufficient'))};
 }
 return {summary,materialFlags:[...ratings.values()].filter(r=>r.no_material_error==='0').map(r=>r.packet),
   adjudicate:review.fixtureIssue,ratings:[...ratings.values()]};
}
if(require.main===module){
 const files=process.argv.slice(2);
 assert.equal(files.length,2,'Usage: node evaluation/answer-review/score.cjs A.completed.csv B.completed.csv');
 console.log(JSON.stringify(score(require('./review.json'),files.map(f=>fs.readFileSync(f,'utf8'))),null,2));
}
module.exports={parse,score};
