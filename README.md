# Clearleaf · Patient wiki

**[Open the browser demo](https://jhffmn82.github.io/clearleaf/)** · [Source on GitHub](https://github.com/jhffmn82/clearleaf) · [Watch the walkthrough](docs/Clearleaf-demo.mp4) · [Captions](docs/Clearleaf-demo.vtt)

The browser edition in [docs/](docs/) starts with two hand-authored fictional patients. Imports and edits last until reload. The directory and keyword files derive solely from the [authored examples](dist/wiki-sample.js). The local edition adds SQLite, Python ranking and batch note extraction. Both editions are educational prototypes for synthetic data only.

Clearleaf turns incoming synthetic records into searchable patient charts. Start in **Patients** to find a chart, add records or ask a question across the demo directory. Open a chart to trace an observation back to its report, encounter and source. Connect to the SMART Health IT sandbox to review one authorized synthetic patient.

**Local, single-user educational demo. Use synthetic data only.** The [GitHub Pages preview](https://jhffmn82.github.io/clearleaf/) uses the authored examples in a browser session. The full edition uses the local application server. Opening `dist/index.html` directly or uploading `dist/` to static hosting leaves the database and workers unavailable.

## Launch instructions

Install Node.js 24 and Python 3.10 or later with SQLite FTS5 support. The Node server uses built-in modules, and the BGE model and ONNX runtime are bundled. The Python search worker requires NumPy. From the extracted project directory, create a virtual environment once.

Windows PowerShell

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:CLEARLEAF_PYTHON = (Resolve-Path .\.venv\Scripts\python.exe).Path
node serve.cjs
```

On later starts, double-click **Start Clearleaf.cmd** in the same folder. It detects the Windows virtual environment. If launching manually, set `CLEARLEAF_PYTHON` to the interpreter path in each new terminal.

macOS and Linux

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
export CLEARLEAF_PYTHON="$PWD/.venv/bin/python"
node serve.cjs
```

Open [http://127.0.0.1:4176/](http://127.0.0.1:4176/). Keep the terminal running. First launch seeds the SQLite database and starts local indexing. New charts can appear in the directory before they are ready to open. Wait for indexing to finish. Existing demo imports persist on restart. SMART and optional OpenRouter requests require internet access.

1. Leave the terminal running and open the start URL in a current browser. The **Patients** directory lists Maya Sullivan, Eli Brooks and any patients imported into the demo. Search for a name and select **Open chart** to explore an example. Select **Patients** in the portal navigation to return to the directory.
2. Select **Connect SMART**. The app launches the **SMART Health IT R4 sandbox** in **patient standalone** mode. Use the same tab and allow session storage. The public client settings are already supplied. There is no separate launcher setup or API key to enter.
3. Choose a synthetic patient on the sandbox screen, sign in as that patient and approve the requested access if prompted.
4. After the redirect, the authorized patient’s **Overview** opens. Verify the patient’s identity. Open **Encounters** and **Documents** to inspect what the server returned. Individual categories may be empty. During a SMART session, **Patients** lists only the authorized patient. Disconnect and start a new launch to switch patients.

If authorization expires or the return fails, reopen the starting URL and connect again. Keep the same host, port and path throughout. Use Ctrl+C in the terminal to stop the server.

**Optional sandbox import.** To include this synthetic chart in the local search index, return to **Patients → Index sandbox records** during a SMART session. Review the scope, then choose **Save and disconnect**. Clearleaf copies the current FHIR resources to SQLite, queues eligible text locally and returns to the directory. This action sends nothing to OpenRouter. The records persist in the local workspace. Authorization tokens never enter the database.

**Troubleshooting.** If keyword search works but semantic ranking is unavailable, check the Python interpreter and run the Python tests below. If a new chart stays pending, check that `dist/vendor/` contains the ONNX model, vocabulary and WASM runtime, and that the project’s data directory is writable. Restarting the server resumes local indexing. Interrupted model jobs need a new authorized run. Set `PORT` before launch to change the port. Keep the same address through a SMART redirect.

## Separate public sandbox import

The optional bulk importer targets the `synthea-5-2019` cohort on the [public SMART R4 test server](https://r4.smarthealthit.org/metadata). It is independent of patient-authorized SMART reads. Use the local server with its default data directory. Budget several GB of disk space and time for model inference. From the project root, run these commands in order.

```sh
node backend/pull-cohort.cjs
node backend/import-cohort.cjs
node serve.cjs
```

The downloader checks the advertised search types for direct tags and supported patient references. It follows pagination, deduplicates by resource type and ID, and keeps a compressed copy in `data/synthea-raw.sqlite`. Review the per-query status before using the import. Rerun the downloader to resume an interrupted acquisition. This archive captures the first copy of each resource. It is a snapshot, not a live change feed.

The importer adds new archive rows to `data/synthea.sqlite` only when ownership resolves to one of the tagged patients and the chart supports the type. The archive map lists other records separately. Restart Clearleaf after the first import. **Patients → Synthea** switches between independent databases. On a chart use **All sources** to browse by type, including assessments and service requests. A source preview during indexing reads the stored graph. The final snapshot is created once the chart’s vector queue drains. A second terminal can run `node backend/fast-index.cjs data/synthea.sqlite --threads=3` to assist local indexing. Both workers recheck the queue before storing vectors.

**Extract notes** has a source type filter. Eligible text includes short descriptions and administrative notes. A queued item does not imply a full clinical narrative. Review synthetic data and provider access before sending selected text. Neither the bulk archive nor any local user imports are included in the public browser preview.

## Requirement 1 — Working app and clear purpose

Patients often need to answer questions like “Which visit documented this medication?” Clearleaf lets them move between an overview, encounters, documents and topic pages while keeping the original records available. Beyond the starter’s patient view, it links records to visits, groups evidence by topic, searches across sources and lets users organize additional synthetic records.

In **Patients**, select **Open chart** for Maya Sullivan. Find her December 12, 2026 wellness visit. Compare the lab review with the lipid panel, then search for `LDL` to find earlier results. Return to **Patients** and open Eli Brooks’s chart to explore a shorter history with a wrist injury and missing categories.

To see how Clearleaf handles records that arrive out of order, return to **Patients** and choose **Add records**. Import the [example report](examples/01-report.json), then the [visit and result](examples/02-visit-and-result.json) and finally the [correction](examples/03-corrected-result.json). Open Maya’s October LDL report to compare the corrected value with its earlier version. The [unassigned note](examples/04-library-note.txt) goes to **Library** for review.

## Requirement 2 — FHIR data retrieval and use

In [wiki-smart.js](dist/wiki-smart.js), `complete()` obtains the authorized patient ID and calls `client.patient.read()` for `GET Patient/{id}`. It checks that the returned Patient matches that ID. For each remaining type, `search()` calls `client.request()` for `GET {type}?patient={id}&_count=100` and follows checked next-page links.

| Requested read scope | What Clearleaf uses it for |
|---|---|
| `patient/Patient.read` | Name, birth date and identity of the selected chart |
| `patient/Encounter.read` | Visit dates, titles and visit context |
| `patient/Condition.read` | Recorded problems and their status |
| `patient/Observation.read` | Dated measurements, components and units |
| `patient/DiagnosticReport.read` | Reports and references to the observations they summarize |
| `patient/Procedure.read` | Procedures recorded during a visit |
| `patient/MedicationRequest.read` | Medication orders |
| `patient/MedicationStatement.read` | Reported medication use, distinct from an order |
| `patient/AllergyIntolerance.read` | Documented allergies and reactions |
| `patient/Immunization.read` | Vaccine history |
| `patient/CarePlan.read` | Recorded care plans |
| `patient/DocumentReference.read` | Note metadata and supported document content |
| `patient/ClinicalImpression.read` | Assessment summaries and notes |
| `patient/Composition.read` | Text in document sections and nested sections |

The adapter checks ownership through `subject.reference` or, for allergies and immunizations, `patient.reference`. [The chart builder](dist/graph.js) uses `encounter`, `DocumentReference.context.encounter` and `DiagnosticReport.result` to connect visits, documents and results. For example, a report can reference several measurements that each carry their own value and unit.

**Verification scope.** On December 18, 2026 the GitHub Pages app completed a live SMART sandbox launch. A patient read and all 13 related searches succeeded, including ClinicalImpression and Composition. The selected fictional patient returned 151 related records, including 16 encounters and 99 observations. ClinicalImpression and Composition each returned zero entries. Disconnect restored the demo directory. The [text audit](TEXT-AUDIT.md) describes a separate read-only inventory of the public sandbox and local examples. Its counts do not predict which records one authorized patient will return.

## Requirement 3 — SMART workflow and settings

Show [the SMART adapter](dist/wiki-smart.js) during the recording. The bundled [FHIR JavaScript client](dist/vendor/fhir-client.js) handles discovery, redirects, token exchange and authenticated requests.

| Setting | Implementation |
|---|---|
| Launch | The patient starts from Clearleaf. The app supplies a fixed server preset. The authorization response supplies patient context. |
| FHIR base URL (`iss`) | `https://launch.smarthealthit.org/v/r4/sim/WzMsIiIsIiIsIkFVVE8iLDAsMCwwLCIiLCIiLCIiLCIiLCIiLCIiLCIiLDAsMSwiIl0/fhir` |
| Discovery | The SDK reads the server’s SMART configuration at `{iss}/.well-known/smart-configuration` to find the authorization and token endpoints. |
| Client ID | `my_web_app` identifies this public sandbox client. It grants no access by itself. No client secret is embedded. |
| Scopes | `launch/patient` asks the server to establish patient context. The read scopes above request access to specific resource types for that patient. The server can grant a subset. The adapter returns the granted scope string when available. |
| Redirect URI | `new URL('./', location.href).href` resolves to the app directory, `https://jhffmn82.github.io/clearleaf/` on Pages or `http://127.0.0.1:4176/` at the default local address. The return address must match the URI allowed for the client and the URI used during the code exchange. |

1. **Start.** `connect()` creates a random state key for this tab and calls `FHIR.oauth2.authorize()`. The SDK redirects to the authorization endpoint with the settings, state and a PKCE challenge.
2. **Return.** The authorization server redirects back with a short-lived authorization code and state. `authorizedClient()` checks the return against the saved state. `FHIR.oauth2.ready()` exchanges the code and PKCE verifier for an access token, or resumes an authorized session. The verifier ties the exchange to the browser that initiated it.
3. **Read.** Clearleaf checks the server, token and patient context. The SDK supplies the bearer token to the authorized FHIR requests above. The app removes callback parameters from the address bar. Disconnecting clears this app’s local SMART session.

## Requirement 4 — Accurate and understandable information

Follow a result back to its report or visit and compare the date, value and unit with the source. A missing allergy record means that the chart provides no allergy information. It cannot confirm the absence of allergies.

The adapter distinguishes completed, partial and failed searches. It requests up to 50 pages per resource type and skips entries whose patient ownership cannot be verified. A missing link, an unavailable document or a denied scope can leave gaps. The three-minute refresh can bring in new sandbox records while the session remains active.

### Adding synthetic records

All imports start at **Patients** in the demo. Select **Add records** to import a FHIR R4 JSON resource, a Bundle or a synthetic `.txt` or `.md` note. There is no patient picker at intake. When connected to SMART, you can review only the authorized patient’s records. Disconnect to return to the demo before importing additional records.

Clearleaf uses the ID on a FHIR Patient or a patient reference such as `Patient/example123` in `subject.reference` or `patient.reference`. For a text note, place a labeled ID at the top. The name is optional.

```text
Patient ID: example123
Patient name: Jan Example
Encounter ID: example-visit
Document date: 2026-10-07

Follow up in six weeks.
```

Only the patient ID is required for automatic assignment. Put all labels before the narrative. If an active record references a new valid ID, Clearleaf creates a placeholder chart until the corresponding FHIR Patient arrives. A matching name or date alone cannot identify the patient. Notes with missing or conflicting IDs stay in **Library**, outside patient searches. Review the original before linking an unassigned document to a chart. Importing the same resource key with a conflicting patient is rejected.

### Extracting facts from notes

**Structured facts and source passages are indexed locally.** The wiki can publish while note extraction is pending. Search for words in a document and open the passage to check its context. Creating categorized facts from free text requires a separate, authorized model run through the local server. Asking a question never starts that run.

1. In **Patients → Add records**, paste text or FHIR JSON, or choose one or more files in the matching tab. For a local import, leave the key blank and the consent box unchecked, then select **Import records**. Eligible notes join the queue.
2. To extract during import, enter your OpenRouter key in the password field, confirm the data is synthetic and authorize sending the eligible notes. Select **Import and extract**. Clearleaf saves the records locally first.
3. To process saved records later, open **Patients → Extract notes**. Review titles, patient IDs and dates. Select queued or failed rows, or choose **Select available on page**. Enter the key, check the authorization box and choose **Extract selected**. Selection applies to the current page.
4. Keep the local server running. The panel updates as jobs run. You can close it and return to see the status, model, request count, facts or failure reason. **About** shows queue totals and the number of indexed model facts. After successful extraction, the server reindexes the affected records.

[The extraction queue](backend/extract.cjs) processes one note at a time. [The reader](dist/read-note.js) sends excerpts in successive batches of up to 3,200 source characters to `openrouter/free`. One note may require several requests. The server checks each quoted passage and highlighted phrase against the local source, validates category, subject and assertion labels, and derives dates locally. These checks cannot establish that the model understood negation, family history or timing correctly. A complete job can return zero mentions.

OpenRouter may reject a key, rate-limit a run or return unusable output. A failed note keeps its source and job, with no partial set of model facts. Some failures stop the run and leave later jobs queued. Review the reason and select the affected rows to retry. There is no automatic retry or paid fallback.

### How the local database builds each wiki

1. [The Node server](serve.cjs) accepts same-origin JSON requests on loopback. [The store](backend/store.cjs) saves versioned source records in `data/store.sqlite` and updates the affected patient's graph. SQLite FTS5 indexes the text of new search records. The searchable units include chart abstracts, encounters, source passages and individual facts. Evidence retains source references and text offsets or FHIR field paths.
2. SQLite queues new or changed text for [the embedding worker](backend/embed.cjs). The local quantized `Xenova/bge-small-en-v1.5` model produces normalized 384-dimensional vectors. Long passages can have several vectors. Indexing happens while the server is running. A queued record can already match a keyword before all of its vectors are ready.
3. The publisher waits for the patient’s embedding queue to drain, then assembles a wiki snapshot from stored nodes, edges and evidence. A later change invalidates that patient’s snapshot. [The browser](dist/portal.js) resolves the saved relationships when opening a published chart. The directory is paginated separately.

### What a search covers

[The Python search worker](backend/search.py) imports the bundled MIT-licensed [ThreadAtlas retrieval code](backend/threadatlas/retrieval.py). It combines SQLite FTS5 BM25 matches with BGE similarity. Each record uses its best matching window. By default, ThreadAtlas fuses the ranks of up to 40 keyword and 40 semantic candidates, walks up to two links through the patient’s graph and returns up to 80 ranked records. A high score suggests relevance. Verify the source.

- **One chart or Library.** The worker scores the available vectors in that scope exactly, in batches. Library has a separate scope. The worker never follows an edge into another patient’s chart.
- **All demo patients.** A single pooled search excludes Library. Above 15,000 indexed patient vectors, the semantic stage uses approximate locality-sensitive hashing (LSH). It searches nearby buckets based on the signs of 12 vector components, scanning up to 15,000 candidate vectors, then scores keyword candidates separately. This can miss related passages. Even exact scoring returns only a limited ranking.
- **Fallback.** If Python or the encoder is unavailable, local keyword search can still retrieve indexed text. A stopped embedding worker delays publication of new or changed charts.
- **SMART session.** [Browser retrieval](dist/wiki-search.js) and [browser embeddings](dist/wiki-vectors.js) search only the authorized in-memory chart. To save a synthetic copy and queue its notes locally, explicitly confirm **Index sandbox records → Save and disconnect**.

### Chart review and search

- The abstract selects charted conditions, the latest encounter, a note excerpt or a measurement comparison and an available care plan. The numbers open the underlying sources. The record map is a limited preview. Dates may represent onset, collection, prescription, the document date or a date inside an excerpt. Patient and encounter references resolve within this workspace. Use relative references, for example `Patient/maya`. This prototype does not resolve arbitrary external URLs or Bundle UUID aliases.
- [Measurement history](dist/measurements.js) groups dated final, amended and corrected observations with matching LOINC codes, UCUM units, method and body site. Ask “How has my LDL changed?” for a chart when a matching series is unambiguous. The graph shows up to 18 observations. Approximate values use ≈. Click any point for the original value.
- The browser refreshes a visible connected SMART chart every three minutes when no dialog is open. It merges snapshots by type and ID and retains history until the session ends. Server deletions and revocations are not synchronized.
- [The import ledger](dist/ledger.js) checks supported types and IDs, skips identical copies and retains changed versions. It does not perform full FHIR validation. Use a unique resource ID within each type.
- [The text reader](dist/source-body.js) reads inline UTF-8 plain text, Markdown, HTML and XHTML attachments, along with supported fields such as report conclusions, section text, dosage instructions and notes. For HTML and XHTML, highlights use character positions in the displayed plain-text body. Original markup bytes can have different offsets. Scans, PDFs and remote attachments are outside the reader’s scope.
- Abstracts and encounter narratives follow fixed selection rules. They use available structured entries and source-verified excerpts. A note may repeat a lab value that already has a structured Observation. Compare the record references before counting separate events.

### Optional Ask AI

Search runs locally by default. Clearleaf can use retrieved evidence to draft an answer with citations. This is called retrieval-augmented generation (RAG). Choose a scope before reviewing the evidence.

- **One chart.** Type a question such as “What LDL values appear in my last two lipid panels?” in the search bar below the chart’s overview banner. Select **Ask AI** in the header or search results. The evidence comes from that patient alone. This is the only scope available during a SMART session.
- **Demo directory.** On **Patients**, enter “Which charts mention a wrist injury?” in **Ask all patients**. Clearleaf groups the single pooled ranking by patient, then interleaves a limited selection of excerpts from the represented charts. Some patients may have no matches in the top 80. This cannot establish a complete count, prevalence or absence of an event. Review the scope and each citation before comparing charts. Labels use aliases, but excerpts can contain names.
- **Unassigned Library.** Search is local only. Neither answer mode includes these records.

1. Review the question, scope, dated excerpts and source records. Verify that everything is synthetic. You can close the preview without sending anything to OpenRouter.
2. To request an answer, enter your personal OpenRouter API key in the password field and select **Generate answer**. Only this button sends the question and reviewed evidence to OpenRouter. [The answer request](dist/answers.js) uses `openrouter/free`. The app uses the key for one request and does not save it.
3. Select a numbered citation such as **[1]** to open the corresponding excerpt in the evidence list. Compare the patient, exact wording, date and units with the original source. A model can mix up patients, miss context, cite an unrelated passage or give a wrong answer. Citations do not guarantee accuracy. This feature provides no medical advice.

Both extraction and answer generation have been tested with mocked provider responses only. No live OpenRouter calls were tested. Local search and SMART authorization work independently of both features.

## Requirement 5 — Responsible development

- The included charts and SMART sandbox use synthetic patients. Never import personal health information. Clearleaf is for record exploration and does not diagnose, prescribe or write back to the server.
- The demo database stores source text, revisions, search indexes, vectors and published charts on disk. Browser profiles using the same server share that workspace. Clearing browser data leaves SQLite intact. Keep `data/`, databases, journals and backups out of shared archives and commits. To use a separate demo, set `CLEARLEAF_DB` to a new database path outside `dist/` before starting the server.
- The loopback server has no user authentication, tenant isolation or application-level database encryption. Keep it on a trusted single-user computer. Do not expose it to a network, use a public tunnel or enter real patient data. Connected SMART records stay in browser memory unless you explicitly save a copy to SQLite. The SDK uses tab session storage for authorization. Disconnect when done.
- **Import and extract** and **Extract selected** authorize the local service to send eligible note text to OpenRouter and its model providers. The service holds the key in memory only for that run. Separately, **Generate answer** sends the question and reviewed evidence from the browser using a key for one request. Text may contain names and other identifiers. Use synthetic data only. Both features use `openrouter/free` without a paid fallback.
- Enter keys only in the appropriate password field. Never put keys in chat, source files, records, commits or recordings. Keep both remote actions off during recording. Hide SMART codes, tokens, browser storage and network logs.

### Browser edition and diagrams

On GitHub Pages, search within a chart runs in the browser with up to 96 vector candidates. Cross-patient search shortlists up to 12 charts by keywords. Session changes disappear at reload. The local version supports persistent batches and full ThreadAtlas retrieval. **About** shows the ingestion path, source relationships and retrieval steps using bundled [Mermaid](dist/vendor/MERMAID-LICENSE.txt) diagrams. The diagrams illustrate the pipeline. The index statistics on a local server reflect its current database.

## Requirement 6 — Not applicable

Clearleaf provides record review only. It does not create an IPS, a SMART Health Link, a QR code or a recipient-facing sharing workflow.

## Verification and maintenance

Run from the project root with the configured Python environment. In PowerShell, `& $env:CLEARLEAF_PYTHON tests/test_search.py` runs the tests with the interpreter selected above.

```sh
node --test tests/*.test.cjs
python tests/test_search.py
node backend/replay.cjs
node backend/bench.cjs --million
```

The [replay report](REPLAY.md) covers duplicate records, shuffled arrival order, corrections, ownership, citations and publication. The [directory benchmark](BENCHMARK.md) measured 1,000,000 synthetic directory entries. Only 2,000 had a visit and note. The timing excludes embedding, chart-wide retrieval, browser rendering and publication. Allow at least 700 MB free for the optional large benchmark. Omit `--million` for a smaller check.

To rebuild derived wiki pages from your local store, stop the server, back up the database, run `node backend/rebuild.cjs` and restart. Publication still depends on queued embeddings. See [the recording plan](DEMO.md) for a walkthrough and the remaining submission requirements.

Retain the bundled notices for [ThreadAtlas](dist/vendor/THREADATLAS-LICENSE.txt), [BGE](dist/vendor/BGE-LICENSE.txt), [ONNX Runtime Web](dist/vendor/ORT-LICENSE.txt), [FHIR client](dist/vendor/FHIR-LICENSE.txt) and [Manrope](dist/vendor/MANROPE-LICENSE.txt) when redistributing the project.

The [upstream ThreadAtlas project](https://github.com/jhffmn82/threadatlas) provides the Python ranking and traversal functions under its [MIT license](backend/threadatlas/LICENSE.txt). The clinical graph adapter, SQLite schema, BGE worker and chart presentation are specific to Clearleaf.
