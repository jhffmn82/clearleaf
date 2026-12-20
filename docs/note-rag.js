// Sentence retrieval for the patient and provider views. Only the parent
// document of a matching sentence can enter the answer context.
(() => {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  if (node) {
    require('./wiki-search.js');
    require('./note-graph.js');
    require('./measurements.js');
  }
  const LIMIT = 20, BUDGET = 60000;
  const check = ok => { if (!ok) throw Error('context'); };

  // Scores and highlights share the same UTF-16 offsets in the original
  // readable text. Never normalize or split that text a second time.
  function rows(graph) {
    check(typeof graph?.pid === 'string' && graph.pid && Array.isArray(graph.documents));
    const seen = new Set(), result = [];
    for (const doc of graph.documents) {
      check(doc?.pid === graph.pid && doc.version === 0 && typeof doc.id === 'string' &&
        doc.id && !seen.has(doc.id) && typeof doc.body === 'string' && Array.isArray(doc.sentences));
      seen.add(doc.id);
      let previous = 0;
      for (const {start, end} of doc.sentences) {
        check(Number.isInteger(start) && Number.isInteger(end) &&
          start >= previous && end > start && end <= doc.body.length);
        result.push({id:doc.id + '@' + start, kind:'chunk', pid:doc.pid, source:doc.id,
          text:doc.body.slice(start, end), start, end});
        previous = end;
      }
    }
    return result;
  }

  // Apply explicit calendar constraints before embedding. A month without a
  // year only identifies a single visit when the authorized chart agrees.
  // A note signed later can still belong to that visit via a FHIR reference.
  function patientWindow(graph,question,anchor) {
    const calendar=question.replace(/\bmay\b(?!\s+(?:\d|visit|appointment|encounter|admission|hospitali[sz]ation|stay)\b|\s+\d|\s*[,?.!]|$)/gi,(w,i,s)=>/\b(?:in|of|during|from|last|this|my)\s+$/i.test(s.slice(0,i))?w:'');
    const period=globalThis.Measurements?.period(calendar)||'';
    const allowed=anchor?new Set(NoteGraph.scope(graph,anchor)):null;
    const docs=graph.documents.filter(d=>!allowed||allowed.has(d.id));
    const visits=(graph.visits||[]).filter(v=>!allowed||allowed.has(v.id));
    const names='january february march april may june july august september october november december'.split(' ');
    const months=(calendar.toLowerCase().match(/[a-z]+/g)||[])
      .map(w=>names.findIndex(m=>m===w||m.slice(0,3)===w||w==='sept'&&m==='september')).filter(i=>i>=0);
    const simple=!/\b(?:before|after|since|between|through|until|prior to|earlier than|later than|from .* to )\b/i.test(question);
    const visit=simple && /\b(?:visit|appointment|encounter|admission|hospitalization|hospitalisation|stay)\b/i.test(question);
    const month=months.length===1 ? String(months[0]+1).padStart(2,'0'):'';
    let clip=docs,linked=new Set(),notice='';
    if(visit && (month||period.length>=7)){
      const matches=visits.filter(v=>v.status==='finished'&&v.date&&
        (period?v.date.startsWith(period):v.date.slice(5,7)===month));
      const dates=[...new Set(matches.map(v=>v.date))].sort();
      const last=/\b(?:last|latest|most recent|newest)\b/i.test(question);
      const first=/\b(?:first|earliest|oldest)\b/i.test(question);
      if(dates.length>1&&!last&&!first) {
        notice='More than one visit matches. Please include the full visit date, such as '+dates.at(-1)+'.';
        clip=[];
      }else if(matches.length){
        const date=first?dates[0]:dates.at(-1);
        linked=new Set(matches.filter(v=>v.date===date).map(v=>v.id));
        clip=docs.filter(d=>linked.has(d.id)||d.visits?.some(id=>linked.has(id)));
      }else{
        notice='I couldn’t find a completed visit for that date. Check your visit history or include a different date.';
        clip=[];
      }
    }else if(period)clip=docs.filter(d=>d.date?.startsWith(period));
    return {graph:{...graph,visits,documents:clip},linked,notice};
  }

  function validScores(values, length) {
    if (values?.length !== length) return false;
    for (let i = 0; i < length; i++) if (!Number.isFinite(values[i])) return false;
    return true;
  }

  // Expand the keyword query only. The BGE query, MiniLM and answer model
  // all use the patient's own words. Dates come from the source metadata.
  function intent(question) {
    const pressure = /\b(?:blood pressure|bp|systolic|diastolic)\b/i;
    const glucose = /\b(?:blood sugar|glucose)\b/i;
    const allergy = /\ballerg(?:y|ies|ic|ens?)\b/i;
    const medicine = /\b(?:meds?|medications?|medicines?|prescriptions?|prescribed|drugs?|pills?)\b/i;
    const useHistory = medicine.test(question) &&
      /\b(?:try|tried|take|taken|taking|took|start|stop|stopped|quit|discontinue)\b/i.test(question);
    const tests = globalThis.Measurements?.identities(question) || [];
    const terms = [question.replace(/\bblood (pressure|sugar)\b/gi, '$1'), ...tests];
    const targets = [];
    if (tests.length) {
      targets.push(doc => doc.kind === 'Observation' &&
        Measurements.identities(doc.title).some(name => tests.includes(name)));
      if (tests.includes('Hemoglobin A1c')) terms.push('A1c HbA1c');
    }
    for (const [pattern,words] of [[pressure,'pressure systolic diastolic'],[glucose,'glucose']]) {
      if (!pattern.test(question)) continue;
      terms.push(words);
      targets.push(doc => doc.kind === 'Observation' && pattern.test(doc.semanticText || doc.title));
    }
    if (allergy.test(question)) {
      terms.push('allergy allergies allergic');
      targets.push(doc => doc.id.startsWith('AllergyIntolerance/'));
    }
    if (/\b(?:ride|taxi|transportation|bus|transport|driver)\b/i.test(question))
      terms.push('transportation bus taxi driver ride drove travel');
    if (medicine.test(question)) {
      terms.push('medication prescription prescribed');
      if (useHistory) terms.push('took taking stopped discontinued picked');
      if (/\b(?:latest|most recent|last|newest|prescribed|prescriptions?)\b/i.test(question))
        targets.push(doc => doc.id.startsWith('MedicationRequest/'));
    }
    return {
      terms:terms.join(' ').replace(/\b(a|an|the|my|me|i|it|and|or|in|to|of|at|on|for|from|with|that|this|what|how|which|who|where|when|why|is|are|was|were|did|do|does|has|have|had|please|show|tell|chart|patient|latest|most|recent|last|documented|recorded|records?|notes?|describe|status|up|getting|mention)\b/gi, ' '),
      notes:/\b(?:which|what|find|show|search)\s+(?:(?:my|the|clinical|visit|all|progress)\s+)*notes?\b/i.test(question),
      useHistory,
      period:globalThis.Measurements?.period(question) || '',
      visitOrder:/\b(?:latest|most recent|last|newest)\s+(?:(?:completed|recorded|office|clinic|hospital|follow[- ]?up)\s+)?(?:visit|appointment|encounter)\b/i.test(question)?1:
        /\b(?:first|earliest|initial|oldest)\s+(?:(?:completed|recorded|office|clinic|hospital|follow[- ]?up)\s+)?(?:visit|appointment|encounter)\b/i.test(question)?-1:0,
      latest:/\b(?:latest|most recent|last|newest)\b/i.test(question),
      target:doc => doc.structured && targets.some(matches => matches(doc))
    };
  }

  // Keep both halves of a mixed question in contention for the reranker,
  // e.g. symptoms described in notes and a medication order. Each source
  // still needs its own matching term. Pure recency queries stay date-first.
  function shortlist(ranked, query) {
    const available = ranked.filter(r => r.doc.body.length <= BUDGET);
    if (query.latest || available.length <= LIMIT) return available.slice(0, LIMIT);
    const selected = new Set(available.slice(0, LIMIT - 4));
    for (const group of [r => r.target, r => r.doc.hasNote || !r.doc.structured]) {
      const hits = available.filter(r => group(r) && r.hits.some(h => h.keyword));
      for (const hit of hits.slice(0,2)) selected.add(hit);
    }
    for (const hit of available) {
      if (selected.size >= LIMIT) break;
      selected.add(hit);
    }
    return available.filter(hit => selected.has(hit));
  }

  // Reciprocal rank fusion uses independent sentence ranks. Cap each
  // input by distinct parents so a long note cannot fill all the slots.
  function fuse(records, query, vectors) {
    const candidates = new Map();
    // Only an explicit recency request takes precedence over relevance.
    // Otherwise a category like "prescriptions" can crowd out notes about
    // the symptoms and follow-up a mixed question also asks about.
    const priority = query.visitOrder
      ? (a,b) => Number(b.visit) - Number(a.visit) || (a.visit ? Number(!!b.doc.hasNote)-Number(!!a.doc.hasNote) : 0)
      : query.latest
      ? (a,b) => Number(b.target) - Number(a.target) ||
        (a.target ? (b.doc.date || '').localeCompare(a.doc.date || '') : 0)
      : () => 0;
    function collect(ordered, route) {
      const parents = new Set();
      let rank = 0;
      for (const row of ordered) {
        parents.add(row.doc);
        if (parents.size > LIMIT * 2) break;
        if (!candidates.has(row.doc)) candidates.set(row.doc, []);
        if (!row.rank) candidates.get(row.doc).push(row);
        row[route] = true;
        row.rank += 1 / (60 + ++rank);
      }
    }
    // The chronology of visits is independent of word overlap with a visit title.
    // Preserve the matching date's explicitly linked records before reranking.
    if(query.visitOrder)collect(records.filter(r=>r.visit).sort(priority),'chronology');
    const keywords = WikiSearch.keyword(query.terms, records);
    collect(query.latest ? keywords.sort(priority) : keywords, 'keyword');
    if (vectors) collect(records.filter(r => r.cosine >= 0.30)
      .sort((a,b) => priority(a,b) || b.cosine - a.cosine), 'semantic');

    const ranked = [];
    for (const [doc,hits] of candidates) {
      hits.sort((a,b) => b.rank - a.rank || b.cosine - a.cosine);
      ranked.push({doc, best:hits[0], hits:hits.slice(0,3), visit:hits[0].visit, target:hits[0].target});
    }
    return {ranked:ranked.sort((a,b) => priority(a,b) || b.best.rank - a.best.rank), priority};
  }

  async function retrieve({question, graphs, scores, rerank, signal, anchor, linked}) {
    signal?.throwIfAborted();
    check(Array.isArray(graphs) && (!anchor || graphs.length === 1));
    const charts = new Set(), records = [];
    const query = intent(question || '');
    if(linked?.size){check(graphs.length===1);query.visitOrder=1;query.period='';}
    let position = 0;
    for (const graph of graphs) {
      check(!charts.has(graph.pid));
      charts.add(graph.pid);
      const allowed = anchor ? new Set(NoteGraph.scope(graph, anchor)) : null;
      const visitIds=new Set(linked||[]);
      if(query.visitOrder&&!linked?.size){
        const visits=(graph.visits||[]).filter(v=>v.status==='finished' && v.date &&
          (!query.period||v.date.startsWith(query.period)) && (!allowed||allowed.has(v.id)));
        const dates=visits.map(v=>v.date).sort();
        const boundary=query.visitOrder>0 ? dates.at(-1) : dates[0];
        for(const v of visits)if(v.date===boundary)visitIds.add(v.id);
      }
      const docs = new Map();
      for (const doc of graph.documents) {
        if (allowed && !allowed.has(doc.id)) continue;
        if (query.visitOrder && doc.kind==='Encounter' && !visitIds.has(doc.id)) continue;
        if (query.period && !doc.date?.startsWith(query.period)) continue;
        // A bare encounter header can say "follow-up" without containing
        // any prose about the reason for the visit.
        if ((query.notes || query.useHistory) && doc.structured && !doc.hasNote && doc.kind === 'Encounter') continue;
        docs.set(doc.id, doc);
      }
      // Preserve original score positions across procedure and date filters.
      for (const row of rows(graph)) {
        const index = position++, doc = docs.get(row.source);
        if (!doc || !row.text.trim()) continue;
        row.doc = doc;
        row.cosine = scores?.[index] ?? 0;
        row.rank = 0;
        row.visit = visitIds.has(doc.id) || (doc.visits||[]).some(v=>visitIds.has(v));
        row.target = row.visit || !!query.target(doc);
        records.push(row);
      }
    }
    const evidence = [];
    let reranked = false, omitted = 0;
    if (!question?.trim() || !records.length) return {evidence, reranked, omitted};

    const {ranked, priority} = fuse(records, query, validScores(scores, position));
    const seeds = shortlist(ranked, query);
    omitted = ranked.length - seeds.length;
    // Snapshot just the selected source strings before the asynchronous model call.
    for (const seed of seeds) seed.doc = {...seed.doc};
    if (seeds.length && rerank) {
      try {
        // Supply neighboring evidence to the cross-encoder. A short stop
        // reason can refer back to a medicine with only the word "it".
        const passages = seeds.map(({doc,best,hits}) => {
          const context = hits.filter(h => h === best || h.keyword || h.cosine >= best.cosine - 0.04)
            .sort((a,b) => a.start-b.start).map(h => h.text).join(' ');
          return [[doc.date,doc.kind,doc.title].filter(Boolean).join(' · '),
            context.length <= 900 ? context : best.text].filter(Boolean).join('\n');
        });
        const logits = await rerank(question, passages, signal);
        signal?.throwIfAborted();
        if (validScores(logits, seeds.length)) {
          seeds.forEach((doc,i) => { doc.logit = logits[i]; });
          seeds.sort((a,b) => priority(a,b) || b.logit - a.logit);
          reranked = true;
        }
      } catch (error) {
        signal?.throwIfAborted();
        if (error?.name === 'AbortError') throw error;
        // The initial ordering remains usable when MiniLM is unavailable.
      }
    }
    const aliases = new Map();
    let remaining = BUDGET;
    for (const {doc, best, hits, logit} of seeds) {
      // MiniLM scores are logits. Keep weak and conflicting evidence, but
      // leave out very low-scoring semantic guesses unrelated to the question.
      if (!best.keyword && !best.target && reranked && logit < -10.5) continue;
      if (doc.body.length > remaining) { omitted++; continue; }
      remaining -= doc.body.length;
      if (!aliases.has(doc.pid)) aliases.set(doc.pid, 'P' + (aliases.size + 1));
      const matches = hits.filter(h => h === best || h.keyword || h.cosine >= best.cosine - 0.04)
        .map(({start,end}) => ({start,end}));
      const via = best.chronology ? 'Encounter reference' : best.keyword ? best.semantic ? 'Keyword + semantic' : 'Keyword' : 'Semantic';
      evidence.push({alias:aliases.get(doc.pid), patient:doc.pid, source:doc.id, id:doc.id,
        version:doc.version, date:doc.date, kind:doc.kind, title:doc.title, text:doc.body,
        structured:!!doc.structured, start:best.start, end:best.end, matches, via});
    }
    return {evidence, reranked, omitted};
  }

  globalThis.NoteRAG = Object.freeze({rows, retrieve, patientWindow});
  if (node) module.exports = globalThis.NoteRAG;
})();
