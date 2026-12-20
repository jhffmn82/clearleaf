(() => {
  'use strict';
  const rows=globalThis.StudyData;
  const byId=id=>document.getElementById(id);
  if(!Array.isArray(rows)||rows.length!==12||rows.some(row=>row.length!==5||!row.every((n,i)=>Number.isInteger(n)&&n>=0&&n<=(i<2?20:5)))){
    byId('legend').textContent='The study results are unavailable.'; return;
  }
  const name=i=>'Chart '+String(i+1).padStart(2,'0');
  const better=rows.filter(([a,b])=>b&&(b<a||!a)).length;
  const same=rows.filter(([a,b])=>a===b).length;
  const rank=x=>x||'—';
  const buttons=rows.map(([a,b],i)=>{
    const button=document.createElement('button');
    button.type='button';
    button.dataset.d=a===b?'same':b&&(b<a||!a)?'up':'down';
    button.innerHTML=name(i)+'<b>'+rank(a)+' → '+rank(b)+'</b>';
    button.setAttribute('aria-label',name(i)+', original rank '+rank(a)+', new rank '+rank(b));
    button.addEventListener('click',()=>display(i));
    byId('ranks').append(button);
    return button;
  });
  byId('legend').textContent=better+' higher  ·  '+same+' unchanged  ·  '+(rows.length-better-same)+' lower';
  function display(active){
    const selected=active<0?rows:[rows[active]];
    const total=selected.length*5;
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===active)));
    byId('bars').innerHTML=['Keyword + BGE and graph search','After MiniLM reranking','Following the report links'].map((label,i)=>{
      const value=selected.reduce((sum,r)=>sum+r[i+2],0);
      return '<div><label>'+label+' <strong>'+value+' / '+total+'</strong></label><span><i style="width:'+100*value/total+'%"></i></span></div>';
    }).join('');
    byId('finding').textContent=active<0?'Select a chart to compare the five results at each step. A better rank for one test can move another test out of the first five.':
      name(active)+' · The requested result ranked '+rank(rows[active][0])+' before reranking and '+rank(rows[active][1])+' afterward. Lower numbers mean earlier positions.';
    byId('all').hidden=active<0;
  }
  byId('all').addEventListener('click',()=>display(-1));
  display(-1);
})();
