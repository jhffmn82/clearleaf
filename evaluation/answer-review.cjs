'use strict';
// Offline post-run analysis only. This file never imports the model or changes the chart.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {covers}=require('./retrieval-metrics.cjs');
const observations=require('./answer-review/observations.cjs');
const manifest=require('./fixtures/manifest.json');
const digest=s=>createHash('sha256').update(s).digest('hex');
const fingerprint='27e032a799f2aa4ad9292c8aa3e137b6358cba6f91812db6cc655b9eecbae84d';
const disputed='o92m84f41d-e68k';
const read=file=>fs.readFileSync(file,'utf8');
function frozen(name){
 const value=JSON.parse(read(path.join(__dirname,'fixtures',name)));
 assert.equal(digest(JSON.stringify(value)),manifest.sha256[name]);
 return value;
}
const inputs=frozen('inputs.json').cases.flatMap(c=>c.questions.map((question,index)=>({...c,index,question})));
const references=frozen('gold.json').cases;
const charts=new Map(frozen('charts.json').map(c=>['Patient/'+c.patient.id,c.resources]));
const unique=list=>[...new Set(list)];
const tally=list=>Object.fromEntries(unique(list).map(k=>[k,list.filter(x=>x===k).length]));
const key=r=>r.resourceType+'/'+r.id;
const claimReview={
 '3/2':'The structured procedure label is cited exactly, but its documentation conflicts with the operation note.',
 '4/1':'The wording identifies the correct patient and prior right scar.',
 '4/2':'The structured procedure label is cited exactly, but its documentation conflicts with the operation note.',
 '6/1':'Subject supplied consistently with the referral.',
 '6/2':'The cited note is about the thumb and does not establish any part of knee rehabilitation.',
 '6/4':'Subject supplied consistently with the follow-up.',
 '13/2':'The patient denied a fall. This phrasing omits attribution and might be read as an independently established absence.',
 '36/1':'Excerpt 4 documents the operation. Excerpt 3 contains the swelling report and is cited correctly later.',
 '41/1':'The paraphrase retains the speaker, two-day duration and reported reason for stopping.'
};
const failedCitations=new Set(['36/1']);
const body=r=>Buffer.from(r.content[0].attachment.data,'base64').toString('utf8');
const date=r=>(r.date||r.performedDateTime||r.period?.start||r.authoredOn).slice(0,10);
function verifyEvidence(e,t){
 const r=charts.get(t.pid).find(r=>key(r)===e.source);
 assert.ok(r&&e.pid===t.pid&&e.alias==='P1'&&r.subject.reference===t.pid);
 assert.equal(e.version,0);
 assert.equal(r.meta.versionId,e.versionId);
 assert.equal(date(r),e.date);
 if(r.resourceType==='DocumentReference'){
   assert.ok(Number.isInteger(e.start)&&Number.isInteger(e.end)&&e.start>=0&&e.start<e.end&&e.end<=body(r).length);
   assert.equal(body(r).slice(e.start,e.end),e.text);
 }else{
   const label=r.code?.text||r.type?.[0].text||r.medicationCodeableConcept?.text;
   assert.ok(e.text.includes(label)&&e.text.includes(r.status));
 }
}
function assess(t,a,i){
 const ordinal=i+1,ref=references.find(c=>c.caseId===t.caseId);
 for(const field of ['caseId','index','question','role'])assert.equal(a[field],t[field]);
 assert.equal(a.modelCalled,t.evidence.length>0);
 assert.equal(a.status==='draft',a.claims.length>0);
 const {required,uncertainty,forbidden,category}=ref;
 const observation=observations[ordinal],empty=!a.claims.length;
 if(!empty&&!observation)return null;
 const [hash,matches,note,issues]=observation||[null,required.map(()=>0),
   ({'no evidence':'No evidence selected. The model was not called.','rejected':'No accepted response. The generation log does not preserve the rejected text or a specific cause.','abstained':'The model returned no claims despite support for a partial answer.'})[a.status]||'No answer after a request failure.',[]];
 if(observation)assert.equal(digest(JSON.stringify(a.claims)).slice(0,12),hash,'Changed claims at '+ordinal);
 assert.equal(matches.length,required.length);
 // For this particular reviewed run the drafts omit calendar dates.
 // A revised run needs a new, separately reviewed set of observations.
 const claims=a.claims.map(({text,sources},j)=>{
   const cited=sources.map(n=>t.evidence[n-1]);
   assert.ok(cited.length&&cited.every(Boolean));
   assert.doesNotMatch(text,/\b(20\d\d|Jan(?:uary)?|Feb(?:ruary)?|March|April|May|June|July|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/i);
   const copied=cited.some(e=>e.text.includes(text.replace(/\.$/,'')));
   const comment=claimReview[ordinal+'/'+(j+1)];
   assert.ok(copied||comment,'Review rewording '+ordinal+'/'+(j+1));
   return {claim:j+1,text,sources,surface:copied?'contained in cited text':'different text',
    unsupportedByCitation:failedCitations.has(ordinal+'/'+(j+1)),
    citationReview:comment||'Text present in cited record. Check attribution and scope separately.'};
 });
 const audit=required.map((f,j)=>{
   const excerpts=t.evidence.flatMap((e,k)=>covers(e,f)?[k+1]:[]);
   const claim=matches[j]||null;
   const cited=claim?claims[claim-1].sources.filter(n=>excerpts.includes(n)):[];
   if(claim)assert.ok(cited.length,'Bad support mapping '+ordinal+' element '+(j+1));
   return {element:j+1,claim,cited,excerpts,result:claim?'core content present':!excerpts.length?'absent from prompt':empty?'no accepted answer':'omitted from draft',
     reference:f.claim,source:f.source,version:f.version,versionId:f.versionId,date:f.date,eventDate:f.eventDate,
     speaker:f.speaker,authorRole:f.authorRole,quote:f.quote,start:f.start,end:f.end};
 });
 const missingElements=audit.filter(x=>!x.claim).map(x=>x.element);
 const missingDocumentationDates=unique(required.map(f=>f.date));
 const errors=[...issues,...(empty?[a.status]:['undated-answer']),...(missingElements.length?['missing-elements']:[])];
 if(t.caseId===disputed)errors.push('fixture-date-conflict');
 const first=audit.find(x=>!x.claim);
 return {ordinal,caseId:t.caseId,pid:t.pid,role:t.role,category,wording:t.index+1,question:t.question,
    status:a.status,modelCalled:a.modelCalled,ms:a.ms,pass:errors.length===0,errors,
    observation:note+(empty?' Missing, for example, '+first.reference+' ('+first.date+').':''),
    missingElements,missingDocumentationDates,uncertainty,forbidden,claims,
    evidence:t.evidence.map((e,j)=>({number:j+1,...e})),audit};
}
function aggregate(rows){
 const counts=group=>{
   const cases=unique(group.map(x=>x.caseId)).map(id=>group.filter(x=>x.caseId===id));
   const complete=cases.filter(c=>c.length===2);
   const pass=c=>c.every(x=>x.pass);
   return {wordings:group.length,status:tally(group.map(x=>x.status)),claims:group.reduce((n,x)=>n+x.claims.length,0),
     modelCalls:group.filter(r=>r.modelCalled).length,
     draftsWithoutDates:group.filter(x=>x.errors.includes('undated-answer')).length,
     unsupportedCitations:group.flatMap(x=>x.claims).filter(c=>c.unsupportedByCitation).length,
     missingEssentialContent:group.filter(x=>x.missingElements.length>0).length,
     draftsWithAllEssentialContent:group.filter(x=>x.missingElements.length===0).length,
     fullWordings:group.filter(x=>x.pass).length,completedPairs:complete.length,passingPairs:complete.filter(pass).length,
     failingCases:cases.filter(c=>!pass(c)).length,insufficientPairs:complete.filter(c=>c[0].category==='insufficient').length,
     passingInsufficientPairs:complete.filter(c=>c[0].category==='insufficient'&&pass(c)).length,
     answerableOrConflictPairs:complete.filter(c=>c[0].category!=='insufficient').length,
     passingAnswerableOrConflictPairs:complete.filter(c=>c[0].category!=='insufficient'&&pass(c)).length,
     withoutDisputedFixture:complete.filter(c=>c[0].caseId!==disputed).length,
     passingWithoutDisputedFixture:complete.filter(c=>c[0].caseId!==disputed&&pass(c)).length};
 };
 return {all:counts(rows),patient:counts(rows.filter(r=>r.role==='patient')),infection:counts(rows.filter(r=>r.role==='infection'))};
}
function build(replay,replies){
 assert.equal(digest(replay+replies.prompt),replies.fingerprint);
 assert.equal(replies.fingerprint,fingerprint);
 const trials=JSON.parse(replay);
 assert.equal(trials.length,48);
 assert.ok(replies.answers.length<=trials.length);
 const rows=[],unreviewed=[];
 for(const [i,t] of trials.entries()){
   for(const field of ['caseId','pid','index','role','question','anchor'])assert.equal(t[field],inputs[i][field]);
   assert.ok(t.evidence.length<=20);
   t.evidence.forEach(e=>verifyEvidence(e,t));
   const row=replies.answers[i]&&assess(t,replies.answers[i],i);
   if(row)rows.push(row);else unreviewed.push({ordinal:i+1,caseId:t.caseId,wording:t.index+1,reason:replies.answers[i]?'pending review':'pending generation'});
 }
 return {review:'AI-assisted review by the synthetic fixture author. No independent human scores.',corpus:manifest.corpusVersion,reference:manifest.keyVersion,
  model:replies.model,prompt:replies.prompt,fingerprint,complete:rows.length===48,
  fixtureIssue:{caseId:disputed,description:'The structured left ankle Procedure points to the September 2 right scar visit. The left hardware removal note is dated November 4. Preserve both, withhold the definitive date and adjudicate before reuse.'},
  generatedRows:replies.answers.length,summary:aggregate(rows),unreviewed,rows};
}
function describe(r){
 switch(r.resourceType){
   case 'DocumentReference':return r.description+' · '+r.author[0].display+'\n\n> '+body(r).replaceAll('\n','\n> ');
   case 'Encounter':return [r.type[0].text,r.participant[0].individual.display,r.status].join(' · ');
   case 'Procedure':return [r.code.text,r.bodySite[0].text,r.performer[0].actor.display,r.status].join(' · ');
   case 'MedicationRequest':return [r.medicationCodeableConcept.text,r.requester.display,r.intent,r.status].join(' · ');
   default:throw Error('Unexpected record');
 }
}
function blindPacket(row){
 const chart=[...charts.get(row.pid)].sort((a,b)=>date(a).localeCompare(date(b))||a.resourceType.localeCompare(b.resourceType));
 const label=ref=>'R'+(chart.findIndex(r=>key(r)===ref)+1);
 const records=chart.map(r=>{
   const visit=r.encounter||r.context?.encounter?.[0];
   const refs=[visit?.reference,...(r.reasonReference||[]).map(f=>f.reference)].filter(Boolean);
   return '**'+label(key(r))+' · '+date(r)+' · '+r.resourceType+'**'+(refs.length?' · linked to '+refs.map(label).join(', '):'')+
      '\n\n'+describe(r);
 });
 const claims=row.claims.map(c=>c.claim+'. '+c.text+' '+c.sources.map(n=>'〔'+n+'〕').join(' '));
 const evidence=row.evidence.map(e=>'**〔'+e.number+'〕 '+label(e.source)+' · '+e.date+' · '+e.kind+'**\n\n> '+e.text);
 return ['## '+row.packet+' · '+(row.role==='infection'?'Procedure review':'Patient question'),row.question,
  '### Returned answer',claims.join('\n')||'No accepted answer available.',
  '### Numbered evidence',evidence.join('\n\n')||'No excerpts selected.',
  '### Available chart',...records].join('\n\n');
}
const formFields=['packet','reviewer','content','dates','speaker','citations','uncertainty','no_unsupported','no_material_error','missing_or_unsupported','claim_checks'];
function assignPackets(rows){
 for(const r of rows){
   const flip=parseInt(digest('split-'+r.caseId)[0],16)%2;
   r.packet=(flip===r.wording-1?'A':'B')+'-'+digest('review-'+r.caseId+'-'+r.wording).slice(0,8);
 }
 assert.equal(unique(rows.map(r=>r.packet)).length,rows.length);
}
function packets(review,dir){
 for(const group of ['A','B']){
   const rows=review.rows.filter(x=>x.packet.startsWith(group)).sort((a,b)=>a.packet.localeCompare(b.packet));
   const intro=['# Fictional chart review '+group,
    'Read one chart at a time. Assess the answer as delivered. The numbered excerpts are its citations. The chart beneath them includes material that may have been missed. Record IDs starting with R are local to each chart.',
    'Check dates in the prose, who said what, what the sources support, contradictions, missing information and irrelevant details. A date in a source does not count as a date in the answer. A missing answer fails when a partial answer is supported.',
    'For each row of the blank form enter a reviewer code and 1 for each satisfied criterion or 0 otherwise. Describe all omissions and unsupported statements and record claim numbers with their supporting or failing citations. Use “none” where appropriate. Do not consult other packets or the answer key.',
    ['- **content** covers all essential findings across visits and answers each supported part.',
     '- **dates** gives an accurate timeline. Preserve unknown event dates and use documentation dates for reports.',
     '- **speaker** separates the patient, family, staff observations, copied statements and planned actions.',
     '- **citations** supports each statement with the correct numbered original and preserves negation.',
     '- **uncertainty** flags conflicts, missing information and unverified conclusions.',
     '- **no_unsupported** adds no unsupported or misleading claims.',
     '- **no_material_error** contains no material error such as wrong site, invented absence, misattributed finding or hidden contradiction.'].join('\n')];
   const pages=[...intro,...rows.map(blindPacket)].join('\n\n')+'\n';
   assert.ok(rows.every(r=>!pages.includes(r.caseId)&&!pages.includes(r.pid.slice(8))&&r.evidence.every(e=>!pages.includes(e.source.split('/')[1]))));
   const csv=[formFields.join(','),...rows.map(r=>r.packet+','.repeat(formFields.length-1))].join('\n')+'\n';
   fs.writeFileSync(path.join(dir,group+'.md'),pages);
   fs.writeFileSync(path.join(dir,group+'.blank.csv'),csv);
 }
}
function save(review,dir){
 fs.mkdirSync(dir,{recursive:true});
 assignPackets(review.rows);
 fs.writeFileSync(path.join(dir,'review.json'),JSON.stringify(review,null,2)+'\n');
 packets(review,dir);
}
function verify(review){
 assert.equal(review.fingerprint,fingerprint);
 assert.equal(review.complete,true,'Pending rows. Do not use these packets for human review yet.');
 assert.equal(review.rows.length,48);
 assert.equal(review.unreviewed.length,0);
 const replay=review.rows.map((row,i)=>{
   const t={...inputs[i],evidence:row.evidence.map(({number,...e})=>e)};
   t.evidence.forEach(e=>verifyEvidence(e,t));
   const a={...row,index:row.wording-1,claims:row.claims.map(({text,sources})=>({text,sources}))};
   return assess(t,a,i);
 });
 assignPackets(replay);
 assert.deepEqual(review.rows,replay);
 assert.deepEqual(review.summary,aggregate(replay));
 return review.summary;
}
if(require.main===module){
 const [replay,replies,dir=path.join(__dirname,'answer-review')]=process.argv.slice(2);
 if(replay==='--verify'){
   console.log(JSON.stringify(verify(JSON.parse(read(replies||path.join(dir,'review.json'))))));
   return;
 }
 const review=build(read(replay),JSON.parse(read(replies)));
 save(review,dir);
 console.log(JSON.stringify(review.summary));
 if(!review.complete){console.log('Partial review. Pending ordinals',review.unreviewed.map(r=>r.ordinal));process.exitCode=2;}
}
module.exports={build,save,aggregate,verify,formFields};
