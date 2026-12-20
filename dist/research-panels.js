// Shared browser / loopback logic. The model sees exactly two trend rows from
// one synthetic chart at a time, never an identity, SMART record or upload.
(() => {
  'use strict';
  const patterns={
    opposite:'Where did LDL and triglycerides move in opposite directions?',
    same:'Where did LDL and triglycerides move in the same direction?',
    rising:'Where did LDL rise while triglycerides fell?',
    falling:'Where did LDL fall while triglycerides rose?'
  };
  const labels=['Total cholesterol','LDL','HDL','Triglycerides'];
  const codes=['2093-3','18262-6','2085-9','2571-8'];
  const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
  const day=s=>new Date(s+'T00:00:00Z').toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'});
  const num=x=>Number(x.toFixed(2));
  const fmt=x=>x.toFixed(2);
  const delta=(a,b)=>Math.sign(num(b)-num(a));
  const movement=d=>d===1?'rose':'fell';
  const schema={type:'object',properties:{comparison:{type:'string'}},required:['comparison'],additionalProperties:false};
  const instruction='Read both panels in chronological order. Write one short sentence describing the change in both LDL and triglycerides. Join the two changes with the word while. Use the test names, directions and values supplied. No units, diagnosis or advice.';
  function study(plan,data){
    if(!plan||Object.keys(plan).length!==3||plan.kind!=='panels'||typeof plan.pattern!=='string'||
      !Object.hasOwn(patterns,plan.pattern)||!Number.isSafeInteger(plan.offset)||plan.offset<0||plan.offset%2!==0)throw Error('Invalid comparison.');
    const groups=[[],[]];
    let eligible=0;
    data.charts.forEach((reports,index)=>{
      // The exporter preserved the report's result links as one nested tuple.
      // Day-level dates cannot reliably order two reports from the same day.
      const first=reports.at(-2),second=reports.at(-1);
      if(!first||first[0]===second[0]||first[0]===reports.at(-3)?.[0])return;
      eligible++;
      const ldl=delta(first[2],second[2]),tg=delta(first[4],second[4]);
      if(!ldl||!tg)return;
      if((plan.pattern==='same')!==(ldl===tg))return;
      if(plan.pattern==='rising'&&ldl<0||plan.pattern==='falling'&&ldl>0)return;
      groups[ldl>0?1:0].push({id:String(index+1).padStart(3,'0'),first,second,ldl,tg});
    });
    const ordered=[];
    // Alternate direction when possible to show two distinct patterns. No
    // statistical representativeness is implied by the resulting examples.
    for(let i=0;i<Math.max(...groups.map(g=>g.length));i++)
      for(const group of groups)if(group[i])ordered.push(group[i]);
    if(plan.offset>=ordered.length&&plan.offset)throw Error('Invalid position.');
    const examples=ordered.slice(plan.offset,plan.offset+2).map((x,i)=>{
      const sources=[2*i+1,2*i+2];
      const input='Earlier source ['+sources[0]+'], later source ['+sources[1]+'].\n'+
        'LDL '+movement(x.ldl)+' from '+num(x.first[2])+' to '+num(x.second[2])+'\n'+
        'triglycerides '+movement(x.tg)+' from '+num(x.first[4])+' to '+num(x.second[4]);
      return {...x,sources,input};
    });
    return {examples,total:ordered.length,eligible,plan};
  }
  function verify(value,ex){
    // Every metric must carry the right direction, earlier value and later
    // value in the same clause. Never fill in a missing claim for the model.
    const text=value?.comparison;
    if(typeof text!=='string'||text.length>220)return null;
    const clauses=text.trim().replace(/\.$/,'').split(/,?\s+(?:while|and|whereas)\s+/i);
    if(clauses.length!==2)return null;
    const seen=new Set();
    for(const clause of clauses){
      const m=clause.match(/^(LDL|triglycerides) (rose|fell|increased|decreased) from (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?)$/i);
      if(!m)return null;
      const pos=m[1].toLowerCase()==='ldl'?2:4;
      if(seen.has(pos)||Number(m[3])!==num(ex.first[pos])||Number(m[4])!==num(ex.second[pos])||
        (/^(rose|increased)$/i.test(m[2])?1:-1)!==(pos===2?ex.ldl:ex.tg))return null;
      seen.add(pos);
    }
    return {comparison:text.trim(),sources:ex.sources};
  }
  async function summarize(result,generate){
    if(!result.examples.length)throw Error('No matching charts.');
    const claims=[];
    for(const ex of result.examples){
      const reply=await generate(instruction,ex.input,schema,110);
      claims.push(verify(reply,ex));
    }
    return {claims};
  }
  async function localAnswer(plan,generate){
    require('./research-panel-data.js');
    return summarize(study(plan,globalThis.ClearleafPanels),generate);
  }
  async function router(key,signal,system,content){
    const response=await fetch('https://openrouter.ai/api/v1/chat/completions',{
      method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      body:JSON.stringify({model:'openrouter/free',temperature:0,max_tokens:260,response_format:{type:'json_object'},
        messages:[{role:'system',content:system+' Return JSON with a single comparison string.'},{role:'user',content}]})
    });
    if(!response.ok)throw Error('Request failed.');
    const message=(await response.json()).choices?.[0]?.message?.content;
    return JSON.parse(message);
  }
  function sourceButton(ex,i){
    const panel=i?ex.second:ex.first;
    return '<button type="button" data-panel="'+ex.sources[i]+'" aria-controls="panel-source">['+ex.sources[i]+'] '+day(panel[0])+'</button>';
  }
  function sourceHTML(ex,i){
    const row=i?ex.second:ex.first;
    return '<div class="line"><h3>['+ex.sources[i]+'] Chart '+ex.id+' · '+day(row[0])+'</h3><button type="button" data-close>Close</button></div>'+
      '<p>Lipid panel · Final DiagnosticReport · LOINC 57698-3</p>'+
      '<p class="panel-help">These four results are linked by the report’s result references. Values below retain the recorded precision.</p>'+
      '<div class="panel-fields">'+labels.map((title,j)=>'<div><strong>'+title+'</strong><small>Final Observation · '+codes[j]+'</small>'+
        '<mark>'+row[j+1]+' mg/dL</mark></div>').join('')+'</div>';
  }
  function card(ex){
    const line=(name,index,d)=>'<div class="panel-row"><strong>'+name+'</strong><span>'+fmt(ex.first[index])+'</span>'+
      '<span class="panel-'+(d===1?'up':'down')+'">'+(d===1?'↑':'↓')+' '+fmt(ex.second[index])+'</span></div>';
    return '<article class="panel-example"><div class="line"><h3>Chart '+ex.id+'</h3><small>mg/dL · Rounded</small></div>'+
      '<div class="panel-row"><small>Open report</small>'+sourceButton(ex,0)+sourceButton(ex,1)+'</div>'+
      line('LDL',2,ex.ldl)+line('Triglycerides',4,ex.tg)+'</article>';
  }
  function answerHTML(result,answer){
    return '<h3>Model comparison · mg/dL</h3>'+result.examples.map((ex,i)=>{
      const claim=verify(answer?.claims?.[i],ex);
      return '<p><b>Chart '+ex.id+'</b> · '+(claim?esc(claim.comparison)+' '+claim.sources.map(n=>'<button type="button" data-panel="'+n+'" aria-label="Open report '+n+'">['+n+']</button>').join(' '):
        'No verified summary. Inspect the two reports above.')+'</p>';
    }).join('')+'<small>Check each comparison against both reports. No diagnosis or treatment advice.</small>';
  }
  function resultsHTML(result,local){
    const {eligible,total,examples,plan}=result,offset=plan.offset;
    if(!total)return '<p role="status">No charts meet that pattern in the available pairs.</p>';
    return '<div class="line panel-stats"><h3>'+total+' of '+eligible+' comparable charts match</h3>'+
      '<div><button type="button" data-offset="'+(offset-2)+'" '+(!offset?'disabled':'')+'>‹ Previous</button> '+
      '<small>Examples '+(offset+1)+'–'+(offset+examples.length)+'</small> '+
      '<button type="button" data-offset="'+(offset+2)+'" '+(offset+2>=total?'disabled':'')+'>Next ›</button></div></div>'+
      '<div class="panel-cards">'+examples.map(card).join('')+'</div>'+
      '<section id="panel-source" tabindex="-1" hidden></section>'+
      '<div id="panel-answer" tabindex="-1" role="status" hidden></div>'+
      '<details id="panel-context"><summary>Inspect the evidence sent to the model</summary>'+
      '<p class="panel-help">Clearleaf computes each direction from the rounded values. Each request asks the model for one comparison from two linked reports. The app checks both values and directions, then attaches the two report links.</p>'+
      '<div class="panel-cards">'+examples.map(ex=>'<pre>'+esc(ex.input)+'</pre>').join('')+'</div></details>'+
      '<form id="panel-generate"><p class="panel-help">'+(local?'Local Qwen receives only the displayed trend rows for these examples.':
        'Optional. OpenRouter and a free model provider receive only the displayed trend rows for these examples. Your key lasts for this comparison.')+'</p>'+
      (local?'':'<input type="password" autocomplete="off" spellcheck="false" placeholder="OpenRouter API key" aria-label="OpenRouter API key for comparison" required maxlength="1024">')+
      '<button class="primary">Summarize examples</button></form><p id="panel-error" role="alert"></p>';
  }
  async function relay(url,body,signal){
    const response=await fetch('/api/'+url,{method:'POST',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,cache:'no-store'});
    if(!response.ok)throw Error('Local connection unavailable.');
    return response.json();
  }
  function mount(root,data){
    const modes=document.getElementById('research-modes');
    const aggregates=document.getElementById('aggregate-study');
    if(!root||!modes||!aggregates||!data?.charts?.length)return;
    const modeButtons=modes.querySelectorAll('button');
    modes.hidden=false;
    const show=panels=>{
      root.hidden=!panels;
      aggregates.hidden=panels;
      modeButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String((i===0)===panels)));
    };
    modeButtons[0].addEventListener('click',()=>show(true));
    modeButtons[1].addEventListener('click',()=>show(false));
    show(location.hash!=='#counts');
    const panelCount=data.charts.reduce((n,r)=>n+r.length,0);
    root.innerHTML='<section class="card" aria-labelledby="panel-question"><h2 id="panel-question">Compare the last two lipid panels</h2>'+
      '<form id="panel-query"><select aria-label="Lipid panel question">'+
      Object.entries(patterns).map(([k,q])=>'<option value="'+k+'">'+q+'</option>').join('')+
      '</select><button class="primary">Compare charts</button></form>'+
      '<p class="panel-help">Each panel links total cholesterol, LDL, HDL and triglycerides in one final report. Open a numbered date to inspect the source values.</p>'+
      '<div id="panel-output"></div></section>'+
      '<details class="card query"><summary>How are these panels linked?</summary>'+
      '<p>The export followed DiagnosticReport.result to each Observation and checked the reverse graph links. It kept '+panelCount.toLocaleString('en-US')+' complete lipid panels across '+data.charts.length+' of '+data.population+' synthetic charts. Tests on the same day alone do not establish a link.</p>'+
      '<p>Each chart needs two recent, distinct panel dates with no tied reports on either date. Changes use values rounded to two decimals in mg/dL. Tied readings match neither direction. The search checks every eligible chart, then alternates examples by LDL direction when possible. These examples do not establish prevalence or a cause.</p>'+
      '<p>Each chart number is a position within this synthetic export. Only dates and numeric values are published. The count tools use an independent aggregate table from the same archive.</p></details>';
    const out=root.querySelector('#panel-output'),select=root.querySelector('#panel-query select');
    let sequence=0,pending=null,active=null,local=false;
    function reset(){
      sequence++;pending?.abort();pending=null;active=null;out.replaceChildren();
    }
    async function run(offset){
      reset();
      const seq=sequence;
      const plan={kind:'panels',pattern:select.value,offset};
      const result=study(plan,data);
      if(['127.0.0.1','localhost'].includes(location.hostname)){
        try{local=(await relay('status',{},AbortSignal.timeout(2500))).localModel===true;}catch{local=false;}
      }
      if(seq!==sequence)return;
      active=result;
      out.innerHTML=resultsHTML(result,local);
    }
    select.addEventListener('change',reset);
    root.querySelector('#panel-query').addEventListener('submit',e=>{e.preventDefault();run(0);});
    let back;
    out.addEventListener('click',e=>{
      const button=e.target.closest('button');
      if(!button||!active)return;
      const target=out.querySelector('#panel-source');
      if(button.hasAttribute('data-close')){target.hidden=true;back?.focus();return;}
      if(button.dataset.offset){run(Number(button.dataset.offset));return;}
      const n=Number(button.dataset.panel);
      if(!n)return;
      const ex=active.examples.find(x=>x.sources.includes(n));
      back=button;
      target.innerHTML=sourceHTML(ex,ex.sources.indexOf(n));
      target.hidden=false;target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
    });
    out.addEventListener('submit',async e=>{
      e.preventDefault();
      if(!active||pending||e.target.id!=='panel-generate')return;
      const seq=sequence,result=active,form=e.target,button=form.querySelector('button'),key=form.querySelector('input');
      const credential=key?.value.trim();if(key)key.value='';
      const answer=out.querySelector('#panel-answer'),error=out.querySelector('#panel-error');
      pending=new AbortController();
      const signal=AbortSignal.any([pending.signal,AbortSignal.timeout(85000)]);
      button.disabled=true;button.textContent='Comparing…';error.textContent='';
      try{
        const response=local?await relay('research-answer',{plan:result.plan},signal):
          await summarize(result,(system,content)=>router(credential,signal,system,content));
        if(seq!==sequence)return;
        answer.innerHTML=answerHTML(result,response);
        answer.hidden=false;form.hidden=true;answer.focus({preventScroll:true});answer.scrollIntoView({block:'nearest'});
      }catch{
        if(seq===sequence)error.textContent='Could not complete the comparison. Your evidence is still available.';
      }finally{
        if(seq===sequence)pending=null;
        button.disabled=false;button.textContent='Summarize examples';
      }
    });
  }
  if(typeof module==='object'&&module.exports){module.exports={study,verify,summarize,localAnswer,sourceHTML,resultsHTML,answerHTML};return;}
  mount(document.getElementById('panel-study'),globalThis.ClearleafPanels);
})();
