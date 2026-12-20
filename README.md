# Clearleaf · A patient portal with a chart-based AI assistant

[**Clearleaf entry portal**](https://jhffmn82.github.io/clearleaf/portal.html) · [Patient portal](https://jhffmn82.github.io/clearleaf/) · [Provider portal](https://jhffmn82.github.io/clearleaf/provider.html) · [Recording guide](DEMO.md) · [Technical review](REVIEW.md)

A patient preparing for an appointment may remember calling about a symptom without remembering the date or which office answered. Clearleaf lets them ask a question across their own visits, read a short answer and follow each claim to the original record. It uses **retrieval-augmented generation (RAG)**. The app searches the chart first, then gives a language model the relevant notes and structured records to answer the question.

**Synthetic data only.** Use the fictional records in the public SMART Health IT R4 sandbox. Keep personal health information, passwords and credentials out of questions.

## Requirement 1 · Working app and clear purpose

Clearleaf extends a basic single-patient view with a dated timeline, a document reader, links between visits and records, and an assistant that cites its sources. Use the chart to look up a known report or prescription. Ask the assistant when the answer depends on what the patient described in one note, what a clinician observed later, or what the next visit documented about a plan.

### Launch instructions for reviewers

The [entry portal](https://jhffmn82.github.io/clearleaf/portal.html) offers both routes and an overview of how Clearleaf works. Choose **Patient portal** to begin the sign-in below, or **Provider portal** to open the public synthetic directory. Each direct link also works on its own.

1. In a current browser with JavaScript and tab session storage enabled, open **[https://jhffmn82.github.io/clearleaf/](https://jhffmn82.github.io/clearleaf/)**. This starts a **standalone patient launch** directly in the SMART Health IT R4 simulator. Stay in this tab. The issuer, public client ID, scopes and redirect are preset. No separate launcher setup or personal AI key is required on this deployment.
2. Follow the simulator’s sign-in prompts for a fictional patient and approve read access. Available patients and prompts depend on the sandbox session. In a real deployment the health system would authenticate the patient or authorized proxy and determine which charts they can access.
3. On success, **Overview** shows one patient’s chart, record categories and a blank question field. Confirm the patient’s name. The internal FHIR patient identifier stays out of the overview. Open **Data & settings** to inspect requested and granted permissions and check which record searches succeeded.
4. Open **Documents** or **Encounters**. Pick a subject that appears in the returned notes. If several visits mention the same symptom, ask *What did I report at first, what changed at later visits, and what follow-up was documented?* Include the symptom in your question. Choose **Ask an AI Agent**. The first search may take longer while the browser loads the ranking models.
5. Open a numbered citation. Choose **Open original document** to read the full text around the highlighted passage, or **Open full record** for structured evidence. Follow **Open visit** when available and inspect another record from the same encounter. Go back to the answer and check a second citation.
6. **Refresh records** replaces the current chart. **Sign out** clears the Clearleaf session. The sandbox may retain a separate session. If authorization fails, reconnect using the same starting URL, including the trailing slash.

To narrow the question, select a completed procedure under **Procedures**, then **Ask about this procedure and linked visits**. Only the procedure and records connected by explicit visit references are eligible. **Use entire chart** removes this restriction.

### Investigate a question as a provider

[Provider view](https://jhffmn82.github.io/clearleaf/provider.html) runs independently of the patient session. Its [live loader](dist/panel.js) pages through the public synthetic patient directory and retrieves `DocumentReference`, `ClinicalImpression`, `Composition` and linked encounters. It keeps patients with no indexed notes visible. Counts can change. The coverage message identifies incomplete requests and records excluded because ownership or visit links could not be verified.

1. Set **Record type** to **With narrative text**. Sort by **Notes**, narrow the date range, or use **Contains text** to locate candidate records. Select the patients to include. These controls limit the records eligible for both retrieval and generation. Opening a patient by name loads the broader chart using the same 13 related resource types as the patient portal.
2. Try a comparison across dated notes. During testing, filtering **Patient name** to *Alexander Graham Bell* and dates to December 11–13, 2026 located several notes from one admission. These records can change. Keep **Contains text** empty during comparison so follow-up notes using different language remain eligible.
3. Run **Find evidence** with *How did the right foot wound and drainage change from admission to the latest exam? Separate reported symptoms from observed findings and cite each date.* This retrieves ranked records. **Ask an AI Agent** uses the same selection to generate a cited comparison. The admission history described purulent drainage. A later examination described a clean surgical wound with minimal serous drainage. Check both notes directly before relying on that distinction.
4. Open the citation or **Read full record**, inspect the dated passage, follow the linked visit and read another document from that visit. **Back to answer** returns to the comparison. The filter within the evidence table narrows the displayed results only. To change the sources for a new answer, change the main table filters and ask again.

For a known date, record type or exact count, use the filters or a structured query. Ranked evidence is a subset. It cannot establish how many people meet a clinical definition, rule out disease, or establish that an undocumented event never happened.

### Run locally

Use Node.js 24 from the repository root. Run `node serve.cjs` and open [the local patient portal](http://127.0.0.1:4176/). Internet access is needed for the SMART sandbox. The hosted Google service is restricted by the browser integration to the published site. Local AI answers depend on a configured local model or OpenRouter key.

The optional local provider server is separate from the hosted provider view. Run `node provider.cjs` and open [the local provider view](http://127.0.0.1:4188/). **Find evidence** uses local synthetic records. **Ask an AI Agent** requires a configured model key. Keep this unauthenticated loopback server on your computer. It receives no patient portal session data.

The local [reader](backend/note-store.cjs) can open `data/prepared.sqlite` read-only, or use `CLEARLEAF_NOTE_SOURCE` to point to a compatible synthetic SQLite file with `patient(pid,name)` and `resource(key,pid,snapshot)` tables. A fresh clone uses the bundled fictional histories for local development if no database is present. The hosted provider view reads the public R4 server.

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

## Requirement 4 · Accurate and understandable information

- **Read the chart.** An encounter reference connects a note or observation to the visit where it was documented. A diagnostic report may link to individual observations. A medication order and a statement about taking the medication carry different meanings. The reader displays available dates, units, status and supported [inline text](dist/source-body.js). It does not download external attachments, read scans or extract PDF text.
- **Select evidence.** [Retrieval](dist/note-rag.js) combines keyword matches and [BGE Small](dist/wiki-vectors.js) semantic similarity across note sentences and readable fields. [MiniLM](dist/reranker.js) reranks candidate sources using up to three matching passages per source. The provider view bounds semantic scoring on large selections while keyword search covers the filtered records. Check retrieval status for unavailable models.
- **Generate an answer.** A matching sentence brings the complete readable note into context. Each selected structured record contributes its readable fields. The limit is 20 distinct sources and 60,000 characters. Sources that do not fit are omitted whole. The [answer parser](dist/answers.js) checks citation numbers, patient consistency within each claim and numerical support. These checks cannot guarantee a correct interpretation.
- **Check the original.** Verify the speaker, date, negation and whether a plan was carried out. A phone note may record when someone reported taking a drug without giving the start date. Missing records leave questions open. If an allergy search fails or returns no entries, allergy status remains unknown. Check **Data & settings** before drawing conclusions.

## Requirement 5 · Responsible development

Only fictional public sandbox records are suitable here. The patient chart and index stay in tab memory. The SMART client uses session storage for authorization. Clearleaf ends an inactive patient session after 15 minutes. The provider view reads public synthetic data independently and has no access to the patient's token.

Both hosted views use the [Google Apps Script service](google/README.md) for generated answers. The browser sends the question, mode, patient and source identifiers and SHA-256 digests of selected readable records. Google retrieves those records from the fixed public R4 server, checks ownership, kind, date and text, then sends the question and verified evidence with patient aliases through OpenRouter’s `openrouter/free` route. Notes can contain names. Passwords and SMART tokens stay out of the model request. The OpenRouter key stays in private Script Properties. Do not put keys, tokens, authorization codes or passwords in the repository or recording.

If records change or generation fails, inspect the original records and refresh before asking again. Generation depends on provider availability and quotas. The app cannot diagnose, recommend treatment or update records. A clinical deployment would require a hospital-controlled portal, authorized chart access, an approved in-house model and a no-training agreement.

## Requirement 6 · Not applicable

Clearleaf has no patient sharing, IPS, SMART Health Link or QR code workflow.

## Verification and notices

Run `node --test tests/wiki-smart.test.cjs tests/note-graph.test.cjs tests/note-rag.test.cjs tests/panel-live.test.cjs tests/live-gateway.test.cjs tests/about.test.cjs` for focused checks. Confirm that the live deployment and repository correspond to the version being assessed.

Retain the notices for [BGE](dist/vendor/BGE-LICENSE.txt), [MiniLM](dist/vendor/RERANKER-LICENSE.txt), [ONNX Runtime](dist/vendor/ORT-LICENSE.txt), [FHIR client](dist/vendor/FHIR-LICENSE.txt), [Manrope](dist/vendor/MANROPE-LICENSE.txt), [Mermaid](dist/vendor/MERMAID-LICENSE.txt) and [ThreadAtlas](backend/threadatlas/LICENSE.txt).
