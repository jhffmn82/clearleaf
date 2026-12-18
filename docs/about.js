// Only fixed examples and this file's diagram definitions enter Mermaid.
// Neither the chart nor the question is part of the diagram input.
(() => {
  'use strict';

  const diagrams = {
    build: {
      label: 'Ingestion and publication',
      description: 'Notes become searchable passages. A model can extract quoted facts. Structured fields supply facts directly. The patient graph and search index support the portal.',
      code: `flowchart LR
  N("Note text") --> P("Passages")
  N -. "AI extraction" .-> Q("Checked quotes")
  F("FHIR fields") --> S("Structured facts")
  P --> G("Patient graph")
  Q --> G
  S --> G
  G --> I("Local index")
  I --> W("Patient portal")
  class N,F source
  class Q optional
  class G,W focus`
    },
    visit: {
      label: 'A visit and its supporting evidence',
      description: 'In the demo, the August visit precedes the December visit. The December visit links both the review note and the lipid panel. The note contains the quoted sentence and the panel links the LDL measurement.',
      code: `flowchart LR
  A("August visit") <-->|next / previous| D("December visit")
  D --> N("Review note")
  D --> R("Lipid panel")
  N -->|passage| Q("Original sentence")
  R -->|result| V("LDL 133 mg/dL")
  class D focus
  class N,R source
  class Q,V evidence`
    },
    ask: {
      label: 'Retrieval and optional answer generation',
      description: 'A question searches by keywords and meaning. Ranking and graph links bring related material into a preview. Open sources locally or authorize an AI answer and follow its citations.',
      code: `flowchart LR
  Q("Question") --> K("Keywords")
  Q --> V("Meaning")
  K --> R("Fuse ranks")
  V --> R
  R --> G("Follow links")
  G --> P("Review evidence")
  P --> S("Open sources")
  P -. "Authorize" .-> A("Cited AI answer")
  class Q source
  class P focus
  class S evidence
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
    const mode = s.smart
      ? 'You’re viewing one authorized sandbox patient. Disconnect to return to the demo directory.'
      : 'You’re in the demo workspace. Connect SMART to explore one synthetic sandbox chart.';
    return `<div class="about-page">
      <div class="intro">
        <span class="eyebrow">About Clearleaf</span>
        <h1>From unstructured notes to a patient portal</h1>
        <p>Clearleaf automatically builds a knowledge graph and patient portal from clinical notes and structured FHIR records. Patients can trace findings back to source text. The same evidence powers chart search and answers through retrieval-augmented generation (RAG).</p>
      </div>

      <section class="card pages-info">
      <div class="heading"><h2>Watch the Clearleaf demo</h2><a href="https://github.com/jhffmn82/clearleaf" target="_blank" rel="noopener noreferrer">View source on GitHub</a></div>
      <p>This browser edition starts with two fictional charts. Search and imports run in your browser. Reloading clears added records. Use synthetic data only.</p>
      <video id="pages-demo" controls playsinline preload="metadata" aria-label="Clearleaf walkthrough with captions" tabindex="0">
      <source src="Clearleaf-demo.mp4" type="video/mp4">
      <track kind="captions" srclang="en" label="English" src="Clearleaf-demo.vtt">
      <a href="Clearleaf-demo.mp4">Open the Clearleaf walkthrough</a>
      </video><small class="pages-caption">Narration preview · Microsoft Zira synthetic voice · <a href="Clearleaf-demo.vtt">Read the English captions</a></small>
      <p>The walkthrough covers the full local edition. SQLite storage, the Python search worker and batch note extraction require the local server. The browser edition searches up to 12 charts by keyword across the directory and can compare up to 96 records by meaning within one chart.</p>
    </section>
      <section class="card about-step">
        ${step('01', 'Build a chart from incoming records')}
        <p>In the demo, open <b>Patients → Add records</b> to import a synthetic note or FHIR data. A single record can contain both structured fields and a written account of a visit.</p>
        ${figure('build')}
        <div class="about-points">
          <div><h3>Match the patient</h3><p>A reference like <code>Patient/example123</code> or a note header like <code>Patient ID: example123</code> can create a placeholder chart. A later Patient record fills in the demographics.</p></div>
          <div><h3>Keep the evidence</h3><p>Clearleaf preserves the original record, splits long text into passages and reads structured facts from FHIR fields. Text stays searchable even when AI extraction is pending.</p></div>
          <div><h3>Connect and publish</h3><p>References link notes to visits and reports to results. In the local edition, the server indexes the graph in SQLite. A chart can appear in Patients while its search vectors and portal page are still being built.</p></div>
        </div>
        <details><summary>What happens when a record is corrected or lacks an ID?</summary>
          <p>A name alone never assigns a patient. Review unassigned records in <b>Library</b> before linking them to a chart. If a referenced visit arrives later, the graph can connect it then.</p>
          <p>Each source has a resource type and ID. Reordering JSON keys creates no new version. For changed records, Clearleaf retains older snapshots and rejects conflicting patient references for the same key. Comparable update times and numeric version IDs help identify the current version. Without them, arrival order can matter. <b>Source version</b> covers only revisions received here.</p>
        </details>
        <details><summary>How does the local edition extract individual facts from a passage?</summary>
          <p>Atomic facts from narrative text require an AI extraction run. Leave the key blank during import to queue eligible notes locally. To start a run, choose <b>Import and extract</b> or use <b>Extract notes</b> for saved records. Enter your OpenRouter key and confirm that the data is synthetic.</p>
          <p>The local service keeps the key in memory for the run. It sends eligible text to OpenRouter and its model providers one note at a time. Long notes can take several requests. Keep the local server running. You can return to the queue to review model names, progress and failed jobs, then retry individual failures.</p>
          <p>Clearleaf checks each proposed quote and highlighted phrase against the source. For an HTML attachment, character positions refer to the readable text converted from the markup. An exact quote can still be misclassified or describe someone else.</p>
        </details>
      </section>

      <section class="card about-step">
        ${step('02', 'Follow one finding back to its source')}
        <p>In the fictional demo chart, open <b>Maya Sullivan</b>, search for <b>LDL</b> and select <b>December lab review</b>. The first sentence puts two readings in context.</p>
        <blockquote class="about-quote">“LDL was <mark>133 mg/dL</mark>, down from 139 mg/dL in August.”
          <cite>December 12, 2026 · <code>DocumentReference/dec26-results</code></cite>
        </blockquote>
        ${figure('visit')}
        <p>Open the December wellness visit and follow the lipid panel to the LDL result. The note and the result describe the same measurement. For the earlier value, follow the previous visit to the August 21 panel.</p>
        <details><summary>Inspect the evidence trail in the FHIR records</summary>
          <p>The review note links to <code>Encounter/dec26</code>. The quote starts at character zero in its decoded attachment. The lipid panel <code>DiagnosticReport/dec26-lipids</code> points to <code>Observation/dec26-ldl</code> through <code>result</code>. Check <code>valueQuantity.value</code> and <code>valueQuantity.unit</code> for the number and unit. The August reading comes from <code>Observation/aug26-ldl</code>.</p>
          <p>A numbered citation opens source evidence. Quoted facts retain the source version and text positions. Structured facts point to the fields they came from. Check surrounding words such as “denies” or “possible” and distinguish the document date from the event date.</p>
        </details>
        <details><summary>How does the graph create the visit story and patient abstract?</summary>
          <p>Each encounter forms a group called a cell. Previous and next links connect visits in the same chart. A visit narrative combines visit details with up to four selected facts. The patient abstract selects entries such as dated conditions, the latest visit, a note excerpt and a care plan when available.</p>
          <p>Fixed rules choose these entries. They can leave out relevant evidence or show conflicting information. The original passages and linked records remain available for review.</p>
        </details>
      </section>

      <section class="card about-step">
        ${step('03', 'Ask a question and check the answer')}
        <p>Try <b>“How did my LDL change between August and December?”</b> The indexed passages, facts, visit narratives and abstract form the RAG corpus. Search runs locally. You decide whether to send the selected evidence for an AI answer.</p>
        ${figure('ask')}
        <div class="about-points">
          <div><h3>Retrieve</h3><p>Search combines matches for exact terms with passages that have similar meanings. Following graph links can bring a related visit or result into view.</p></div>
          <div><h3>Review</h3><p><b>Ask AI</b> uses one chart. In the demo, <b>Ask all patients</b> draws from the highest-ranked records across charts. Both exclude Library. Check the patient labels, dates and excerpts.</p></div>
          <div><h3>Verify</h3><p>Only <b>Generate answer</b> sends the question and selected evidence to OpenRouter. Follow each numbered citation to check the wording, date, value and unit for the right patient.</p></div>
        </div>
        <details><summary>Inside the local search index and ThreadAtlas ranking</summary>
          <p>SQLite FTS5 ranks keyword matches with BM25. A local ONNX model, quantized <code>Xenova/bge-small-en-v1.5</code>, turns sentences or short windows into 384-number vectors. A record’s strongest matching window supplies its similarity score.</p>
          <p>The Python worker uses the ranking and graph traversal code from <a href="https://github.com/jhffmn82/threadatlas" target="_blank" rel="noopener noreferrer">ThreadAtlas</a>. Reciprocal rank fusion combines the keyword and vector rankings. The worker follows links up to two steps away. Clearleaf adapts ThreadAtlas to patient charts, uses FHIR references for links and groups evidence by source.</p>
          <p>Single-chart queries can compare every indexed vector. Above 15,000 patient vectors, a directory search probes a limited set of similar vectors. The evidence preview balances patients represented among the top 80 records. Some patients may be missed, so a directory answer cannot establish a complete count. SMART search runs in the browser for one patient. Keyword search remains available when semantic ranking is unavailable.</p>
        </details>
        <details><summary>What leaves the computer when I ask a question?</summary>
          <p>The browser uses your key for one answer request and does not save it. Patient labels such as P1 replace names in the prompt headings, but excerpts can contain identifying text. Both answers and note extraction use <code>openrouter/free</code> with no paid fallback. Providers can reject a request. Only simulated model responses have been tested.</p>
          <p>Citation and number checks cannot establish whether an answer follows from the evidence. The model may misread dates, negation or the person being discussed. Keep keys and SMART tokens out of chat, screenshots and recordings.</p>
        </details>
      </section>

      <section class="card about-step">
        ${step('04', 'Understand the scope of the data')}
        <p>${mode} Use <b>synthetic data only</b>. This educational prototype provides no medical advice. Restricted access, missing records and unreadable attachments can leave gaps. A blank allergy list cannot establish that a patient has no allergies.</p>
        <details><summary>Where are records and credentials stored?</summary>
          <p>In the local edition, the SQLite database and search index persist on this computer even after browser data is cleared. Anyone using this local server can open the same demo charts. Use a trusted, single-user computer.</p>
          <p>SMART authorization stays in this tab’s session storage. The connected chart stays in browser memory. Only the local edition lets you choose <b>Index sandbox records</b> on Patients and confirm. This saves the synthetic records to SQLite, queues eligible notes and disconnects SMART. That transfer sends nothing to OpenRouter.</p>
        </details>
        <details><summary>How does a read-only SMART on FHIR launch work?</summary>
          <p><b>Connect SMART</b> starts a standalone patient launch with the SMART Health IT R4 sandbox. The JavaScript client discovers the authorization and token endpoints. <code>FHIR.oauth2.authorize()</code> requests patient context and read scopes under the public client ID <code>my_web_app</code>. Clearleaf checks the returned state and <code>FHIR.oauth2.ready()</code> exchanges the authorization code with PKCE.</p>
          <p>Clearleaf reads the authorized Patient and requests 13 related resource types. It filters by patient and checks ownership before adding results. A server can grant fewer scopes. Clearleaf never writes to the sandbox. An earlier launch succeeded. The expanded scope set including ClinicalImpression and Composition has yet to be tested end to end.</p>
        </details>
        <details><summary>How much text was in the public synthetic dataset?</summary>
          <p>In a separate audit of 625 Synthea-tagged patients on the public SMART R4 server, 107 had text in at least one of the fields checked across 13 resource types. Some text came from generated tables or repeated structured values. These figures describe that snapshot and the fields inspected.</p>
          <p>The separate cohort import searches for patient tags and resource tags, checks ownership and groups records by patient in a separate database. The interactive SMART connection remains limited to the authorized patient.</p>
        </details>
      </section>
      <div id="about-metrics"></div>
    </div>`;
  }
  globalThis.About = Object.freeze({ html, render });
})();
