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
        <span class="project-name">Empowering Patients Through Knowledge Extraction and RAG</span>
        <button class="inline" type="button" data-a="info">${icon('info',17)}About Clearleaf</button>
      </div>
      <main class="welcome-main">
        <section class="welcome-hero" aria-labelledby="welcome-title">
          <div class="welcome-scene" aria-hidden="true"></div>
          <div class="welcome-copy">
            <span class="eyebrow">SMART Health IT sandbox</span>
            <h1 id="welcome-title">Welcome to<br>your health portal</h1>
            <p>Piece together what you tried, what changed and what your care team wrote. Ask across visits and follow each answer to its source.</p>
            <div class="welcome-scope" id="welcome-limits">${icon('shield',17)}<span>Demo only · Fictional patients · Read-only access</span></div>
            <div class="welcome-disclosure" id="sandbox-help">The patient list is a simulator. Never enter a real password. In practice, you sign in through your health system.</div>
            ${disclosure?`<div class="welcome-disclosure" id="welcome-disclosure">${disclosure}</div>`:''}
            ${error?`<div class="warning" role="alert">${escape(error)}</div>`:''}
            <button type="button" data-a="connect" class="primary welcome-connect" aria-describedby="welcome-limits sandbox-help${disclosure?' welcome-disclosure':''}">Connect my health records ${icon('arrow',19)}</button>
            <a style="display:block;margin-top:16px;color:#115c51;font-weight:650" href="./stories.html">Try a separate fictional case →</a>
          </div>
        </section>
        <section class="welcome-steps" aria-labelledby="welcome-how">
          <h2 id="welcome-how">How to connect</h2>
          <ol>
            <li><span aria-hidden="true">1</span><div><h3>Open the sandbox</h3><p>SMART Health IT simulates sign-in. Choose a test account without entering real credentials.</p></div></li>
            <li><span aria-hidden="true">2</span><div><h3>Review access</h3><p>Check what Clearleaf requests. Approve read access to one fictional chart or decline.</p></div></li>
            <li><span aria-hidden="true">3</span><div><h3>Explore your chart</h3><p>Follow a citation to its source. Sign out to clear this session. Your health system handles its own sign-out.</p></div></li>
          </ol>
        </section>
      </main>
      <footer class="welcome-foot">
        <span>Educational demonstration · No medical advice</span>
        <div class="welcome-links"><a href="./research.html" target="_blank" rel="noopener noreferrer">Explore the synthetic cohort ${icon('arrow',14)}</a>
        ${!local?'<a href="./Clearleaf-feedback.mp4?v=panels" target="_blank" rel="noopener noreferrer">Earlier panel walkthrough</a>':''}
        <a href="https://github.com/jhffmn82/clearleaf" target="_blank" rel="noopener noreferrer">${icon('link',14)}View source on GitHub</a>
        </div>
      </footer>
    </div>`;
  }
  globalThis.Welcome = Object.freeze({html});
})();
