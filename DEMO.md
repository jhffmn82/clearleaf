# Empowering Patients Through Knowledge Extraction and RAG

## Clearleaf recording guide

[Open the patient portal](https://jhffmn82.github.io/clearleaf/) · [Review the SMART code](dist/wiki-smart.js) · [Watch the rehearsal](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=panels) · [Read the timed captions](docs/Clearleaf-feedback.vtt)

The rehearsal shows [Clearleaf running locally with Qwen](README.md#reproduce-the-narrated-examples-with-a-local-model). It was recorded with OBS Studio’s Window Capture and edited for time, with a restored pointer, captions and narration generated with ElevenLabs’ Fionnait voice.

**For the credential, record your own screen and microphone in OBS Studio.** Explain the working app in your own words. Aim for 6–8 minutes. The **entire upload must be 10:00 or shorter**. A camera is optional. Show and explain requirements 1–5 in the video, including the actual SMART code. Submit an accessible YouTube link.

## Before recording

**Before connecting, explain that the sandbox lets you choose a fictional patient to simulate sign-in. Never enter real login credentials in the demo.** In a live portal, the health system authenticates a patient or authorized proxy through their own portal account. They can access only permitted charts and cannot browse a patient directory. SMART authorization separately gives Clearleaf a scoped token and patient context for one chart. Clearleaf never receives the portal password.

- Test the [reviewer launch](README.md#reviewer-launch) in a fresh tab. Find a synthetic chart with a linked lab report and note the test date. Check which resources and permissions were returned. Sign out so the recording opens on the welcome page.
- The public portal supports the full evidence walkthrough without a key. Leave the model fields empty. If demonstrating generated answers locally, verify the local model is running and review the disclosure on the welcome screen before connecting.
- Open the code links below in advance. Enlarge the source so the type list, settings and function calls are readable. Check a short OBS sample for screen clarity and microphone volume.
- Keep browser storage, network logs, personal tabs, password prompts, API keys and callback URLs with live parameters off screen. Show the configured return address in source code or **Data & settings**.

## Suggested sequence

These are planning times for your own recording. Use the actual dates, counts and permissions visible in your session.

| Time | What to show and explain |
|---|---|
| 0:00–0:30 | Start with a patient’s question. What other tests were on my cholesterol panel? Two reports can have the same date. Explain how linked visits, results, notes and source citations extend the starter app. |
| 0:30–1:10 | Explain the sandbox simulation and the difference between signing in and granting access. Select **Connect my health records**. In the SMART Health IT R4 sandbox, choose a fictional patient, then review and authorize read access. Confirm the synthetic chart on **Overview** and open a citation. |
| 1:10–3:50 | Show the actual SMART code using the checklist below. Trace the authorization redirect, code exchange and authorized FHIR requests. Return to **Data & settings** and expand **SMART configuration** to compare requested and granted scopes. Show counts and request status for Observation and DiagnosticReport. |
| 3:50–5:20 | On **Overview**, choose a panel question or [search by test and date](README.md#follow-a-panel-from-question-to-source). Open **How the evidence was found**. Explain **original position → reranked position** when visible. Open the report citation to show which tests it references. Check a result’s value, units, status and linked visit if available. |
| 5:20–6:10 | Review the evidence before any optional summary. Open an original note and explain why a matching quote can still be misinterpreted. Show **Allergies** or a missing result. Explain how missing records, failed requests or narrower permissions limit the display. |
| 6:10–6:55 | If time permits, open the [linked panel comparison](https://jhffmn82.github.io/clearleaf/research.html). Select **Compare charts**. Open the numbered dates for one example and verify how each value changed. Explain why the comparison uses a separate synthetic import. |
| 6:55–7:40 | Return to the portal. Explain how you protect credentials, what optional OpenRouter requests send and why the prototype uses synthetic records. Explain the limits of model answers. Select **Sign out** and explain that it ends only the Clearleaf session. |

## SMART code checklist

Keep the relevant lines visible while explaining each step. The [scope table](README.md#requirement-2-fhir-data-retrieval-and-use) gives the purpose of every resource permission.

1. **Launch and server discovery.** Show the [preset, resource types and settings](dist/wiki-smart.js#L4-L23). Clearleaf starts outside an EHR. The preset supplies the sandbox FHIR base URL, `iss`. The FHIR JavaScript client uses `{iss}/.well-known/smart-configuration` to discover authorization and token endpoints.
2. **Client and scopes.** Explain why the public ID `my_web_app` identifies the app but grants no access. The browser holds no client secret. An access token authorizes requests. Explain why `launch/patient` requests patient context. Point to the generated `patient/{type}.read` scopes and explain **each of the 14 resource types**, including Patient. The server can grant fewer permissions or omit the scope list.
3. **Redirect and authorization.** Show the [redirect setting](dist/wiki-smart.js#L15-L22) and [connect()](dist/wiki-smart.js#L38-L51). The browser returns to `https://jhffmn82.github.io/clearleaf/` on the hosted site or `http://127.0.0.1:4176/` locally. The registered return address must match so the code reaches the intended client. Explain random state for this tab and how `FHIR.oauth2.authorize()` redirects to the sandbox authorization server with a PKCE challenge.
4. **Return and exchange.** Show [authorizedClient()](dist/wiki-smart.js#L53-L73). After approval the browser returns with a temporary code and state. Explain the state check and how `FHIR.oauth2.ready()` exchanges the code and matching PKCE verifier for an access token or resumes this tab’s session. Point out server, token and expiry checks.
5. **Patient context and reads.** Show [complete()](dist/wiki-smart.js#L145-L176) and [search()](dist/wiki-smart.js#L109-L143). Follow the returned patient context to `client.patient.id`, `client.patient.read()` and `client.request()` for `Observation?patient={id}&_count=100`. Explain how the SDK sends the bearer token, how Clearleaf [checks ownership and next-page links](dist/wiki-smart.js#L75-L103) and why results can be partial.

## Explain what the evidence proves

- **Patient search.** ThreadAtlas combines keyword matches, BGE Small semantic similarity and chart links. Clearleaf keeps up to 20 distinct sources after checking chart ownership and record versions. Before evidence selection, a [MiniLM cross-encoder](dist/reranker.js) scores the question together with each source excerpt. Both editions run this model in the browser using ONNX Runtime without an external API. If the model is unavailable, [Clearleaf keeps the initial order](dist/ranking.js).
- **Panel membership.** Rank indicates relevance. The [evidence selector](dist/ask-view.js#L47-L123) checks the test and date against the chart and follows [the report’s explicit links](dist/graph.js#L180-L226) to find the other tests. Review the excerpts before generation and check any generated sentence against its citations.
- **Retrieval check.** In the [12-chart test](PANEL-EVAL.md), the top 20 sources contained 33 of 36 expected measurements with or without a general two-step graph search. Report links recovered all 36. This checked retrieval on complete panels. It did not measure reranking quality or clinical accuracy.
- **Research comparison.** [Linked panels](README.md#linked-panels) uses a fixed 625-chart import without reranking. Of 408 comparable charts, 216 showed opposite LDL and triglyceride changes. The app calculates the count before any optional **Summarize examples** request. Each example has two report citations. Changes alone cannot explain their cause. **Aggregate counts** reads a separate table of precomputed totals.
- **Limitations and privacy.** An empty allergy list leaves allergy status unknown. The SDK keeps authorization state in tab session storage. Keep secrets out of source, logs and submitted materials. On the public site, optional generation sends the question and reviewed synthetic evidence to OpenRouter and a model provider. Enabling tab extraction separately sends eligible note text. The prototype offers no diagnosis, treatment advice or write-back.

## Final checks and submission

1. Confirm the [deployed app](https://jhffmn82.github.io/clearleaf/) and [repository](https://github.com/jhffmn82/clearleaf) open when signed out. Repeat the README launch steps. Make sure the repository contains the version shown in the video. The [README](README.md#requirement-6-not-applicable) marks requirement 6 inapplicable because the portal has no patient sharing workflow.
2. Upload your OBS presentation to YouTube. Watch the entire upload in a signed-out browser. Check reviewer access, duration, readable code, clear narration and the absence of exposed credentials.
3. Review the [HL7 credential requirements](https://confluence.hl7.org/spaces/HBC2C/pages/513541787/Week+12-13+Fall+2026+Credential+Requirements). The [HL7 Break the Code page](https://info.hl7.org/break-the-code) links to the [official submission form](https://1ag54.share.hsforms.com/2TRiVqguPQEahVtnUXiwMIw). Have the deployed app URL, repository with README and YouTube URL ready. Submit by **December 27, 2026, at 11:59 p.m. EST**.
