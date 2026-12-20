// Signed-out page. No patient context, record previews or sign-in fields.
(() => {
  'use strict';
  const escape = text => String(text).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  function html({error='', local=false, saved=false,localModel=false,threadatlas=false}={}) {
    const disclosure = localModel
      ? (threadatlas?'ThreadAtlas processes your fictional chart’s eligible notes together. ':'')+'This edition uses a local language model for synthetic note extraction and answers.'
      :local && saved
      ? 'When you connect or refresh, Clearleaf automatically sends eligible synthetic note text to OpenRouter and its model providers using your saved key. Asking the agent sends your question and relevant excerpts.'+
        (threadatlas?' ThreadAtlas processes all eligible notes in your fictional chart together, including earlier notes.':'')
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
            <span class="eyebrow">Patient portal demo</span>
            <h1 id="welcome-title">What changed<br>between visits?</h1>
            <p>Clearleaf turns clinical notes into a patient portal. Ask the AI why a medicine was stopped, then follow the citation to the exact words in the chart.</p>
            <a class="primary welcome-connect" href="./stories.html" aria-describedby="welcome-limits">Try the AI demo ${icon('arrow',19)}</a>
            <div class="welcome-scope" id="welcome-limits">${icon('shield',16)}<span>Fictional patients · No sign-in required</span></div>
          </div>
        </section>
        <div class="welcome-paths">
          <section aria-labelledby="welcome-patient">
            <h2 id="welcome-patient">${icon('book',22)}Patient portal</h2>
            <p id="sandbox-help">Simulate a patient sign-in with SMART Health IT. Choose a test patient and approve read-only access to one fictional chart. Never enter a real password.</p>
            ${disclosure?`<div class="welcome-disclosure" id="welcome-disclosure">${disclosure}</div>`:''}
            ${error?`<div class="warning" role="alert">${escape(error)}</div>`:''}
            <button type="button" data-a="connect" class="inline" aria-describedby="sandbox-help${disclosure?' welcome-disclosure':''}">Open SMART sandbox ${icon('arrow',17)}</button>
          </section>
          <section aria-labelledby="welcome-research">
            <h2 id="welcome-research">${icon('source',22)}Cohort research</h2>
            <p>Compare patterns across a separate set of synthetic charts. Filter records by date and category, or trace a lab trend back to the original reports.</p>
            <a class="inline" href="./research.html">Explore the cohort ${icon('arrow',17)}</a>
          </section>
        </div>
      </main>
      <footer class="welcome-foot">
        <span>Educational demonstration · No medical advice</span>
        <a href="https://github.com/jhffmn82/clearleaf" target="_blank" rel="noopener noreferrer">${icon('link',14)}View source on GitHub</a>
      </footer>
    </div>`;
  }
  globalThis.Welcome = Object.freeze({html});
})();
