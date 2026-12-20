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
      label: 'What happened after the prescription?',
      description: 'The first visit records a prescription. A later call describes use and a follow-up note reports a change. Check each statement against a dated source.',
      code: `flowchart LR
  V("First visit") --> R("Prescription")
  N("Later phone call") --> T("Reported use")
  F("Follow-up visit") --> Q("Change in symptoms")
  R --> E("Check dates and sources")
  T --> E
  Q --> E
  E --> C("Questions for the visit")
  class V,N,F source
  class E focus
  class R,T,Q evidence`
    },
    atlas: {
      label: 'How the local service processes one chart with ThreadAtlas',
      description: 'A language model reads each note for entities, relationships and narratives. ThreadAtlas reconciles names, summarizes the chart and checks claims. Clearleaf validates quotations before indexing the results with their original passages.',
      code: `flowchart LR
  N("Dated notes") --> E("Entities")
  E --> F("Quoted facts")
  F --> C("Note narratives")
  C --> M("Reconcile names")
  M --> A("Chart and entity abstracts")
  A --> V("Check support")
  V -->|Flagged| R("Second reading")
  R --> V2("Recheck or drop")
  V --> Q("Validate source spans")
  V2 --> Q
  Q --> I("SQLite + BGE")
  I --> W("Chart view")
  class N source
  class V,Q focus
  class I,W evidence`
    },
    ask: {
      label: 'Patient search and optional answer generation',
      description: 'Search one chart, reorder candidate sources on this device, then check original passages and linked records. Review the excerpts before optionally requesting a cited draft.',
      code: `flowchart LR
  Q("Patient question") --> K("Keywords + BGE")
  K --> L("Rank fusion + chart links")
  L --> R("MiniLM reranker")
  R --> T("Original passages")
  R --> G("Linked records")
  G --> P("Check the source")
  T --> P
  P --> C("Review excerpts")
  C -. "Optional model" .-> A("Cited draft")
  class Q source
  class P focus
  class C evidence
  class A optional`
    },
    cohort: {
      label: 'Reviewing follow-up after discharge',
      description: 'The local research workspace identifies eligible inpatient returns in a separate fictional database. Review notes between discharge and readmission. Patients without usable notes remain in the count.',
      code: `flowchart LR
  S("Fictional charts") --> I("Inpatient discharges")
  I --> E("Return within 30 days")
  E --> T("Notes in the interval")
  E --> N("No usable notes")
  N --> U("Unknown")
  T -. "Local model" .-> A("Draft labels")
  A --> D("Review citations")
  D --> C("Updated totals")
  U --> C
  class S,I source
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
        <span class="eyebrow">Earlier panel demonstration</span>
        <h2><a href="./Clearleaf-feedback.mp4?v=panels" target="_blank" rel="noopener noreferrer">Watch the narrated walkthrough</a></h2>
        <p>Follow a result to a lab report, inspect the evidence for a generated answer, then compare paired reports in a separate research dataset. The recording uses the local edition and fictional data.</p>
      </section>` : '';
    const storage = hosted
      ? 'On this hosted site the chart and search index stay in browser memory. A key entered for one answer lasts for that request. In <b>Data &amp; settings</b>, <b>Enable AI for this tab</b> uses a temporary key to extract eligible synthetic text automatically and to answer questions. Sign out to clear it.'
      : 'The local patient service creates a temporary SQLite database for each connected tab. It requests cleanup on sign-out and expires idle sessions after 20 minutes. A Windows key saved in the separate local workspace can trigger automatic extraction when you connect or refresh a changed chart. Check the welcome screen before connecting. Use <b>Forget key</b> in that workspace to remove the saved key.';
    return `<div class="about-page">
      <div class="intro">
        <span class="eyebrow">About Clearleaf</span>
        <h1>Empowering Patients Through Knowledge Extraction and RAG</h1>
        <p>What did I try, and what changed afterward? Search across visits, then follow each citation to its original note or measurement. You can compare a prescription with what the patient later reported taking.</p>
        <p><a href="./stories.html" target="_blank" rel="noopener noreferrer">Try a separate fictional case →</a> These authored examples work without SMART sign-in. They never use your connected chart.</p>
        <p><b>Synthetic data only.</b> This is an educational demonstration. Do not use it for clinical decisions.</p>
      </div>
      ${walkthrough}

      <section class="card about-step">
        ${step('01', 'Connect to one chart')}
        <p><b>Connect my health records</b> opens the SMART Health IT R4 sandbox. Its list of fictional patients simulates sign-in. Never enter a real password in the sandbox.</p>
        <p>In a real connection you sign in with your health system. It limits access to your chart or one you are authorized to manage, such as a child’s. You review what the app wants to read. Clearleaf receives permission for one authorized patient at a time and never sees your password. <b>Sign out</b> ends the Clearleaf session. Your health system has a separate sign-out.</p>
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
        <blockquote class="about-quote">“Which medicines did I <mark>actually try</mark>, and why did I stop?”
          <cite>Illustrative question · Fictional example</cite>
        </blockquote>
        <p>An order records a prescription. A phone call may tell you whether it was filled or stopped. Check who made each statement. A relative’s experience can appear in the same note as the patient’s.</p>
        ${figure('visit')}
        <div class="about-points">
          <div><h3>Recorded values</h3><p>The graph may round a measurement. <b>Source evidence</b> highlights the exact recorded number and unit. Check the collection date, status and category when available.</p></div>
          <div><h3>Written notes</h3><p>Read the highlighted passage in the original note. Words like “possible” and “denies” change the meaning. For HTML, positions refer to the displayed plain text.</p></div>
          <div><h3>Linked visits</h3><p>Open the encounter to see the other records linked to that visit. A generated summary can omit a detail or describe a plan as an event. Check the dated notes.</p></div>
        </div>
        <details><summary>What does the evidence table contain?</summary>
          <p>The <b>Evidence table</b> shows the date, row type, searchable text and linked sources for this chart. Filter by text, row type or category. Compare a fact or mention with the source passage, visit narrative or chart abstract. Several rows can describe the same event.</p>
          <p>Structured entries come from FHIR fields. Search also covers original passages. On GitHub Pages, a temporary key enables a simpler mention labeler. The Python extraction pipeline below requires the local service.</p>
        </details>
        <h3>How the local service builds the chart</h3>
        <p>With a model configured, ThreadAtlas treats each eligible note as a dated part of one patient’s record. It reads each note for people, medicines and other entities, then extracts relationships with quotations and writes narratives. A new note can change which names refer to the same thing and how the chart is summarized.</p>
        ${figure('atlas')}
        <details><summary>Which statements can I verify?</summary>
          <p>ThreadAtlas checks proposed facts against passages and can revisit or discard a claim. Clearleaf checks the record version and the exact characters behind a quotation. If a fact names a linked medicine but its quote says only “planned to start,” Clearleaf keeps the passage and withholds that fact.</p>
          <p>Generated narratives and abstracts link to contributing notes. Those links show the material the model read. They cannot establish that every sentence is accurate. The search can match a generated row, then send the original wording to the answer model.</p>
        </details>
      </section>

      <section class="card about-step">
        ${step('03', 'Ask about the same patient')}
        <p>Use a medicine, symptom or test named in your chart. Ask what happened at a later visit. Search runs on this device without a key. If a note is missing from the preview, inspect <b>All sources</b> and try another term.</p>
        ${figure('ask')}
        <div class="about-points">
          <div><h3>Find evidence</h3><p>The first search ranks up to <b>20 distinct sources</b>. Clearleaf can recover a later passage from the same document or a care plan linked to the diagnosis.</p></div>
          <div><h3>Review the preview</h3><p><b>Ask AI</b> gathers up to 20 excerpts within a budget of about 26,000 characters. Open <b>How the evidence was found</b> to see the ranking and additional links. Review the dates and wording before you send anything.</p></div>
          <div><h3>Check citations</h3><p><b>Generate answer</b> requests a draft based on those excerpts. Follow each numbered citation. A citation alone cannot establish accuracy.</p></div>
        </div>
        <details><summary>How do ThreadAtlas and retrieval-augmented generation work?</summary>
          <p>BM25 ranks keyword matches. A local BGE model splits long passages into overlapping windows and converts each window to a vector of 384 numbers. A record’s strongest matching window supplies its similarity score. Reciprocal rank fusion combines both lists. The search can follow links up to two steps away, then groups evidence by source.</p>
          <p>A second model, a MiniLM cross-encoder, reads your question together with text from each of up to 20 candidate sources. It runs in the browser. For narrative questions, it reorders the first five matches and the remaining sources separately. A single sort pushed useful notes down in an early test. Measurements and panels still use a single sort. Compare the original and new positions under <b>How the evidence was found</b>. If MiniLM is unavailable, the original order stays visible.</p>
          <p>A higher rank is a search suggestion. Clearleaf checks the actual test, date and report references before grouping results. A verified link can add a result the search missed.</p>
          <p>The hosted portal uses a browser adaptation of <a href="https://github.com/jhffmn82/threadatlas" target="_blank" rel="noopener noreferrer">ThreadAtlas</a>. The local patient server runs the Python retrieval code against the same tab’s isolated SQLite database and FTS5 index. Keyword search can still work when vector ranking is unavailable.</p>
          <p>Retrieval-augmented generation (RAG) sends the patient’s question with the selected excerpts. For “What did I actually try?”, a prescription can establish the plan. A later call can explain how long you took a medicine, why you stopped and whether you picked up the next one. Check whose experience each citation describes. The patient search and answer stay scoped to one chart.</p>
        </details>
        <p>For a lab example, ask “What other tests were on the same panel as my total cholesterol?” Include a date from the chart. <a href="./study.html" target="_blank" rel="noopener noreferrer">Compare rankings across 12 synthetic charts →</a></p>
        <details><summary>Did report links improve retrieval?</summary>
          <p>In a <a href="https://github.com/jhffmn82/clearleaf/blob/main/PANEL-EVAL.md" target="_blank" rel="noopener noreferrer">12-chart synthetic test</a>, the first 20 results contained 33 of 36 expected companion measurements. A general two-step graph search found the same 33. Following the specific report references brought all 36 into the evidence previews.</p>
          <p>We also checked the first five sources per chart, including the requested measurement and report. MiniLM moved the requested measurement higher in eight charts and lower in one, with three unchanged. Before and after reranking, 44 of 60 positions contained an expected source. The linked previews contained all 60 by following the same references used to define the test. This small study measures retrieval, not answer accuracy.</p>
          <p>Test names and date formats have limited coverage. An unrecognized phrase can still produce irrelevant matches. Clearleaf asks for clarification if several reports fit. Missing references and truncated previews can leave gaps.</p>
        </details>
        <details><summary>What leaves this device?</summary>
          <p>The SMART sandbox receives the authorization and record requests. In OpenRouter mode, optional extraction sends eligible text to OpenRouter and its model providers. For an answer, <b>Generate answer</b> sends your question, a patient alias, source types, dates, excerpts and any AI labels. Names can still occur in text. Both use <code>openrouter/free</code> with no paid fallback.</p>
          <p>The authored cases use a separate index. In browser mode an optional answer uses a one-time OpenRouter key. With the local Qwen patient server, extraction and answers run on the same computer. A model can select the wrong result, mislabel a quote or fail to extract text. Check the original record.</p>
          <p>${storage}</p>
          <p>The SMART client uses tab session storage for authorization. The portal signs out after 15 minutes of inactivity. Keep credentials, tokens and callback URLs out of shared material. Sign-out cannot recall text already sent.</p>
          <p>For identified patient data we would require an <b>in-house language model</b> inside the healthcare organization’s controlled environment, with access limited to authorized records. This prototype does not provide that environment.</p>
        </details>
      </section>

      <section class="card about-step">
        ${step('04', 'Review evidence across cases')}
        <p>In the <a href="./stories.html#infection" target="_blank" rel="noopener noreferrer">fictional procedure review</a>, follow a patient’s phone call and later examinations. Check the wound site and the speaker. A planned swab does not establish a result. A professional makes the final determination.</p>
        <p>A separate local workspace can investigate barriers to follow-up after discharge. A database query identifies patients who returned within 30 days. A reviewer checks the original passages, records a decision and explains the reason. A missing note leaves the answer unknown.</p>
        ${figure('cohort')}
        <details><summary>How do I replay the readmission review?</summary>
          <p>In one synthetic test the local model matched 7 of 32 reference labels. In another, a free OpenRouter route matched 26 of 32 after retries. Two unknown cases became explicit denials. The groups and models differed. Treat both as provisional and check the notes. The SQL worklist keeps missing cases in the denominator.</p>
          <p>To find similar histories, BGE compares the question and selected notes with passages from other eligible patients. MiniLM scores the leading passage for each of up to 32 candidates. The two rankings select five examples. These examples cannot establish a rate across a population.</p>
          <p>Start the local model and workspace with <code>node serve.cjs --workspace --local-model</code>. Open <code>http://127.0.0.1:4177/review.html</code>. Load the eight examples and select January 2026. Check the passages between discharge and the next inpatient admission. The local model can miss a denial or mistake a transportation problem for the reason a visit was missed.</p>
        </details>
        <p>The earlier <a href="./research.html" target="_blank" rel="noopener noreferrer">cohort explorer</a> uses a separate import of <b>625 fictional Synthea charts</b>. This dataset excludes SMART sessions. It contains aggregate totals and selected dated measurements under anonymous chart numbers. Names, source identifiers and note text stay out of this export.</p>
        <p>Try “Where did LDL and triglycerides move in opposite directions?” The exporter followed each report to its four measurements. Of 433 charts with complete panels, 408 have a usable pair. The app compares the two most recent qualifying dates per chart. Open a citation to see the dated source values. A change on a chart cannot explain its cause.</p>
        <details><summary>How is the larger table organized?</summary>
          <p>Each local index row in <code>record</code> links a chart (<code>pid</code>) and an entry (<code>rid</code>) to a source (<code>bundle</code>). The <code>kind</code> identifies a fact, passage, visit narrative or chart abstract. The row also holds searchable text (<code>body</code>), relationships (<code>edges</code>) and citations (<code>evidence</code>).</p>
          <p>The public export groups by indexed kind, FHIR source type, fact category and evidence period. Each combination includes row count, distinct patients, distinct types and rows in date bands. Supported questions select precomputed totals and show the equivalent SQLite query.</p>
          <p>Linked panels supports four comparisons. The app computes directions, then an optional model describes selected pairs using only their dated trend rows. Aggregate counts uses a separate normalized question, filter labels and numbered totals. Counts can include repeated mentions or denials and cannot establish diagnoses. The separate local research workspace can retrieve original records across its own synthetic dataset. A connected SMART chart never enters that workspace.</p>
        </details>
      </section>
      <div id="about-metrics"></div>
    </div>`;
  }
  globalThis.About = Object.freeze({ html, render });
})();
