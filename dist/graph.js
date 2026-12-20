(() => {
  'use strict';
  if(typeof module==='object'&&module.exports)require('./source-body.js');
  const categories = {
    conditions:'Conditions', medications:'Medications', results:'Results & vitals', procedures:'Procedures',
    allergies:'Allergies', immunizations:'Immunizations', care:'Care plans', notes:'Other notes'
  };
  const arr = v => Array.isArray(v) ? v : [];
  const str = v => ['number','string','boolean'].includes(typeof v) ? String(v) : '';
  const concept = c => str(c?.text) || str(c?.coding?.[0]?.display) || str(c?.coding?.[0]?.code);
  const name = p => str(p?.name?.[0]?.text) || [...arr(p?.name?.[0]?.given), p?.name?.[0]?.family].map(str).filter(Boolean).join(' ') || 'Patient ' + p.id;
  const ref = (v,type) => {
    const value = str(v?.reference).replace(/\/_history\/[a-zA-Z0-9.-]+$/,'');
    const prefix = value.replace(/^https?:\/\/r4\.smarthealthit\.org\/|^https:\/\/launch\.smarthealthit\.org\/v\/r4\/sim\/[^/]+\/fhir\/|^\//,'');
    return prefix.startsWith(type+'/') && /^[a-zA-Z0-9.-]{1,64}$/.test(prefix.slice(type.length+1)) ? prefix : '';
  };
  const ownerFields = r => [Array.isArray(r.subject)?null:r.subject,r.patient,...ExtraFHIR.patientRefs(r).map(reference=>({reference}))].filter(x=>x!=null);
  const patientRef = r => {
    const ids=new Set(ownerFields(r).map(x=>ref(x,'Patient')));
    return ids.size===1?[...ids][0]:'';
  };
  const declared = r => r.subject != null || r.patient != null || ExtraFHIR.patientRefs(r).length>0;
  const date = r => [r.effectiveDateTime, r.effectiveInstant, r.effectivePeriod?.start, r.performedDateTime, r.performedPeriod?.start,
    r.occurrenceDateTime, r.onsetDateTime, r.period?.start, r.date, r.authoredOn, r.recordedDate, r.dateAsserted,
    r.issued, r.created, r.context?.period?.start, r.content?.[0]?.attachment?.creation
  ].map(str).find(d=>/^\d{4}(-\d\d(-\d\d)?)?(T|$)/.test(d)) || '';
  const dates = 'effectiveDateTime effectiveInstant effectivePeriod.start performedDateTime performedPeriod.start occurrenceDateTime onsetDateTime period.start date authoredOn recordedDate dateAsserted issued created context.period.start content.0.attachment.creation';
  // Keep the source day used by the evidence index. Sort exact, offset-aware
  // timestamps by instant rather than by input order. An extracted quote can
  // describe another day and must never inherit a document's time.
  function timeOf(item){
    if(!item||item.start!=null||item.ai)return '';
    const n=item.source||item;
    const stamp=n.timestamp??(n.r?date(n.r):'');
    return stamp&&stamp.startsWith(item.date+'T')&&/T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(stamp)
      &&Number.isFinite(Date.parse(stamp))?stamp:'';
  }
  const orderTime=x=>x.instant??Date.parse(timeOf(x)||x.date);
  const newest=(a,b)=>orderTime(b)-orderTime(a)||b.date.localeCompare(a.date);
  function visitSummary(visits){
    const completed=visits.find(v=>v.r.status==='finished');
    // Choose the first planned visit following the last completed encounter.
    // A plan in this snapshot does not establish that the appointment occurred.
    const planned=visits.findLast(v=>v.r.status==='planned'&&v.date&&(!completed||newest(v,completed)<0));
    return {completed,planned};
  }
  const labels = {
    Composition:'Composition', ClinicalImpression:'Clinical impression', Encounter:'Encounter', DiagnosticReport:'Report', DocumentReference:'Document', Note:'Note',
    Observation:'Observation', MedicationRequest:'Prescription', MedicationStatement:'Medication statement',
    Condition:'Condition', AllergyIntolerance:'Allergy record', Immunization:'Immunization', Procedure:'Procedure', CarePlan:'Care plan'
  };
  function title(r) {
    const t = r.resourceType;
    if(t==='Patient') return name(r);
    return str(r.title) || concept(r.code) || concept(r.medicationCodeableConcept) || str(r.medicationReference?.display)
      || concept(r.vaccineCode) || str(r.description) || str(r.content?.[0]?.attachment?.title) || concept(r.type?.[0])
      || concept(r.type) || str(r.class?.display) || str(r.class?.code) || labels[t] || t;
  }
  function observation(r) {
    const q = r.valueQuantity;
    if (q && str(q.value)) {
      const display=!q.comparator&&Number.isFinite(q.value)?Measurements.approximate(q.value):str(q.value);
      return [str(q.comparator)+display,str(q.unit)||str(q.code)].filter(Boolean).join(' ');
    }
    const other=Measurements.limits(r.valueRange)||Measurements.ratio(r.valueRatio)||str(r.valueDateTime)||str(r.valueTime);
    if(other)return other;
    const components = arr(r.component).filter(Boolean);
    if (components.length) return components.map(c=>(concept(c.code)||'Component')+' '+observation({...c,component:null})).join(', ');
    return str(r.valueString)||concept(r.valueCodeableConcept)||str(r.valueBoolean)||str(r.valueInteger)||
      (concept(r.dataAbsentReason) ? 'Value unavailable ('+concept(r.dataAbsentReason)+')':'Value unavailable');
  }
  // Keep the source untouched. Exclude whole identity lines before splitting
  // sentences, so even a multi-sentence name cannot leak into the search text.
  const header = /^[^\S\r\n\u2028\u2029]*(?:patient[ \t]+(?:id|name)|encounter[ \t]+id|document[ \t]+date)[ \t]*:/i;
  function contentRanges(body) {
    const ranges = [];
    let start = 0;
    for (const line of body.matchAll(/[^\r\n\u2028\u2029]+(?:\r\n|[\r\n\u2028\u2029])?/g)) {
      if (!header.test(line[0])) continue;
      if (line.index > start) ranges.push({ start, end: line.index });
      start = line.index + line[0].length;
    }
    if (start < body.length) ranges.push({ start, end: body.length });
    return ranges.filter(range => body.slice(range.start, range.end).trim());
  }

  // Passage offsets are UTF-16 indices into the decoded original, end exclusive.
  // Prefer whole lines or words, but even long unbroken text must be covered.
  function* passages(n) {
    for (const range of n.ranges) {
      let start = range.start;
      while (start < range.end) {
        let end = Math.min(range.end, start + 1000);
        if (end < range.end) {
          const window = n.body.slice(start, end);
          const newline = window.lastIndexOf('\n');
          const boundary = newline >= 500 ? newline : window.lastIndexOf(' ');
          if (boundary >= 500) end = start + boundary + 1;
          else if (/[\uD800-\uDBFF]/.test(n.body[end - 1])) end--;
        }
        yield { start, end };
        start = end;
      }
    }
  }

  // Select evidence first, then restore chronological order. Excerpts retain
  // their qualifiers, wording and source pointers. No generated facts.
  function narrative(visit) {
    const facts = visit.linked.flatMap(n => n.facts);
    const day = f => f.date || f.source.date || visit.date || '9999-12-31';
    facts.sort((a,b) => day(a).localeCompare(day(b))||newest(b,a));
    const chosen = new Set();
    const notes = facts.filter(f => f.start != null);
    if (notes.length) {
      chosen.add(notes[0]);
      const others = notes.filter(f => f.text !== notes[0].text);
      const second = others.find(f => f.source !== notes[0].source) || others[0];
      if (second) chosen.add(second);
    }
    for (const topic of ['conditions','care','medications','procedures','allergies','immunizations','results']) {
      if (chosen.size >= 4) break;
      const item = facts.find(f => f.start == null && f.category === topic);
      if (item) chosen.add(item);
    }
    return facts.filter(f => chosen.has(f));
  }

  const cache = new WeakMap();
  function describe(r) {
    if(cache.has(r)) return cache.get(r);
    const extra=ExtraFHIR.describe(r);
    const type=r.resourceType, key=type+'/'+r.id, rawDate=date(r), day=extra.date||rawDate.split('T')[0], label=extra.title||title(r);
    const own = str(r.status), state=[concept(r.clinicalStatus),concept(r.verificationStatus),own,str(r.docStatus)].filter(Boolean).join(' · ');
    const inactive=['entered-in-error','superseded'].includes(own) || [r.verificationStatus,r.clinicalStatus].some(s=>s?.coding?.[0]?.code==='entered-in-error') || r.docStatus==='entered-in-error';
    const fields=SourceBody.fields(r);
    let offset=0;
    const spans=fields.map(({text,path,format})=>{const start=offset;offset+=text.length+2;return {start,end:start+text.length,path,format};});
    const body=fields.map(v=>v.text).join('\n\n');
    const timestamp=timeOf({date:day,timestamp:rawDate});
    const source={key,type,date:day,timestamp,instant:timestamp?Date.parse(timestamp):undefined,title:label,body,state,inactive,kind:extra.kind||labels[type]||type,
      parts:inactive?[]:extra.parts.map(p=>({...p,date:day})),references:extra.references,excerpts:[],spans};
    const add=(category,text,paths,extra={}) => {
      source.parts.push({category,text,date:day,paths:(paths+' '+dates+' status docStatus clinicalStatus verificationStatus').split(' '),...extra});
    };
    const status=state?' ('+state+')':' (status unavailable)';
    const details='code title type class description content.0.attachment.title category';
    source.paths=(details+' '+dates+' name birthDate gender id serviceProvider participant reasonCode status subject patient encounter context.encounter').split(' ');
    if (!inactive) switch(type) {
      case 'Encounter': {
        source.who=[str(r.participant?.[0]?.individual?.display),str(r.serviceProvider?.display)].filter(Boolean).join(' · ');
        source.reason=concept(r.reasonCode?.[0]);
        break;
      }
      case 'Condition':
        add('conditions',label+status+(r.abatementDateTime?' · ended '+str(r.abatementDateTime).split('T')[0]:''),details+' abatementDateTime');break;
      case 'MedicationRequest':
      case 'MedicationStatement':
        add('medications',(type==='MedicationRequest'?'Request for ':'Recorded statement for ')+label+status,details+' medicationCodeableConcept medicationReference'); break;
      case 'AllergyIntolerance': {
        const reaction=arr(r.reaction).flatMap(t=>arr(t?.manifestation).map(concept)).filter(Boolean).join(', ');
        add('allergies',label+(reaction?' — '+reaction:'')+status,details+' reaction');break;
      }
      case 'Immunization':add('immunizations',label+status,details+' vaccineCode');break;
      case 'Procedure':add('procedures',label+status,details);break;
      case 'Observation':add('results',label+' — '+observation(r)+status,details+' component valueQuantity valueString valueCodeableConcept valueBoolean valueInteger valueRange valueRatio valueDateTime valueTime dataAbsentReason');break;
      case 'CarePlan':if(r.title||r.category?.length)add('care',(str(r.title)||concept(r.category?.[0])||'Care plan')+status,details);break;

    }
    source.ranges = body && !inactive ? contentRanges(body) : [];
    for (const {start,end} of source.ranges) {
      for (const excerpt of WikiText.extract(body.slice(start,end), day)) {
        const item = {...excerpt, start: start + excerpt.start, end: start + excerpt.end};
        source.excerpts.push({start:item.start,end:item.end,date:item.date});
      }
    }
    cache.set(r,source);
    return source;
  }
  function build(rows, patientKey) {
    const people=new Map(rows.filter(row=>Ledger.raw(row).resourceType==='Patient').map(row=>[row.key,Ledger.raw(row)]));
    const nodes=new Map(), buckets=Object.fromEntries(Object.keys(categories).map(k=>[k,[]]));
    for(const row of rows){
      const r=Ledger.raw(row), subject=patientRef(r);
      // A replacement without a subject cannot transfer earlier versions to
      // a different chart. Bind the resource ID to its original verified owner.
      const priorPatient=row.versions.map(v=>patientRef(v.raw)).find(Boolean);
      const owner=r.resourceType==='Patient'?row.key:declared(r)?subject:priorPatient||row.link?.patient;
      const resolved=people.has(owner)?owner:'';
      if(resolved!==patientKey || r.resourceType==='Patient' && !patientKey)continue;
      const encounters=[r.encounter,r.context,...arr(r.context?.encounter),...describe(r).references.map(reference=>({reference}))].map(x=>ref(x,'Encounter')).filter(Boolean);
      if(!declared(r) && row.link?.encounter)encounters.push(row.link.encounter);
      const n={...describe(r),r,row,owner:resolved,priorPatient,pending:(declared(r)||!!priorPatient)&&!resolved,visits:[],linked:[],results:[],reports:[],requested:[...new Set(encounters)]};
      const job=row.extraction;
      if(job&&n.ranges.length){
        const {state,models,count,entries}=job;
        n.extraction={state,models,count};
        if(state==='complete')for(const item of entries){
          if(n.body.slice(item.start,item.end)!==item.quote||!item.quote.includes(item.focus))throw Error('stale extraction');
          if(n.parts===describe(r).parts)n.parts=n.parts.slice();
          const span=n.spans.find(x=>x.start<=item.start&&x.end>=item.end);
          n.parts.push({...item,text:item.quote,model:item.model||models.join(', '),ai:true,paths:span?[span.path]:[],format:span?.format});
        }
      }
      n.facts=n.parts.map((part,i)=>({...part,key:n.key,id:n.key+'#'+i,source:n,
        ...(n.timestamp&&part.date===n.date&&part.start==null&&!part.ai?{timestamp:n.timestamp,instant:n.instant}:{})}));
      nodes.set(n.key,n);
    }
    // Every lookup below is constrained to the selected namespace. A missing
    // patient reference never becomes a link via a matching name or visit ID.
    const sources=[...nodes.values()].filter(n=>n.type!=='Patient').sort(newest);
    const visits=sources.filter(n=>n.type==='Encounter'&&!n.inactive);
    const docs=sources.filter(n=>n.body||['Note','DocumentReference','DiagnosticReport','ClinicalImpression','Composition'].includes(n.type));
    const facts=sources.flatMap(n=>n.facts).sort(newest);
    for(const f of facts) buckets[f.category].push(f);
    if(patientKey)for(const n of sources) {
      for(const id of n.requested) {
        const v=nodes.get(id);
        if(v?.type==='Encounter'&&!v.inactive&&n!==v){n.visits.push(v);v.linked.push(n);}
      }
      if(n.type==='DiagnosticReport'&&!n.inactive){
        n.results=arr(n.r.result).map(x=>nodes.get(ref(x,'Observation'))).filter(x=>x&&!x.inactive);
        n.results.forEach(o=>o.reports.push(n));
      }
    }
    for (const visit of visits) visit.narrative = narrative(visit);
    const patient=nodes.get(patientKey);
    const records=[];
    const record=(n,kind,id,text,items)=> {
      const rec={id,kind,text,bundle:n.key,edges:{},source:n,items};
      records.push(rec);return rec;
    };
    function connect(a,b,edge,reverse) {
      if(!a||!b||a===b)return;
      (a.edges[edge] ||= []).push(b.id);
      if(reverse) (b.edges[reverse] ||= []).push(a.id);
    }
    for(const n of sources) {
      if(n.inactive)continue;
      const context = [n.title,n.who,n.reason,n.date,n.state].filter(Boolean).join(' ');
      if(n.type==='Encounter') {
        const text = [context, ...n.narrative.map(f=>f.text)].join('\n');
        n.record=record(n,'cell',n.key,text,[n,...n.narrative]);
      }
      if(n.ranges.length) {
        const excerpts = n.facts.filter(f=>f.start!=null);
        let first = 0;
        n.chunks = [];
        for (const {start,end} of passages(n)) {
          while (first < excerpts.length && excerpts[first].end <= start) first++;
          const items = [n];
          for (let i=first; i<excerpts.length && excerpts[i].start<end; i++) items.push(excerpts[i]);
          const id = n.chunks.length||n.type==='Encounter' ? n.key+'~chunk'+n.chunks.length : n.key;
          const text = (header.test(n.title) ? '' : context+'\n') + n.body.slice(start,end);
          const chunk = record(n,'chunk',id,text,items);
          Object.assign(chunk, {start,end});
          n.chunks.push(chunk);
          if (!n.record) n.record = chunk;
          else connect(n.record,chunk,'passages','document');
        }
      } else if(!n.record&&(docs.includes(n)||!n.facts.length)) {
        n.record=record(n,'chunk',n.key,header.test(n.title)?n.kind:context,[n]);
      }
      for(const f of n.facts){
        const item=record(n,'fact',f.id,[n.kind,categories[f.category],f.subject,f.assertion,f.focus,f.text,f.date].filter(Boolean).join(' '),[f]);
        f.record=item;
        if(n.record)connect(n.record,item,'facts','source');
        else n.record=item;
      }
      for(const chunk of n.chunks?.slice(1)||[]) {
        for(const item of chunk.items.slice(1)) connect(chunk,item.record,'facts','passages');
      }
    }
    for(const n of sources) {
      for(const v of n.visits) {
        connect(n.record,v.record,'encounter','documents');
        for(const chunk of n.chunks?.slice(1)||[]) connect(chunk,v.record,'encounter','passages');
        for(const f of n.facts) connect(v.record,f.record,'facts', f.record===n.record ? null : 'encounter');
      }
      for(const o of n.results) connect(n.record,o.record,'observations','reports');
      if(patientKey)for(const reference of n.references){
        const target=reference.replace(/^https?:\/\/r4\.smarthealthit\.org\/|^\//,'').replace(/\/_history\/[A-Za-z0-9.-]+$/,'');
        if(!target.startsWith('Encounter/'))connect(n.record,nodes.get(target)?.record,'references','referencedBy');
      }
      for(const x of [...arr(n.r.reasonReference),...arr(n.r.addresses),...arr(n.r.diagnosis).map(d=>d?.condition)])
        if(patientKey)connect(n.record,nodes.get(ref(x,'Condition'))?.record,'conditions','related');
    }
    if(patientKey)visits.slice(1).forEach((v,i)=>connect(visits[i].record,v.record,'previous','next'));
    const trends=Measurements.series({patient,buckets});
    if(patient){
      const note=facts.find(f=>f.start!=null);
      const {completed,planned}=visitSummary(visits);
      const selected=[completed,planned,...buckets.conditions.filter(f=>f.source.type==='Condition').slice(0,3),note,buckets.care.find(f=>f.source.type==='CarePlan')].filter(Boolean);
      if(!note && trends.length)selected.push(...trends[0].points.slice(0,2).map(p=>p.f));
      if(!selected.length)selected.push(facts[0]||docs[0]||patient);
      const abstract=record(patient,'abstract','abstract',selected.map(x=>x.type==='Encounter'?
        [x.r.status,x.title,x.date].filter(Boolean).join(' · '):x.text||x.title).join('. '),selected);
      for(const f of selected)connect(abstract,f.record,'summary','abstract');
    }
    return {people,patient,nodes,sources,visits,docs,facts,buckets,records,trends};
  }
  globalThis.ChartGraph={build,describe,name,categories,patientRef,ownerFields,declared,ref,newest,timeOf,visitSummary};
})();
