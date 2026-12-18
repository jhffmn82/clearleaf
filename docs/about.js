// Only fixed examples and this file's diagram definitions enter Mermaid.
// Neither the chart nor the question is part of the diagram input.
(() => {
  'use strict';

  const diagrams = {
    build: {
      label: 'A read-only SMART connection',
      description: 'The patient starts in Clearleaf. The sandbox authorizes a single patient. The browser exchanges the code with PKCE, reads the Patient and related records, and checks ownership before opening the chart.',
      code: `flowchart LR
  A("Connect") --> B("SMART discovery")
  B --> C("Patient approval")
  C -->|code| D("Token exchange")
  D --> E("Read Patient")
  D --> F("Search 13 types")
  E --> G("Check ownership")
  F --> G
  G --> H("One chart")
  class A,B source
  class G,H focus
  class E,F evidence`
    },
    visit: {
      label: 'How different sources can describe one visit',
      description: 'In this fictional example, a visit has a report and a note. The report links to a measurement with a value and unit. The note supports a quoted passage. Both lead back to their original fields.',
      code: `flowchart LR
  V("Visit") --> R("Lab report")
  V --> N("Visit note")
  R -->|result| O("Observation")
  O --> F("Value and unit")
  N --> T("Readable text")
  T --> Q("Quoted passage")
  T -. "Optional AI" .-> M("Checked mention")
  class V focus
  class N,R source
  class F,Q evidence
  class M optional`
    },
    ask: {
      label: 'Patient search and optional answer generation',
      description: 'Search combines keyword and semantic ranks and follows chart links. Up to twenty sources support an evidence preview. Open the originals directly or request an optional answer with citations.',
      code: `flowchart LR
  Q("My question") --> K("Keyword rank")
  Q --> B("BGE similarity")
  K --> R("Combine ranks")
  B --> R
  R --> G("Follow links")
  G --> P("Up to 20 sources")
  P --> C("Check originals")
  P -. "Generate answer" .-> A("Cited AI draft")
  A --> C
  class Q source
  class P focus
  class C evidence
  class A optional`
    },
    cohort: {
      label: 'A separate research dataset',
      description: 'The research page uses a separate Synthea import. A local export counts rows and distinct patients. A supported question selects matching aggregate counts and displays equivalent SQL. A model can explain those counts with row citations.',
      code: `flowchart LR
  S("Synthea import") --> I("Indexed rows")
  I --> R("Count rows")
  I --> D("Count distinct patients")
  R --> E("Aggregate export")
  D --> E
  Q("Research question") --> F("Supported filters")
  F --> T("SQL and totals")
  E --> T
  T -. "Optional AI" .-> A("Cited explanation")
  class S,Q source
  class E focus
  class T evidence
  class A optional`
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
  function html(s = {}) {
    // About can also appear before sign-in. The caller supplies the deployment
    // flag. Never interpolate user-controlled chart values or credentials.
    const hosted = s.hosted === true;
    const walkthrough = hosted ? `
      <section class="card about-step">
        <span class="eyebrow">Captioned video</span>
        <h2><a href="./Clearleaf-demo.mp4?v=portal" target="_blank" rel="noopener noreferrer">Watch the narrated walkthrough</a></h2>
        <p>See the sandbox connection, follow a result to its source and explore aggregate research questions. The video uses fictional data and a stock narration voice.</p>
      </section>` : '';
    const storage = hosted
      ? 'On this hosted site the chart and search index stay in browser memory. A key entered for one answer lasts for that request. In <b>Data &amp; settings</b>, <b>Enable AI for this tab</b> uses a temporary key to extract eligible synthetic text automatically and to answer questions. Sign out to clear it.'
      : 'The local patient service creates a temporary SQLite database for each connected tab. It requests cleanup on sign-out and expires idle sessions after 20 minutes. A Windows key saved in the separate local workspace can trigger automatic extraction when you connect or refresh a changed chart. Check the welcome screen before connecting. Use <b>Forget key</b> in that workspace to remove the saved key.';
    return `<div class="about-page">
      <div class="intro">
        <span class="eyebrow">About Clearleaf</span>
        <h1>How your chart comes together</h1>
        <p>Clearleaf brings visits, results and notes into one searchable chart. Follow a citation to see where an entry came from and what the original record says.</p>
        <p><b>Synthetic data only.</b> This is an educational demonstration. Do not use it for clinical decisions.</p>
      </div>
      ${walkthrough}

      <section class="card about-step">
        ${step('01', 'Connect to one chart')}
        <p><b>Connect my health records</b> opens the SMART Health IT R4 sandbox. Choose a fictional patient there and approve read access. The portal shows one authorized patient at a time. Use <b>Sign out</b> to end the session before switching.</p>
        ${figure('build')}
        <details><summary>How does SMART authorization work?</summary>
          <p>This standalone launch uses the sandbox’s FHIR base URL to discover its authorization and token endpoints. The public client ID <code>my_web_app</code> identifies Clearleaf. It grants no access by itself. <code>launch/patient</code> asks the server to identify the selected patient.</p>
          <p>The JavaScript client starts authorization with <code>FHIR.oauth2.authorize()</code>. The server redirects to the configured return address with a short-lived code. Clearleaf checks state. <code>FHIR.oauth2.ready()</code> exchanges the code with a PKCE verifier for an access token. The client uses that token for read-only FHIR requests.</p>
          <p>Clearleaf reads the selected Patient and searches 13 related resource types by patient ID. It checks patient references and pagination links. The server may grant fewer permissions than requested. Review coverage in <b>Data &amp; settings</b>.</p>
        </details>
        <details><summary>What if data is missing or changes?</summary>
          <p>Permissions, missing references or incomplete searches can leave gaps. An empty allergy list leaves allergy status unknown. A medication order alone cannot show that someone took it.</p>
          <p><b>Refresh records</b> requests a new snapshot. A successful update replaces the previous snapshot. A failed refresh can leave the earlier chart visible with a warning.</p>
        </details>
      </section>

      <section class="card about-step">
        ${step('02', 'Trace a finding back to the record')}
        <blockquote class="about-quote">“Did the note and the lab report describe <mark>the same test</mark>?”
          <cite>Illustrative question · Fictional example</cite>
        </blockquote>
        <p>A visit can link to a report and a note. The report can point to an individual measurement that the note also describes. Check the collection date, value, units and reference before counting two tests.</p>
        ${figure('visit')}
        <div class="about-points">
          <div><h3>Structured fields</h3><p>Open <b>FHIR source</b> to inspect the recorded fields. A report’s <code>result</code> reference can link to an Observation with a value and unit.</p></div>
          <div><h3>Written notes</h3><p>Compare a highlighted passage with nearby sentences. “Possible” and “denies” change the meaning. For HTML, positions refer to the displayed plain text.</p></div>
          <div><h3>Linked visits</h3><p>Open the encounter to see the other records linked to that visit. Fixed rules select entries for summaries, so relevant details can be omitted.</p></div>
        </div>
        <details><summary>What does the evidence table contain?</summary>
          <p>The <b>Evidence table</b> shows the date, row type, searchable text and linked sources for this chart. Filter by text, row type or category. Compare a fact or mention with the source passage, visit narrative or chart abstract. Several rows can describe the same event.</p>
          <p>Structured entries come from FHIR fields. Optional AI extraction proposes individual mentions from prose. Clearleaf checks the exact quote and highlighted phrase against the source. A valid quote can still be mislabeled, refer to a relative or describe a future plan.</p>
        </details>
      </section>

      <section class="card about-step">
        ${step('03', 'Ask about the same patient')}
        <p>Try “What measurements appear in my recent visits?” Search runs on this device within the authorized chart. You can open the sources without requesting an AI answer.</p>
        ${figure('ask')}
        <div class="about-points">
          <div><h3>Find evidence</h3><p>Keyword matches and similar meanings help find up to <b>20 distinct sources</b>. The results are ranked and may miss records.</p></div>
          <div><h3>Review the preview</h3><p><b>Ask AI</b> gathers up to 20 excerpts within a budget of about 26,000 characters. Check the dates, wording and source labels.</p></div>
          <div><h3>Check citations</h3><p><b>Generate answer</b> requests a draft based on those excerpts. Follow each numbered citation. A citation alone cannot establish accuracy.</p></div>
        </div>
        <details><summary>How do ThreadAtlas and retrieval-augmented generation work?</summary>
          <p>BM25 ranks keyword matches. A local BGE model splits long passages into overlapping windows and converts each window to a vector of 384 numbers. A record’s strongest matching window supplies its similarity score. Reciprocal rank fusion combines both lists. The search can follow links up to two steps away, then groups evidence by source.</p>
          <p>The hosted portal uses a browser adaptation of <a href="https://github.com/jhffmn82/threadatlas" target="_blank" rel="noopener noreferrer">ThreadAtlas</a>. The local patient server runs the Python retrieval code against the same tab’s isolated SQLite database and FTS5 index. Keyword search can still work when vector ranking is unavailable.</p>
          <p>Retrieval-augmented generation (RAG) gives the model the evidence preview as context. The patient search and answer stay scoped to one chart. No other patient’s records are added from the research dataset.</p>
        </details>
        <details><summary>What leaves this device?</summary>
          <p>The SMART sandbox receives the authorization and record requests. In OpenRouter mode, optional extraction sends eligible text to OpenRouter and its model providers. For an answer, <b>Generate answer</b> sends your question, a patient alias, source types, dates, excerpts and any AI labels. Names can still occur in text. Both use <code>openrouter/free</code> with no paid fallback.</p>
          <p>The presentation uses the local edition with Qwen running on the same computer. In that mode the patient chart and aggregate explorer use the local model for answers. A small model can select the wrong result, mislabel a quote or fail to extract text. Check the original record.</p>
          <p>${storage}</p>
          <p>The SMART client uses tab session storage for authorization. The portal signs out after 15 minutes of inactivity. Keep credentials, tokens and callback URLs out of shared material. Sign-out cannot recall text already sent.</p>
          <p>For identified patient data we would require an <b>in-house language model</b> inside the healthcare organization’s controlled environment, with access limited to authorized records. This prototype does not provide that environment.</p>
        </details>
      </section>

      <section class="card about-step">
        ${step('04', 'Explore a separate research dataset')}
        <p>The <a href="./research.html" target="_blank" rel="noopener noreferrer">cohort explorer</a> uses aggregate counts from a separate bulk import of <b>625 fictional Synthea charts</b>. The public table excludes SMART sessions and contains no patient names, IDs or note text.</p>
        ${figure('cohort')}
        <p>Try “How many patients have medication facts?” Compare the displayed query with the returned rows. A patient can appear in several source groups. The total counts each patient once. Recorded facts can include denials and repeated mentions, so counts cannot establish diagnoses or prevalence.</p>
        <details><summary>How is the larger table organized?</summary>
          <p>Each local index row in <code>record</code> links a chart (<code>pid</code>) and an entry (<code>rid</code>) to a source (<code>bundle</code>). The <code>kind</code> identifies a fact, passage, visit narrative or chart abstract. The row also holds searchable text (<code>body</code>), relationships (<code>edges</code>) and citations (<code>evidence</code>).</p>
          <p>The public export groups by indexed kind, FHIR source type, fact category and evidence period. Each combination includes row count, distinct patients, distinct types and rows in date bands. Supported questions select precomputed totals and show the equivalent SQLite query.</p>
          <p>For a research answer, the model receives only a normalized question, filter labels and numbered aggregate counts. Each citation leads to a row. The separate local research workspace can retrieve original records across its own synthetic dataset. A connected SMART chart never enters that workspace.</p>
        </details>
      </section>
      <div id="about-metrics"></div>
    </div>`;
  }
  globalThis.About = Object.freeze({ html, render });
})();
