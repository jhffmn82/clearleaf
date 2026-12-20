// Second pass over already authorized and version-checked source bundles.
(() => {
  'use strict';
  function passage(hit) {
    const records=hit.evidence||[];
    const texts=new Set();
    // Include the extracted relationship alongside its actual words in the
    // paired reranking input. The answer model sees only the original spans.
    if(hit.rid?.startsWith('ta:')&&hit.body)texts.add(hit.body.slice(0,750));
    for(const row of records){
      if(row.text)texts.add([row.date?.slice(0,10),row.text].filter(Boolean).join(' '));
      if(texts.size===6)break;
    }
    return [...texts].join(' | ').slice(0,1800)||String(hit.body||'').slice(0,1800);
  }
  async function apply(question,hits,signal){
    const original={hits,reranked:false};
    if(hits.length<2)return original;
    if(hits.length>20||!hits[0].pid||hits.some(hit=>hit.pid!==hits[0].pid))throw Error('context');
    signal?.throwIfAborted();
    try{
      const logits=await globalThis.PatientReranker.score(question,hits.map(passage),signal);
      signal?.throwIfAborted();
      if(!Array.isArray(logits)||logits.length!==hits.length||!logits.every(Number.isFinite))return original;
      const sorted=hits.map((h,i)=>({...h,priorRank:i+1,relevance:logits[i]}))
        .sort((a,b)=>b.relevance-a.relevance||a.priorRank-b.priorRank);
      return {hits:sorted,reranked:true};
    }catch(error){
      if(signal?.aborted||error.name==='AbortError')throw error;
      return original;
    }
  }
  globalThis.ChartRanking=Object.freeze({apply});
})();
