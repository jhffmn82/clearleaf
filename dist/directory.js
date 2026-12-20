// The directory uses the same chart ownership and version rules as each overview.
(() => {
  'use strict';

  function people(s) {
    if(s.directory&&!s.smart)return s.directory.items.map(r=>({pid:r.pid,name:r.name,patient:{id:r.pid.slice(8),name:[{text:r.name}],birthDate:r.birth,generated:!!r.generated},visits:r.visits,documents:r.documents,latest:r.latest}));
    const list = [];
    for (const [pid, patient] of s.chart.people) {
      if (s.smart && pid !== s.pid) continue;
      const graph = pid === s.pid ? s.chart : ChartGraph.build(s.rows, pid);
      list.push({
        pid, patient, name: ChartGraph.name(patient),
        visits: graph.visits.length, documents: graph.docs.length,
        latest: graph.visits[0]?.date || ''
      });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name) || a.pid.localeCompare(b.pid));
  }

  const count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
  const normalize = value => String(value || '').toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();

  function row(person, current) {
    const { pid, patient, name, visits, documents, latest } = person;
    const { e, button, dt, initial } = Views;
    const lookup = normalize(name + ' ' + pid);
    return `<li class="dir-row" data-lookup="${e(lookup)}">
      <div class="dir-person">
        <span class="avatar" aria-hidden="true">${e(initial(patient))}</span>
        <div class="stretch">
          <div class="dir-name"><strong>${e(name)}</strong>${patient.generated === true ? '<span>From records</span>' : ''}${current ? '<span>Current</span>' : ''}</div>
          <small>${patient.birthDate ? 'Born ' + dt(patient.birthDate) : 'Birth date unavailable'}</small>
          <small>ID ${e(patient.id)}</small>
        </div>
      </div>
      <div class="dir-volume">
        <span>${icon('calendar', 16)}${count(visits, 'visit')}</span>
        <span>${icon('file', 16)}${count(documents, 'document')}</span>
      </div>
      <div class="dir-last"><small>Latest visit</small>
        ${latest ? dt(latest) : visits ? 'Date unavailable' : 'No visits recorded'}</div>
      ${button('patient', 'Open chart', 'outline', pid,
        'aria-label="Open chart for ' + e(name) + ', ID ' + e(patient.id) + '"')}
    </li>`;
  }

  function html(s) {
    const list = people(s);
    const { button } = Views;
    const browser=!!globalThis.Portal?.staticMode;
    const workspace=browser?'Browser edition':s.stats?.threadatlas?'Local research · ThreadAtlas'
      :'Local research · '+(s.stats?.workspace==='synthea'?'Synthea':'Demo charts')+' · Legacy mentions';
    return `<section class="hero"><div>
      <span class="eyebrow">${s.smart ? 'SMART Health IT' : workspace}</span>
      <h1>Patients</h1>
      <span class="bio" id="dir-count" role="status">${count(s.smart?1:s.directory?.total??list.length, 'patient')}</span>
    </div></section>
    ${!s.smart&&s.stats?.cohortPatients?`<nav class="workspace-tabs" aria-label="Synthetic workspace">
      <a href="./" ${s.stats.workspace==='demo'?'aria-current="page"':''}>Demo charts</a>
      <a href="?workspace=synthea" ${s.stats.workspace==='synthea'?'aria-current="page"':''}>Synthea · ${s.stats.cohortPatients} patients</a>
      ${s.stats.workspace==='synthea'&&s.stats.pending?`<small>${s.stats.pending.toLocaleString()} items awaiting semantic indexing</small>`:''}
    </nav>`:''}
    <div id="cohortAsk"></div>
    <section class="card directory" aria-label="Patient directory">
      <div class="dir-tools">
        <label class="dir-search">${icon('search', 18)}
          <input type="search" id="findpatient" autocomplete="off" spellcheck="false"
            aria-label="Find a patient by name or ID" placeholder="Find by name or ID" aria-controls="dir-list">
        </label>
        <div class="dir-actions">
          ${!s.smart&&!globalThis.Portal?.staticMode?'<a class="outline" href="./review.html'+(globalThis.Portal?.cohort?'?workspace=synthea':'')+'">Readmission review</a>':''}
          ${button('go', icon('folder', 17) + 'Library', 'outline', 'library')}
          ${s.smart ? button('leave', 'Disconnect SMART', 'outline')
            : button('importpatient', icon('plus', 17) + 'Add records', 'primary')}
        </div>
      </div>
      <p class="dir-scope">${icon(s.smart ? 'shield' : 'info', 17)}<span>${s.smart
        ? 'SMART access is limited to the patient authorized in this session.'
        : 'Synthetic data only. '+(browser?'Imports last until reload.':'Imports persist on this computer.')+' Patient IDs determine chart ownership. Unassigned records stay in Library.'}</span></p>
      <ul id="dir-list">${list.map(person => row(person, person.pid === s.pid)).join('')}</ul>
      <div id="dir-empty" class="empty" ${list.length ? 'hidden' : ''}>${icon('search', 24)}
        <span>${list.length||s.filter ? 'No patients match. Try a different name or ID.' : s.stats?.threadatlas?'Use Add records to import synthetic notes or FHIR records. A patient ID creates a chart.':'No patient charts available.'}</span>
      </div>
      ${s.directory&&!s.smart?'<div class="dir-tools">'+(s.cursor?button('first','First page','inline'):'')+(s.directory.next?button('nextdir','Next patients '+icon('arrow',15),'inline'):'')+'</div>':''}
    </section>`;
  }

  function filter(query) {
    const list = document.getElementById('dir-list');
    if (!list) return;
    const terms = normalize(query).split(' ');
    let shown = 0;
    for (const item of list.children) {
      item.hidden = !terms.every(term => item.dataset.lookup.includes(term));
      if (!item.hidden) shown++;
    }
    const total = list.children.length;
    document.getElementById('dir-count').textContent = (shown < total ? shown + ' of ' : '') + count(total, 'patient');
    document.getElementById('dir-empty').hidden = shown !== 0;
  }

  globalThis.Directory = { html, filter, people };
})();
