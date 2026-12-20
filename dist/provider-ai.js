// Hosted synthetic R4 gateway. The server re-reads only selected public FHIR
// records. An exact projection digest binds the answer to the displayed version.
(() => {
  'use strict';
  const endpoint=globalThis.ClearleafDemoEndpoint;
  function enabled(){
    const u=globalThis.location;
    return u?.origin==='https://jhffmn82.github.io' && ['/clearleaf/','/clearleaf/index.html','/clearleaf/provider.html'].includes(u.pathname) &&
      typeof endpoint==='string' && /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(endpoint);
  }
  const errors={
    limit:'The model is at its usage limit. Your sources are still available.',
    invalid:'The selected records could not be validated. Refresh and try again.',
    source:'A source could not be retrieved from the public SMART server. Refresh the records and try again.',
    stale:'A source has changed since you opened this chart. Refresh before asking again.',
    unverified:'The answer did not pass the citation checks. You can still open the source records.',
    unavailable:'The answer service is unavailable. You can still open the source records.'
  };
  async function digest(row){
    const bytes=new TextEncoder().encode(JSON.stringify([row.kind,row.date,row.text]));
    const value=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(value),n=>n.toString(16).padStart(2,'0')).join('');
  }
  // Explicit first/last questions need evidence at *both* ends of the
  // returned interval. This is a citation coverage check, not entailment.
  function boundaries(question,rows){
    const spans=new Map();
    if(!/\b(first|initial|earliest|admission|baseline)\b/i.test(question)||
       !/\b(last|final|later|latest|most recent|discharge)\b/i.test(question))return spans;
    const ignore=new Set(('first initial admission earliest baseline last final later latest most recent discharge '+
      'compare versus both notes documents report exam exams findings documented compared change changed '+
      'what which where when with from about before after this that their they patient patients each describe '+
      'did show give were date dates days cite sources visit visits').split(' '));
    const terms=t=>new Set(t.toLowerCase().match(/\p{L}{4,}/gu)||[]);
    const words=[...terms(question)].filter(w=>!ignore.has(w));
    if(!words.length)return spans;
    const groups=new Map();
    rows.forEach((r,i)=>{
      if(!/^\d{4}-\d\d-\d\d/.test(r.date))return;
      const termsHere=terms(r.text);
      if(words.filter(w=>termsHere.has(w)).length<Math.min(2,words.length))return;
      if(!groups.has(r.patient))groups.set(r.patient,[]);
      groups.get(r.patient).push({index:i+1,day:r.date.slice(0,10)});
    });
    for(const [patient,hits] of groups){
      const days=hits.map(h=>h.day).sort();
      if(days[0]!==days.at(-1))spans.set(patient,[days[0],days.at(-1)].map(day=>
        hits.filter(h=>h.day===day).map(h=>h.index)));
    }
    return spans;
  }
  async function ask(question,rows,signal,mode='provider'){
    if(!enabled()||!['patient','provider'].includes(mode)||!Array.isArray(rows)||!rows.length||rows.length>20)throw Error(errors.invalid);
    if(typeof question!=='string'||!question.trim()||question.length>480)throw Error('Enter a question of up to 480 characters.');
    signal?.throwIfAborted();
    const seen=new Set(),alias=new Map();let size=0;
    for(const row of rows){
      if(!alias.has(row.patient))alias.set(row.patient,'P'+(alias.size+1));
      if(!/^Patient\/[A-Za-z0-9.-]{1,64}$/.test(row.patient)||row.alias!==alias.get(row.patient)||
        !/^[A-Za-z]+\/[a-zA-Z0-9.-]{1,64}$/.test(row.source)||seen.has(row.source)||typeof row.text!=='string'||
        !row.text||typeof row.kind!=='string'||typeof row.date!=='string')throw Error(errors.invalid);
      seen.add(row.source);size+=row.text.length;
    }
    if((mode==='patient'&&alias.size!==1)||size>60000)throw Error(errors.invalid);
    const payload=JSON.stringify(rows.map(r=>[r.patient,r.alias,r.source,r.kind,r.date,r.text]));
    const sources=await Promise.all(rows.map(async row=>({pid:row.patient.slice(8),source:row.source,digest:await digest(row)})));
    const spans=boundaries(question,rows);
    // Group by patient in the original alias order, then by clinical date.
    // Restore ranked citation indices before the UI sees any answer.
    const order=rows.map((_,i)=>i);
    if(spans.size)order.sort((i,j)=>Number(rows[i].alias.slice(1))-Number(rows[j].alias.slice(1))||
      rows[i].date.localeCompare(rows[j].date));
    const ordered=order.map(i=>rows[i]);
    async function request(prompt){
      let data;
      try{
        const timeout=AbortSignal.timeout(95000);
        const reply=await fetch(endpoint,{method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
          headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({mode,question:prompt,sources:order.map(i=>sources[i])}),
          signal:signal?AbortSignal.any([timeout,signal]):timeout});
        if(reply.ok)data=await reply.json();
      }catch{signal?.throwIfAborted();throw Error(errors.unavailable);}
      signal?.throwIfAborted();
      if(!enabled()||JSON.stringify(rows.map(r=>[r.patient,r.alias,r.source,r.kind,r.date,r.text]))!==payload)throw Error(errors.stale);
      if(!data||data.error)throw Object.assign(Error(Object.hasOwn(errors,data?.error)?errors[data.error]:errors.unavailable),{status:data?.error==='limit'?429:502});
      try{
        const claims=WikiAnswers.parse(data.answer,ordered);
        if(spans.size)for(const c of claims)c.sources=c.sources.map(n=>order[n-1]+1);
        return claims;
      }
      catch{throw Error(errors.unverified);}
    }
    if(!spans.size)return request(question);
    const hints=[' Use separate dated claims for each endpoint and cite each exam. Distinguish prior history from exam findings.',
      ' Check the earliest and latest relevant dates for each matching patient. Cite the dated findings at both ends, even if they differ.'];
    for(const hint of hints){
      const claims=await request(question.length+hint.length<=480?question+hint:question);
      const cited=new Set(claims.flatMap(c=>c.sources));
      if(!claims.length||[...spans.values()].every(pair=>{
        const id=rows[pair[0][0]-1].patient;
        return ![...cited].some(n=>rows[n-1].patient===id)||pair.every(end=>end.some(n=>cited.has(n)));
      }))return claims;
      if(question.length+hint.length>480)break;
    }
    throw Object.assign(Error('The answer did not cite both ends of the comparison. Review the dated records.'),{code:'coverage'});
  }
  globalThis.ProviderAI=Object.freeze({enabled,ask});
})();
