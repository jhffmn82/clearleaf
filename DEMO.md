# Clearleaf · Credential recording guide

[Open the patient portal](https://jhffmn82.github.io/clearleaf/) · [Review SMART code](dist/wiki-smart.js) · [Check every scope](README.md#requirement-2-fhir-data-retrieval-and-use) · [Open cohort explorer](https://jhffmn82.github.io/clearleaf/research.html) · [Watch the captioned walkthrough](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=obs-window)

The **7:54** walkthrough is an edited OBS Studio recording of Clearleaf with ElevenLabs narration for public feedback and rehearsal. Follow the [time-coded captions](https://github.com/jhffmn82/clearleaf/blob/main/docs/Clearleaf-feedback.vtt). The [local model instructions](README.md#reproduce-the-narrated-examples-with-a-local-model) reproduce the patient and research answer workflow. Results depend on the selected chart and model. Adjust the script to match what appears in your recording. For the credential, record your screen and microphone in OBS Studio and explain the working app in your own words. A camera is optional. Aim for 6–8 minutes with **10:00 as the maximum for the entire upload**. Demonstrate requirements 1–5 on screen. The README supports the recording.

## Before recording

- In the **Source evidence** panel, use the readable labels and original note text to check a citation.
- Test the [reviewer launch](README.md#reviewer-launch) from start to finish. Find a synthetic patient with a visit and a report with linked results. Sign out so the recording starts at the welcome page.
- Open the code links below in separate tabs. Enlarge the text and check a short recording for readability and sound. Keep personal tabs, notifications, credential prompts, callback URLs, tokens, browser storage and network logs off screen.
- Use the public site. Leave API keys blank and show the evidence preview. Neither installation nor model access is needed.

## Suggested sequence for a seven-minute recording on the hosted site

| Time | Show and explain |
|---|---|
| 0:00–0:35 · Purpose | Introduce a patient trying to locate the visit behind a test result. Point out what the linked history, search and source citations add to the starter app. |
| 0:35–1:20 · SMART launch | Select **Connect my health records**. Show the real SMART Health IT R4 sandbox, select a fictional patient and authorize read access. Verify that **Overview** opens for that patient alone. |
| 1:20–2:10 · Retrieved data | In **Documents**, open a report and choose a measurement under **Linked results**. In **Source evidence**, show the date, status, highlighted value and unit. Follow **Open encounter** when available. In **Data & settings**, show coverage, public settings and the requested and granted scopes. |
| 2:10–4:35 · Actual code | Show each code location below and explain how the authorization and patient-scoped reads work. Keep the source visible while speaking. |
| 4:35–5:35 · Evidence and gaps | Search for a test you just showed. Open a source from the results or **Evidence table**. Explain that keyword and BGE ranking retrieve up to 20 distinct sources. Review the excerpts before any optional answer. An empty **Allergies** page leaves allergy status unknown. Incomplete responses or denied permissions can limit the chart. |
| 5:35–6:15 · Separate research example | Open the cohort explorer. Ask “How many patients have medication facts?” Show the query and the distinct count. Explain why source groups overlap and why an indexed fact cannot establish a diagnosis. This snapshot comes from a separate synthetic bulk import. |
| 6:15–7:00 · Responsible use | Return to the patient portal. Confirm synthetic data only, read-only access and no medical advice. Explain tab session storage, secret protection and the optional transfer of synthetic excerpts to OpenRouter. Verify model claims against the originals. Identified records would require an in-house model inside the organization’s controlled environment with access limited to authorized records. Select **Sign out**. |

## Code to keep on screen

1. [Preset and settings, lines 4–23](dist/wiki-smart.js#L4-L23). Explain patient standalone launch, the fixed FHIR base URL (`iss`) and discovery of authorization and token endpoints. Distinguish the public client ID from a client secret and a bearer token. Explain `launch/patient` and **each** [read scope](README.md#requirement-2-fhir-data-retrieval-and-use). The server may grant fewer permissions.
2. [connect(), lines 38–51](dist/wiki-smart.js#L38-L51). Explain why the return URI must match the client configuration. Show the tab’s random state and `FHIR.oauth2.authorize()`. The SDK redirects with a PKCE challenge.
3. [authorizedClient(), lines 53–73](dist/wiki-smart.js#L53-L73). Explain how state is checked and `FHIR.oauth2.ready()` exchanges the returned code and PKCE verifier for an access token. Show the server and expiry checks without revealing any actual token.
4. [complete(), lines 145–176](dist/wiki-smart.js#L145-L176) and [search(), lines 109–143](dist/wiki-smart.js#L109-L143). Trace patient context to `client.patient.read()`, then `client.request()` for `Observation?patient={id}&_count=100`. Explain bearer authorization, ownership checks, pagination and partial results. Show [how the chart resolves report and visit references](dist/graph.js#L159-L204).

## Submission check

Watch the uploaded YouTube video in full and check all links in a signed-out browser. Verify the deployed app launches, the repository contains the demonstrated source and tested README, and reviewers can watch the video without requesting access. Requirement 6 is marked inapplicable because Clearleaf has no patient sharing workflow.

Use the [official submission form](https://1ag54.share.hsforms.com/2TRiVqguPQEahVtnUXiwMIw) by **December 27, 2026, at 11:59 p.m. EST**. Supply your name, educational email, institution, program, [deployed app URL](https://jhffmn82.github.io/clearleaf/), [repository URL](https://github.com/jhffmn82/clearleaf) and YouTube link. Check the [HL7 rubric](https://confluence.hl7.org/spaces/HBC2C/pages/513541787/Week+12-13+Fall+2026+Credential+Requirements) and [program page](https://info.hl7.org/break-the-code) before submitting. Materials are assessed as received.
