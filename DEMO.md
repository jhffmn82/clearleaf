# Clearleaf · Seven-minute recording plan

Record your screen and microphone in OBS Studio. A camera is optional. Aim for six to eight minutes. The full uploaded video must be **under 10 minutes**. Rehearse the workflow and explain it in your own words. The README supports the demonstration, and the recording itself must show requirements 1–5.

## Before you record

- Follow the [launch instructions](README.md). Start `node serve.cjs`, open [the local portal](http://127.0.0.1:4176/) and wait for the demo charts to finish indexing. Keep the server running. These recording steps use the local edition. The loopback URL works only on the host computer.
- Find a synthetic sandbox patient with at least one encounter and a report with linked results. Rehearse with that patient. Keep a separate tab with the fictional examples ready to show missing data.
- An earlier build completed a live SMART launch for **Mr. Adalberto Hartmann**. The sandbox returned a March 31, 2021 lipid panel, 22 encounters, 16 reports and 200 observations. A December 18, 2026 live launch on GitHub Pages for the fictional Mr. Abdul Koepp returned 16 encounters, five diagnostic reports and 99 observations. All 13 searches succeeded, including ClinicalImpression and Composition, both empty. To show a real return to the app, run this in the recording. Rehearse and confirm the returned data before recording. The [text audit](TEXT-AUDIT.md) covers a separate public sample.
- Open [wiki-smart.js](dist/wiki-smart.js) at `settings`, `connect()`, `authorizedClient()`, `complete()` and `search()`. Open [graph.js](dist/graph.js) at `build()`. Increase the font size so the code is readable in the recording.
- Capture the app content and editor. Hide the address bar during redirects, notifications, personal tabs and credential prompts. Keep network logs, browser storage, passwords, keys, authorization codes and tokens off screen. Test your microphone and replay a short sample.
- Use local search throughout. Choose a browser profile with no saved OpenRouter key. Leave all key fields empty and skip remote extraction and answer generation. Only mocked provider responses have been tested.

## Walkthrough

### 0:00–0:40 · Purpose and changes · Requirement 1

Show the **Patients** directory. Identify Maya Sullivan and Eli Brooks as fictional examples. Introduce a patient trying to locate the visit behind a result. Open **Add records → Use example**. Point to the patient ID and explain that it creates or updates a chart. Records without a usable ID go to **Library**. Leave the key blank and select **Import records**. Open **Extract notes** to show the local queue. Structured facts and source text can appear in the wiki while extraction is pending. Close the panel.

### 0:40–1:25 · Start a real authorization · Requirement 3

Select **Connect SMART**. Show the SMART Health IT R4 sandbox, select the synthetic patient and finish the authorization prompts. Verify the patient’s identity in the returned **Overview**. Explain that a SMART session covers only that patient. Mention that switching patients or importing demo records requires disconnecting first. Stay connected for the live demonstration.

### 1:25–3:20 · Trace the code on screen · Requirement 3

Show each of these in `wiki-smart.js` while explaining the steps.

1. **Preset and issuer.** The app launches independently of an EHR. The preset selects patient standalone mode and supplies the FHIR base URL. The SDK discovers the authorization and token endpoints through the SMART configuration document.
2. **Identity and permissions.** Point to `my_web_app`, the public client ID. Clarify that the access token grants temporary access. Show the read scopes for Patient and 13 related types using the [scope table](README.md#requirement-2--fhir-data-retrieval-and-use). Include ClinicalImpression summaries and Composition sections. Explain that `launch/patient` requests the selected patient’s context and the server can grant fewer permissions.
3. **Redirect and start.** Show how the app builds its directory URL. Explain why the registered return URL must match. Point to the random state key, required PKCE and `FHIR.oauth2.authorize()`. Explain that the SDK sends the challenge and redirects the browser to the sandbox.
4. **Return and exchange.** Show the state check and `FHIR.oauth2.ready()`. Explain how the SDK redeems the returned authorization code with the PKCE verifier, receives a token and prepares a client. Show the server and expiry checks. Point to `client.patient.id` for the patient context.

### 3:20–4:35 · Connect a request to its result · Requirement 2

Show `client.patient.read()` and the patient ID check. Trace a request such as `Observation?patient={id}&_count=100` through `client.request()`. Explain that the SDK supplies the bearer token. Point out the subject check, next-page handling and partial results.

Return to the same sandbox chart. Show a real retrieved value, unit and date. Trace a report’s `result` reference to an Observation or a document’s encounter reference to a visit. Show the corresponding relationship in `graph.js`. If that link is missing, explain the gap and show the available record instead.

### 4:35–5:40 · Follow the evidence · Requirements 1 and 4

Switch to the separate example tab. Select **Open chart** for Maya Sullivan and identify her as a built-in case. Search for `LDL`. Compare the December 12, 2026 lab review with the lipid panel. The December value is 133 mg/dL and August’s is 139 mg/dL. Show the original passage and structured fields. Explain how local keyword and semantic search find related sources. Abstracts and visit narratives use fixed rules to select structured entries and source-verified excerpts.

Return to **Patients** and enter “Which charts mention a wrist injury?” in **Ask all patients**. Show the scope and a citation. Explain that one pooled SQLite search excludes Library, then Clearleaf balances excerpts from charts represented in the top 80 records. This can miss patients. A large index also uses approximate semantic search. **Close the preview without entering a key or selecting Generate answer.** The optional external request would send the question and reviewed evidence to OpenRouter for a draft with clickable citations. The live answer request is untested.

### 5:40–6:20 · Show a gap and the queue · Requirement 4

Return to **Patients** and open Eli Brooks’s **Allergies** page. Explain why an empty category cannot establish that Eli has no allergies. A denied scope or incomplete response can also leave gaps.

Open **About** to show queued, running, completed and failed jobs. Explain that generating categorized facts from free text requires separate authorization in **Extract notes**. The service processes one note at a time and may send several batches. Failed jobs keep the source and can be selected for retry. Exact quotes still need human review.

### 6:20–7:00 · Boundaries and privacy · Requirement 5

Confirm all data shown is synthetic. Demo imports and vectors persist in local SQLite. The single-user server has no login. The SMART chart stays in memory unless you confirm **Index sandbox records → Save and disconnect**. That transfer only queues eligible notes. SMART authorization stays in tab session storage. Explain that the local service holds an OpenRouter key for one extraction run and the browser uses a separate key entry for one answer request. Both use the free route. Keep keys, databases and tokens out of the repository and video. Return to the sandbox tab and disconnect.

## After recording

Watch the entire video before sharing. Check the audio, code readability, runtime and lack of exposed secrets. The optional sharing feature is outside this project. The README includes the required statement for requirement 6.

**Check the [browser demo](https://jhffmn82.github.io/clearleaf/) before submitting.** Confirm that Pages serves the required files and the sandbox accepts the deployed redirect URI. Keep the single-user SQLite service private. A hosted version would need separate access controls, isolated storage and a tested SMART redirect. When the links are available, check the authorized workflow, repository, README and YouTube video from a signed-out browser.

Submit the **deployed app URL**, **repository URL with README** and **YouTube URL** using the [official submission form](https://1ag54.share.hsforms.com/2TRiVqguPQEahVtnUXiwMIw) by **December 27, 2026 at 11:59 p.m. EST**.
