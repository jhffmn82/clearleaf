'use strict';
// Aggregate only. No credentials or local patient data. Only follow paginated
// results on the same public SMART sandbox. Never retrieve attachment URLs.
const {execFile}=require('node:child_process');
const run=require('node:util').promisify(execFile);
const base='https://r4.smarthealthit.org/';
const tag='synthea-5-2019';
async function read(type,fields,cb){
  let url=base+type+'?'+new URLSearchParams({[type==='Patient'?'_tag':'patient._tag']:tag,_elements:'id,'+(type==='Patient'?'meta':'subject,patient')+(fields?','+fields:''),_count:400,_format:'json'});
  const seen=new Set();let total;
  for(let n=0;url&&n<60;n++){
    if(!url.startsWith(base))throw Error('Pagination host changed');
    const {stdout}=await run('curl.exe',['--compressed','--max-time','45','-fsS',url],{maxBuffer:30e6});
    const d=JSON.parse(stdout);
    if(d.resourceType!=='Bundle')throw Error('Invalid response');
    total??=d.total;
    for(const {resource:r} of d.entry||[]){
      if(r.resourceType!==type||!r.id||seen.has(r.id))continue;
      seen.add(r.id);cb(r);
    }
    const next=d.link?.find(l=>l.relation==='next')?.url;
    url=next?new URL(next,base).href.replace('http://r4.smarthealthit.org/',base):'';
  }
  return {seen:seen.size,total,complete:!url&&(!Number.isInteger(total)||seen.size===total)};
}
const patients=new Set(),totalPatients=new Set();
const clean=x=>typeof x==='string'?x.replace(/<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|\s+/g,' ').trim():'';
function audit(type,fields){
  const pids=new Set(),stats={},unique=new Set(),distinct=new Set(),types={},lengths=[],textPatients=new Set();
  function add(key,n=1){if(n)stats[key]=(stats[key]||0)+n;}
  return read(type,fields,r=>{
    const pid=(r.subject||r.patient)?.reference?.split('/').at(-1);
    if(!patients.has(pid))return;
    pids.add(pid);add('verified');
    let prose=[];
    const yes=(key,v)=>{add(key);textPatients.add(pid);if(v)prose.push(clean(v));};
    const notes=(r.note||[]).map(n=>clean(n?.text)).filter(Boolean).join(' ');
    if(notes&&clean(r.summary))add('noteAndSummary');
    if(notes||clean(r.summary)){
      add('anySummaryOrNote');
      const t=[clean(r.summary),notes].filter(Boolean).join(' ');
      if(t.length>=80)add('atLeast80Chars');
      if(t.length>=300)add('atLeast300Chars');
    }
    if(clean(r.conclusion))yes('conclusion',r.conclusion);
    if(clean(r.description))add('description');
    if(clean(r.summary))yes('summary',r.summary);
    if(clean(r.valueString))yes('valueString',r.valueString);
    if(r.note?.some(n=>clean(n?.text)))yes('note',notes);
    if(r.dosageInstruction?.some(n=>clean(n?.text)))yes('dosageText');
    if(r.text?.div&&clean(r.text.div))add('resourceNarrative_'+r.text.status);
    if(r.result?.length)add('resultReferences');
    const sections=(a=[])=>a.flatMap(s=>[s,...sections(s.section)]);
    if(r.section?.length){
      const all=sections(r.section),words=all.filter(s=>clean(s.text?.div));
      if(words.length)yes('withSectionProseOrRenderedFields',words.map(s=>clean(s.text.div)).join(' '));
      for(const w of words)add('sections_'+w.text.status);
      if(all.some(s=>s.entry?.length))add('sectionReferences');
    }
    for(const a of r.presentedForm||r.content?.map(c=>c.attachment)||[]){
      const type=a?.contentType||'unknown';
      types[type]=(types[type]||0)+1;
      if(a?.url)add('linkedAttachment');
      if(a?.data&&/^text\/(plain|markdown|html)/i.test(type)){
        let s=Buffer.from(a.data,'base64').toString('utf8');
        const chars=clean(s).length;
        lengths.push({type,chars,table:/<table\b/i.test(s),headings:(s.match(/<h[1-6]\b/ig)||[]).length});
        if(chars>0)yes('nonemptyReadableAttachments',s);
      }
    }
    if(prose.length){
      const s=prose.join(' ').trim();unique.add(s);distinct.add(pid+' '+s);totalPatients.add(pid);
    }
  }).then(result=>console.log(JSON.stringify({type,...result,verifiedPatients:pids.size,textPatients:textPatients.size,distinctBodies:unique.size,distinctPerPatient:distinct.size,stats,types,lengths:lengths.slice(0,16)}))).catch(e=>{console.log(JSON.stringify({type,error:e.code||'incomplete'}));process.exitCode=1;});
}
(async()=>{
 const res=await read('Patient','',r=>{if(r.meta?.tag?.some(t=>t.code===tag))patients.add(r.id);});
 console.log(JSON.stringify({type:'Patient',...res,verified:patients.size}));
 if(!patients.size)throw Error('No verified synthetic cohort');
 const jobs=[['DocumentReference','content,description,text'],['Composition','section,text'],['DiagnosticReport','conclusion,presentedForm,result,text'],['CarePlan','description,note,text'],['MedicationRequest','dosageInstruction,note,text'],['ClinicalImpression','summary,note,text'],['Condition','note,text'],['MedicationStatement','note,text']];
 async function worker(){while(jobs.length)await audit(...jobs.shift());}
 await Promise.all([worker(),worker(),worker()]);
 console.log(JSON.stringify({patientsWithInspectedText:totalPatients.size}));
})().catch(()=>{console.error('Could not verify the public cohort');process.exitCode=1;});
