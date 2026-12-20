// One index per authorized tab. No directory API, caller-selected patient ID
// or cross-chart fallback. Discard in-flight work when the session changes.
(() => {
  'use strict';
  const LIMIT=20;
  async function post(action,session,body={},signal){
    const headers={'Content-Type':'application/json'};
    if(session)headers['X-Clearleaf-Session']=session;
    const response=await fetch('/api/patient/'+action,{method:'POST',headers,body:JSON.stringify(body),
      cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',credentials:'omit',signal,
      keepalive:action==='close'});
    if(response.status===429)throw Error('OpenRouter’s free route is rate limited. Your sources are still available. Try again later.');
    if(!response.ok)throw Error(response.status===401?'expired':'request');
    return response.json();
  }
  function limited(hits,chart){
    const chosen=new Map();
    for(const h of hits){
      if(h.pid!==chart.patient.key||!chart.nodes.has(h.bundle))throw Error('context');
      if(h.rid?.startsWith('ta:')&&!ChartGraph.currentAtlasHit(chart,h))continue;
      const evidence=h.evidence.filter(x=>{
        const n=chart.nodes.get(x.source);
        if(n?.owner!==h.pid||n.row.current!==x.version||n.inactive||n.r.status==='cancelled')return false;
        if(x.start==null&&x.end==null)return true;
        return Number.isInteger(x.start)&&Number.isInteger(x.end)&&x.start>=0&&x.start<x.end&&
          x.end<=n.body.length&&n.body.slice(x.start,x.end)===x.text;
      });
      if(!evidence.length)continue;
      if(!chosen.has(h.bundle)){
        chosen.set(h.bundle,{...h,evidence});
        if(chosen.size===LIMIT)break;
      }
    }
    return [...chosen.values()];
  }
  function browserHits(q,g,scores){
    const {packets}=WikiSearch.rank(q,g.records,scores,LIMIT,LIMIT);
    return packets.flatMap(p=>p.items.map(r=>({
      pid:g.patient.key,name:g.patient.title,kind:r.kind,rid:r.id,bundle:r.bundle,via:p.via,body:r.text,
      evidence:r.items.map((x,i)=>{
        const n=x.source||x;
        const raw=i===0&&r.kind==='chunk'&&Number.isInteger(r.start)&&r.end<=n.body?.length;
        const text=raw?n.body.slice(r.start,r.end):x.text||[n.title,n.reason,n.who,n.state].filter(Boolean).join(' · ');
        return {source:n.key,id:x.id||n.key,kind:n.kind,date:x.date,text,version:n.row.current,
          start:raw?r.start:x.start,end:raw?r.end:x.end,category:x.category,paths:x.paths,
          ai:x.ai,focus:x.focus,model:x.model,subject:x.subject,assertion:x.assertion};
      })
    })));
  }
  function checkedGraph(pid,rows){
    const raw=rows.map(row=>{
      if(row.versions.length!==1||row.current!==0||row.link)throw Error('context');
      const r=Ledger.raw(row);
      if(row.key!==r.resourceType+'/'+r.id)throw Error('context');
      return r;
    });
    const patient=raw.find(r=>r.resourceType==='Patient');
    if(!patient||PatientScope.validate([patient,...raw.filter(r=>r!==patient)])!==pid)throw Error('context');
    const graph=ChartGraph.build(rows,pid);
    if(graph.patient?.key!==pid||graph.nodes.size!==raw.length)throw Error('context');
    return graph;
  }
  class PatientIndex{
    // Share the portal's source and version checks with offline evaluation.
    static shortlist(hits,chart){return limited(hits,chart);}
    static async rerank(q,hits,signal){
      if(!globalThis.ChartRanking)return {hits,reranked:false};
      const order=await ChartRanking.apply(q,hits,signal);
      if(!order.reranked||Measurements.identities(q).length||/\bpanel\b/i.test(q))return order;
      // Preserve the first five hybrid candidates for narrative review. The
      // cross-encoder still orders sources within each of the two tiers.
      const tier=h=>Number(h.priorRank>5);
      return {...order,tiered:true,hits:order.hits.slice().sort((a,b)=>tier(a)-tier(b))};
    }
    #session='';
    #closed=false;
    #version=0;
    #rows=[];
    #key='';
    #running=false;
    constructor(local=false){this.local=local;}
    get browserAI(){return !!this.#key;}
    async sync(list){
      const pid=PatientScope.validate(list);
      if(this.#closed||this.pid&&this.pid!==pid)throw Error('context');
      this.pid=pid;
      const id=++this.#version;
      if(this.local){
        const result=await post(this.#session?'sync':'open',this.#session,{list});
        if(result.session)this.#session=result.session;
        if(id!==this.#version||this.#closed){this.close();throw Error('expired');}
        if(result.pid!==pid||!this.#session)throw Error('context');
      }else{
        const old=new Map(this.#rows.map(row=>[row.key,row]));
        const batch=Ledger.ingest([],list);
        if(batch.ignored||batch.rejected)throw Error('context');
        this.#rows=batch.rows.map(row=>{
          const previous=old.get(row.key);
          if(previous?.extraction?.state==='complete'&&JSON.stringify(Ledger.raw(previous))===JSON.stringify(Ledger.raw(row)))return previous;
          return row;
        });
        this.#running=false;
        if(this.#key)this.extract(this.#key);
      }
      return this.chart();
    }
    async chart(){
      if(this.#closed||!this.pid)throw Error('expired');
      const version=this.#version;
      if(this.local){
        const view=await post('chart',this.#session);
        if(this.#closed||version!==this.#version)throw Error('expired');
        if(view.pid!==this.pid)throw Error('context');
        return {...view,chart:checkedGraph(this.pid,view.rows)};
      }
      const stats={extractions:{complete:0,pending:0,running:0,failed:0},modelFacts:0,pending:0};
      for(const row of this.#rows){
        const x=row.extraction;
        if(x){stats.extractions[x.state]++;stats.modelFacts+=x.count||0;}
        else if(ChartGraph.describe(Ledger.raw(row)).excerpts.length)stats.extractions.pending++;
      }
      return {chart:checkedGraph(this.pid,this.#rows),pid:this.pid,stats,keySaved:false,active:this.#running};
    }
    async extract(key){
      if(this.local||this.#running||this.#closed||!key)return;
      this.#key=key;this.#running=true;
      const id=this.#version;
      try{
        for(const row of this.#rows){
          if(this.#closed||id!==this.#version)break;
          const d=ChartGraph.describe(Ledger.raw(row));
          if(!d.excerpts.length||row.extraction?.state==='complete')continue;
          row.extraction={state:'running',count:0};
          try{
            const result=await ReadNote.process(d.body,d.date,key, this.controller.signal);
            if(this.#closed||id!==this.#version)break;
            row.extraction={state:'complete',count:result.entries.length,models:result.models,
              entries:result.entries.map((x,i)=>({...x,model:result.attribution[i]}))};
          }catch(error){
            row.extraction={state:'failed',count:0};
            if(error.code!=='validation'){this.#key='';break;}
          }
        }
      }finally{if(id===this.#version)this.#running=false;}
    }
    controller=new AbortController();
    async search(q,g,progress,signal,options){
      if(this.#closed||!this.pid||this.pid!==g.patient?.key)throw Error('context');
      const version=this.#version;
      signal=signal?AbortSignal.any([signal,this.controller.signal]):this.controller.signal;
      let data;
      const query=AskView.searchText(q);
      if(this.local){
        data=await post('search',this.#session,{question:query},signal);
      }else{
        let scores=null;
        try{scores=await WikiVectors.score(query,g.records,progress);}catch{}
        if(this.#closed||signal.aborted)throw Error('expired');
        data={hits:browserHits(query,g,scores),semantic:!!scores};
      }
      if(this.#closed||version!==this.#version||signal.aborted)throw Error('expired');
      const hits=limited(data.hits,g);
      if(hits.length>1&&globalThis.ChartRanking)progress?.(0,hits.length,'rerank');
      const order=await PatientIndex.rerank(q,hits,signal);
      if(this.#closed||version!==this.#version||signal.aborted)throw Error('expired');
      const state=AskView.build({...data,...order},this.pid,q,g,options);
      if(state.evidence.length>LIMIT||state.evidence.some(x=>x.patient!==this.pid||
        x.alias!=='P1'||g.nodes.get(x.source)?.row.current!==x.version))throw Error('context');
      return state;
    }
    async answer(question,state,key,signal){
      if(this.#closed||!this.pid||state.scope!==this.pid||state.evidence.length>LIMIT||
        state.evidence.some(x=>x.patient!==this.pid||x.alias!=='P1'))throw Error('context');
      const version=this.#version;
      signal=signal?AbortSignal.any([signal,this.controller.signal]):this.controller.signal;
      if(!state.keySaved&&!state.localModel){
        const result=await WikiAnswers.ask(question,state.evidence,key||this.#key,signal,!!state.panel);
        if(this.#closed||version!==this.#version||signal.aborted)throw Error('expired');
        return result;
      }
      if(!this.local||!this.#session)throw Error('expired');
      const rows=state.evidence.map(WikiAnswers.excerpt);
      const payload={question,evidence:rows,scope:'chart'};
      // The loopback service verifies these report links locally. No resource IDs
      // are sent to a language model, including when the server uses OpenRouter.
      if(state.panel)payload.panel=state.evidence.map(x=>x.source);
      const claims=await post('ask',this.#session,payload,signal);
      if(this.#closed||version!==this.#version||signal.aborted)throw Error('expired');
      return WikiAnswers.parse(JSON.stringify(claims),rows);
    }
    close(){
      this.#closed=true;this.#version++;this.#rows=[];this.#key='';this.pid='';
      this.controller.abort();
      if(this.#session)post('close',this.#session).catch(()=>{});
      this.#session='';
      WikiVectors.clear();
    }
  }
  globalThis.PatientIndex=PatientIndex;
})();
