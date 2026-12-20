(() => {
  'use strict';
  // Slice the original text with the exact UTF-16 offsets used by retrieval.
  // Keep all note content as text nodes, including markup in the source.
  function fragments(text,matches=[],preview=false) {
    const spans = [...matches].sort((a,b) => a.start-b.start);
    const start = preview ? Math.max(0,(spans[0]?.start || 0)-70) : 0;
    const end = preview ? Math.min(text.length,start+360) : text.length;
    const parts = [];
    if (start) parts.push({text:'…'});
    let pos = start;
    for (const span of spans) {
      if (span.end <= pos || span.start >= end) continue;
      if (pos < span.start) parts.push({text:text.slice(pos,span.start)});
      parts.push({text:text.slice(Math.max(pos,span.start),Math.min(end,span.end)),mark:true});
      pos = Math.min(end,span.end);
    }
    if (pos < end) parts.push({text:text.slice(pos,end)});
    if (end < text.length) parts.push({text:'…'});
    return parts;
  }
  // Used both by the loopback server and the in-tab demo. Resolve against
  // the entire directory before ranking, never against the top search hits.
  function patientRouter(directory) {
    const tokens = text => [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map(m => ({
      word:m[0].normalize('NFD').replace(/\p{M}/gu,'').toLowerCase(),start:m.index,end:m.index+m[0].length
    }));
    const names = new Map();
    for (const {pid,name} of directory) {
      const words = tokens(name || '').map(t => t.word);
      if (words.length < 2) continue;
      if (!names.has(words[0])) names.set(words[0],[]);
      names.get(words[0]).push({words,pid,name});
    }
    return (question,pid='') => {
      const parts = tokens(question), hits = [];
      parts.forEach(({word,start},i) => {
        for (const person of names.get(word) || []) {
          if (person.words.every((w,j) => parts[i+j]?.word === w))
            hits.push({...person,start,end:parts[i+person.words.length-1].end});
        }
      });
      const normalized = parts.map(p => p.word).join(' ');
      const cohort = /\b(?:patients|people|cohort|population|everyone|everybody|others|all charts|across charts|anyone else)\b/.test(normalized);
      const lookup = normalized.match(/\b(?:tell me (?:more )?about|who is(?! \w+ing\b)|what do you know about|(?:patient|person) named|(?:chart|records?) for|(?:summary|overview) of) (.+)/)?.[1];
      const stop = error => ({error,evidence:[]});
      if (!hits.length) {
        // A person lookup that fails must not degrade into similarity search.
        const group = /^(?:(?:all|my|the|these|other|our) )*(?:patients|people|cohort|population|everyone|everybody)\b/.test(lookup);
        const selected = pid && /^(?:his|her|their|this patient|the patient|the selected patient)\b/.test(lookup);
        if (lookup && !group && !selected && (!cohort || /\b(?:or|and|with other|versus|vs|compared?)\b/.test(lookup)))
          return stop('unknown_patient');
        if (pid && cohort) return stop('mixed_scope');
        return {pid,question};
      }
      const person = hits[0];
      if (hits.some(h => h.pid !== person.pid)) return stop('ambiguous_patient');
      if (pid && pid !== person.pid) return stop('different_patient');
      if (cohort || /\b(?:versus|vs|compared? (?:to|with)|everyone else)\b/i.test(question))
        return stop('mixed_scope');
      let query = question;
      for (const {start,end} of hits.reverse()) query = query.slice(0,start)+'this patient'+query.slice(end);
      if (/\b(?:or|and)\s+this patient\b|\bthis patient\s+(?:or|and)\s+(?!(?:his|her|their|the|what|when|why|how|which|whether|show|list|summarize)\b)\p{L}+\s+\p{L}+/iu.test(query))
        return stop('ambiguous_patient');
      if (/^(?:please\s+)?(?:(?:tell me (?:more )?about|who is|what do you know about|what can you tell me about|summarize|(?:give me )?(?:a )?(?:summary|overview) of)\s+)?(?:patient\s+)?this patient(?:['’]s (?:chart|history|records))?[\s.?!]*$/i.test(query))
        query = 'Summarize this patient’s documented clinical history, including symptoms, conditions, medications, procedures, test results and follow-up. Mention gaps in the selected evidence.';
      return {pid:person.pid,name:person.name,question:query};
    };
  }
  // The hosted page has its own in-tab corpus. No SMART client, local
  // directory route, upload or persisted chart can feed these examples.
  function createDemo(histories,score,rerank) {
    const charts = [histories.patient,histories.atlas,histories.infection,...histories.population]
      .map(({patient,resources}) => ({
        ...NoteGraph.build([patient,...resources],{structured:true}),name:patient.name[0].text
      })).sort((a,b) => a.name.localeCompare(b.name));
    const byId = new Map(charts.map(g => [g.pid,g]));
    const resolve = patientRouter(charts);
    return async (action,{pid,question,q='',offset=0},signal,key) => {
      signal.throwIfAborted();
      if (action === 'directory') {
        const terms = q.toLowerCase().split(/\s+/);
        const found = charts.filter(g => terms.every(term => g.name.toLowerCase().includes(term)));
        return {total:found.length,items:found.slice(offset,offset+30)
          .map(g => ({pid:g.pid,name:g.name,documents:g.documents.length}))};
      }
      if (pid !== '' && !byId.has(pid)) throw Error('unavailable');
      if (action === 'chart' && pid) return byId.get(pid);
      if (action !== 'search' && action !== 'ask') throw Error('unavailable');
      const route = resolve(question,pid);
      if (route.error) return route;
      ({pid,question} = route);
      const graphs = pid ? [byId.get(pid)] : charts;
      const rows = graphs.flatMap(g => NoteGraph.embeddingRows(g,NoteRAG.rows(g)));
      let scores = null;
      if (rows.length) try { scores = await score(question,rows,signal); } catch {}
      signal.throwIfAborted();
      const result = await NoteRAG.retrieve({question,graphs,scores,rerank,signal});
      signal.throwIfAborted();
      result.semantic = !!scores;
      result.scope = pid;
      result.scopeName = route.name;
      const aliases = new Map();
      for (const row of result.evidence) {
        const graph = byId.get(row.patient);
        const record = graph?.documents.find(d => d.id === row.source);
        if (!aliases.has(row.patient)) aliases.set(row.patient,'P'+(aliases.size+1));
        if (!record || (pid && row.patient !== pid) || row.alias !== aliases.get(row.patient) ||
          record.pid !== row.patient || record.version !== row.version || record.body !== row.text ||
          record.kind !== row.kind || record.date !== row.date) throw Error('stale');
        row.name = graph.name;
      }
      if (action === 'ask' && result.evidence.length) {
        if (!key?.trim()) return {...result,error:'credentials'};
        try { result.claims = await WikiAnswers.ask(question,result.evidence,key,signal); }
        catch (error) { result.error = error?.status === 429 ? 'rate_limit' : 'answer'; }
      }
      return result;
    };
  }
  if (typeof module !== 'undefined') { module.exports = {fragments,createDemo,patientRouter}; return; }

  const $ = id => document.getElementById(id);
  const hosted = !document.body.hasAttribute('data-local');
  if (!hosted) {
    $('home').hidden = true;
    $('mode').textContent = 'Local demo · Read-only · Fictional patients';
  }
  let demo, runtime;
  async function loadDemo() {
    await Promise.all(['histories','patient-scope','extra-fhir','source-body','measurements','wiki-search',
      'wiki-vectors','reranker','note-graph','note-rag','answers'].map(name => import('./'+name+'.js?v=f61bdfe')));
    return createDemo(ClearleafHistories,async (question,rows,signal) => {
      // ONNX Runtime is shipped as a classic script. Both models load their
      // weights from this site only when someone searches these examples.
      runtime ??= new Promise((resolve,reject) => {
        const script = document.createElement('script');
        script.src = './vendor/ort.wasm.min.js';
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      await runtime;
      signal.throwIfAborted();
      return WikiVectors.score(question,rows,(done,total) => {
        if (!signal.aborted) $('status').textContent = 'Indexing records in this tab… '+done+' of '+total;
      });
    },PatientReranker.score);
  }
  function el(tag,text,cls) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function button(label,action,cls='inline') {
    const node = el('button',label,cls);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  function renderText(parent,row,preview=false) {
    const parts = fragments(row.text ?? row.body,row.matches,preview);
    parent.replaceChildren(...parts.map(p => p.mark ? el('mark',p.text) : p.text));
  }
  function why(via) {
    return ({
      Keyword:'Keyword match · Words from your question appear in the passage.',
      Semantic:'Semantic match · This passage is similar in meaning to your question.',
      'Keyword + semantic':'Keyword and semantic match · Both wording and meaning contributed.',
      Linked:'Related record · Linked to a match for the same patient.'
    })[via] || via || '';
  }
  const title = row => row.title || row.kind || 'Clinical record';
  const label = row => [row.name || row.patient,row.kind,row.date].filter(Boolean).join(' · ');
  function show(row) {
    $('byline').textContent = label(row);
    $('source-title').textContent = title(row);
    $('match').textContent = why(row.via);
    renderText($('note'),row);
    $('source').showModal();
    $('source').scrollTop = 0;
    $('note').querySelector('mark')?.scrollIntoView({block:'center'});
  }
  $('close').onclick = () => $('source').close();

  async function post(action,body,signal,key) {
    if (hosted) {
      demo ??= loadDemo();
      return (await demo)(action,body,signal,key);
    }
    const response = await fetch('/api/provider/'+action,{
      method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',
      cache:'no-store',redirect:'error',signal,body:JSON.stringify(body)
    });
    if (!response.ok) throw Error(response.status === 409 ? 'stale' : 'unavailable');
    return response.json();
  }

  let pid = '', offset = 0, filter = '', canAsk = false, active, listRequest;
  function busy(on) {
    $('ask').disabled = on || !canAsk;
    $('find').disabled = on;
    $('cancel').hidden = !on;
    $('question').readOnly = on;
  }
  function resetResults() {
    active?.abort();
    active = null;
    busy(false);
    $('results').hidden = true;
    $('results').replaceChildren();
    $('status').textContent = '';
  }
  $('cancel').onclick = resetResults;

  async function list(patient='') {
    const controller = new AbortController();
    listRequest?.abort();
    listRequest = controller;
    $('list').textContent = 'Loading…';
    $('pages').hidden = true;
    try {
      const data = await (patient
        ? post('chart',{pid:patient},controller.signal)
        : post('directory',{q:filter,offset},controller.signal));
      if (controller.signal.aborted) return;
      const nodes = [];
      if (patient) {
        $('scope').textContent = data.name || patient;
        $('scope-info').textContent = 'Searching only this patient’s clinical notes and structured records.';
        const docs = [...data.documents].sort((a,b) => (b.date || '').localeCompare(a.date || ''));
        for (const note of docs) {
          const row = el('div','','provider-row provider-item');
          row.append(button(title(note), () => show({...note,name:data.name})),el('small',[note.kind,note.date].filter(Boolean).join(' · ')));
          nodes.push(row);
        }
      } else {
        const {total,items} = data;
        canAsk = hosted || data.keySaved;
        $('key').hidden = canAsk;
        $('ask').disabled = !!active || !canAsk;
        for (const item of items) {
          const row = el('div','','provider-row provider-item');
          row.append(button(item.name || item.pid, () => scope(item.pid)),
            el('small',item.documents + (item.documents === 1 ? ' record' : ' records')));
          nodes.push(row);
        }
        $('range').textContent = (offset+1)+'–'+(offset+items.length)+' of '+total;
        $('previous').disabled = offset === 0;
        $('next').disabled = offset+items.length >= total;
        $('pages').hidden = offset === 0 && $('next').disabled;
        $('list-title').textContent = 'Patients ('+total.toLocaleString()+')';
      }
      $('list').replaceChildren(...(nodes.length ? nodes :
        [el('p', patient ? 'No records available.' : 'No patients found.','muted')]));
    } catch {
      if (!controller.signal.aborted) $('list').replaceChildren(
        el('p',hosted ? 'Could not load the fictional records. Refresh the page and try again.' :
          'Could not open the local records. Check the provider server.'),
        button('Try again',() => list(patient)));
    }
  }
  function scope(patient,name) {
    if (!name) resetResults();
    pid = patient;
    $('all').hidden = !pid;
    $('filter').hidden = !!pid;
    $('scope').textContent = name || (pid ? 'One patient' : 'All patients');
    $('scope-info').textContent = pid ? 'Searching only this patient’s clinical notes and structured records.' : 'Search clinical notes and structured records across the patient list.';
    $('list-title').textContent = pid ? 'Patient records' : 'Patients';
    list(pid);
    window.scrollTo(0,0);
    $('question').focus({preventScroll:true});
  }
  $('all').onclick = () => scope('');
  $('filter').onsubmit = event => {
    event.preventDefault();
    filter = $('name').value.trim();
    offset = 0;
    list();
  };
  $('name').oninput = () => {
    if (!$('name').value && filter) { offset=0; filter=''; list(); }
  };
  function page(delta) {
    offset = Math.max(0,offset+delta);
    list();
    $('list-title').scrollIntoView({block:'start'});
  }
  $('previous').onclick = () => page(-30);
  $('next').onclick = () => page(30);

  function results({evidence,claims,reranked,omitted,error,semantic},question) {
    const box = $('results');
    const clear = button('Clear results',resetResults);
    const top = el('div','','provider-row');
    top.append(el('h2',claims ? 'Agent answer' : 'Evidence'),clear);
    box.append(top,el('p',question,'muted'));
    box.hidden = false;
    if (!evidence.length) {
      box.append(el('p','No matching records found. Try a different phrase.'));
      return;
    }
    if (error) {
      box.append(el('p',({
        credentials:hosted ? 'Enter your one-time OpenRouter key to ask the agent.' :
          'The saved OpenRouter key is unavailable. You can still read the records below.',
        rate_limit:'OpenRouter is rate limited. Review the evidence below or try again later.'
      })[error] || 'A verified answer was unavailable. Review the matching records below.','notice'));
    }
    if (claims) {
      if (!claims.length) box.append(el('p','The agent could not support an answer with these records.'));
      for (const claim of claims) {
        const line = el('div','','claim');
        const first = evidence[claim.sources[0]-1];
        if (!pid) line.append(button(first.name || first.patient,() => scope(first.patient)));
        const text = el('p',claim.text);
        for (const i of claim.sources) {
          const cite = button('['+i+']',() => show(evidence[i-1]),'reference');
          cite.setAttribute('aria-label','Read source '+i);
          text.append(' ',cite);
        }
        line.append(text);
        box.append(line);
      }
      box.append(el('h3','Evidence'));
    }
    const info = [evidence.length+(evidence.length === 1 ? ' record' : ' records'),
      semantic === false ? 'Keyword search only' : '',reranked ? 'Reranked by relevance' : 'Retrieval order',
      omitted ? omitted+' omitted' : '', !pid ? 'Ranked matches may cover only part of the patient list.' : ''];
    box.append(el('small',info.filter(Boolean).join(' · ')));
    evidence.forEach((row,index) => {
      const item = el('article','','provider-item');
      const head = el('div','','provider-row');
      head.append(button('['+(index+1)+'] '+title(row),() => show(row)),el('small',[row.kind,row.date].filter(Boolean).join(' · ')));
      item.append(head);
      if (!pid) item.append(button(row.name || row.patient,() => scope(row.patient)));
      const passage = el('p');
      renderText(passage,row,true);
      item.append(passage,el('small',why(row.via)),button('Read full record',() => show(row)));
      box.append(item);
    });
  }
  async function run(ask,key) {
    const question = $('question').value.trim();
    if (active || !question) return;
    resetResults();
    const controller = active = new AbortController();
    busy(true);
    $('status').textContent = (ask ? 'Finding records and asking the agent…' : 'Finding records…') +
      ' Indexing can take time on the first search.';
    try {
      const data = await post(ask ? 'ask' : 'search',{pid,question},controller.signal,key);
      if (controller.signal.aborted) return;
      const notice = {
        unknown_patient:'No exact patient name matched. Check the full name or select a patient from the list.',
        ambiguous_patient:'The question does not identify just one patient. Choose a single chart and ask again.',
        different_patient:'That name differs from the selected chart. Return to All patients to choose another chart.',
        mixed_scope:'Ask about one named patient or the group in separate questions.'
      }[data.error];
      if (notice) { $('status').textContent = notice; return; }
      if (data.scope && data.scope !== pid) scope(data.scope,data.scopeName);
      $('status').textContent = '';
      results(data,question);
    } catch (error) {
      if (!controller.signal.aborted) $('status').textContent = error.message === 'stale'
        ? 'The records changed. Please run the search again.'
        : hosted ? 'Could not search the fictional records. Reload the page and try again.'
          : 'Unable to search the local records. Check the provider server and try again.';
    } finally {
      if (active === controller) { active=null; busy(false); }
    }
  }
  $('query').onsubmit = event => {
    event.preventDefault();
    if (active || !$('question').value.trim()) return;
    const ask = event.submitter === $('ask');
    if (ask && hosted) {
      $('agent').showModal();
      $('token').focus();
    } else run(ask);
  };
  $('dismiss').onclick = () => $('agent').close();
  $('agent').onclose = () => { $('token').value = ''; };
  $('confirm').onsubmit = event => {
    event.preventDefault();
    if (!hosted || !$('agent').open) return;
    const key = $('token').value.trim();
    $('token').value = '';
    $('agent').close();
    if (key) run(true,key);
  };
  window.addEventListener('pagehide',() => {
    $('token').value = '';
    active?.abort();
    if (hosted) globalThis.WikiVectors?.clear();
  });
  list();
})();
