// The provider directory is built from the public synthetic R4 server in this
// tab. Never forward a SMART session, dereference an attachment or persist a chart.
(() => {
  'use strict';
  if (typeof module === 'object' && module.exports) require('./patient-scope.js');
  const base = 'https://r4.smarthealthit.org/';
  const narratives = ['DocumentReference','ClinicalImpression','Composition'];
  const kinds = ['Encounter','Condition','Observation','DiagnosticReport','Procedure',
    'MedicationRequest','MedicationStatement','AllergyIntolerance','Immunization','CarePlan',...narratives];
  const valid = id => typeof id === 'string' && /^[A-Za-z0-9.-]{1,64}$/.test(id) && id !== '.' && id !== '..';
  const list = value => Array.isArray(value) ? value : [];
  const clean = s => typeof s === 'string' ? s.trim() : '';
  function label(patient) {
    const entries = list(patient.name);
    const display = name => [clean(name?.text), [...list(name?.given),name?.family].map(clean).filter(Boolean).join(' ')];
    const text = entries.flatMap(display).find(s => s && s !== patient.id && s !== 'Patient '+patient.id &&
      !/^(?:https?:\/\/\S+\/|\/)?Patient\/\S+$/.test(s)) || 'Name unavailable';
    return {...patient,name:[{...entries[0],text},...entries.slice(1)]};
  }
  function reference(ref,type) {
    const value = clean(ref?.reference).replace(/\/_history\/[A-Za-z0-9.-]{1,64}$/,'')
      .replace(/^https?:\/\/r4\.smarthealthit\.org\//,'').replace(/^\//,'');
    const id = value.slice(type.length+1);
    return value.startsWith(type+'/') && valid(id) ? id : '';
  }
  function owner(row) {
    const id = reference(row?.subject ?? row?.patient,'Patient');
    return id && PatientScope.matches(row,id) ? id : '';
  }
  async function read(url,signal) {
    signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(30000);
    const response = await fetch(url,{
      method:'GET', headers:{Accept:'application/fhir+json'}, credentials:'omit',
      referrerPolicy:'no-referrer', cache:'no-store', redirect:'error',
      signal:signal ? AbortSignal.any([signal,timeout]) : timeout
    });
    if (!response.ok || response.redirected || (response.url && !response.url.startsWith(base))) throw Error('read');
    return response.json();
  }
  // HAPI uses an opaque search cursor on the server root. Also accept links
  // repeating a search at its original resource path with the same owner.
  function next(bundle,current,type,patient) {
    const links = list(bundle.link).filter(l => l?.relation === 'next');
    if (!links.length) return '';
    if (links.length !== 1 || typeof links[0].url !== 'string' || !links[0].url) throw Error('page');
    const u = new URL(links[0].url,current);
    if (u.origin+'/' !== base || u.username || u.password || u.hash ||
        !['/','/'+type,'/'+type+'/'].includes(u.pathname)) throw Error('page');
    const cursor = !!u.searchParams.get('_getpages');
    if (u.pathname === '/' && !cursor) throw Error('cursor');
    if (patient && !cursor && !u.searchParams.has('patient') && !u.searchParams.has('subject')) throw Error('scope');
    for (const field of ['patient','subject']) {
      if (u.searchParams.getAll(field).some(id => !patient || (id !== patient && id !== 'Patient/'+patient))) throw Error('scope');
    }
    return u.href;
  }
  // A failed Patient directory is fatal. For other types retain verified pages
  // and flag the specific missing coverage instead of implying a negative result.
  async function collect(type,params,signal,onPage) {
    let url = base+type+'?'+new URLSearchParams({...params,_count:250,_format:'json'});
    const seen = new Set(), rows = new Map(), visits = [];
    const info = {type,count:0,total:null,skipped:0,status:'ok'};
    try {
      while (url) {
        if (seen.size >= 100 || seen.has(url)) throw Error('page');
        seen.add(url);
        const page = await read(url,signal);
        if (page?.resourceType !== 'Bundle' || (page.type && page.type !== 'searchset') ||
            (page.entry != null && !Array.isArray(page.entry)) || (page.link != null && !Array.isArray(page.link))) throw Error('bundle');
        if (Number.isInteger(page.total)) {
          if (info.total !== null && page.total !== info.total) info.status='partial';
          info.total = page.total;
        }
        for (const entry of list(page.entry)) {
          const r = entry?.resource;
          if (params._include && r?.resourceType === 'Encounter') { visits.push(r); continue; }
          if (r?.resourceType !== type || !valid(r.id) || rows.has(r.id)) { info.skipped++; continue; }
          rows.set(r.id,r);
        }
        onPage?.(rows.size);
        url = next(page,url,type,params.patient);
      }
      if (info.skipped || (info.total !== null && rows.size !== info.total)) info.status='partial';
    } catch {
      signal?.throwIfAborted();
      info.status = rows.size ? 'partial' : 'failed';
    }
    info.count = rows.size;
    return {rows,visits,info};
  }
  function warning(coverage) {
    const messages = [];
    const incomplete = coverage.filter(c => c.incomplete || c.status === 'failed').map(c => c.type);
    const orphaned = coverage.reduce((sum,c) => sum + (c.unlinked || 0),0);
    const visits = coverage.find(c => c.type === 'Encounter')?.missing || 0;
    if (incomplete.length) messages.push('Incomplete results for '+incomplete.join(', ')+'. Some matches may be missing.');
    if (orphaned) messages.push(orphaned+(orphaned===1?' record':' records')+' without a verified patient link excluded.');
    if (visits) messages.push(visits+(visits===1?' linked visit':' linked visits')+' unavailable.');
    return messages.join(' ');
  }
  async function load(onProgress,signal) {
    const stop = new AbortController();
    const active = signal ? AbortSignal.any([signal,stop.signal]) : stop.signal;
    try {
      active.throwIfAborted();
      onProgress?.('Loading the patient directory…');
      const directory = collect('Patient',{_elements:'id,name,birthDate,gender'},active,
        n => onProgress?.('Read '+n+' patient records…')).then(({rows,info}) => {
          if (info.status !== 'ok' || [...rows.values()].some(p => !PatientScope.matches(p,p.id)))
            throw Error('Unable to load the complete patient directory. Please retry.');
          return {byId:new Map([...rows].map(([id,p]) => [id,{patient:label(p),resources:[]}])),info};
        });
      const scans = narratives.map(async type => {
        const result = await collect(type,{_include:type+':encounter'},active,
          n => onProgress?.('Read '+n+' '+type+' records…'));
        // A server that does not support _include can still return notes.
        return result.info.status === 'failed' ? collect(type,{},active) : result;
      });
      const [{byId,info},...parts] = await Promise.all([directory,...scans]);
      const coverage = [info];
      const wanted = new Map(), visits = new Map();
      for (const scan of parts) {
        coverage.push(scan.info);
        scan.info.incomplete = scan.info.status !== 'ok';
        scan.info.unlinked = 0;
        for (const row of scan.rows.values()) {
          const id = owner(row), item = byId.get(id);
          if (!item) {
            scan.info.count--; scan.info.skipped++; scan.info.unlinked++; scan.info.status='partial';
            continue;
          }
          item.resources.push(row);
          for (const ref of [row.encounter,row.context,...list(row.context?.encounter)]) {
            const eid = reference(ref,'Encounter');
            if (eid) wanted.set(id+'/'+eid,{id,eid});
          }
        }
        for (const visit of scan.visits) visits.set(owner(visit)+'/'+visit.id,visit);
      }
      const missing = [...new Set([...wanted].filter(([key]) => !visits.has(key)).map(([,v]) => v.eid))];
      for (let i=0;i<missing.length;i+=40) {
        onProgress?.('Checking linked visits…');
        const result = await collect('Encounter',{_id:missing.slice(i,i+40).join(',')},active);
        for (const visit of result.rows.values()) visits.set(owner(visit)+'/'+visit.id,visit);
      }
      let included=0;
      for (const [key,{id}] of wanted) {
        const visit = visits.get(key);
        if (!visit) continue;
        byId.get(id).resources.push(visit); included++;
      }
      coverage.push({type:'Encounter',count:included,total:wanted.size,skipped:wanted.size-included,missing:wanted.size-included,
        status:included === wanted.size ? 'ok' : 'partial'});
      active.throwIfAborted();
      return {items:[...byId.values()],coverage,warning:warning(coverage)};
    } finally { stop.abort(); }
  }
  async function chart(pid,signal) {
    const id = typeof pid==='string' && pid.startsWith('Patient/') ? pid.slice(8) : '';
    if (!valid(id)) throw Error('Invalid patient selection.');
    let patient;
    try {
      patient = await read(base+'Patient/'+id+'?_format=json',signal);
      if (patient?.resourceType !== 'Patient' || !PatientScope.matches(patient,id)) throw Error('context');
    } catch {
      signal?.throwIfAborted();
      throw Error('Unable to verify the selected patient. Please retry.');
    }
    const queue=[...kinds], responses=new Map();
    async function worker() {
      while (queue.length) {
        const type=queue.shift();
        const {rows,info}=await collect(type,{patient:id},signal);
        const records=[];
        for (const row of rows.values()) {
          if (PatientScope.matches(row,id)) records.push(row);
          else {info.skipped++; info.count--; info.status='partial';}
        }
        info.incomplete = info.status !== 'ok';
        responses.set(type,{records,info});
      }
    }
    await Promise.all(Array.from({length:4},worker));
    signal?.throwIfAborted();
    const coverage=kinds.map(t=>responses.get(t).info);
    return {patient:label(patient),resources:kinds.flatMap(t=>responses.get(t).records),coverage,warning:warning(coverage)};
  }
  globalThis.ClearleafPanel=Object.freeze({load,chart});
  if (typeof module === 'object' && module.exports) module.exports=globalThis.ClearleafPanel;
})();
