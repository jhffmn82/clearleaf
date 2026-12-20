// Current session only. Retrieve from original sentences and readable FHIR fields.
// The model receives a complete source for each selected match.
(() => {
  'use strict';
  const groups={Condition:'conditions',MedicationRequest:'medications',MedicationStatement:'medications',
    Observation:'results',DiagnosticReport:'results',Procedure:'procedures',AllergyIntolerance:'allergies',
    Immunization:'immunizations',CarePlan:'care',DocumentReference:'notes',ClinicalImpression:'notes',Composition:'notes'};
  function display(list,notes){
    const pid=notes.pid,docs=new Map(notes.documents.map(d=>[d.id,d]));
    const nodes=new Map();
    for(const r of list){
      const key=r.resourceType+'/'+r.id,doc=docs.get(key);
      const {title,date,type}=SourceOnly.display(r);
      const kind=doc?.kind||SourceOnly.labels[type]||type;
      const n={key,type,owner:pid,r,kind,date:doc?.date||date||'',state:r.status||'',runtime:true,
        title:key===pid?ChartGraph.portalName(r):doc?.title||title||kind,
        body:doc?.body||'',hasNote:!!doc?.hasNote,visits:[],requested:[],linked:[],narrative:[],facts:[],
        row:{current:0,versions:[{raw:r}]}};
      if(type==='Encounter')n.reason=r.reasonCode?.map(c=>c.text||c.coding?.[0]?.display).filter(Boolean).join(', ');
      nodes.set(key,n);
    }
    const patient=nodes.get(pid);
    const sources=[...nodes.values()].filter(n=>n!==patient).sort(ChartGraph.newest);
    const buckets=Object.fromEntries(Object.keys(ChartGraph.categories).map(k=>[k,[]]));
    for(const n of sources){
      const r=n.r,group=groups[n.type];
      if(group)buckets[group].push(n);
      const refs=[r.encounter,...(r.context?.encounter||[])].map(x=>ChartGraph.ref(x,'Encounter'));
      for(const ref of new Set(refs)){
        const visit=nodes.get(ref);
        if(visit&&visit.type==='Encounter'&&visit!==n){n.visits.push(visit);visit.linked.push(n);}
      }
    }
    return {runtime:true,patient,nodes,sources,buckets,visits:sources.filter(n=>n.type==='Encounter'),
      docs:sources.filter(n=>n.hasNote),trends:[],indexed:notes.documents.length,sentences:notes.documents.reduce((n,d)=>n+d.sentences.length,0)};
  }
  class NoteIndex{
    #closed=false;
    #turn=0;
    #graph=null;
    #chart=null;
    #controller=new AbortController();
    #key='';
    constructor(options={}){
      this.saved=!!options.saved;this.localModel=!!options.localModel;
    }
    get browserAI(){return !!this.#key;}
    enableAnswers(key){if(!this.#closed)this.#key=key;}
    async sync(list){
      const pid=PatientScope.validate(list);
      if(this.#closed||this.pid&&pid!==this.pid)throw Error('context');
      this.pid=pid;
      this.#turn++;
      this.#controller.abort();
      this.#controller=new AbortController();
      WikiVectors.clear();
      this.#graph=NoteGraph.build(list,{structured:true});
      this.#chart=display(list,this.#graph);
      return {pid,chart:this.#chart,keySaved:this.saved,localModel:this.localModel};
    }
    async search(question,chart,progress,signal,{anchor}={}){
      if(this.#closed||this.#chart!==chart||this.pid!==chart.patient.key)throw Error('context');
      const turn=this.#turn,graph=this.#graph;
      signal=signal?AbortSignal.any([this.#controller.signal,signal]):this.#controller.signal;
      signal.throwIfAborted();
      const rows=NoteRAG.rows(graph);
      let scores=null;
      if(rows.length)try{scores=await WikiVectors.score(question,NoteGraph.embeddingRows(graph,rows),progress);}catch{}
      signal.throwIfAborted();
      const result=await NoteRAG.retrieve({question,graphs:[graph],scores,anchor,signal,
        rerank:globalThis.PatientReranker?.score});
      if(this.#closed||turn!==this.#turn||signal.aborted)throw Error('expired');
      const targets=result.evidence.map((x,index)=>{
        const n=chart.nodes.get(x.source);
        if(x.patient!==this.pid||x.alias!=='P1'||n?.owner!==this.pid||x.version!==0||
          n.body!==x.text||!Number.isInteger(x.start)||!(x.start>=0&&x.start<x.end&&x.end<=n.body.length))throw Error('context');
        x.index=index;
        // The UI links to the hit. The generator receives the complete body.
        return {...x,text:n.body.slice(x.start,x.end)};
      });
      const notice=!rows.length?'There are no readable entries to search. You can still browse the original records.':
        !targets.length&&result.omitted?'The matching documents exceed the space available for an answer. No truncated note was sent.':'';
      return {...result,scope:this.pid,turn,question,targets,notice,wholeNotes:true,semantic:!!scores};
    }
    async answer(question,state,key,signal){
      if(this.#closed||state.turn!==this.#turn||state.question!==question||state.scope!==this.pid||
        !state.evidence.length||state.evidence.length>20)throw Error('context');
      const checked=state.evidence.map(x=>{
        const doc=this.#graph.documents.find(d=>d.id===x.source);
        if(!doc||x.alias!=='P1'||x.patient!==this.pid||doc.pid!==this.pid||x.version!==doc.version||
           x.text!==doc.body||x.date!==doc.date||x.kind!==doc.kind)throw Error('context');
        return this.#chart.nodes.get(doc.id).r;
      });
      if(new Set(checked).size!==checked.length||state.evidence.reduce((n,x)=>n+x.text.length,0)>60000)throw Error('context');
      signal=signal?AbortSignal.any([this.#controller.signal,signal]):this.#controller.signal;
      signal.throwIfAborted();
      let claims;
      if(this.saved||this.localModel){
        // Same-origin loopback only. No session, database, full chart or SDK token.
        if(!['localhost','127.0.0.1'].includes(location.hostname))throw Error('context');
        const response=await fetch('/api/patient/notes',{method:'POST',credentials:'omit',
          referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal,
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({question,list:[{resourceType:'Patient',id:this.pid.slice(8)},...checked]})});
        if(response.status===429)throw Error('OpenRouter is rate limited. Your original notes are still available.');
        if(!response.ok)throw Error('request');
        claims=WikiAnswers.parse(JSON.stringify(await response.json()),state.evidence);
      }else if(globalThis.ProviderAI?.enabled()){
        claims=await ProviderAI.ask(question,state.evidence,signal,'patient');
      }else claims=await WikiAnswers.ask(question,state.evidence,key||this.#key,signal);
      signal.throwIfAborted();
      return claims;
    }
    close(){
      this.#closed=true;this.#turn++;this.#key='';this.#chart=null;this.#graph=null;
      this.#controller.abort();WikiVectors.clear();
    }
  }
  globalThis.NoteIndex=NoteIndex;
})();
