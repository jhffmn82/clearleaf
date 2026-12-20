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
    let data;
    try{
      const timeout=AbortSignal.timeout(95000);
      const reply=await fetch(endpoint,{method:'POST',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({mode,question,sources}),
        signal:signal?AbortSignal.any([timeout,signal]):timeout});
      if(reply.ok)data=await reply.json();
    }catch{signal?.throwIfAborted();throw Error(errors.unavailable);}
    signal?.throwIfAborted();
    if(!enabled()||JSON.stringify(rows.map(r=>[r.patient,r.alias,r.source,r.kind,r.date,r.text]))!==payload)throw Error(errors.stale);
    if(!data||data.error)throw Object.assign(Error(Object.hasOwn(errors,data?.error)?errors[data.error]:errors.unavailable),{status:data?.error==='limit'?429:502});
    try{return WikiAnswers.parse(data.answer,rows);}catch{throw Error(errors.unverified);}
  }
  globalThis.ProviderAI=Object.freeze({enabled,ask});
})();
