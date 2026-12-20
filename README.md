# Empowering Patients Through Knowledge Extraction and RAG

**[Open Clearleaf](https://jhffmn82.github.io/clearleaf/)** · [Source](https://github.com/jhffmn82/clearleaf) · [Captioned walkthrough](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=panels) · [Timed captions](docs/Clearleaf-feedback.vtt) · [Recording guide](DEMO.md)

**Clearleaf** is a SMART on FHIR patient portal. It helps patients answer questions such as “What else was on my cholesterol panel?” Two tests on the same day can belong to different reports. Open a numbered citation to check the result, its report and the other measurements that report references.

Use **synthetic data only**. On the hosted site you can search and follow citations without installing software, entering an API key or requesting an AI answer.

## Reviewer launch

**The sandbox lets you choose a fictional patient to simulate sign-in. Never enter real login credentials in this demo.**

In a live patient portal, the health system authenticates the patient or [authorized proxy](https://playbook.healthit.gov/playbook/pe/glossary/) through their own portal account. They can access only the charts permitted for that account. There is no directory of other patients. [SMART authorization](https://hl7.org/fhir/smart-app-launch/app-launch.html) separately determines what the app may read. Clearleaf receives a scoped access token and patient context for one chart. It never receives the portal password.

1. Open [https://jhffmn82.github.io/clearleaf/](https://jhffmn82.github.io/clearleaf/) in a current browser with JavaScript and tab session storage enabled. Select **Connect my health records**.
2. Clearleaf opens the **SMART Health IT R4 sandbox** in **standalone patient** mode. The app supplies the [public configuration](#requirement-3-smart-workflow-and-settings) automatically. Stay in the same tab, choose a fictional patient, then review and approve Clearleaf’s requested read access.
3. A successful launch opens **Overview** for the selected patient. Check the identity and open a numbered citation if available. **Data & settings** shows retrieval status by resource type. Expand **SMART configuration** to compare requested and granted scopes when the server reports them.
4. Close settings and try the panel search below. On any chart you can also open **All sources** and select an available record. **Source evidence** shows the original fields or supported note text. **Evidence table** shows the rows used for search.
5. **Sign out** ends only the Clearleaf session. The sandbox session may stay active. Reconnect to try another fictional chart or recover from expiry. If the redirect fails, reopen the exact starting URL above, including the trailing slash, and keep the same tab through authorization.

### Follow a panel from question to source

1. On **Overview**, choose the suggested question about total cholesterol if it appears. Alternatively, enter “What other tests were on the same panel as my total cholesterol on November 23, 2018?” in **Search or ask about my chart** and press Enter. Use a date from the current chart. The example date comes from the walkthrough.
2. In **Other tests on the same panel**, expand **How the evidence was found**. When reranking runs, the arrow shows **original position → reranked position**. A result labeled **Linked by report only** came from outside the ranked list. **Retrieved records** shows the broader search results.
3. Open the measurement **[1]**, close it, then open the report **[2]** and check **Linked results**. The recorded example includes triglycerides, LDL and HDL alongside total cholesterol. Choose a result to verify its value, unit, date and status. Follow **Open encounter** when available.

Sandbox charts vary. If a chart has no suitable panel, use **Documents** to find a report with linked results, or try a test and date from **Results & vitals**. **No confirmed match** explains when the available evidence cannot identify one panel. The [separate research example](#linked-panels) also lets you inspect linked measurements without signing in.

## Requirement 1: Working app and clear purpose

Clearleaf helps patients understand how visits, notes and test results fit together. It extends the starter patient view with a searchable knowledge graph, measurement trends, a record map and citations. Clearleaf extracts facts from FHIR fields and indexes note passages. Optional AI extraction identifies mentions in the notes. Patients can check each mention against its source.

### How Clearleaf finds the evidence

1. **Search one chart.** [ThreadAtlas](backend/threadatlas/retrieval.py) combines keyword matches (BM25) with [BGE Small](dist/wiki-vectors.js) semantic similarity and follows chart links up to two steps. The [hosted search](dist/wiki-search.js) can fall back to keywords. Clearleaf keeps up to 20 distinct sources after checking chart ownership and record versions.
2. **Rerank the sources.** Before evidence selection, a [MiniLM cross-encoder](dist/reranker.js) scores the question together with an excerpt from each source. Both patient portals run this neural model locally in the browser using ONNX Runtime. Reranking needs no external API. If the model is unavailable, [Clearleaf keeps the original order](dist/ranking.js).
3. **Check the chart.** Rank indicates relevance. For a panel question, the [evidence selector](dist/ask-view.js#L47-L123) checks the test and date against the chart, identifies a single linked report and follows its explicit result references. Those links determine panel membership and can recover results outside the ranked list.
4. **Review the citations.** Expand **Ask AI about this evidence**, open the excerpt list and select **View exact evidence text**. The optional **Generate answer** step uses this evidence to guide a language model. This is retrieval-augmented generation (RAG).

### What the panel check measured

[Compare the rankings chart by chart](https://jhffmn82.github.io/clearleaf/study.html) or review the method below.

In a [reproducible check on 12 synthetic charts](PANEL-EVAL.md), each question named total cholesterol and its date. Each selected report linked to exactly three other indexed measurements.

| Retrieval step | Other measurements found | Panels with all three |
|---|---:|---:|
| Keyword and BGE ranking, top 20 sources | 33 of 36 | 9 of 12 |
| Same ranking with two graph steps, top 20 sources | 33 of 36 | 9 of 12 |
| Evidence preview following the report’s exact links | 36 of 36 | 12 of 12 |

The general graph search left the totals unchanged. Following the report references recovered three results beyond the cutoff. Those same references defined the expected set.

We also compared the **first five sources** with the expected measurement, its report and three other results. MiniLM moved the requested measurement higher in eight charts, lower in one and left three unchanged. Complete sets in the first five rose from 1 to 3 of 12. The overall number of relevant results stayed at **44 of 60**. Direct report links put all 60 sources into the previews by construction. This small check measures retrieval on complete synthetic panels. It does not evaluate generated answers or clinical accuracy.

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

[PatientScope](dist/patient-scope.js) checks patient references, including nested references. [PatientIndex.sync()](dist/patient-index.js#L67-L90) replaces the snapshot on a successful refresh. [ChartGraph.build()](dist/graph.js#L180-L226) resolves each `DiagnosticReport.result` reference to an available `Observation` in that chart. It also gives the observation a link back to its report. The `encounter` field or `DocumentReference.context.encounter` connects a source to its visit.

## Requirement 3: SMART workflow and settings

The hosted and local portals use the same [SMART adapter](dist/wiki-smart.js) and bundled [FHIR JavaScript client](dist/vendor/fhir-client.js).

1. **Launch and discovery.** The [standalone preset and settings](dist/wiki-smart.js#L4-L23) supply the R4 server, with no EHR launch parameter. The SDK discovers authorization and token endpoints at `{iss}/.well-known/smart-configuration`. The FHIR base URL (`iss`) is `https://launch.smarthealthit.org/v/r4/sim/WzMsIiIsIiIsIkFVVE8iLDAsMCwwLCIiLCIiLCIiLCIiLCIiLCIiLCIiLDAsMSwiIl0/fhir`.
2. **Identity and access.** The public client ID `my_web_app` identifies Clearleaf to the sandbox and grants no access on its own. This browser client has no client secret. The scope `launch/patient` asks the server to return the selected patient’s context. The [14 read scopes](#requirement-2-fhir-data-retrieval-and-use) request access to specific resource types for that patient. The server may grant fewer permissions or omit the granted scope string.
3. **Redirect and authorization.** `new URL('./', location.href).href` resolves to `https://jhffmn82.github.io/clearleaf/` on Pages or `http://127.0.0.1:4176/` locally. This URI must match the registered return address so the code goes to the intended app. The client uses the same URI for the token exchange. [connect()](dist/wiki-smart.js#L38-L51) creates random state for this tab and calls `FHIR.oauth2.authorize()`. The SDK sends the browser to the authorization server with state and a Proof Key for Code Exchange (PKCE) challenge.
4. **Return and exchange.** After approval, the browser returns with a temporary code and state. [authorizedClient()](dist/wiki-smart.js#L53-L73) checks state and calls `FHIR.oauth2.ready()`. On a new grant, the SDK exchanges the single-use code and matching PKCE verifier for an access token. On reload, it can resume this tab’s session. Clearleaf checks the server, token and expiry and removes callback parameters. The token response supplies the patient ID. The SDK sends the access token with the [patient read and related searches](dist/wiki-smart.js#L109-L176).

## Requirement 4: Accurate and understandable information

- **Missing records.** An empty **Allergies** page leaves allergy status unknown. The page distinguishes an empty result from an incomplete or failed request. A denied scope, missing reference or interrupted search can leave gaps. **Data & settings** shows per-type counts and status.
- **Incomplete panels.** A shared date alone cannot establish panel membership. Ambiguous matches require manual review. A preview can include up to 18 other tests alongside the original result and report. If entries are unavailable or exceed the limit, check the report for additional references.
- **Dates and values.** Trends group comparable tests by code, units, method and body site. **Source evidence** preserves the recorded precision when a graph rounds a value. An uncertain same-day sequence is marked as such. The overview distinguishes planned visits from completed ones. A medication order alone cannot establish use.
- **Coverage.** Each related search stops after 50 pages. Clearleaf skips records whose ownership it cannot verify. **Refresh records** replaces the chart on a successful sync, so earlier records omitted by the sandbox may disappear. The record map shows a sample. Check **All sources** for the full set of retrieved records.
- **Notes.** The [reader](dist/source-body.js) highlights plain text after HTML conversion. It cannot read scans, PDFs or remote attachments. Check the original passage for negation, uncertainty and whose history is described.

## Requirement 5: Responsible development

**Synthetic data only.** This educational app provides no diagnosis, treatment advice or write-back. For identified patient records we would require an in-house language model inside the healthcare organization’s controlled environment, with access limited to authorized records. This prototype does not provide that environment.

- **Patient session.** The sandbox handles sign-in. The hosted chart and search index stay in tab memory. The SDK uses tab session storage for authorization. **Sign out** clears Clearleaf’s chart and authorization state. The patient interface signs out after 15 minutes of inactivity.
- **Secret protection.** Keep passwords and model keys out of source files. [Git exclusions](.gitignore) cover local settings, saved credentials, databases and logs. Review staged changes before publishing. Exclude sign-in details, callback URLs, authorization codes, tokens, keys, storage and network logs from recordings and submissions.
- **Optional hosted answers.** Review up to 20 selected excerpts. **Generate answer** sends the question, chart alias, dates, source types, excerpts and any AI labels to OpenRouter and a model provider. Text can contain names. A key entered here serves one request. The [answer checks](dist/answers.js) validate citation numbers and compare numeric claims with the cited evidence. Verify the interpretation yourself.
- **Optional extraction.** Enabling a temporary tab key in **Data & settings** automatically sends eligible synthetic prose for extraction and makes the key available for answers. [Source validation](dist/read-note.js) checks quotes and labels. The model can still misunderstand a denial, history or plan. Sign out to clear the tab key.
- Both hosted features use `openrouter/free` with no paid fallback. If a request fails, hits a rate limit or returns an invalid answer, you can still inspect the original evidence.

## Requirement 6: Not applicable

Clearleaf supports record review. It has no IPS, SMART Health Link, QR code or patient sharing workflow.

## Separate research example

The [cohort explorer](https://jhffmn82.github.io/clearleaf/research.html) uses a separate Synthea import of **625 fictional charts**. Patient sessions never enter this snapshot. Both research views use fixed data without neural reranking. Neither requires a sign-in or model key.

### Linked panels

1. Open **Linked panels**, leave “Where did LDL and triglycerides move in opposite directions?” selected and choose **Compare charts**.
2. The [comparison](dist/research-panels.js#L21-L52) finds **216 of 408 comparable charts**. Each chart contributes its two most recent qualifying panels. The first examples show opposite patterns. Open the numbered dates to compare the earlier and later reports. The cards round values to two decimals. The report view shows all four measurements at their recorded precision.
3. Expand **How are these panels linked?** to review the inclusion rules. The [exporter](backend/research-panels.cjs) checks each final report’s result references and the links back from its observations. It retained 2,828 complete panels from 433 charts. Each panel has total cholesterol, LDL, HDL and triglycerides in mg/dL. The comparison excludes charts without two unambiguous recent report dates. It uses the rounded values to determine direction. Ties count as neither rising nor falling.
4. Optionally, expand **Inspect the evidence sent to the model**. With your own key, **Summarize examples** sends the two displayed trend rows per example to OpenRouter and a free model provider, one example at a time. The app computes the counts and checks both directions and values before attaching report citations. These examples cannot establish a cause or population prevalence.

The public panel data contain only dates and four numeric values per report, grouped by synthetic chart. The chart number is its position in this export. The explorer does not publish complete charts, patient identifiers or clinical notes.

### Aggregate counts

Switch to [**Aggregate counts**](https://jhffmn82.github.io/clearleaf/research.html#counts). Ask “How many patients have medication facts?” and select **Run query**. **Medication sources** shows 6,756 fact rows across 591 distinct patients. One patient can appear in several source groups. The [count exporter](backend/cohort-counts.cjs) computes each distinct total separately in SQLite.

This view uses precomputed counts by indexed kind, FHIR source type, fact category and evidence period. Review the equivalent SQL and **Returned counts**. The [question parser](dist/research-ask.js) cannot filter by diagnosis, individual drug, demographic or patient text. With your own key, **Generate answer** sends the normalized question, filter labels and numbered counts to OpenRouter and a model provider.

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

**Check the welcome screen before connecting.** In the default local edition, a key saved in the separate Windows workspace enables automatic transfer of eligible synthetic note text to OpenRouter and its providers on connection and changed snapshots. The service can use that key for answers. Use **Forget key** in the workspace before connecting to disable this behavior. GitHub Pages cannot read this key.

### Reproduce the narrated examples with a local model

The [walkthrough](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=panels) is a rehearsal recorded with OBS Studio’s Window Capture. Sections were edited for time. It includes a restored pointer, captions and narration generated with ElevenLabs’ Fionnait voice. The [recording guide](DEMO.md) covers the separate OBS screen-and-microphone presentation and YouTube submission required for the credential.

To reproduce the optional local answers, use [llama.cpp b13435](https://github.com/ggml-org/llama.cpp/releases/tag/b13435) and [Qwen2.5 0.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf). Download these separately and follow the model license. Keep all three services on loopback.

1. With `llama-server` on your path, run this command from the directory containing the downloaded model. Keep the terminal open.

   `llama-server --model qwen2.5-0.5b-instruct-q4_k_m.gguf --alias qwen2.5-0.5b-instruct --host 127.0.0.1 --port 47907 --offline --no-webui --no-agent --log-disable --ctx-size 12288 --parallel 1 --seed 42 --temp 0`
2. From the configured project root, start `node serve.cjs --local-model` in place of the default patient server. Open [the local portal](http://127.0.0.1:4176/) and follow the [panel search](#follow-a-panel-from-question-to-source). Expand **Ask AI about this evidence**, review the excerpts and choose **Generate answer**. In the recorded example, the evidence includes one measurement, one report and three other results. The [local service](backend/patient.cjs) checks the links, then [checks the test names and attaches citations](backend/local-model.cjs#L24-L40) to the generated sentence.
3. In another terminal with the same Python environment, start `node serve.cjs --workspace --local-model`. Open [the local cohort explorer](http://127.0.0.1:4177/research.html), select **Compare charts** and then **Summarize examples**. Check each sentence against its two report citations. Both research views use bundled data and work without the full Synthea database.

With `--local-model`, Qwen runs automatic note extraction and requested answers for the patient portal. The local cohort explorer can also use Qwen for comparisons and counts. Check the displayed model before generating. **The persistent research workspace below still uses OpenRouter for chart-level extraction and answers.** A model may omit a result or misinterpret a correct quote. Inspect the sources and stop each service with Ctrl+C when finished.

## Local research workspace

Run `node serve.cjs --workspace` separately. Open [demo charts](http://127.0.0.1:4177/) for persistent fictional examples and [sample imports](examples/README.md). With the Synthea database installed, open [the Synthea workspace](http://127.0.0.1:4177/?workspace=synthea). **Ask all patients → Find evidence** searches the active database and excludes Library. Review the excerpts before generating a cited answer. This is retrieval-augmented generation (RAG) over individual records. Ranked matches cannot establish population totals.

- **Patients → Add records** accepts synthetic text, Markdown, FHIR R4 JSON or Bundles. A leading `Patient ID: example123` assigns a note. A name alone leaves it in Library. Without a key, eligible prose waits while structured entries and passages are indexed.
- On Windows, **Extract notes → Save & extract all** stores an OpenRouter key protected by [current-user DPAPI](backend/credentials.cjs). Saving during **Import and extract** also starts the active workspace’s backlog. This includes queued and failed text across all pages, including Library. Completed sources are skipped. Future uploads with eligible text start automatically.
- **Processing history** shows job status and errors. **Stop after this note** requests a stop. **Extract all** retries outstanding work. **Forget key** removes the persistent key. It cannot recall data already sent. The key is shared across local services using the same data directory. Without Windows key storage, a supplied extraction key lasts for one run.
- Keep these single-user services on loopback. The persistent workspace has no login or database encryption. Anyone reaching it locally can use the saved key. Keep `data/` and backups private.
- To rebuild the optional Synthea dataset, allow several GB of disk space, run `node backend/pull-cohort.cjs`, verify acquisition status, then run `node backend/import-cohort.cjs` and restart the workspace. Bulk downloads are separate from the credential’s SMART demonstration.

## Verification and licenses

Run `node --test tests/*.test.cjs` and `python tests/test_search.py` in the configured environment. See the [SMART adapter tests](tests/wiki-smart.test.cjs), [patient evidence tests](tests/patient-evidence.test.cjs), [chart accuracy tests](tests/chart-accuracy.test.cjs), [research comparison tests](tests/research-panels.test.cjs) and [panel retrieval check](PANEL-EVAL.md). The [text audit](TEXT-AUDIT.md), [replay report](REPLAY.md) and [directory benchmark](BENCHMARK.md) cover separate checks.

Retain the notices for [ThreadAtlas](backend/threadatlas/LICENSE.txt), [BGE](dist/vendor/BGE-LICENSE.txt), [MiniLM reranker](dist/vendor/RERANKER-LICENSE.txt), [ONNX Runtime](dist/vendor/ORT-LICENSE.txt), [FHIR client](dist/vendor/FHIR-LICENSE.txt), [Manrope](dist/vendor/MANROPE-LICENSE.txt) and [Mermaid](dist/vendor/MERMAID-LICENSE.txt).
