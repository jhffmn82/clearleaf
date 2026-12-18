// Browser adaptation of jhffmn82/threadatlas, threadatlas_memory/retrieval.py
// and config.py. Each call receives one patient's records and optional BGE
// similarities in the same order. No document, model or index lives globally.
(() => {
  'use strict';
  const HITS = 40, RRF_K = 60, FRONTIER = 20, PER_EDGE = 10, HOPS = 2, DISCOUNT = 0.8;
  const byName = (a, b) => a === b ? 0 : a < b ? -1 : 1;
  const ranked = (rows, scores) => [...rows].sort((a, b) =>
    scores.get(b) - scores.get(a) || byName(a.id, b.id));

  // Match words literally, so punctuation cannot become search operators.
  function words(text) {
    return String(text ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
      .match(/[\p{L}\p{N}_]+/gu) || [];
  }

  // Single-column BM25 in memory, using the SQLite FTS5 constants and
  // positive IDF floor. Larger scores are better here. https://sqlite.org/fts5.html
  function bm25(query, records) {
    const scores = new Map();
    if (!query.length || !records.length) return scores;
    const df = new Map(query.map(term => [term, 0]));
    const matches = [];
    let length = 0;
    for (const record of records) {
      const tokens = words(record.text);
      length += tokens.length;
      const counts = new Map();
      for (const term of tokens) {
        if (df.has(term)) counts.set(term, (counts.get(term) || 0) + 1);
      }
      if (!counts.size) continue;
      for (const term of counts.keys()) df.set(term, df.get(term) + 1);
      matches.push({ record, size: tokens.length, counts });
    }
    const idf = new Map();
    for (const [term, n] of df) {
      const weight = Math.log((records.length - n + 0.5) / (n + 0.5));
      idf.set(term, weight > 0 ? weight : 1e-6);
    }
    const average = length / records.length;
    for (const { record, size, counts } of matches) {
      const norm = 1.2 * (0.25 + 0.75 * size / average);
      let score = 0;
      for (const term of query) {
        const f = counts.get(term);
        if (f) score += idf.get(term) * 2.2 * f / (f + norm);
      }
      scores.set(record, score);
    }
    return scores;
  }

  // Instant keyword search has no graph expansion or packet size limit.
  function keyword(question, records) {
    const scores = bm25(words(question), records);
    return ranked(scores.keys(), scores);
  }

  // The graph supplies its own third ranking. Each edge gets a separate
  // allowance, and a direct hit keeps its original reciprocal rank score.
  function walk(records, similarity, pool, via) {
    const ids = new Map(records.map(r => [r.id, r]));
    const walked = new Map();
    let frontier = ranked(pool.keys(), pool).slice(0, FRONTIER);
    for (let hop = 1; hop <= HOPS && frontier.length; hop++) {
      const reached = new Map();
      for (const origin of frontier) {
        for (const edge of Object.values(origin.edges || {})) {
          const targets = new Set();
          for (const id of edge) {
            const target = ids.get(id);
            if (target && target !== origin) targets.add(target);
          }
          for (const target of ranked(targets, similarity).slice(0, PER_EDGE)) {
            if (pool.has(target)) continue;
            const value = similarity.get(target) * DISCOUNT ** hop;
            if (walked.has(target) && walked.get(target) >= value) continue;
            walked.set(target, value);
            reached.set(target, value);
            via.set(target, hop === 1 ? '1 hop' : '2 hops');
          }
        }
      }
      frontier = ranked(reached.keys(), reached).slice(0, FRONTIER);
    }
    ranked(walked.keys(), walked).forEach((r, index) => {
      pool.set(r, 1 / (RRF_K + index + 1) + 1e-12 * similarity.get(r));
    });
  }

  // The graph builder supplies bundle IDs. A bundle's strongest member sets
  // its score and route. Apply the count limit only after collecting members.
  function pack(pool, via, limit) {
    const bundles = new Map();
    for (const r of ranked(pool.keys(), pool)) {
      const bundle = r.bundle ?? r.id;
      if (!bundles.has(bundle)) {
        bundles.set(bundle, { score: pool.get(r), bundle, items: [], via: via.get(r) });
      }
      bundles.get(bundle).items.push(r);
    }
    return [...bundles.values()].slice(0, limit);
  }

  function retrieve(question, records, vectorScores, limit = 19, candidates = HITS) {
    const query = words(question);
    if (!query.length || !records.length || !(limit > 0)) return [];
    const lexical = bm25(query, records);
    const matches = ranked(lexical.keys(), lexical).slice(0, candidates);
    const pool = new Map(), via = new Map();
    const semantic = vectorScores?.length === records.length &&
      records.every((_, i) => Number.isFinite(vectorScores[i]));
    const similarity = new Map();
    if (semantic) {
      records.forEach((r, i) => similarity.set(r, vectorScores[i]));
      ranked(records, similarity).slice(0, candidates).forEach((r, i) => {
        pool.set(r, 1 / (RRF_K + i + 1));
        via.set(r, 'Semantic');
      });
    }
    matches.forEach((r, i) => {
      via.set(r, pool.has(r) ? 'Keyword + semantic' : 'Keyword');
      pool.set(r, (pool.get(r) || 0) + 1 / (RRF_K + i + 1));
    });
    // Without vectors, keep only literal hits. The graph walk needs actual
    // similarities to decide which neighbors deserve a place in the packet.
    if (semantic) {
      for (const [r, score] of pool) pool.set(r, score + 1e-12 * similarity.get(r));
      walk(records, similarity, pool, via);
    }
    return pack(pool, via, limit);
  }

  function rank(question,records,scores,limit=19,candidates=HITS){
    const terms=question.replace(/\b(how|has|my|the|was|is|does|did|are|do|a|an|and|this|what|when|where|that|i|me|have|there|were|please|show|for|of|in|to)\b/gi,' ').trim()||question;
    return {packets:retrieve(terms,records,scores,limit,candidates),direct:new Set(keyword(terms,records))};
  }
  globalThis.WikiSearch = Object.freeze({ keyword, retrieve, rank });
})();
