# Empowering Patients Through Knowledge Extraction and RAG

**[Patient portal](https://jhffmn82.github.io/clearleaf/)** · [Try the two-note demo](https://jhffmn82.github.io/clearleaf/stories.html#atlas) · [Source](https://github.com/jhffmn82/clearleaf) · [Recording guide](DEMO.md) · [Evaluation runbook](evaluation/RUNBOOK.md)

**Where to start.** Choose **Try the AI demo** for a fictional history without sign-in. Choose **Open SMART sandbox** to simulate patient authorization and explore a full portal built from one chart. **Explore the cohort** opens a separate research view with synthetic counts and linked reports.

**Clearleaf** helps a patient prepare for a visit by tracing a question across dated records. A prescription can show what was ordered. A later phone call can explain what the patient took, why they stopped or why they never filled the next prescription. Open each numbered citation to check the original wording.

Use **synthetic data only**. The public site runs retrieval and reranking in your browser. The local edition adds Python extraction, SQLite and server-side credential storage.

**OpenRouter edition.** After [setup](#local-edition), run `node openrouter.cjs`. This starts the [SMART patient portal](http://127.0.0.1:4186/) and a [separate synthetic workspace](http://127.0.0.1:4187/). The first launch imports two fictional notes. With a saved key, the workspace reuses eight matching free-provider replies and submits the remaining extraction steps to `openrouter/free`. Without a key, open **Note processing** to configure one. Keep real patient data out of both services.

Open Mara Lake’s chart. Type a question about what happened after the prescription, then press **Enter** or select **Ask an AI Agent**. With a key configured, one submission retrieves the sources and requests an answer. Check the inline citations and expand **Sources** to read the supporting passages. The last extraction attempt reached OpenRouter’s daily free limit (HTTP 429). After the allowance resets, choose **Note processing → Extract all** and then **Check status**. The provider may choose different free models. There is no paid or local generator fallback. See [method and status](THREADATLAS.md) for the historical mixed-model replay.

**Pilot status.** The previous mention-labeling and cohort experiments missed facts, misclassified absent evidence and sometimes cited the wrong note. Those scores belong to the [earlier evaluation](evaluation/RUNBOOK.md). This local build has only a two-note extraction demonstration. A larger independent evaluation is outstanding. All generated claims require review.

| Goal | Where to start | Records available |
|---|---|---|
| Read a SMART-authorized chart | [Reviewer launch](#reviewer-launch) or [local portal](http://127.0.0.1:4176/) | One selected sandbox patient and the resources returned under the grant |
| Compare a patient's account with clinician notes | [Across visits](https://jhffmn82.github.io/clearleaf/stories.html) | Three [authored histories](dist/histories.js) outside SMART |
| Review a possible barrier to follow-up | [Readmission review](#readmission-review) on the workspace server | A local SQLite cohort, including people without notes |
| Check the earlier cholesterol example | [Linked panels](#linked-panels) and [captioned rehearsal](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=panels) with [timed captions](docs/Clearleaf-feedback.vtt) | A separate synthetic import and a recorded example |

## Reviewer launch

**The sandbox lets you choose a fictional patient to simulate sign-in. Never enter real login credentials in this demo.**

In a live patient portal, the health system authenticates the patient or [authorized proxy](https://playbook.healthit.gov/playbook/pe/glossary/) through their own portal account. They can access only the charts permitted for that account. There is no directory of other patients. [SMART authorization](https://hl7.org/fhir/smart-app-launch/app-launch.html) separately determines what the app may read. Clearleaf receives a scoped access token and patient context for one chart. It never receives the portal password.

1. Open [https://jhffmn82.github.io/clearleaf/](https://jhffmn82.github.io/clearleaf/) in a current browser with JavaScript and tab session storage enabled. Under **Patient portal**, select **Open SMART sandbox**.
2. Clearleaf opens the **SMART Health IT R4 sandbox** in **standalone patient** mode. The app supplies the [public configuration](#requirement-3-smart-workflow-and-settings) automatically. Stay in the same tab, choose a fictional patient, then review and approve Clearleaf’s requested read access.
3. A successful launch opens **Overview** for the selected patient. Check the identity and open a numbered citation if available. **Data & settings** shows retrieval status by resource type. Expand **SMART configuration** to compare requested and granted scopes when the server reports them.
4. Open **All sources** to search the returned records or **Evidence table** to filter indexed rows. Choose a note, report or measurement to inspect **Source evidence**. To ask a question, return to **Overview**, type it in **Ask about my chart** and press **Enter** or select **Ask an AI Agent**. If prompted, supply your own one-time OpenRouter key for an answer. Follow an inline citation to verify the date and wording. Expand **Sources** for the passages selected for this question.
5. **Sign out** ends only the Clearleaf session. The sandbox session may stay active. Reconnect to try another fictional chart or recover from expiry. If the redirect fails, reopen the exact starting URL above, including the trailing slash, and keep the same tab through authorization.

### Compare notes across visits

Open the [hosted fictional cases](https://jhffmn82.github.io/clearleaf/stories.html) or choose **Try the AI demo** on the [local patient server](#local-edition). The [case viewer](dist/stories.js) creates a fresh single-chart index for each history. It reads no SMART token or previously selected patient. Type your own question and select **Ask an AI Agent**. Click a numbered citation to see the highlighted passage. **Sources** stays collapsed until you open it.

With the [Google Apps Script service](google/README.md) configured, the three public cases accept questions without a visitor key. Your browser sends the question, case ID and ordered source IDs to Google. The script looks up the corresponding fictional passages and sends them with the question to OpenRouter and a free model provider. Do not enter personal information. The service cannot receive a SMART session through the case viewer. Connected SMART charts and research queries use their own key settings. On copies without the service, **One-time OpenRouter key** enables a single answer.

1. In [Preparing for a visit](http://127.0.0.1:4176/stories.html#treatment), compare the May 29 phone call, the June 14 prescription and the July 12 pharmacy follow-up. Check whose nausea the note describes. Use the **Source record** timeline to inspect visits missing from a draft.
2. In [Infection prevention](http://127.0.0.1:4176/stories.html#infection), compare the right knee operation with the telephone report and later examinations. Check the site and speaker. A different wound on the left shin can appear in the same note. Verify whether the planned swab has a documented result. The available notes cannot establish a completed test or diagnose an infection.
3. Follow the inline citations and expand **Sources**. If generation is unavailable or OpenRouter returns HTTP 429, read the available notes directly. The clinician or infection prevention reviewer makes the determination.

### Follow a panel from question to source

1. Find a report in **Documents** or a dated measurement in **Results & vitals**. On **Overview**, type a question about the other tests on that panel. Include the test name and the date from this chart. Press **Enter** or select **Ask an AI Agent**.
2. Open the citations beside the answer or expand **Sources**. Clearleaf checks the report’s references internally. The separate [panel study](https://jhffmn82.github.io/clearleaf/study.html) shows how ranking affected an earlier set of fictional cases.
3. Open the report and check **Linked results**. The recorded example includes triglycerides, LDL and HDL alongside total cholesterol. Choose a result to verify its value, unit, date and status. Follow **Open encounter** when available.

Sandbox charts vary. If the chart has no matching report, the available measurements alone may leave panel membership uncertain. The [separate research example](#linked-panels) also lets you inspect linked measurements without signing in.

## Requirement 1: Working app and clear purpose

Clearleaf helps patients understand how visits, notes and test results fit together. It extends the starter patient view with a searchable knowledge graph, measurement trends, a record map and citations. Clearleaf extracts structured FHIR fields and indexes original passages. With a model configured, the local service runs the [ThreadAtlas document ingestor](backend/threadatlas/ingestor.py) over the eligible notes of each chart. It extracts entities, quoted facts and narratives, reconciles names, builds abstracts and checks support. Facts link to source quotations. Generated narratives and abstracts link to the notes that contributed to them.

### How Clearleaf finds the evidence

1. **Search one chart.** [ThreadAtlas](backend/threadatlas/retrieval.py) combines keyword matches (BM25) with [BGE Small](dist/wiki-vectors.js) semantic similarity and follows chart links up to two steps. The [hosted search](dist/wiki-search.js) can fall back to keywords. Clearleaf keeps up to 20 distinct sources after checking chart ownership and record versions.
2. **Rerank the sources.** A [MiniLM cross-encoder](dist/reranker.js) scores the question together with an excerpt from each source in the browser using ONNX Runtime. For narrative questions, it reorders the first five hybrid matches and the remaining candidates separately. A single global sort pushed relevant notes down in the pilot. Measurements and panels still use a single sort. If MiniLM is unavailable, [Clearleaf keeps the original order](dist/ranking.js).
3. **Check the chart.** The [evidence selector](dist/ask-view.js) can recover a test's conclusion using its title, inspect additional passages in the same note and follow a diagnosis to a care plan. It keeps distinct source IDs for repeated entries. For a panel it checks the requested measurement and date against a single report's explicit references. A shared date alone cannot establish panel membership.
4. **Answer with citations.** Submitting a question runs retrieval, reranking and evidence selection internally. When a key is available, the language model receives the question and selected excerpts in the same interaction. This is retrieval-augmented generation (RAG). Inline citations and the collapsed **Sources** section let you check the original wording.

### How to check a search

For this build, use [the extraction and retrieval replay](THREADATLAS.md). It verifies that the resulting graph enters SQLite FTS5 and the BGE index, runs MiniLM and shows the original excerpts selected for the answer model. The comparison below predates this integration.

Use the [evaluation runbook](evaluation/RUNBOOK.md) to replay held-out fictional charts, separately from the authored examples above. The [retrieval runner](evaluation/retrieval.cjs) compares search methods against one read-only SQLite snapshot. The [scorer](evaluation/retrieval-metrics.cjs) checks the patient, source, version, date and exact quote at its recorded offsets. It reports how often the prompt contains each required passage and how often it contains every required passage for a question. Even complete passage coverage leaves the answer's interpretation to be verified.

In an initial run without language-model extraction, the preview included **193 of 220 required passages** across 48 questions on 24 synthetic charts. Only **31 of 48** questions had all their required passages. The procedure review had an explicit operation to start from, with 108 of 110 passages found. The patient questions had 85 of 110. Removing graph traversal or MiniLM separately left overall passage coverage unchanged. MiniLM moved fewer expected sources into the first five positions, from 155 of 170 before reranking to 136 of 170 afterward. These figures describe this small retrieval replay. They do not measure the correctness of generated answers.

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

[PatientScope](dist/patient-scope.js) checks patient references, including nested references. [PatientIndex.sync()](dist/patient-index.js) replaces the snapshot on a successful refresh. [ChartGraph.build()](dist/graph.js#L180-L226) resolves each `DiagnosticReport.result` reference to an available `Observation` in that chart. It also gives the observation a link back to its report. The `encounter` field or `DocumentReference.context.encounter` connects a source to its visit.

## Requirement 3: SMART workflow and settings

The hosted and local portals use the same [SMART adapter](dist/wiki-smart.js) and bundled [FHIR JavaScript client](dist/vendor/fhir-client.js).

1. **Launch and discovery.** The [standalone preset and settings](dist/wiki-smart.js#L4-L23) supply the R4 server, with no EHR launch parameter. The SDK discovers authorization and token endpoints at `{iss}/.well-known/smart-configuration`. The FHIR base URL (`iss`) is `https://launch.smarthealthit.org/v/r4/sim/WzMsIiIsIiIsIkFVVE8iLDAsMCwwLCIiLCIiLCIiLCIiLCIiLCIiLCIiLDAsMSwiIl0/fhir`.
2. **Identity and access.** The public client ID `my_web_app` identifies Clearleaf to the sandbox and grants no access on its own. This browser client has no client secret. The scope `launch/patient` asks the server to return the selected patient’s context. The [14 read scopes](#requirement-2-fhir-data-retrieval-and-use) request access to specific resource types for that patient. The server may grant fewer permissions or omit the granted scope string.
3. **Redirect and authorization.** `new URL('./', location.href).href` resolves to `https://jhffmn82.github.io/clearleaf/` on Pages, `http://127.0.0.1:4186/` with `node openrouter.cjs` or `http://127.0.0.1:4176/` with `node serve.cjs`. This URI must match the registered return address so the code goes to the intended app. The client uses the same URI for the token exchange. [connect()](dist/wiki-smart.js#L38-L51) creates random state for this tab and calls `FHIR.oauth2.authorize()`. The SDK sends the browser to the authorization server with state and a Proof Key for Code Exchange (PKCE) challenge.
4. **Return and exchange.** After approval, the browser returns with a temporary code and state. [authorizedClient()](dist/wiki-smart.js#L53-L73) checks state and calls `FHIR.oauth2.ready()`. On a new grant, the SDK exchanges the single-use code and matching PKCE verifier for an access token. On reload, it can resume this tab’s session. Clearleaf checks the server, token and expiry and removes callback parameters. The token response supplies the patient ID. The SDK sends the access token with the [patient read and related searches](dist/wiki-smart.js#L109-L176).

## Requirement 4: Accurate and understandable information

- **Missing records.** An empty **Allergies** page leaves allergy status unknown. The page distinguishes an empty result from an incomplete or failed request. A denied scope, missing reference or interrupted search can leave gaps. **Data & settings** shows per-type counts and status.
- **Incomplete panels.** A shared date alone cannot establish panel membership. Ambiguous matches require manual review. The model can receive up to 18 other tests alongside the original result and report. If entries are unavailable or exceed the limit, check the report for additional references.
- **Dates and values.** Trends group comparable tests by code, units, method and body site. **Source evidence** preserves the recorded precision when a graph rounds a value. An uncertain same-day sequence is marked as such. The overview distinguishes planned visits from completed ones. A medication order alone cannot establish use.
- **Coverage.** Each related search stops after 50 pages. Clearleaf skips records whose ownership it cannot verify. **Refresh records** replaces the chart on a successful sync, so earlier records omitted by the sandbox may disappear. The record map shows a sample. Check **All sources** for the full set of retrieved records.
- **Notes.** The [reader](dist/source-body.js) highlights plain text after HTML conversion. It cannot read scans, PDFs or remote attachments. Check the original passage for negation, uncertainty and whose history is described.

## Requirement 5: Responsible development

**Synthetic data only.** This educational app provides no diagnosis, treatment advice or write-back. For identified patient records we would require an in-house language model inside the healthcare organization’s controlled environment, with access limited to authorized records. This prototype does not provide that environment.

- **Patient session.** The sandbox handles sign-in. The hosted chart and search index stay in tab memory. The SDK uses tab session storage for authorization. **Sign out** clears Clearleaf’s chart and authorization state. The patient interface signs out after 15 minutes of inactivity.
- **Secret protection.** Keep passwords and model keys out of source files. [Git exclusions](.gitignore) cover local settings, saved credentials, databases and logs. Review staged changes before publishing. Exclude sign-in details, callback URLs, authorization codes, tokens, keys, storage and network logs from recordings and submissions.
- **Optional hosted answers.** With a key, **Ask an AI Agent** sends the question and up to 20 selected excerpts with chart alias, dates, source types and any AI labels to OpenRouter and a model provider. Text can contain names. The one-time key serves one request. The [answer checks](dist/answers.js) validate citation numbers and compare numeric claims with the cited evidence. Verify the interpretation yourself.
- **Hosted mention labeling.** Enabling a temporary tab key in **Data & settings** automatically sends eligible synthetic prose for mention labeling and makes the key available for answers. [Source validation](dist/read-note.js) checks quotes and labels. The model can still misunderstand a denial, history or plan. Sign out to clear the tab key. GitHub Pages runs the browser adaptation. The Python ingestor and SQLite require the local service.
- Both hosted features use `openrouter/free` with no paid fallback. HTTP 429 indicates a rate limit. The original records remain available while you wait to retry.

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

**Check the welcome screen before connecting.** In the default local edition, a key saved in the separate Windows workspace enables automatic transfer of eligible synthetic note text to OpenRouter and its providers on connection and changed snapshots. ThreadAtlas combines eligible notes from the same chart, so earlier text can be sent again. The service can use that key for answers. Use **Forget key** in the workspace before connecting to disable this behavior. GitHub Pages cannot read this key.

### Reproduce the narrated examples with a local model

The [earlier walkthrough](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=panels) shows panel questions and comparisons. It predates the multi-visit cases and readmission review. The OBS rehearsal was edited for time and includes a restored pointer, captions and narration generated with ElevenLabs’ Fionnait voice. Use the [recording guide](DEMO.md) to prepare your own presentation with your screen and microphone.

To reproduce the optional local answers, use [llama.cpp b13435](https://github.com/ggml-org/llama.cpp/releases/tag/b13435) and [Qwen2.5 0.5B Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/blob/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf). Download these separately and follow the model license. Keep all three services on loopback.

1. With `llama-server` on your path, run this command from the directory containing the downloaded model. Keep the terminal open.

   `llama-server --model qwen2.5-0.5b-instruct-q4_k_m.gguf --alias qwen2.5-0.5b-instruct --host 127.0.0.1 --port 47907 --offline --no-webui --no-agent --log-disable --ctx-size 12288 --parallel 1 --seed 42 --temp 0`
2. For this historical experiment, start `node serve.cjs --local-model` in place of the default patient server. Open [the local portal](http://127.0.0.1:4176/) and follow the [SMART launch](#reviewer-launch), or choose the [separate fictional cases](#compare-notes-across-visits). Inspect any failed extractions. For the [panel example](#follow-a-panel-from-question-to-source), submit your question with **Ask an AI Agent** and check the citations. The [patient service](backend/patient.cjs) checks the explicit report links and the [local adapter](backend/local-model.cjs) verifies test names before attaching citations.
3. In another terminal, use the same project and Python setting. Start `node serve.cjs --workspace --local-model`. Open [readmission review](http://127.0.0.1:4177/review.html) for the investigation below. For the earlier recording, open [the local cohort explorer](http://127.0.0.1:4177/research.html), select **Compare charts** and then **Summarize examples**. Check each sentence against its two report citations.

With `--local-model`, Qwen handles eligible note extraction, patient answers and workspace review requests. The workspace disables saving and using a stored OpenRouter key in this mode. The 0.5B model can exceed the response limit or return empty adjudication results. A local-only extraction attempt failed on the first synthetic note. For the repeatable two-note example use the [captured replay](THREADATLAS.md). Stop each service with Ctrl+C when finished.

### Readmission review

Use [the workspace server on port 4177](http://127.0.0.1:4177/review.html) with `--workspace --local-model`. The patient server on 4176 provides no readmission API. The workspace saves imported examples and decisions in its own SQLite database. For a repeatable demonstration, start with a fresh, dedicated database by setting `CLEARLEAF_DB` to a new SQLite file in an existing local directory before starting the workspace.

1. Select **Load eight fictional histories** on a fresh workspace. Choose **January 2026**, use the default question about transportation and follow-up, then select **Build cohort**. The [eligibility query](backend/review.cjs) selects each person's first finished inpatient discharge in the month and their first qualifying inpatient return within 30 days. It counts each person once, including those without a note. Other eligible records already in the workspace can change the denominator.
2. Inspect the interval from discharge to readmission. The reviewer sees original passages dated in that interval. A date without a time can be ambiguous on a boundary day. Missing or ambiguous timestamps can exclude evidence. Review any exclusions before interpreting a missing note.
3. Select **Run local model**. The model labels passages in batches. A chart can contain support, an explicit denial, conflicting evidence or too little information. A model failure or an empty interval also yields an unknown result with a reason. Keep those cases in the count. A return to hospital does not establish its cause.
4. Choose a case, check the passages supporting your **Review decision**, enter your reason and select **Save review**. Every decision except **Unknown** requires at least one passage. The saved review takes precedence in the tally for the same question, dates and evidence. Check the revised counts. A changed question or source can require a fresh review.
5. In a case with notes, select **Find similar histories** after indexing finishes. BGE compares passages with the question and the selected chart. MiniLM scores the leading passage from up to 32 other patients. The two rankings select up to five suggestions. Check both passages. Similar language can describe opposite experiences. This comparison does not change the tally.

Use **Reviewed** for saved decisions. The model counts show provisional labels before review, and the filter buttons describe the current worklist. Cases without usable notes, excluded documents and model errors stay visible. Eligibility requires time and timezone on both inpatient encounters. A date alone cannot establish a 720-hour boundary.

The [eight authored examples](dist/histories.js), the [evaluation fixtures](evaluation/RUNBOOK.md) and the [625-chart panel export](#linked-panels) are separate datasets. A SMART session does not populate any of them.

## Local research workspace

For the optional OpenRouter workflow, run `node serve.cjs --workspace` separately. The [workspace](http://127.0.0.1:4177/) starts with a separate `data/threadatlas.sqlite` database. Add [synthetic examples](examples/README.md). The older starter charts and optional Synthea workspace require `--workspace --legacy-mentions`, which uses `data/store.sqlite`. **Ask all patients → Find evidence** searches the active database and excludes Library. Review the excerpts before generating a cited answer. Ranked matches cannot establish population totals. The single-chart MiniLM reranker operates after you open a patient.

- **Patients → Add records** accepts synthetic text, Markdown, FHIR R4 JSON or Bundles. A leading `Patient ID: example123` assigns a note. A name alone leaves it in Library. Without a key, eligible prose waits while structured entries and passages are indexed.
- On Windows, **Extract notes → Save & extract all** stores an OpenRouter key protected by [current-user DPAPI](backend/credentials.cjs). Saving during **Import and extract** also starts the active workspace’s backlog. This includes queued and failed text across all pages, including Library. Later changes or reassignment rebuild affected charts. An unchanged prompt can reuse an accepted response from that scope.
- **Processing history** shows job status and errors. Stopping the queue takes effect between chart packages. **Extract all** retries outstanding work. **Forget key** removes the persistent key. It cannot recall data already sent. The key is shared across local services using the same data directory. Without Windows key storage, a supplied extraction key lasts for one run.
- Keep these single-user services on loopback. The persistent workspace has no login or database encryption. Anyone reaching it locally can use the saved key. Keep `data/` and backups private.
- To rebuild the optional Synthea dataset, allow several GB of disk space, run `node backend/pull-cohort.cjs`, verify acquisition status, then run `node backend/import-cohort.cjs` and restart the workspace. Bulk downloads are separate from the credential’s SMART demonstration.

## Verification and licenses

Run `node --test tests/*.test.cjs` and `python tests/test_search.py` in the configured environment. See the [SMART adapter tests](tests/wiki-smart.test.cjs), [history and conflicting evidence tests](tests/history-evidence.test.cjs), [patient evidence tests](tests/patient-evidence.test.cjs), [chart accuracy tests](tests/chart-accuracy.test.cjs), [research comparison tests](tests/research-panels.test.cjs) and [panel retrieval check](PANEL-EVAL.md). The [text audit](TEXT-AUDIT.md), [replay report](REPLAY.md) and [directory benchmark](BENCHMARK.md) cover separate checks.

Retain the notices for [ThreadAtlas](backend/threadatlas/LICENSE.txt), [BGE](dist/vendor/BGE-LICENSE.txt), [MiniLM reranker](dist/vendor/RERANKER-LICENSE.txt), [ONNX Runtime](dist/vendor/ORT-LICENSE.txt), [FHIR client](dist/vendor/FHIR-LICENSE.txt), [Manrope](dist/vendor/MANROPE-LICENSE.txt) and [Mermaid](dist/vendor/MERMAID-LICENSE.txt).
