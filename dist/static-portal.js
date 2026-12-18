// GitHub Pages transport. Fetch only same-origin snapshot assets. Imports,
// links and search results are private to this page and disappear on reload.
(() => {
  'use strict';
  const patientId = id => typeof id === 'string' && /^Patient\/(?!\.{1,2}$)[\w.-]{1,64}$/.test(id);
  const keyOf = r => r.resourceType + '/' + r.id;
  const ownerOf = r => r.resourceType === 'Patient' ? keyOf(r) : ChartGraph.patientRef(r);
  const fold = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const words = s => fold(s).match(/[\p{L}\p{N}_]+/gu) || [];
  const session = new Map(), editedKeys = new Map(), recent = new Map();
  // Bind checked mentions to a particular immutable source object. A
  // replacement in a session gets a new object, even for a metadata-only edit.
  const extractions = new WeakMap();
  let annotations = new Map();
  const knownModels = new Set([
    'openrouter/free', 'nvidia/nemotron-3.5-lightning:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3.5-super-vl:free',
    'liquid/lfm-3-1.7b:free'
  ]);
  // Future free models are credited only to the configured route. Never
  // publish an arbitrary provider-supplied string, error message or ID.
  function modelLabel(model) {
    if (knownModels.has(model)) return model;
    if (typeof model === 'string' && /^[a-z0-9-]{1,32}\/[a-z0-9._-]{1,80}:free$/i.test(model)) return 'openrouter/free';
    return '';
  }
  // Shared by the offline export and the browser. ReadNote derives the date,
  // quote, focus, boundaries and allowed labels from this source.
  function checkedExtraction(raw, job) {
    if (!Array.isArray(job?.entries) || !job.entries.length || job.entries.length > 500 ||
        !Array.isArray(job.models) || !job.models.length || job.models.length > 20 ||
        !job.models.every(modelLabel)) return null;
    const node = ChartGraph.describe(raw);
    if (!node.excerpts.length || job.entries.some(x => !x || !job.models.includes(x.model))) return null;
    const accepted = ReadNote.validate(node.body, node.date, job.entries);
    if (accepted.length !== job.entries.length) return null;
    const entries = [];
    for (const [i, entry] of accepted.entries()) {
      const input = job.entries[i];
      if (['start','end','quote','focus','subject','assertion','category'].some(k => entry[k] !== input[k])) return null;
      entries.push({...entry, model:modelLabel(input.model)});
    }
    return {state:'complete', count:entries.length, models:[...new Set(entries.map(x=>x.model))], entries};
  }
  async function attach(rows, pid) {
    const jobs = annotations.get(pid);
    if (!jobs || !globalThis.crypto?.subtle || !globalThis.ReadNote) return;
    for (const row of rows) {
      const job = jobs.get(row.key), raw = Ledger.raw(row);
      if (!job || row.current !== 0 || row.versions.length !== 1 || ownerOf(raw) !== pid) continue;
      const bytes = new TextEncoder().encode(JSON.stringify([raw, ChartGraph.describe(raw).body]));
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (Array.from(hash, x=>x.toString(16).padStart(2,'0')).join('') !== job.digest) continue;
      const extraction = checkedExtraction(raw, job);
      if (extraction) extractions.set(raw, extraction);
    }
  }
  const noJobs = { pending: 0, running: 0, failed: 0, complete: 0 };
  const CHART_LIMIT = 12, VECTOR_LIMIT = 96, RESULT_LIMIT = 80;
  let manifest, dictionary, vectorOwner, writes = Promise.resolve();

  async function load(file) {
    if (!/^[a-zA-Z0-9_-]+\.json$/.test(file)) throw Error('snapshot');
    const response = await fetch(new URL('cohort/' + file, location.href), {
      mode: 'same-origin', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'
    });
    if (!response.ok) throw Error('snapshot');
    return response.json();
  }
  function index() {
    return manifest ??= load('index.json').then(data => {
      const patients = new Map();
      for (const row of data.patients) {
        if (!patientId(row.pid) || patients.has(row.pid) || !/^\d+\.json$/.test(row.file)) throw Error('snapshot');
        patients.set(row.pid, row);
      }
      const noted = new Map();
      for (const job of Array.isArray(data.mentions) ? data.mentions : []) {
        if (!patients.has(job?.pid) || typeof job.key !== 'string' ||
            typeof job.digest !== 'string' || !/^[a-f0-9]{64}$/.test(job.digest)) continue;
        if (!noted.has(job.pid)) noted.set(job.pid, new Map());
        const jobs = noted.get(job.pid);
        jobs.set(job.key, jobs.has(job.key) ? null : job);
      }
      annotations = noted;
      return patients;
    }).catch(() => { manifest = undefined; throw Error('snapshot'); });
  }
  function keywords() {
    return dictionary ??= load('answers.json').then(rows => new Map(rows))
      .catch(() => { dictionary = undefined; throw Error('snapshot'); });
  }
  function project(pid, ledger) {
    const rows = Identity.project(ledger).map(row => {
      const extraction = extractions.get(Ledger.raw(row));
      return extraction ? {...row,extraction} : row;
    });
    const graph = ChartGraph.build(rows, pid);
    const p = graph.patient;
    const info = p ? { pid, name: p.title, birth: p.r.birthDate || '', generated: !!p.r.generated,
      visits: graph.visits.length, documents: graph.docs.length, latest: graph.visits[0]?.date || '' } : null;
    return { pid, ledger, rows, graph, info };
  }
  async function chart(pid) {
    if (session.has(pid)) return session.get(pid);
    if (pid === '') return project('', []);
    if (!patientId(pid)) throw Error('owner');
    const entry = (await index()).get(pid);
    if (!entry) return null;
    // Cache only a few untouched charts, including outstanding reads. An
    // edited page is always served from session instead of this cache.
    let read = recent.get(pid);
    if (!read) {
      read = load(entry.file).then(async raw => {
        if (!Array.isArray(raw) || raw.some(r => !r || ownerOf(r) !== pid)) throw Error('owner');
        const result = Ledger.ingest([], raw);
        if (result.rejected || result.added + result.revised + result.ignored !== raw.length) throw Error('snapshot');
        await attach(result.rows, pid);
        const page = project(pid, result.rows);
        if (!page.info) throw Error('owner');
        return page;
      }).catch(error => {
        if (recent.get(pid) === read) recent.delete(pid);
        throw error;
      });
    }
    recent.delete(pid);
    recent.set(pid, read);
    if (recent.size > 4) recent.delete(recent.keys().next().value);
    return read;
  }
  async function people() {
    const items = new Map(await index());
    for (const [pid, page] of session) {
      if (!pid) continue;
      if (page.info) items.set(pid, page.info);
      else items.delete(pid);
    }
    return items;
  }
  async function directory({ q = '', after = '', limit = 30 }) {
    const list = await people();
    const terms = words(q);
    const selected = [...list.values()].filter(row => {
      const haystack = fold(row.name + ' ' + row.pid);
      return terms.every(t => haystack.includes(t));
    }).sort((a, b) => a.name.localeCompare(b.name) || a.pid.localeCompare(b.pid));
    const offset = Number(after);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1) throw Error('request');
    const end = offset + Math.min(limit, 100);
    return { items: selected.slice(offset, end), next: end < selected.length ? String(end) : '', total: list.size };
  }

  async function incoming(raw) {
    if (raw?.resourceType !== 'Note') return Ledger.parse(raw);
    if (typeof raw.text !== 'string' || !raw.text.trim()) throw Error('blank');
    const identity = Identity.fromText(raw.text);
    const date = identity.date || raw.date || '', title = String(raw.title || 'Imported note').slice(0, 160);
    const bytes = new TextEncoder().encode(JSON.stringify([raw.text, date, title]));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const id = Array.from(new Uint8Array(digest, 0, 16), x => x.toString(16).padStart(2, '0')).join('');
    return [{ resourceType: 'Note', id, date, title, text: raw.text,
      ...(identity.patient ? { subject: { reference: identity.patient, display: identity.name } } : {}),
      ...(identity.encounter ? { encounter: { reference: identity.encounter } } : {}) }];
  }
  function commit(changes) {
    for (const [pid, page] of changes) {
      session.set(pid, page);
      recent.delete(pid);
    }
    globalThis.WikiVectors?.clear();
  }
  async function ingest({ list }) {
    if (!Array.isArray(list) || !list.length) throw Error('empty');
    const groups = new Map(), owners = new Map(), staged = new Map();
    const totals = { added: 0, revised: 0, ignored: 0, jobs: [] };
    for (const item of list) for (const r of await incoming(item)) {
      const key = keyOf(r), previous = owners.get(key) ?? editedKeys.get(key);
      const pid = ownerOf(r) || (!ChartGraph.declared(r) && previous) || '';
      if (previous !== undefined && previous !== pid) throw Error('conflict');
      owners.set(key, pid);
      if (!groups.has(pid)) groups.set(pid, []);
      groups.get(pid).push(r);
    }
    if (!groups.size) throw Error('empty');
    for (const [pid, incoming] of groups) {
      const current = await chart(pid);
      const result = Ledger.ingest(current?.ledger || [], incoming);
      if (result.rejected) throw Error('conflict');
      for (const name of ['added', 'revised', 'ignored']) totals[name] += result[name];
      const page = project(pid, result.rows);
      if (pid && !page.info) throw Error('owner');
      staged.set(pid, page);
    }
    commit(staged);
    for (const [key, pid] of owners) editedKeys.set(key, pid);
    return { ...totals, patients: [...groups.keys()].filter(Boolean), unassigned: groups.has('') };
  }
  async function link({ key, patient, encounter = '' }) {
    const previous = editedKeys.get(key);
    const source = session.get(previous);
    const row = source?.ledger.find(x => x.key === key);
    if (!row || key.startsWith('Patient/') || row.versions.some(v => ChartGraph.declared(v.raw))) throw Error('conflict');
    const target = await chart(patient);
    if (!target || (patient && !target.info)) throw Error('owner');
    if (encounter && (!patient || target.graph.nodes.get(encounter)?.type !== 'Encounter')) throw Error('encounter');
    const changed = { ...row, link: patient ? { patient, encounter } : null };
    const remaining = source.ledger.filter(x => x.key !== key);
    const into = previous === patient ? remaining : target.ledger;
    if (into.some(x => x.key === key)) throw Error('conflict');
    const changes = new Map([[previous, project(previous, remaining)], [patient, project(patient, [...into, changed])]]);
    commit(changes);
    editedKeys.set(key, patient);
    return { added: 0, revised: 1, ignored: 0, jobs: [], patients: patient ? [patient] : [], unassigned: !patient };
  }

  function hit(page, record, via, score) {
    const passage = record.kind === 'chunk' && Number.isInteger(record.start);
    const evidence = (passage ? [record.source] : record.items).map(x => {
      const node = x.source || x;
      if (node.owner !== page.pid) throw Error('owner');
      const { category, paths, focus, assertion, subject, ai, model } = x;
      const text = passage ? node.body.slice(record.start, record.end) :
        x.text || [node.title, node.reason, node.who, node.state].filter(Boolean).join(' · ');
      return { source: node.key, version: node.row.current, id: x.id || node.key, kind: node.kind,
        date: x.date, text, category, paths, focus, assertion, subject, ai, model,
        start: passage ? record.start : x.start, end: passage ? record.end : x.end };
    });
    return { pid: page.pid, name: page.info?.name || '', rid: record.id, kind: record.kind,
      bundle: record.bundle, body: record.text, via, score, evidence };
  }
  const common = new Set(words('the a an of about for what was is are did which who why with and or how this do does any ' +
    'have has had my me i show find list all that mention patients patient charts chart records documented in from on to'));
  function queryTerms(question) {
    const terms = words(question).filter(x => !common.has(x));
    return terms.join(' ') || question;
  }
  function ranked(page, query, records, scores) {
    const { packets } = WikiSearch.rank(query, records, scores);
    return packets.flatMap(group => group.items.map(r => hit(page, r, group.via, group.score))).slice(0, RESULT_LIMIT);
  }
  async function single(pid, question) {
    const page = await chart(pid);
    if (!page) throw Error('owner');
    const all = page.graph.records, query = queryTerms(question);
    let scores = null, records = all;
    if (globalThis.WikiVectors && all.length) {
      if (vectorOwner !== pid) { WikiVectors.clear(); vectorOwner = pid; }
      // Bound first-search CPU time on a long chart. Retain the strongest
      // literal hits, then sample additional records throughout the history.
      if (all.length > VECTOR_LIMIT) {
        const subset = new Set(WikiSearch.keyword(query, all).slice(0, VECTOR_LIMIT * 3 / 4));
        const step = all.length / (VECTOR_LIMIT - subset.size);
        for (let i = 0; i < all.length && subset.size < VECTOR_LIMIT; i += step) subset.add(all[Math.floor(i)]);
        records = [...subset];
      }
      try { scores = await WikiVectors.score(question, records); }
      catch { records = all; }
    }
    return { hits: ranked(page, query, records, scores), semantic: !!scores, approximate: records !== all, pending: 0 };
  }
  async function cohort(question) {
    const query = queryTerms(question), directory = await people();
    const index = await keywords();
    const candidates = [];
    for (const id of directory.keys()) {
      const edited = session.get(id);
      const text = edited ? [...new Set(edited.graph.records.flatMap(x => words(x.text)))].join(' ') : index.get(id);
      if (text) candidates.push({ id, text });
    }
    const matched = WikiSearch.keyword(query, candidates);
    const shortlist = matched.slice(0, CHART_LIMIT), groups = [];
    // Keep network and graph memory bounded. All evidence is resolved from
    // original records, never from the patient-level token dictionary.
    for (let i = 0; i < shortlist.length; i += 3) {
      groups.push(...await Promise.all(shortlist.slice(i, i + 3).map(async ({ id }) => {
        const page = await chart(id);
        return ranked(page, query, page.graph.records, null);
      })));
    }
    const hits = [];
    for (let rank = 0; rank < RESULT_LIMIT && hits.length < RESULT_LIMIT; rank++) {
      for (const group of groups) if (group[rank] && hits.length < RESULT_LIMIT) hits.push(group[rank]);
    }
    return { hits, semantic: false, approximate: false, pending: 0, shortlisted: shortlist.length, matchedCharts: matched.length };
  }

  async function api(endpoint, body = {}) {
    if (endpoint === 'ingest' || endpoint === 'link') {
      const result = writes.then(() => endpoint === 'ingest' ? ingest(body) : link(body));
      writes = result.catch(() => {});
      return result;
    }
    await writes;
    switch (endpoint) {
      case 'status':
        return { backend: 'static', patients: (await people()).size, library: session.get('')?.ledger.length || 0,
          pending: 0, unpublished: 0, python: false, extractions: { ...noJobs } };
      case 'directory': return directory(body);
      case 'chart': return { rows: (await chart(body.pid))?.rows || [] };
      case 'wiki': {
        const page = await chart(body.pid);
        return page?.info ? { ready: true, localGraph: page.graph, rows: page.rows } : { ready: false, pending: false };
      }
      case 'search': {
        if (typeof body.question !== 'string' || !body.question.trim() || body.question.length > 4096) throw Error('request');
        return body.pid === null ? cohort(body.question) : single(body.pid, body.question);
      }
      case 'extractions': return { items: [], counts: { ...noJobs }, next: '' };
      default: throw Error('unavailable');
    }
  }
  globalThis.StaticPortal = Object.freeze({ api, checkedExtraction });
})();
