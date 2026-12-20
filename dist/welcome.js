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
            <span class="eyebrow">Patient portal demo</span>
            <h1 id="welcome-title">What changed<br>between visits?</h1>
            <p>Ask about your medical history in everyday language. Clearleaf searches notes and structured records together, then shows the sources behind each answer.</p>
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
  globalThis.Welcome = Object.freeze({html});
})();
