# Empowering Patients Through Knowledge Extraction and RAG

**Current build.** Run `node openrouter.cjs` and use the [two-note walkthrough](THREADATLAS.md) in the synthetic workspace. Show SMART authorization separately. Verify that extraction is complete before presenting generated facts. If OpenRouter reports a quota limit, show the original sources and defer the live answer demonstration. The older recording and mixed-model experiment predate this version.

## Clearleaf recording guide

[Open the patient portal](https://jhffmn82.github.io/clearleaf/) · [Review the SMART code](dist/wiki-smart.js) · [Watch the rehearsal](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=panels) · [Read the timed captions](docs/Clearleaf-feedback.vtt)

The earlier rehearsal shows [Clearleaf running locally with Qwen](README.md#reproduce-the-narrated-examples-with-a-local-model) for lab panels and cross-chart comparisons. It predates the patient histories and readmission investigation. It was recorded with OBS Studio’s Window Capture and edited for time, with a restored pointer, captions and narration generated with ElevenLabs’ Fionnait voice.

**For the credential, record your own screen and microphone in OBS Studio.** Explain the working app in your own words. Aim for 6–8 minutes. The **entire upload must be 10:00 or shorter**. A camera is optional. Show and explain requirements 1–5 in the video, including the actual SMART code. Submit an accessible YouTube link.

## Before recording

**Before connecting, explain that the sandbox lets you choose a fictional patient to simulate sign-in. Never enter real login credentials in the demo.** In a live portal, the health system authenticates a patient or authorized proxy through their own portal account. They can access only permitted charts and cannot browse a patient directory. SMART authorization separately gives Clearleaf a scoped token and patient context for one chart. Clearleaf never receives the portal password.

- Follow the [local setup](README.md#local-edition). Test the [reviewer launch](README.md#reviewer-launch) in a fresh tab. Find a synthetic chart with an available note or linked lab report. Check which resources and permissions were returned. Sign out so the recording opens on the welcome page.
- The public portal supports the full evidence walkthrough without a key. Leave the model fields empty. If demonstrating generated answers locally, verify the local model is running and review the disclosure on the welcome screen before connecting.
- For a local demonstration, start [Qwen and both loopback servers](README.md#reproduce-the-narrated-examples-with-a-local-model). Prepare tabs for [the patient portal](http://127.0.0.1:4176/), [the separate histories](http://127.0.0.1:4176/stories.html) and [readmission review](http://127.0.0.1:4177/review.html). Use a dedicated workspace database. Allow time to load and index the sample before recording.
- In OBS, add a Window Capture source for the browser. If you use an editor, prepare a separate scene for the code or open the code in the browser. Select your microphone, enlarge the relevant lines and record a 15-second sample. Play it back and confirm that the type list, settings, cursor movements and narration are clear.
- Keep browser storage, network logs, personal tabs, password prompts, API keys and callback URLs with live parameters off screen. Show the configured return address in source code or **Data & settings**.

## Suggested sequence

These are planning times for your own recording. Use the actual dates, counts and permissions visible in your session.

| Time | What to show and explain |
|---|---|
| 0:00–0:25 | Start with “I’m seeing a specialist. Which medicines did I actually try, and why did I stop?” Explain how follow-up notes, search and dated citations extend the starter chart. |
| 0:25–1:05 | Explain simulated sign-in and the separate permission decision. Select **Connect my health records**. In the SMART Health IT R4 sandbox, choose a fictional patient and review the requested access. Confirm the selected chart on **Overview**. |
| 1:05–3:25 | Trace the actual SMART code with the checklist below. Return to **Data & settings** and expand **SMART configuration**. Compare requested and granted scopes where available. Review counts and status for the available note or lab resources. |
| 3:25–4:10 | Open **All sources**. Use a term from this chart to search, or [trace one panel](README.md#follow-a-panel-from-question-to-source). Expand **How the evidence was found** and open a numbered result. Check the source, date and status. Explain how an empty list or missing permission limits the answer. Sign out. |
| 4:10–5:35 | Choose **Try a separate fictional case**. State that the history was written for this demonstration. Use the [patient replay](#replay-the-cases) below. Compare a prescription, phone call and pharmacy note. Review the excerpts and verify a model sentence if you generated one. Mention any evidence the search missed. |
| 5:35–6:20 | Switch to **Infection prevention**. Open the telephone triage and later examination. Contrast what the patient reported with what staff could see. Point out the different wound site and the planned swab. Explain who makes the determination. |
| 6:20–7:25 | In the separate local workspace, show the January readmission cohort. Explain the SQL date rule and why a chart without a note stays in the denominator. Compare two passages, record a reasoned review and check the tally. |
| 7:25–8:00 | Close with privacy and limits. Explain where the optional model runs, which inputs can leave the device, how credentials stay out of source and why a correctly cited draft still needs checking. |

## Replay the cases

Use these cues in your own words. If the app shows an omission, conflict or validation failure, demonstrate how you check the original source. Avoid promising a particular model response.

1. **Patient history.** Open [Preparing for a visit](http://127.0.0.1:4176/stories.html#treatment). Ask “What does my chart say about propranolol and topiramate, including what I took, stopped or never picked up?” Select **Find evidence**. Compare the May 29 call with the June 14 prescription and July 12 follow-up. “The patient reported stopping one medicine because she felt lightheaded. A later prescription was sent, but she said she never picked it up. The nausea in that note belongs to her sister.” Show where each statement came from. If a passage is outside the preview, open it on the timeline.
2. **Procedure review.** Open [Infection prevention](http://127.0.0.1:4176/stories.html#infection). Select **Find evidence**. “The January 9 call describes a wet dressing. The nurse examined the right knee the next day. There’s also a left shin abrasion, so I have to check the location.” Open January 13 and show the difference between a planned swab and a result. The procedure and explicit visit references define which documents qualify.
3. **Population review.** Follow the [workspace instructions](README.md#readmission-review). Select **Build cohort** with the default transportation question. Show what happens when a note mentions a ride but denies a problem. Compare that with conflicting explanations and a chart without documentation. Check the passages supporting your decision, enter a reason and choose **Save review**. “A missing note cannot tell us whether someone had transportation. Every eligible patient remains in the denominator.” If time allows, demonstrate **Find similar histories** and compare both passages.
4. **Optional evaluation replay.** Follow the [runbook](evaluation/RUNBOOK.md) for the independent, held-out questions. Show a required quotation and its exact source version. Explain that finding the evidence and generating a supported answer are separate tests. Identify whether the run included language-model extraction.

## SMART code checklist

Keep the relevant lines visible while explaining each step. The [scope table](README.md#requirement-2-fhir-data-retrieval-and-use) gives the purpose of every resource permission.

1. **Launch and server discovery.** Show the [preset, resource types and settings](dist/wiki-smart.js#L4-L23). Clearleaf starts outside an EHR. The preset supplies the sandbox FHIR base URL, `iss`. The FHIR JavaScript client uses `{iss}/.well-known/smart-configuration` to discover authorization and token endpoints.
2. **Client and scopes.** Explain why the public ID `my_web_app` identifies the app but grants no access. The browser holds no client secret. An access token authorizes requests. Explain why `launch/patient` requests patient context. Point to the generated `patient/{type}.read` scopes and explain **each of the 14 resource types**, including Patient. The server can grant fewer permissions or omit the scope list.
3. **Redirect and authorization.** Show the [redirect setting](dist/wiki-smart.js#L15-L22) and [connect()](dist/wiki-smart.js#L38-L51). The browser returns to `https://jhffmn82.github.io/clearleaf/` on the hosted site or `http://127.0.0.1:4176/` locally. The registered return address must match so the code reaches the intended client. Explain random state for this tab and how `FHIR.oauth2.authorize()` redirects to the sandbox authorization server with a PKCE challenge.
4. **Return and exchange.** Show [authorizedClient()](dist/wiki-smart.js#L53-L73). After approval the browser returns with a temporary code and state. Explain the state check and how `FHIR.oauth2.ready()` exchanges the code and matching PKCE verifier for an access token or resumes this tab’s session. Point out server, token and expiry checks.
5. **Patient context and reads.** Show [complete()](dist/wiki-smart.js#L145-L176) and [search()](dist/wiki-smart.js#L109-L143). Follow the returned patient context to `client.patient.id`, `client.patient.read()` and `client.request()` for `Observation?patient={id}&_count=100`. Explain how the SDK sends the bearer token, how Clearleaf [checks ownership and next-page links](dist/wiki-smart.js#L75-L103) and why results can be partial.

## Explain what the evidence proves

- **Patient search.** ThreadAtlas combines keyword matches, BGE Small semantic similarity and chart links. Clearleaf keeps up to 20 distinct sources after checking chart ownership and record versions. Before evidence selection, a [MiniLM cross-encoder](dist/reranker.js) scores the question together with each source excerpt. Both editions run this model in the browser using ONNX Runtime without an external API. If the model is unavailable, [Clearleaf keeps the initial order](dist/ranking.js).
- **Evidence selection.** The [selector](dist/ask-view.js) can keep another passage from the same document or a care plan linked to a diagnosis. Open the exact source wording and distinguish patient reports from clinician observations. For a panel, it checks the date and follows [the report’s explicit links](dist/graph.js#L180-L226).
- **Earlier panel check.** In the [12-chart test](PANEL-EVAL.md), the top 20 sources contained 33 of 36 expected measurements with or without a general two-step graph search. Report links recovered all 36. The expected set came from the same references. This exercise checked retrieval on complete panels. It did not assess clinical accuracy.
- **Research comparison.** [Linked panels](README.md#linked-panels) uses a fixed 625-chart import without reranking. Of 408 comparable charts, 216 showed opposite LDL and triglyceride changes. The app calculates the count before any optional **Summarize examples** request. Each example has two report citations. Changes alone cannot explain their cause. **Aggregate counts** reads a separate table of precomputed totals.
- **Limitations and privacy.** An empty allergy list leaves allergy status unknown. The SDK keeps authorization state in tab session storage. Keep secrets out of source, logs and submitted materials. On the public site, optional generation sends the question and reviewed synthetic evidence to OpenRouter and a model provider. Enabling tab extraction separately sends eligible note text. The prototype offers no diagnosis, treatment advice or write-back.

## Final checks and submission

1. Confirm the [deployed app](https://jhffmn82.github.io/clearleaf/) and [repository](https://github.com/jhffmn82/clearleaf) open when signed out. Repeat the README launch steps. Make sure the repository contains the version shown in the video. The [README](README.md#requirement-6-not-applicable) marks requirement 6 inapplicable because the portal has no patient sharing workflow.
2. Upload your OBS presentation to YouTube. Watch the entire upload in a signed-out browser. Check reviewer access, duration, readable code, clear narration and the absence of exposed credentials.
3. Review the [HL7 credential requirements](https://confluence.hl7.org/spaces/HBC2C/pages/513541787/Week+12-13+Fall+2026+Credential+Requirements). The [HL7 Break the Code page](https://info.hl7.org/break-the-code) links to the [official submission form](https://1ag54.share.hsforms.com/2TRiVqguPQEahVtnUXiwMIw). Have the deployed app URL, repository with README and YouTube URL ready. Submit by **December 27, 2026, at 11:59 p.m. EST**.
