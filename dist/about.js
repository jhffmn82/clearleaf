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
      description: 'The model receives the question and selected whole sources once each. Numbered citations open the original source and highlight the match.',
      code: `flowchart LR
  A("Question") --> B("Answer model")
  S("Whole sources") --> B
  B --> C("Check citations")
  C --> D("Answer")
  D --> E("Open source")
  E --> F("Read in context")
  class A,S source
  class B optional
  class C focus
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
        <p>A prescription tells you what your clinician ordered. The reason you stopped taking it might be buried in a phone note weeks later. Clearleaf searches both and lets you check the answer against the original words.</p>
        <blockquote class="about-quote">“Which headache medicines did I <mark>actually try</mark>, and why did I stop?”
          <cite><a href="./stories.html#treatment">Try June’s fictional history →</a></cite>
        </blockquote>
        <p><b>Synthetic data only.</b> These examples are for learning. Keep personal information out of the sandbox and your questions.</p>
      </div>
      <section class="card about-step">
        ${step('01','Open one chart')}
        <p><b>Open SMART sandbox</b> lets you choose a fictional patient to simulate signing in. Never enter a real password. In a hospital, you would sign in with your health system, which controls which records you can access for yourself or someone you represent.</p>
        <p>Clearleaf requests read-only access for one authorized patient. Your browser builds a searchable view of the records it receives. The app keeps that chart in this tab’s memory and never adds it to the public site or the separate provider demo.</p>
        ${figure('connect')}
        <details><summary>How does authorization work?</summary>
          <p>The SMART client discovers the authorization and token endpoints. The public client ID <code>my_web_app</code> identifies the app. <code>launch/patient</code> asks the server which patient approved access.</p>
          <p><code>FHIR.oauth2.authorize()</code> begins the redirect. Clearleaf checks the returned state. <code>FHIR.oauth2.ready()</code> exchanges the code with a PKCE verifier for an access token. Clearleaf checks the patient ID and searches 13 related resource types. The server may grant fewer permissions.</p>
          <p>The client uses tab session storage for authorization. <b>Sign out</b> ends the Clearleaf session. The sandbox has a separate session.</p>
        </details>
      </section>
      <section class="card about-step">
        ${step('02','Find what matters across visits')}
        <p>Hospital databases can list medication orders with a SQL query. A call about feeling lightheaded, a missed refill or a change in symptoms often lives in free text. You can ask about both kinds of information in everyday language.</p>
        <p>Keyword search finds exact terms such as a drug name. A model called BGE Small compares meanings, so “too expensive” can match “the copay was too high.” The search runs on this device. The first question can take longer while the browser loads the models and builds the index.</p>
        ${figure('retrieve')}
        <details><summary>How are sources selected?</summary>
          <p>The app compares your question with note sentences and readable fields from individual FHIR records, such as a medication order or a lab reading. MiniLM compares the question with up to three matching passages per record to refine the order.</p>
          <p>Clearleaf includes each selected note or readable record once, up to 20 sources and 60,000 characters in total. A source that will not fit is skipped whole. A relevant source can be missed, so check the original chart if a detail matters.</p>
        </details>
      </section>
      <section class="card about-step">
        ${step('03','Read the answer and check the evidence')}
        <p>When you use <b>Ask an AI Agent</b>, a language model can draft an answer using the selected sources from your chart. This is retrieval-augmented generation, or RAG. Sending the full note gives the model the surrounding sentences, including who said what.</p>
        ${figure('answer')}
        <p>Open a numbered citation to see the highlighted match. Read the sentences around it. In June’s July phone note, for instance, her sister reported nausea. The high copay explains why June never picked up the medicine. An answer can cite the right note and still confuse the two people.</p>
        <p><a href="./stories.html#infection">Try the fictional surgery example →</a> Compare what was reported by phone with what the nurse later observed. A planned test may have no result in the available records.</p>
        <details><summary>What leaves this device?</summary>
          <p>Reading a chart and ranking sources do not send them to an answer model. Asking with a key sends your question and the selected complete readable sources to OpenRouter and a model provider through <code>openrouter/free</code>. A note may include names. Use fictional data only. SMART and the provider view have no shared key. The three fictional cases use a separate Google Apps Script service. It accepts the question and source IDs, looks up the matching fictional records and sends them with the question through the free route. If the quota runs out, the sources remain available.</p>
          <p>A hospital would need to host the portal and an approved in-house language model in its controlled environment, limit access to authorized records and require a no-training agreement. This demo cannot diagnose a condition, recommend treatment or change your record.</p>
        </details>
      </section>
      <section class="card about-step">
        <h2>What would a provider see?</h2>
        <p>The <a href="https://jhffmn82.github.io/clearleaf/provider.html" target="_blank" rel="noopener noreferrer">provider demo</a> searches 11 fictional histories in browser memory. Try <b>Find evidence</b> to read the sources without a key. An optional one-time OpenRouter key enables a generated answer. This example is separate from your SMART chart and the local provider server.</p>
      </section>
      <div id="about-metrics"></div>
    </div>`;
  }
  globalThis.About = Object.freeze({ html, render });
})();
