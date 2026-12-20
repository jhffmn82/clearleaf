// Only the three published fictional histories can use the shared demo.
// Keep the originals separate from the mutable chart displayed in the tab.
(() => {
  'use strict';
  const histories = globalThis.ClearleafHistories;
  const cases = new Map([
    ['treatment',histories?.patient],['infection',histories?.infection],['atlas',histories?.atlas]
  ].filter(([,data]) => data).map(([id,data]) => [id,structuredClone(data)]));
  const endpoint = globalThis.ClearleafDemoEndpoint;
  const get = id => cases.has(id) ? structuredClone(cases.get(id)) : null;
  function hosted() {
    const page = globalThis.location;
    return page?.origin === 'https://jhffmn82.github.io' &&
      ['/clearleaf/','/clearleaf/index.html'].includes(page.pathname) &&
      typeof endpoint === 'string' && /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(endpoint);
  }

  const invalid = 'The question or sources do not match this sample chart. Reload the sample and try again.';
  const unavailable = 'The sample AI service is temporarily unavailable. Try again later or review the sources below.';
  const unverified = 'The answer failed citation or format checks. Review the sources below or try again.';
  function check(valid) { if (!valid) throw Error(invalid); }
  function checkActive(signal) {
    if (signal?.aborted) throw Object.assign(Error('The question was canceled.'),{name:'AbortError'});
  }

  function checkedRows(chart,question,state) {
    const {pid,documents} = chart;
    check(state?.scope === pid && state.question === question && Array.isArray(state.evidence) &&
      state.evidence.length > 0 && state.evidence.length <= 20);
    const seen = new Set();
    return Array.from(state.evidence,(row,i) => {
      const doc = documents.find(d => d.id === row?.source);
      check(doc && doc.pid === pid && !seen.has(doc.id));
      seen.add(doc.id);
      const belongs = x => x?.source === doc.id && x.id === doc.id && x.patient === pid &&
        (x.owner === undefined || x.owner === pid) && (x.type === undefined || x.type === doc.id.split('/')[0]) &&
        x.alias === 'P1' && x.version === doc.version &&
        x.kind === doc.kind && x.date === doc.date && (x.index === undefined || x.index === i);
      check(belongs(row) && row.text === doc.body);
      // The model sees the whole source. The citation opens a shorter
      // highlighted passage, which must be from the same source and patient.
      if (state.targets !== undefined) {
        const target = state.targets?.[i];
        check(row.index === i && belongs(target) && target.index === i &&
          target.start === row.start && target.end === row.end &&
          doc.sentences.some(s => s.start === row.start && s.end === row.end) &&
          target.text === doc.body.slice(row.start,row.end));
      }
      return {id:doc.id,alias:'P1',kind:doc.kind,date:doc.date,text:doc.body};
    });
  }

  async function answer(id,question,state,signal) {
    checkActive(signal);
    if (!hosted()) throw Error('Shared sample answers are available only on the published Clearleaf portal.');
    if (typeof question !== 'string' || !question.trim() || question.length > 480)
      throw Error('Enter a question of up to 480 characters.');
    const history = cases.get(id);
    check(history);
    const chart = NoteGraph.build([history.patient,...history.resources],{structured:true});
    const rows = checkedRows(chart,question,state);
    const sources = rows.map(row => row.id);
    let data;
    try {
      const timeout = AbortSignal.timeout(85000);
      // Apps Script accepts a simple POST and redirects to a one-use response.
      const response = await fetch(endpoint,{
        method:'POST',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
        headers:{'Content-Type':'text/plain;charset=UTF-8'},
        signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
        body:JSON.stringify({caseId:id,question,sources})
      });
      if (response.ok) data = await response.json();
    } catch {
      checkActive(signal);
      throw Error(unavailable);
    }
    checkActive(signal);
    check(hosted() && checkedRows(chart,question,state).every((row,i) => row.id === sources[i]) &&
      sources.length === state.evidence.length);
    if (data?.error === 'limit')
      throw Object.assign(Error('OpenRouter is limiting free requests. Try again later or review the sources below.'),{status:429});
    if (data?.error === 'invalid') throw Error(invalid);
    if (data?.error === 'unverified') throw Error(unverified);
    if (!data || data.error) throw Error(unavailable);
    try { return WikiAnswers.parse(data.answer,rows); }
    catch { throw Error(unverified); }
  }
  globalThis.SampleAccess = Object.freeze({get,hosted,answer});
})();
