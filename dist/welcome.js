// Signed-out page. No patient context, record previews or sign-in fields.
(() => {
  'use strict';
  const escape = text => String(text).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function html({error='', local=false, saved=false,localModel=false}={}) {
    const disclosure = localModel
      ? 'Questions are answered on this computer.'
      :local && saved
      ? 'When you ask the agent a question, your saved key sends it and the selected complete fictional records to OpenRouter and its model provider.'
      : '';
    return `<div class="welcome">
      <div class="welcome-top">
        <div class="brand"><i class="leaf" aria-hidden="true"></i>Clearleaf</div>
        <button class="inline" type="button" data-a="info">${icon('info',17)}About Clearleaf</button>
      </div>
      <main class="welcome-main">
        <section class="welcome-hero" aria-labelledby="welcome-title">
          <div class="welcome-scene" aria-hidden="true"></div>
          <div class="welcome-copy">
            <span class="eyebrow">Patient portal</span>
            <h1 id="welcome-title">My health records</h1>
            <p id="sandbox-help">Review visits, read notes and ask about your care. Sign in with SMART Health IT for read-only access to one fictional chart.</p>
            ${disclosure?`<div class="welcome-disclosure" id="welcome-disclosure">${disclosure}</div>`:''}
            ${error?`<div class="warning" role="alert">${escape(error)}</div>`:''}
            <button type="button" data-a="connect" class="primary welcome-connect" aria-describedby="sandbox-help${disclosure?' welcome-disclosure':''}">Sign in with SMART ${icon('arrow',19)}</button>
            <div class="welcome-scope">${icon('shield',16)}<span>Sandbox only. Never enter a real password.</span></div>
            ${!local?'<small class="key-note">Browsing is free. AI answers for a sandbox chart require your own OpenRouter key.</small>':''}
          </div>
        </section>
        <div class="welcome-paths">
          <section aria-labelledby="welcome-patient">
            <h2 id="welcome-patient">${icon('book',22)}Sample charts</h2>
            <p>Explore the same portal with a fictional history. ${globalThis.SampleAccess?.hosted()?'AI answers are included. No sign-in or key needed.':'No sign-in needed.'}</p>
            <button type="button" class="inline" data-a="samples">Open a sample chart ${icon('arrow',17)}</button>
          </section>
          <section aria-labelledby="welcome-research">
            <h2 id="welcome-research">${icon('source',22)}Provider view</h2>
            <p>Search across fictional charts for a pattern, then read the complete records behind each match.</p>
            <a class="inline" href="${local?'http://127.0.0.1:4188/':'./provider.html'}">Open provider view ${icon('arrow',17)}</a>
          </section>
        </div>
      </main>
      <footer class="welcome-foot">
        <span>Educational demonstration · No medical advice</span>
        <a href="https://github.com/jhffmn82/clearleaf" target="_blank" rel="noopener noreferrer">${icon('link',14)}View source on GitHub</a>
      </footer>
    </div>`;
  }
  function samples() {
    const hosted=globalThis.SampleAccess?.hosted();
    return `<h2>Open a sample chart</h2>
      <p>Choose one fictional patient. Closing the chart clears your questions and answers.</p>
      <div class="sample-list">${['treatment','infection','atlas'].map(id=>{
        const record=SampleAccess.get(id);
        if(!record)return '';
        const label=record.patient.name[0].text;
        const visits=record.resources.filter(r=>r.resourceType==='Encounter').length;
        return `<button type="button" data-a="sample" data-id="${id}"><span class="avatar">${escape(label.split(' ').map(s=>s[0]).join(''))}</span><span>${escape(label)}<small>${visits} visits</small></span>${icon('next',18)}</button>`;
      }).join('')}</div>
      <p class="sample-notice">Use fictional details only. ${hosted?'When you ask, Google Apps Script receives your question and record IDs. OpenRouter and its model provider receive your question and the selected fictional records.':'AI answers use your configured model or a one-time key.'}</p>`;
  }
  globalThis.Welcome = Object.freeze({html,samples});
})();
