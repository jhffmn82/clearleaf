# Clearleaf · A patient assistant for questions across visits

[Patient portal](https://jhffmn82.github.io/clearleaf/) · [Sample chart](https://jhffmn82.github.io/clearleaf/#sample/treatment) · [Provider demo](https://jhffmn82.github.io/clearleaf/provider.html) · [Recording guide](DEMO.md)

**“Which headache medicines did I actually try, and why did I stop?”** A database query can list prescriptions. The reason someone stopped taking a drug may be a sentence in a telephone note. A later pharmacy note might explain why the next prescription was never filled.

Clearleaf lets patients ask one question in everyday language across those sources. It combines keyword and semantic search over free text and structured FHIR records. Retrieval-augmented generation (RAG) gives a virtual assistant evidence from the authorized patient’s own chart. Open a numbered citation to read the highlighted match in context.

**Synthetic data only.** This educational prototype uses fictional patients. Never enter real patient details, health system passwords or personal information in a question.

## Requirement 1 · Working app and reviewer launch

1. Open [Clearleaf](https://jhffmn82.github.io/clearleaf/) in a current browser with JavaScript and tab session storage enabled. Choose **Sign in with SMART**. Stay in the same tab.
2. Choose a fictional patient in the SMART Health IT R4 simulator. Review and approve the requested read access. This picker simulates sign-in. In a real portal, the health system authenticates a patient or authorized proxy and limits the charts available to that account.
3. In **Overview**, confirm the patient. Open **Data & settings** to check granted access and the status of each search. Use **All sources** to inspect the records received.
4. Ask a question about the available history with **Ask an AI Agent**. A generated answer on the hosted site requires your own OpenRouter key. Keep it out of source files, screenshots and recordings. Follow a citation and compare the answer with the original note or readable record.
5. **Refresh records** replaces the in-memory chart. **Sign out** clears the Clearleaf session. The SMART simulator may retain its own session. If the redirect fails, start again at the exact link above, including the trailing slash.

### Try the same workflow without signing in

Choose **Open a sample chart** on the [public portal](https://jhffmn82.github.io/clearleaf/). Select a fictional patient by name. The sample and SMART pathways use the same portal, chart browser, visit timeline, question field, retrieval pipeline and citation viewer. The question box starts empty. Try an original question, change the wording and inspect the evidence. **Close chart** clears the current question, answer and index. A SMART session always takes priority over a sample link.

The [published histories](dist/histories.js) use a [Google Apps Script service](google/README.md) for answers without a personal key. Only the question, sample identifier and selected source IDs go to Google. It resolves each ID against the correct sample, then sends the selected records and question to OpenRouter. If the free quota runs out, expand **Sources**. The service cannot read a SMART or provider chart. Forks must supply their own key or deployment.

For a procedure-specific question, open **Procedures**, select a completed procedure, then **Ask about this procedure and linked visits**. Only records linked by the procedure and encounter references are eligible for retrieval. The visible scope stays in effect on Overview until you select **Use entire chart** or leave the page.

| Sample chart | Question to try | What to check in the original |
|---|---|---|
| [Mara Lake](https://jhffmn82.github.io/clearleaf/#sample/atlas) | What happened after the prescription? | Compare the clinic visit and follow-up call. |
| [June Ellis](https://jhffmn82.github.io/clearleaf/#sample/treatment) | Which headache medicines did I actually try, and why did I stop? | Compare the May 29 call and July 12 pharmacy follow-up. Check whose nausea the note describes. |
| [Devon Park](https://jhffmn82.github.io/clearleaf/#sample/infection) | What did I report after knee surgery, and what did staff observe later? | Compare the telephone report and examinations. Separate the two wound sites and check whether the planned swab has a result. |

### Compare fictional histories as a provider

The [hosted provider demo](https://jhffmn82.github.io/clearleaf/provider.html) searches 11 authored fictional charts in browser memory. Ask “Which notes mention a problem getting a ride to follow-up?” and choose **Find evidence**. Read the passages to distinguish a missed ride from a patient who denied having transportation problems. A one-time OpenRouter key enables a generated answer. This demo has no access to your SMART session or the local SQLite file.

### Run locally

Use Node.js 24 from the repository root. Run `node serve.cjs` and open [the patient portal](http://127.0.0.1:4176/). Internet access is needed for the SMART sandbox and optional OpenRouter answers.

For the **optional provider demo**, run `node provider.cjs` in a second terminal and open [the local provider view](http://127.0.0.1:4188/). Use **Find evidence** for local retrieval across fictional charts or select a single patient. **Ask an AI Agent** is available with a configured local key. This loopback demo has no provider authentication. Keep it on this computer and use only fictional records.

On a fresh clone, the provider view uses 11 authored fictional charts. If `data/prepared.sqlite` is present, the [reader](backend/note-store.cjs) opens it read-only. `CLEARLEAF_NOTE_SOURCE` can point to a compatible synthetic SQLite file with `patient(pid,name)` and `resource(key,pid,snapshot)` tables. Each snapshot contains a current version and its raw FHIR resource. The process builds a fresh in-memory index at startup and computes BGE vectors on first search. It writes no SQLite records and receives no SMART session data.

## Requirement 2 · FHIR retrieval and use

The [SMART adapter](dist/wiki-smart.js) takes the authorized ID from `client.patient.id`. It calls `client.patient.read()` for `Patient/{id}` and `client.request()` for each related type, for example `Observation?patient={id}&_count=100`. The SDK adds the bearer token. Clearleaf checks the ID, [validates ownership](dist/patient-scope.js) and checks pagination links before requesting more data. Each type has a 50-page ceiling. Partial and failed searches can leave gaps.

Each type below requests `patient/{type}.read`.

| FHIR resource | Use in the patient portal |
|---|---|
| Patient | Confirm patient identity |
| Encounter | Place visits on the timeline |
| Condition | Read documented problems and status |
| Observation | Inspect dated measurements and units |
| DiagnosticReport | Read conclusions and identify related results |
| Procedure | Identify procedures and associated visits |
| MedicationRequest | See what was ordered |
| MedicationStatement | Check what someone reported taking |
| AllergyIntolerance | Read recorded allergies and reactions |
| Immunization | Review vaccine history |
| CarePlan | Read documented plans and follow-up |
| DocumentReference | Read supported inline document text |
| ClinicalImpression | Read the clinician’s assessment |
| Composition | Read narrative sections, including nested sections |

## Requirement 3 · SMART launch and configuration

The [launch settings and authorization code](dist/wiki-smart.js) use the bundled [FHIR JavaScript client](dist/vendor/fhir-client.js).

- **Server.** Clearleaf launches outside an EHR. Its [SMART R4 simulator base URL](https://launch.smarthealthit.org/v/r4/sim/WzMsIiIsIiIsIkFVVE8iLDAsMCwwLCIiLCIiLCIiLCIiLCIiLCIiLCIiLDAsMSwiIl0/fhir) is `iss`. The SDK discovers the authorization and token endpoints at `{iss}/.well-known/smart-configuration`.
- **Client and permissions.** The public client ID `my_web_app` identifies the app and grants no access by itself. There is no client secret in the browser. `launch/patient` asks for patient context. The 14 read scopes above request access to that patient’s records. The server determines the grant.
- **Redirect.** `new URL('./', location.href).href` returns to `https://jhffmn82.github.io/clearleaf/` or `http://127.0.0.1:4176/`. The registered redirect URI must match. `connect()` creates random state for this tab. `FHIR.oauth2.authorize()` starts authorization with a Proof Key for Code Exchange (PKCE) challenge.
- **Return.** `authorizedClient()` checks state. `FHIR.oauth2.ready()` exchanges the short-lived code and matching PKCE verifier for an access token or resumes this tab’s grant. Clearleaf checks the server, token, expiry and patient context before reading the chart.

## Requirement 4 · Understandable answers and evidence

1. The browser turns supported [inline text](dist/source-body.js) into readable notes, retains the location of each sentence and makes structured fields searchable in their original record context. The reader skips remote attachments, scans and PDFs.
2. [Retrieval](dist/note-rag.js) combines exact words with [BGE Small](dist/wiki-vectors.js) semantic similarity. The browser computes embeddings in memory on demand. A [MiniLM reranker](dist/reranker.js) compares the question with up to three matching passages from each candidate source.
3. The [answer model](dist/answers.js) receives the question and each selected source once. A sentence match brings the full readable note. A structured match brings the individual readable record. Up to 20 sources fit within 60,000 characters. Excess sources are omitted whole.
4. A numbered citation opens the source and highlights the match. The app checks citation numbers and numerical claims. A valid citation can still support a mistaken interpretation. Check who spoke, the date, units, negation and whether an action was planned or completed.

## Requirement 5 · Responsible development

The patient chart and search index stay in tab memory. The SMART client uses tab session storage for authorization. The app signs out after 15 minutes of inactivity. It never publishes a SMART chart or saves it to the provider database. With a key, asking sends your question and selected complete fictional source text, dates, types and chart alias to OpenRouter and a provider via `openrouter/free`. Text may contain names. If generation fails or the provider rate-limits requests, open the original records directly.

A hospital deployment would require a hospital-hosted portal, authorized access to identified records, an approved in-house model and a no-training agreement. This prototype offers no diagnosis, treatment advice or write-back. Missing documentation leaves a question open.

## Requirement 6 · Not applicable

Clearleaf has no patient sharing, IPS, SMART Health Link or QR code workflow.

## Verification and notices

Run `node --test tests/wiki-smart.test.cjs tests/note-graph.test.cjs tests/about.test.cjs` for focused checks. Older workspace experiments, aggregate snapshots, recordings and evaluation results are historical. They do not measure the current assistant.

Retain the notices for [BGE](dist/vendor/BGE-LICENSE.txt), [MiniLM](dist/vendor/RERANKER-LICENSE.txt), [ONNX Runtime](dist/vendor/ORT-LICENSE.txt), [FHIR client](dist/vendor/FHIR-LICENSE.txt), [Manrope](dist/vendor/MANROPE-LICENSE.txt), [Mermaid](dist/vendor/MERMAID-LICENSE.txt) and [ThreadAtlas](backend/threadatlas/LICENSE.txt).
