# Clearleaf · Patient portal

**[Open Clearleaf at https://jhffmn82.github.io/clearleaf/](https://jhffmn82.github.io/clearleaf/)** · [Source](https://github.com/jhffmn82/clearleaf) · [Captioned walkthrough](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=obs-window) · [Time-coded transcript](https://github.com/jhffmn82/clearleaf/blob/main/docs/Clearleaf-feedback.vtt) · [Recording plan](DEMO.md)

Use synthetic data only. The deployed app opens one SMART-authorized patient chart. No installation, OpenRouter key or separate launcher setup is required to connect, inspect records or search.

## Reviewer launch

1. Open the [deployed app](https://jhffmn82.github.io/clearleaf/) in a current browser with tab session storage enabled. Select **Connect my health records**.
2. Clearleaf opens the **SMART Health IT R4 sandbox** in **patient standalone** mode. The public settings in [Requirement 3](#requirement-3-smart-workflow-and-settings) are built in. Stay in the same tab, select a fictional patient, sign in there and approve read access if prompted.
3. The sandbox returns to Clearleaf. Check the patient’s identity on **Overview**. Open **Data & settings** for retrieval status and SMART configuration. Compare the requested permissions with those granted when the server reports them.
4. Open **All sources** and select a record. **Source evidence** shows the original note text or a measurement with readable labels for date, status and category when available. Explore **Encounters**, **Documents** and **Evidence table** to see the same chart organized by visit, document or fact. Some categories may be empty.
5. Select **Sign out** to return to the welcome page. Repeat the launch to change patients or recover from expiry. If a redirect fails, reopen the exact starting URL and keep the same host and directory.

## Requirement 1: Working app and clear purpose

Clearleaf helps a patient answer “Which visit explains this test result?” It extends the starter patient view with linked visit histories, searchable notes, measurement trends, an evidence table and citations to original records. Try searching for the name of a test you saw in **Results & vitals**. Open a matching entry and follow **Open encounter** if a visit is linked.

## Requirement 2: FHIR data retrieval and use

[complete()](dist/wiki-smart.js#L145-L176) takes the authorized patient ID from `client.patient.id`, calls `client.patient.read()` for `GET Patient/{id}` and checks the returned ID. For each related type, [search()](dist/wiki-smart.js#L109-L143) calls `client.request()` for `GET {type}?patient={id}&_count=100`. The SDK adds the bearer token. Clearleaf checks [patient ownership and pagination links](dist/wiki-smart.js#L75-L103) before accepting records or requesting another page.

| Requested read scope | Why the chart needs it |
|---|---|
| `patient/Patient.read` | Identify the selected patient by ID, name and birth date |
| `patient/Encounter.read` | Place visits on a timeline |
| `patient/Condition.read` | Show problems and their status |
| `patient/Observation.read` | Compare dated measurements, components and units |
| `patient/DiagnosticReport.read` | Link a report to its individual results |
| `patient/Procedure.read` | Show procedures associated with visits |
| `patient/MedicationRequest.read` | Display medication orders |
| `patient/MedicationStatement.read` | Distinguish reported use from an order |
| `patient/AllergyIntolerance.read` | Display documented allergies and reactions |
| `patient/Immunization.read` | Show vaccine history |
| `patient/CarePlan.read` | Show recorded care plans |
| `patient/DocumentReference.read` | Read document metadata and supported inline text |
| `patient/ClinicalImpression.read` | Show assessment summaries and notes |
| `patient/Composition.read` | Read document sections and nested text |

[PatientScope](dist/patient-scope.js) checks patient references, including nested references. [PatientIndex.sync()](dist/patient-index.js#L67-L90) replaces the current snapshot on successful refresh. [ChartGraph.build()](dist/graph.js#L159-L204) links records within that patient’s chart. A `DiagnosticReport.result` reference connects to an Observation. The `encounter` field or `DocumentReference.context.encounter` connects a source to its visit. In **Documents**, open a report and choose a measurement under **Linked results** when available. **Source evidence** highlights the exact recorded number and unit even when the graph rounds the value.

## Requirement 3: SMART workflow and settings

Show [wiki-smart.js](dist/wiki-smart.js) in the recording. The app uses the bundled [FHIR JavaScript client](dist/vendor/fhir-client.js).

1. **Launch and discovery.** The [standalone preset and settings](dist/wiki-smart.js#L4-L23) supply the R4 server, with no EHR launch parameter. The SDK discovers authorization and token endpoints at `{iss}/.well-known/smart-configuration`. The FHIR base URL (`iss`) is `https://launch.smarthealthit.org/v/r4/sim/WzMsIiIsIiIsIkFVVE8iLDAsMCwwLCIiLCIiLCIiLCIiLCIiLCIiLCIiLDAsMSwiIl0/fhir`.
2. **Identity and access.** `my_web_app` is a public client ID. It identifies the app and grants no access on its own. This browser client has no client secret. `launch/patient` requests patient context. The read scopes above request access to specific data for that patient. The server may grant fewer permissions or omit the granted scope string.
3. **Redirect and authorization.** `new URL('./', location.href).href` resolves to `https://jhffmn82.github.io/clearleaf/` on Pages or `http://127.0.0.1:4176/` locally. The return URI must match the allowed client configuration and the URI used for the token exchange. [connect()](dist/wiki-smart.js#L38-L51) generates random state for this tab and calls `FHIR.oauth2.authorize()`. The SDK redirects to the authorization server with state and a PKCE challenge.
4. **Return and exchange.** The server returns an authorization code and state. [authorizedClient()](dist/wiki-smart.js#L53-L73) checks state and calls `FHIR.oauth2.ready()`. The SDK exchanges the single-use code and PKCE verifier for an access token or resumes this tab’s session. The verifier binds the exchange to the initiating browser. Clearleaf checks the server, token and expiry, removes callback parameters and uses the returned patient context for the authorized reads above.

## Requirement 4: Accurate and understandable information

- An empty **Allergies** page means the chart has no matching records available. Allergy status remains unknown. An order alone cannot establish medication use. A missing result can reflect an incomplete search, missing reference or denied scope.
- Each related search stops after 50 pages. Clearleaf skips records whose ownership it cannot verify. Check **Data & settings** for successful, partial or failed requests. **Refresh records** replaces the chart on a successful sync, so earlier records omitted by the sandbox may disappear.
- Summaries follow fixed rules. Check the source, especially dates, units, negation and whose history is described. The [reader](dist/source-body.js) highlights displayed plain text after HTML conversion. Scans, PDFs and remote attachments are outside its scope.
- On GitHub Pages, [keyword ranking](dist/wiki-search.js) and [local BGE embeddings](dist/wiki-vectors.js) find related records in the authorized chart. Ranking combines the two lists and follows chart links. It can fall back to keywords. Results are limited to **20 distinct sources** and may miss evidence.

## Requirement 5: Responsible development

**Synthetic data only.** This educational app provides no diagnosis, treatment advice or write-back. For identified patient records we would require an in-house language model inside the healthcare organization’s controlled environment, with access limited to authorized records. This prototype does not provide that environment.

- **Patient session.** The hosted chart stays in tab memory. The SDK uses tab session storage for authorization. Sign out when finished. The patient interface signs out after 15 minutes of inactivity. Keep codes, tokens, passwords, model keys, network logs and database files out of recordings and repositories.
- **Optional answers.** Review the question and up to 20 excerpts, roughly 26,000 characters including metadata. **Generate answer** sends the question, chart alias, dates, source types, excerpts and any AI labels to OpenRouter and a model provider. Text may contain names. A key entered here serves one request. Verify generated claims against their numbered citations.
- **Optional extraction.** Enabling a temporary tab key in **Data & settings** automatically sends eligible synthetic prose for extraction and makes the key available for answers. [Source validation](dist/read-note.js) checks quotes and labels. The model can still misunderstand a denial, history or plan. Sign out to clear the tab key.
- Both features use `openrouter/free` with no paid fallback. A rejected request, rate limit or invalid response can leave the original evidence available without a model result.

## Requirement 6: Not applicable

Clearleaf supports record review. It has no IPS, SMART Health Link, QR code or patient sharing workflow.

## Separate public research view

Open the [cohort explorer](https://jhffmn82.github.io/clearleaf/research.html) to query **625 synthetic charts** from a separate Synthea bulk import. This fixed snapshot contains aggregate counts only. It excludes SMART sessions and has no patient browser.

1. Ask “How many patients have medication facts?” and select **Run query**. Compare the displayed SQL with **Returned counts**. The browser reads precomputed totals for supported filters across indexed kind, FHIR source type, fact category and evidence period.
2. Select **Medication sources** to compare 6,756 medication fact rows across 591 distinct patients. A patient can appear in several source groups. The [exporter](backend/cohort-counts.cjs) counts distinct patients separately for each total. Row counts cannot establish diagnoses or prevalence.
3. Optionally, **Generate answer** uses your key for one request to `openrouter/free`. Only the normalized question, filter labels and numbered aggregate counts go to the model. Follow each citation back to its row. The [question parser](dist/research-ask.js) cannot filter by diagnosis, individual drug, demographic or patient text.

## Local edition

Use Node.js 24 and Python 3.10+ with SQLite FTS5. From the project root, install NumPy in a virtual environment and start the loopback server.

**Windows PowerShell**

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:CLEARLEAF_PYTHON = (Resolve-Path .\.venv\Scripts\python.exe).Path
node serve.cjs
```

**macOS or Linux**

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
export CLEARLEAF_PYTHON="$PWD/.venv/bin/python"
node serve.cjs
```

Open [the local patient portal](http://127.0.0.1:4176/) and follow the reviewer launch above. Keep the terminal running. Stop with Ctrl+C. Windows users can reopen **Start Clearleaf.cmd** after setup.

[The local patient service](backend/patient.cjs) creates a separate temporary SQLite database for each connected tab. BGE runs locally and the [Python ThreadAtlas worker](backend/search.py) combines keyword and semantic retrieval. A changed snapshot replaces the previous one. Sign-out requests cleanup. The server also expires idle sessions after 20 minutes. SMART charts are never transferred to the research workspace.

**Check the welcome screen before connecting.** If the separate Windows workspace has saved a key, the local patient service automatically sends eligible synthetic note text to OpenRouter and its providers on connection and changed snapshots. It can use that key for answers. Remove the key in the workspace before connecting to keep processing local. GitHub Pages cannot read this key.

### Reproduce the narrated examples with a local model

The [walkthrough](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=obs-window) shows the local edition in a tabbed demo window with the SMART source and cohort explorer. The video combines two OBS Studio captures with ElevenLabs narration, captions and a pointer reconstructed from the recorded clicks and drags. It shows a real run with [llama.cpp b13435](https://github.com/ggml-org/llama.cpp/releases/tag/b13435) and [Qwen2.5 0.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf). These optional downloads are separate from the app. Follow the model license. Keep all three services on loopback and use synthetic data only.

1. With `llama-server` on your path, run this command from the directory containing the downloaded model. Keep the terminal open.

   `llama-server --model qwen2.5-0.5b-instruct-q4_k_m.gguf --alias qwen2.5-0.5b-instruct --host 127.0.0.1 --port 47907 --offline --no-webui --no-agent --log-disable --ctx-size 12288 --parallel 1 --seed 42 --temp 0`
2. From the configured project root, start `node serve.cjs --local-model` in place of the default patient server. In the local portal, connect to the sandbox. If Abdul Koepp is available, try “What was my total cholesterol in November 2018?” Open **Ask AI**, review the evidence and select **Generate answer**. Check the citation against the original Observation. The recorded run showed approximately 173.81 mg/dL on November 23. Sandbox records can change.
3. In another terminal, start `node serve.cjs --workspace --local-model` and open [the local cohort explorer](http://127.0.0.1:4177/research.html). Run the medication question above and generate an answer. The included counts work without the full Synthea database.

With `--local-model` the patient portal sends text for automatic extraction and reviewed excerpts for answers to Qwen on this computer. The local cohort explorer can also use Qwen to explain counts. Neither feature falls back to the cloud. **The separate persistent research workspace described below still uses OpenRouter for chart-level extraction and answers.** The small model may miss a note or misclassify a correct quote. In the recording, it labeled a medication mention as a care plan. Always inspect the source. Close each terminal with Ctrl+C when finished.

## Local research workspace

Run `node serve.cjs --workspace` separately. Open [demo charts](http://127.0.0.1:4177/) for persistent fictional examples and [sample imports](examples/README.md). With the Synthea database installed, open [the Synthea workspace](http://127.0.0.1:4177/?workspace=synthea). **Ask all patients → Find evidence** searches the active database and excludes Library. Review the excerpts before generating a cited answer. This is retrieval-augmented generation (RAG) over individual records. Ranked matches cannot establish population totals.

- **Patients → Add records** accepts synthetic text, Markdown, FHIR R4 JSON or Bundles. A leading `Patient ID: example123` assigns a note. A name alone leaves it in Library. Without a key, eligible prose waits while structured entries and passages are indexed.
- On Windows, **Extract notes → Save & extract all** stores an OpenRouter key protected by [current-user DPAPI](backend/credentials.cjs). Saving during **Import and extract** also starts the active workspace’s backlog. This includes queued and failed text across all pages, including Library. Completed sources are skipped. Future uploads with eligible text start automatically.
- **Processing history** shows job status and errors. **Stop after this note** requests a stop. **Extract all** retries outstanding work. **Forget key** removes the persistent key. It cannot recall data already sent. The key is shared across local services using the same data directory. Without Windows key storage, a supplied extraction key lasts for one run.
- Keep these single-user services on loopback. The persistent workspace has no login or database encryption. Anyone reaching it locally can use the saved key. Keep `data/` and backups private.
- To rebuild the optional Synthea dataset, allow several GB of disk space, run `node backend/pull-cohort.cjs`, verify acquisition status, then run `node backend/import-cohort.cjs` and restart the workspace. Bulk downloads are separate from the credential’s SMART demonstration.

## Verification and licenses

Run `node --test tests/*.test.cjs` and `python tests/test_search.py` in the configured environment. See the [text audit](TEXT-AUDIT.md), [replay report](REPLAY.md), [directory benchmark](BENCHMARK.md) and [recording checklist](DEMO.md).

Retain the notices for [ThreadAtlas](backend/threadatlas/LICENSE.txt), [BGE](dist/vendor/BGE-LICENSE.txt), [ONNX Runtime](dist/vendor/ORT-LICENSE.txt), [FHIR client](dist/vendor/FHIR-LICENSE.txt), [Manrope](dist/vendor/MANROPE-LICENSE.txt) and [Mermaid](dist/vendor/MERMAID-LICENSE.txt).
