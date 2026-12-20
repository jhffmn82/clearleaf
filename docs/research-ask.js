// Shared by the public aggregate page and the optional loopback relay.
// A question selects a finite plan. Neither user prose nor SQL goes to the model.
(() => {
  'use strict';
  const fields=['kind','source','category','period'];
  const labels={kind:'indexed kind',source:'FHIR source type',category:'fact category',period:'evidence period'};
  const kinds={fact:'Fact',cell:'Visit narrative',chunk:'Source passage',abstract:'Chart abstract'};
  const examples=[
    'How many patients have medication facts?',
    'Which category has the most facts?',
    'Show results by source in 2020–2026',
    'Compare source passages by period'
  ];
  const unsupported='This snapshot supports counts by indexed kind, FHIR source type, fact category and evidence period. It cannot filter by diagnosis, individual drug, demographics or patient text. Try an example or use the filters below.';
  const periods='Use an entire evidence period, such as 2010–2019 or 2020–2026. Individual years and custom ranges are unavailable.';
  const plain=x=>x && typeof x==='object' && !Array.isArray(x);
  function validate(plan,api){
    if(!plain(plan)||Object.keys(plan).length!==4||
       !['filters','group','metric','rank'].every(k=>Object.hasOwn(plan,k))||
       !plain(plan.filters)||!['',...fields].includes(plan.group)||
       !['rows','patients'].includes(plan.metric)||!['count','most','fewest'].includes(plan.rank)||
       (!plan.group&&plan.rank!=='count'))throw Error(unsupported);
    const filters={};
    for(const [field,value] of Object.entries(plan.filters)){
      if(!fields.includes(field)||!api.options[field].includes(value)||!value)throw Error(unsupported);
      filters[field]=value;
    }
    if(filters.category&&filters.kind!=='fact')throw Error(unsupported);
    return {filters,group:plan.group,metric:plan.metric,rank:plan.rank};
  }

  function interpret(input,api){
    if(typeof input!=='string'||!input.trim()||input.length>240)throw Error(unsupported);
    let q=input.trim().replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()
      .replace(/[?!.,]/g,' ').replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
    q=q.replace(/\bat least (?:one|1)\b/g,' ').replace(/\bfull (?:database|dataset|cohort|snapshot)\b/g,'cohort')
      .replace(/\b(?:are |is )?represented in\b/g,'in');
    if(/^(?:which|who|list|identify|name|show(?: me)?) (?:(?:the|all|individual) )*(?:patients?|people)\b/.test(q))
      throw Error('Only aggregate counts are available. Ask how many patients match a category.');
    const filters={};
    let group='';
    function set(field,value){
      if(filters[field]&&filters[field]!==value)throw Error('Select one value per filter. Use “by category” or “by period” to compare groups.');
      filters[field]=value;
    }
    function groupBy(field){
      if(group&&group!==field)throw Error('Group these counts by one dimension at a time.');
      group=field;
    }
    const most=/\b(most|highest|largest|top)\b/.test(q), least=/\b(fewest|lowest|smallest|least)\b/.test(q);
    if(most&&least)throw Error('Ask for the highest or the lowest count separately.');
    const rank=most?'most':least?'fewest':'count';
    // Remove only phrases that have a precise interpretation. Unconsumed
    // words (including disease names and qualifiers) invalidate the query.
    q=q.replace(/\b(?:source |text )passages?\b/g,'passages');
    q=q.replace(/\b(?:broken down by|grouped by|group by|by|for each|per|which|what|compare|rank|each|across|all|different|top)\s+(?:the\s+)?(?:(?:fhir |resource )?source(?: types?)?s?|(?:fhir )?resource types?|(?:indexed |record |index )?kinds?|(?:fact )?categor(?:y|ies)|(?:evidence |time )?(?:periods?|year bands?|date bands?))\b/g,phrase=>{
      groupBy(/categor/.test(phrase)?'category':/kind/.test(phrase)?'kind':/period|band/.test(phrase)?'period':'source');
      return ' ';
    });
    q=q.replace(/\b(?:between )?(\d{4})\s*(?:-|and|to|through)\s*(\d{4})\b/g,(_,a,b)=>{
      const value=a+'–'+b;
      if(!api.options.period.includes(value))throw Error(periods);
      set('period',value);return ' ';
    });
    q=q.replace(/\bunclassified\b/g,()=>{set('period','Unclassified');return ' ';});
    q=q.replace(new RegExp('\\b(?:all )?'+api.charts+' (?:charts|patients)\\b','g'),' charts ');
    if(/\d/.test(q))throw Error(periods);
    const patientCount=/\b(?:patients?|people|charts?)\b/.test(q.replace(/\b(?:chart abstracts?|fhir patient|(?:across|for) (?:all )?(?:patients|charts))\b/g,''));
    // Recognize FHIR names both as DiagnosticReport and diagnostic reports.
    // Category names take precedence unless the FHIR source is named explicitly.
    for(const type of [...api.options.source].sort((a,b)=>b.length-a.length)){
      if(!/^[A-Za-z]+$/.test(type))continue;
      const words=type.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase();
      const prefix=/^(Patient|Condition|Immunization|Procedure|CarePlan|List)$/.test(type)?'fhir ':'(?:fhir )?';
      const pattern=new RegExp('\\b'+prefix+'(?:'+words+'|'+type.toLowerCase()+')s?\\b','g');
      q=q.replace(pattern,()=>{set('source',type);return ' ';});
    }
    const patterns=[
      ['kind','cell',/\b(?:(?:encounter |visit )?narratives?|cells?)\b/g],
      ['kind','chunk',/\b(?:(?:source |text )?passages?|chunks?)\b/g],
      ['kind','abstract',/\b(?:chart )?abstracts?\b/g],
      ['kind','fact',/\bfacts?\b/g],
      ['category','medications',/\bmedications?\b/g],
      ['category','results',/\bresults?(?: and vitals)?\b/g],
      ['category','allergies',/\ballerg(?:y|ies)\b/g],
      ['category','care',/\bcare(?: plans?)?\b/g],
      ['category','conditions',/\bconditions?\b/g],
      ['category','procedures',/\bprocedures?\b/g],
      ['category','immunizations',/\bimmunizations?\b/g],
      ['category','notes',/\b(?:other )?notes?\b/g]
    ];
    for(const [field,value,pattern] of patterns)q=q.replace(pattern,()=>{set(field,value);return ' ';});
    if(filters.category||group==='category')set('kind','fact');
    if(!group&&rank!=='count')throw Error('Choose a grouping for the comparison, such as “Which category has the most facts?”');
    const remainder=q.replace(/\b(?:how|many|does|are|is|do|the|a|an|which|what|there|please|show|me|give|total|number|of|count|counts|compare|rank|have|has|with|contain|contains|containing|include|includes|including|from|in|across|on|for|by|during|all|entire|whole|db|database|snapshot|dataset|cohort|indexed|index|recorded|distinct|unique|patients?|people|charts?|rows?|records?|most|highest|largest|top|fewest|lowest|smallest|least)\b/g,'').trim();
    if(remainder||(!group&&!Object.keys(filters).length&&!/\b(?:patients?|charts?|people|records?|rows?)\b/.test(q)))throw Error(unsupported);
    return validate({filters,group,metric:patientCount?'patients':'rows',rank},api);
  }

  function resolve(plan,api){
    const selected=validate(plan,api);
    const {filters,group,metric,rank}=selected;
    const data=api.query(filters,group||'source');
    const scope=fields.filter(k=>filters[k]).map(k=>labels[k]+' = '+filters[k]).join(', ')||'All indexed records';
    const quantity=metric==='patients'?'distinct patients':'indexed rows';
    const question=rank==='count'?'Count '+quantity+(group?' by '+labels[group]:'')+'.':
      'Which '+labels[group]+' has the '+rank+' '+quantity+'?';
    function item(label,row){
      if(!Number.isSafeInteger(row.rows)||row.rows<0||!Number.isSafeInteger(row.patients)||
        row.patients<0||row.patients>row.rows||row.patients>api.charts)throw Error('Invalid aggregate counts.');
      return {label,rows:row.rows,patients:row.patients};
    }
    const evidence=[item('All matches',data)];
    if(group)for(const row of data.groups){
      if(!api.options[group].includes(row.value)&&!(group==='category'&&row.value==='-'))throw Error('Unknown aggregate group.');
      const label=group==='kind'?kinds[row.value]:row.value==='-'?'Outside facts':row.value;
      evidence.push(item(label,row));
    }
    return {plan:selected,scope,question,evidence,sql:data.sql,groupSQL:group?data.groupSQL:''};
  }

  const system=[
    'Answer the normalized question using only the numbered aggregate rows from a fictional chart index.',
    'Return JSON only, {"claims":[{"text":"One short sentence with a count.","sources":[1]}]}.',
    'Use one to five claims. Cite the one-based source row numbers for each claim. Never put citations inside text.',
    'Give the requested metric as digits copied from its row. Do not write number words, compute new numbers or use percentages.',
    'Row 1 is the total. For grouped comparisons use only group rows, never rank the total. Mention the group label.',
    'Patients can appear in multiple groups. Counts are records and distinct patients with matching records, not diagnoses or prevalence.',
    'If support is absent, return {"claims":[]}.'
  ].join(' ');
  function verified(value,result){
    if(!Array.isArray(value?.claims)||value.claims.length>5)throw Error('Invalid claims.');
    const {evidence,plan:{metric,rank,group}}=result;
    const metricValues=evidence.slice(1).map(r=>r[metric]);
    const target=rank==='most'?Math.max(...metricValues):rank==='fewest'?Math.min(...metricValues):null;
    return value.claims.map(claim=>{
      if(typeof claim?.text!=='string'||!claim.text.trim()||claim.text.length>480||
          !Array.isArray(claim.sources)||!claim.sources.length||claim.sources.length>12)throw Error('Invalid citation.');
      const sources=[...new Set(claim.sources)];
      if(sources.some(i=>!Number.isInteger(i)||i<1||i>evidence.length))throw Error('Invalid citation.');
      const used=sources.map(i=>evidence[i-1]);
      if(target!==null&&(sources.includes(1)||used.some(r=>r[metric]!==target)))throw Error('Wrong rank.');
      const text=claim.text.trim(),counts=new Set(used.map(r=>String(r[metric])));
      let check=text;
      if(group==='period')for(const row of used)check=check.replaceAll(row.label,'');
      const numbers=check.match(/[+−-]?\d[\d,]*(?:\.\d+)?/g)||[];
      const wrongUnit=metric==='rows'?/\d\s+(?:(?:distinct|unique) )?(?:patients?|people|charts?)\b/i:
        /\d\s+(?:indexed )?(?:rows?|records?|facts?|passages?)\b/i;
      if(!numbers.length||wrongUnit.test(check)||/[%\[\]<>]|percent|\d\s*\/\s*\d/i.test(check)||
         numbers.some(n=>!/^(?:\d+|\d{1,3}(?:,\d{3})+),?$/.test(n)||!counts.has(n.replaceAll(',',''))))
        throw Error('Unverified count.');
      return {text,sources};
    });
  }

  async function send(result,key,signal){
    if(!result.evidence[0].rows)throw Error('No matching records to send.');
    if(typeof key!=='string'||!key.trim()||/\s/.test(key.trim())||key.length>1024)throw Error('Enter your OpenRouter key.');
    const {scope,question,evidence}=result;
    const body=JSON.stringify({model:'openrouter/free',response_format:{type:'json_object'},temperature:0,
      messages:[{role:'system',content:system},{role:'user',content:JSON.stringify({
        question,scope,evidence:evidence.map((row,i)=>({number:i+1,...row}))
      })}]});
    try{
      const timeout=AbortSignal.timeout(60000);
      const response=await fetch('https://openrouter.ai/api/v1/chat/completions',{
        method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
        signal:signal?AbortSignal.any([signal,timeout]):timeout,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key.trim()},body
      });
      if(!response.ok)throw Error();
      const content=(await response.json()).choices[0].message.content;
      const claims=verified(JSON.parse(content.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')),result);
      if(claims.some(c=>c.text.includes(key.trim())))throw Error();
      return claims;
    }catch{throw Error('The provider request failed or the answer did not pass count and citation checks. Your query results are still available.');}
  }
  async function answerPlan(plan,api,key,signal){
    return send(resolve(plan,api),key,signal);
  }

  const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const fmt=n=>n.toLocaleString('en-US');
  const css=`
    #research-ask .rq-head{display:flex;align-items:center;gap:9px}
    #research-ask .rq-head svg{color:var(--green)}
    #research-ask .rq-form{display:flex;gap:10px;margin-top:14px}
    #research-ask input{flex:1;font-weight:500}
    #research-ask .rq-form input{min-height:46px}
    #research-ask .examples{gap:6px;margin:11px 0}
    #research-ask .examples button{padding:6px 11px;text-align:left}
    #research-ask .rq-text{display:block;color:var(--muted);font-size:13px;margin-top:8px;line-height:1.6}
    #research-ask .rq-error:not(:empty){margin-top:12px;color:#8a4127;background:#fff4eb;border-radius:9px;padding:12px 15px;font-size:13px}
    #research-ask .rq-work{border-top:1px solid var(--line);margin-top:20px;padding-top:19px}
    #research-ask .rq-work h3{margin:0;color:var(--deep);font-size:16px;letter-spacing:-.02em}
    #research-ask .rq-work h3 span{color:var(--green);font-size:12px;padding-right:8px}
    #research-ask .rq-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:24px;margin:20px 0}
    #research-ask pre{padding:15px 17px;font-size:12px;line-height:1.55;max-height:245px;margin-top:10px;white-space:pre-wrap;overflow-wrap:anywhere}
    #research-ask summary{font-size:13px;color:var(--green);margin-top:10px;letter-spacing:0}
    #research-ask .rq-table{overflow:auto;max-height:285px;border:1px solid var(--line);margin-top:10px;border-radius:10px}
    #research-ask table{margin:0;table-layout:auto;font-size:13px}
    #research-ask th,#research-ask td{padding:11px;width:auto}
    #research-ask thead th{font-size:11px;position:sticky;top:0;background:#f3f8f6;letter-spacing:.04em}
    #research-ask tbody th{font-size:13px;overflow-wrap:anywhere}
    #research-ask tbody tr:first-child{background:var(--light);font-weight:800}
    #research-ask tbody tr{scroll-margin-block:54px}
    #research-ask tbody tr:target,#research-ask tbody tr:focus{background:#fff1cb;outline:2px solid #c48b2b;outline-offset:-2px}
    #research-ask .rq-number{color:var(--green);padding-right:6px}
    #research-ask .rq-last{padding:17px 19px;background:#f3f8f6;border-radius:12px}
    #research-ask .rq-last input{max-width:340px}
    #research-ask .rq-answer p{margin:10px 0;font-size:15px;overflow-wrap:anywhere}
    #research-ask .rq-answer a{font-weight:800;text-underline-offset:3px;margin-left:5px}
    @media(max-width:810px){#research-ask .rq-grid{grid-template-columns:1fr;gap:18px}}
    @media(max-width:600px){
      #research-ask .rq-form{flex-direction:column;gap:8px}
      #research-ask .rq-form input{font-size:16px;max-width:none;width:100%}
      #research-ask .rq-last{padding:14px}
      #research-ask th,#research-ask td{padding:8px 6px}
      #research-ask tbody th,#research-ask td{font-size:12px}
      #research-ask thead th{font-size:10px}
    }`;
  function view(result,saved=false){
    const {plan,question,scope,evidence,sql,groupSQL}=result;
    const grouped=!!plan.group;
    const shown=groupSQL||sql;
    const select=shown.slice(shown.lastIndexOf('\nSELECT ')+1);
    return `<section class="rq-work" aria-label="Question results">
      <b>${esc(question)}</b>
      <p class="rq-text">${esc(scope)}. This page reads precomputed totals from the full synthetic snapshot. The equivalent SQLite query below uses the same filters. No live database connection is required.</p>
      <div class="rq-grid">
        <div>
          <h3><span>01</span>${grouped?'Grouped query':'Count query'}</h3>
          <pre tabindex="0" aria-label="SQLite selection"><code>${esc(select)}</code></pre>
          <details><summary>Full SQL including the cohort definition</summary>
            <pre tabindex="0"><code>${esc(shown)}</code></pre>
          </details>
          ${grouped?`<details><summary>SQL for the total in row 1</summary><pre tabindex="0"><code>${esc(sql)}</code></pre></details>`:''}
        </div>
        <div>
          <h3><span>02</span>Returned counts</h3>
          <div class="rq-table" tabindex="0" role="region" aria-label="Numbered query results">
            <table aria-label="Aggregate evidence for this question"><thead><tr>
              <th scope="col">${grouped?esc(labels[plan.group]):'Selection'}</th>
              <th scope="col">Rows</th><th scope="col">Patients</th>
            </tr></thead><tbody>${evidence.map((row,i)=>`<tr id="rq-row-${i+1}" tabindex="-1">
              <th scope="row"><span class="rq-number">[${i+1}]</span>${esc(row.label)}</th>
              <td>${fmt(row.rows)}</td><td>${fmt(row.patients)}</td>
            </tr>`).join('')}</tbody></table>
          </div>
          <p class="rq-text">Each patient counts once per group and once in the total. Groups can overlap. Rows may describe the same event or a denial. Counts cannot establish diagnoses or prevalence.</p>
        </div>
      </div>
      <div class="rq-last">
        <h3><span>03</span>Answer from the returned rows</h3>
        ${evidence[0].rows?`<div id="rq-response">
          <p class="rq-text" id="rq-disclosure">${saved==='local'?'A local language model receives the normalized question, filter labels and numbered counts on this computer.':'Generate answer sends only the normalized question, filter labels and numbered aggregate counts to OpenRouter and its free model provider. '+(saved?'Your local server uses your saved key.':'Your browser uses this key for one request and does not save it.')}</p>
          <form id="rq-send" class="rq-form" aria-describedby="rq-disclosure">
            ${saved?'':'<input id="rq-key" aria-label="OpenRouter API key" type="password" autocomplete="off" spellcheck="false" required maxlength="1024" placeholder="OpenRouter API key">'}
            <button class="primary" type="submit">Generate answer</button>
          </form>
          <div class="rq-error" role="alert"></div></div>`:'<p class="rq-text">No indexed rows match this selection. There is no evidence to send. Missing data cannot rule anything out.</p>'}
      </div></section>`;
  }

  function answerHTML(claims){
    return `<div class="rq-answer" tabindex="-1" role="status">${claims.map(c=>`<p>${esc(c.text)}
      ${c.sources.map(i=>`<a href="#rq-row-${i}" aria-label="Inspect row ${i}">[${i}]</a>`).join('')}</p>`).join('')||
      '<p>The model returned no supported claims. Review the counts above.</p>'}
      <small>AI-generated. Follow the citations to verify the labels and counts. Automated checks cannot guarantee the interpretation.</small></div>`;
  }
  async function local(path,body,signal){
    const response=await fetch('/api/'+path,{
      method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',
      headers:{'Content-Type':'application/json'},signal,body:JSON.stringify(body)
    });
    if(!response.ok)throw Error();
    return response.json();
  }
  function mount(root,api){
    root.innerHTML=`<style>${css}</style><section class="card" aria-labelledby="rq-title">
      <h2 id="rq-title" class="rq-head"><svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M10 4c1 6 2 7 8 8-6 1-7 2-8 8-1-6-2-7-8-8 6-1 7-2 8-8Z M19 2v6m-3-3h6"/></svg>Ask about the cohort</h2>
      <form class="rq-form" id="rq-search">
        <input type="search" autocomplete="off" spellcheck="false" required maxlength="240" aria-label="Question about aggregate counts" aria-describedby="rq-hint" placeholder="How many patients have medication facts?">
        <button class="primary" type="submit">Run query</button>
      </form>
      <div class="examples" aria-label="Try a question">${examples.map((x,i)=>`<button type="button" data-rq="${i}">${esc(x)}</button>`).join('')}</div>
      <small id="rq-hint">Query all ${fmt(api.charts)} charts by source, category, indexed kind or period. Review the SQL and results before requesting an AI answer. No patient names or clinical text.</small>
      <div id="rq-error" class="rq-error" role="alert"></div>
      <div id="rq-output"></div>
    </section>`;
    const $=selector=>root.querySelector(selector);
    const input=$('#rq-search input'),out=$('#rq-output'),error=$('#rq-error');
    let sequence=0, pending=null;
    const reset=()=>{
      sequence++;
      pending?.abort();
      pending=null;
      out.replaceChildren();
      error.textContent='';
    };
    async function run(){
      reset();
      const id=sequence;
      let result;
      try{
        const plan=interpret(input.value,api);
        result=resolve(plan,api);
        api.apply(plan.filters,plan.group||'source');
      }catch(err){
        error.textContent=err.message;
        return;
      }
      let saved=false;
      if(['localhost','127.0.0.1'].includes(location.hostname)){
        try{const cfg=await local('status',{},AbortSignal.timeout(2500));saved=cfg.localModel?'local':cfg.keySaved===true;}catch{}
      }
      if(id!==sequence)return;
      out.innerHTML=view(result,saved);
      const form=$('#rq-send');
      if(!form)return;
      form.addEventListener('submit',async event=>{
        event.preventDefault();
        if(pending||id!==sequence)return;
        const key=form.querySelector('input'),button=form.querySelector('button');
        const credential=key?.value;
        if(key)key.value='';
        const controller=new AbortController();
        pending=controller;
        button.disabled=true;button.textContent='Generating…';
        $('#rq-response .rq-error').textContent='';
        try{
          const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(85000)]);
          // Rebuild from the fixed plan. Never read model input back from DOM.
          const claims=saved?verified(await local('research-answer',{plan:result.plan},signal),result):
            await answerPlan(result.plan,api,credential,signal);
          if(id!==sequence)return;
          $('#rq-response').innerHTML=answerHTML(claims);
          $('.rq-answer').focus();
        }catch{
          if(id===sequence)$('#rq-response .rq-error').textContent='The request failed or the answer did not pass count and citation checks. Review the rows or try again.';
        }finally{
          if(pending===controller)pending=null;
          button.disabled=false;button.textContent='Generate answer';
        }
      });
    }
    input.addEventListener('input',reset);
    $('#rq-search').addEventListener('submit',e=>{e.preventDefault();run();});
    root.querySelectorAll('[data-rq]').forEach(button=>button.addEventListener('click',()=>{
      input.value=examples[Number(button.dataset.rq)];
      run();
    }));
  }
  const exported=Object.freeze({answerPlan,interpret,resolve,verified,examples,view,answerHTML,mount});
  if(typeof module==='object'&&module.exports){module.exports=exported;return;}
  globalThis.ResearchAsk=exported;
  const root=document.getElementById('research-ask');
  if(root&&globalThis.ResearchData)mount(root,globalThis.ResearchData);
})();
