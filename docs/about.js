// All diagrams use fixed examples. No chart data enters Mermaid.
(() => {
  'use strict';
  const diagrams = {
    connect: {
      label: 'One patient authorizes a read-only connection',
      description: 'The sandbox simulates sign-in. After approval, Clearleaf exchanges the code with PKCE and checks ownership of every record before opening one chart.',
      code: `flowchart LR
  A("SMART launch") --> B("Patient approval")
  B --> C("Code + PKCE")
  C --> D("Read Patient")
  C --> E("Search 13 types")
  D --> F("Check ownership")
  E --> F
  F --> G("One chart in this tab")
  class A,B source
  class F focus
  class G evidence`
    },
    retrieve: {
      label: 'Find the most relevant sources',
      description: 'Keyword and semantic searches compare the question with note sentences and readable fields from structured records. MiniLM reorders the candidates using the strongest matching passages in each source.',
      code: `flowchart LR
  A("Note sentences") --> B("Search this chart")
  C("Record fields") --> B
  B --> D("Keywords")
  B --> E("BGE similarity")
  D --> F("Group matches by source")
  E --> F
  F --> G("MiniLM reranking")
  class A,C source
  class F focus
  class G evidence`
    },
    answer: {
      label: 'Check an answer against the record',
      description: 'The hosted service checks selected sources against the public sandbox before the model answers. Follow a citation to the highlighted match, then open the document and visit.',
      code: `flowchart LR
  A("Question") --> B("Answer model")
  S("Whole sources") --> G("Verify public records")
  G --> B
  B --> C("Check citations")
  C --> D("Cited answer")
  D --> E("Open source")
  E --> F("Read in context")
  class A,S source
  class B optional
  class G,C focus
  class E,F evidence`
    }
  };
  const colors = `
  classDef source fill:#e6f1fa,stroke:#8cb4ce,color:#214e70
  classDef focus fill:#096554,stroke:#096554,color:#ffffff
  classDef evidence fill:#d9f3e7,stroke:#7cbfa9,color:#105542
  classDef optional fill:#fff2de,stroke:#daaf70,color:#72461a`;
  const options = {
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    theme: 'base',
    fontFamily: 'Manrope, Arial, sans-serif',
    themeVariables: {
      fontSize: '15px', fontFamily: 'Manrope, Arial, sans-serif',
      primaryColor: '#ffffff', primaryBorderColor: '#a1c2b8',
      primaryTextColor: '#183e36', lineColor: '#6c9187',
      edgeLabelBackground: '#f6faf8', background: '#f6faf8'
    },
    flowchart: { curve: 'basis', nodeSpacing: 22, rankSpacing: 32, padding: 12, minNodeWidth: 88 }
  };
  let serial = 0;
  let configured;
  function configure() {
    const library = globalThis.mermaid;
    if (library && library !== configured) {
      library.initialize(options);
      configured = library;
    }
    return library;
  }
  configure();

  function source(key, narrow) {
    const code = diagrams[key].code;
    return (narrow ? code.replace('flowchart LR', 'flowchart TB') : code) + colors;
  }
  function figure(key) {
    const d = diagrams[key];
    const escaped = source(key, false).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `<figure class="about-figure" data-about-diagram="${key}">
      <div class="about-stage" tabindex="0" role="group" aria-label="${d.label}">
        <span>${d.description}</span>
      </div>
      <figcaption><details><summary>View Mermaid source</summary><pre><code>${escaped}</code></pre></details></figcaption>
    </figure>`;
  }

  // Rendering may finish after a user navigates away. Never target a newer page
  // by ID, or reuse an SVG's marker IDs in another copy of the diagram.
  async function render() {
    const figures = document.querySelectorAll('[data-about-diagram]');
    if (!figures.length) return;
    const library = configure();
    if (!library) return; // The prose and source remain available offline.
    await document.fonts?.ready;
    for (const fig of figures) {
      const key = fig.dataset.aboutDiagram;
      if (!fig.isConnected || fig.dataset.drawn || !Object.hasOwn(diagrams, key)) continue;
      const stage = fig.querySelector('.about-stage');
      const narrow = stage.clientWidth > 0 && stage.clientWidth < 590;
      const code = source(key, narrow);
      fig.dataset.drawn = 'pending';
      try {
        const {svg} = await library.render('clearleafFlow' + (++serial), code);
        if (!fig.isConnected) continue;
        stage.innerHTML = svg;
        const picture = stage.querySelector('svg');
        picture.setAttribute('role', 'img');
        picture.setAttribute('aria-label', diagrams[key].description);
        if (narrow) fig.classList.add('about-vertical');
        fig.querySelector('code').textContent = code;
        fig.dataset.drawn = 'ready';
      } catch {
        stage.textContent = diagrams[key].description;
        delete fig.dataset.drawn;
      }
    }
  }

  const step = (number, title) => `<h2><span class="about-number" aria-hidden="true">${number}</span>${title}</h2>`;
  function html() {
    return `<div class="about-page">
      <div class="intro">
        <span class="eyebrow">About Clearleaf</span>
        <h1>Ask a question about your own chart</h1>
        <p>Clearleaf is a patient portal with an AI assistant. You can read a visit note, find a prescription or ask what changed between appointments. The assistant searches your records before it answers. Each numbered citation leads back to the source.</p>
        <p><b>Synthetic data only.</b> This public sandbox uses fictional patients. Keep personal details and real passwords out of the simulator and your questions.</p>
      </div>
      <section class="card about-step">
        ${step('01','Open your chart')}
        <p>Clearleaf starts sign-in through the SMART Health IT simulator. After you approve access, the portal shows records for one authorized patient. In a hospital, your health system would verify your identity and determine which records you may access.</p>
        <p>Use <b>Encounters</b> to browse by visit and <b>Documents</b> to read notes. <b>Data &amp; settings</b> shows which requests succeeded. If an allergy record is missing, your allergy status is still unknown.</p>
        ${figure('connect')}
        <details><summary>How does sign-in work?</summary>
          <p>The SMART client discovers the authorization and token endpoints from the configured FHIR server. The public client ID <code>my_web_app</code> identifies Clearleaf. <code>launch/patient</code> asks which patient the grant covers.</p>
          <p><code>FHIR.oauth2.authorize()</code> starts the redirect and requests read-only access to the patient and 13 related resource types. The server may grant fewer permissions. Clearleaf checks the returned state. <code>FHIR.oauth2.ready()</code> exchanges the code and PKCE verifier for an access token. The portal checks ownership before it displays the records.</p>
          <p>Your chart and search index stay in this tab’s memory. The SMART client uses tab session storage for authorization. <b>Refresh records</b> replaces the chart. <b>Sign out</b> ends the Clearleaf session. The simulator has its own session.</p>
        </details>
      </section>
      <section class="card about-step">
        ${step('02','Find what changed across visits')}
        <p>A prescription tells you what was ordered. A later note may say whether you took the medicine, why you stopped or what you discussed with your care team. To find those details, enter your question and choose <b>Ask an AI Agent</b>.</p>
        <p>Clearleaf searches by keyword and meaning across notes and individual record fields. The assistant uses the selected records to write an answer. This is called <b>retrieval-augmented generation (RAG)</b>.</p>
        <p>To focus on a procedure, open its completed record and choose <b>Ask about this procedure and linked visits</b>. Only explicitly linked records are included. Choose <b>Use entire chart</b> to search more broadly.</p>
        ${figure('retrieve')}
        <details><summary>How does Clearleaf choose the sources?</summary>
          <p>Keyword search can find a drug by name. BGE Small compares meanings, so “too expensive” can match “the copay was too high.” MiniLM compares your question with up to three passages from each candidate record to refine their order. These models run in your browser. They can take longer to load on the first question.</p>
          <p>A match in one sentence brings the full readable note into context. Structured results contribute their readable fields. The limit is 20 sources and 60,000 characters. Any source that will not fit is skipped whole. Relevant information can be missed.</p>
        </details>
      </section>
      <section class="card about-step">
        ${step('03','Check the answer against the original')}
        <p>Select a numbered citation to see the highlighted match. Choose <b>Open original document</b> to read the note in context, or <b>Open full record</b> for structured information. If you see <b>Open visit</b>, follow it to check other records from the same encounter.</p>
        <p>Check who described the symptom and when. A phone call records when a patient spoke to the office. It may not say when the symptom started. An assistant can cite the right note and still get that distinction wrong.</p>
        ${figure('answer')}
        <details><summary>What leaves this device?</summary>
          <p>Browsing the chart and ranking records do not send the records to an answer model. On this hosted site, asking sends your question, patient and source identifiers, and checksums to Google Apps Script. The service reads the selected public sandbox records again and verifies their ownership, dates, types and readable text.</p>
          <p>Google sends the question and verified evidence through OpenRouter’s <code>openrouter/free</code> route to a model provider. The service uses patient aliases, but notes may contain names. It never sends your SMART password or access token. If answers are unavailable, you can still inspect the records.</p>
          <p>Real patient information would require a hospital-controlled portal, authorized access, an approved in-house language model and a no-training agreement. Clearleaf cannot diagnose a condition, recommend treatment or change a record.</p>
        </details>
      </section>
      <section class="card about-step">
        <h2>What would a provider see?</h2>
        <p>The separate <a href="https://jhffmn82.github.io/clearleaf/provider.html" target="_blank" rel="noopener noreferrer">provider view</a> reads the public synthetic directory independently of your sign-in. It searches notes and linked visits across the selected patients. Opening a patient loads the broader chart.</p>
        <p>Filter the table by patient, record type, text or date. <b>Find evidence</b> lists matching passages. <b>Ask an AI Agent</b> uses eligible records to compare findings over time, with citations for each patient. Follow a citation to read the full note and other records from that visit. Search results alone cannot establish how many patients have a condition.</p>
      </section>
      <div id="about-metrics"></div>
    </div>`;
  }
  globalThis.About = Object.freeze({ html, render });
})();
