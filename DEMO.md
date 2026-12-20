# Clearleaf · Recording guide

[Patient portal](https://jhffmn82.github.io/clearleaf/) · [Provider view](https://jhffmn82.github.io/clearleaf/provider.html) · [SMART source](dist/wiki-smart.js) · [Resource table](README.md#requirement-2--fhir-retrieval-and-use)

Use OBS Studio to record the screen and microphone. The course asks for 6–8 minutes with a strict maximum of 10 minutes. A camera is optional. Demonstrate the live version, read the code at a legible size and describe the results you actually receive. The timing below follows the 6 minute 56 second walkthrough. The [technical review](REVIEW.md) includes the two questions, filters and source checks.

## Before recording

- Open [the evaluator’s link](https://jhffmn82.github.io/clearleaf/) in a fresh tab. It starts standalone SMART authorization directly. Complete the simulator’s fictional sign-in and consent in that tab. Keep the browser address bar, credentials, callback parameters, tokens and private browser content out of the capture.
- Find a chart with readable notes from more than one date. Inspect **Documents** and **Encounters** before choosing a question. The simulator controls the available records. If a chart is sparse, choose a question the records can support or reconnect to another fictional chart.
- Have the [provider view](https://jhffmn82.github.io/clearleaf/provider.html), [SMART adapter](dist/wiki-smart.js) and [README](README.md) available in separate tabs. The provider view reads the public sandbox independently. Use only synthetic information. The hosted assistant has a shared model connection.
- Rehearse the complete path from a question through a numbered citation to a full note, a visit and a related record. Confirm the assistant can respond before recording. The first search may take longer while the ranking models load.

## 0:00–0:57 · Sign in and ask a question

Start at the simulator’s sign-in and consent screens. Explain that Clearleaf is a patient portal using retrieval-augmented generation (RAG) to answer questions about the patient’s own history. After signing in, show recent visits and type a question in the empty field. A diagnosis list can show a condition. The details of what the patient reported and what was planned are often in narrative notes.

In the recorded example, the authorized fictional chart was Bret Abdul Hayes. Ask what symptoms he reported at his October 2026 visit, what the clinician assessed, and whether that note contains a follow-up plan.

## 0:57–2:04 · Check the patient answer

Use a citation to open the highlighted passage and then **Open original document**. Follow **Open visit** to find the diagnosis from the same visit. Point out that a report and a document can repeat the same account. Check the date and status of the linked diagnosis.

Return to **Documents**, open the October 10 note and read the assessment and Plan. The recorded note has an empty Plan section. Limit the statement to that document. Show how to locate the visit directly through **Encounters**. Identify the timeline, document reader and cited assistant as additions to the basic patient view.

## 2:04–4:55 · Compare records as a provider

1. Open the separate provider directory. Explain its coverage and the distinction between patients listed and charts with searchable records. Set the dates to December 11–13, 2026 and choose **Document**. Keep all matching patients selected. The recorded selection held nine documents across two patients.
2. Type the [wound comparison question](REVIEW.md). Use **Find evidence**. Explain keyword and BGE Small retrieval, followed by MiniLM reranking. Open the admission record and scroll to the physical exam.
3. Use **Ask an AI Agent** on that same question. Check the reported findings against the admission and day-three notes. Follow **Open visit** to the inpatient stay and the progress note. Return and verify that the later citation opens the same note.
4. Filter the evidence table for *purulent*. In the recorded run the later exam used *serous* and disappeared from that table. The answer still cites it. This filter changes visible rows only. Change **Through** to December 11 to restrict retrieval, clear the previous answer, and repeat **Find evidence**.

## 4:55–5:11 · Verify what reaches the model

Show [the gateway](google/live.gs#L32-L57). It reads the selected resources from the public R4 sandbox again, checks ownership, and compares a digest of each readable record with what the browser saw. Stop if a record changed. A citation and matching digest still require human review of the claim.

## 5:11–6:28 · Show the actual SMART and FHIR code

Open **Data & settings**, review the returned record types and expand **SMART configuration**. Show the [configuration and SDK calls](dist/wiki-smart.js), the [read scopes and their purposes](README.md#requirement-2--fhir-retrieval-and-use), then the patient read and related requests. Point to each relevant line as you speak. Use the actual callback URL displayed in the README.

> The launch you saw was standalone SMART. Clearleaf gets the SMART Health IT R4 server address from this preset. The FHIR JavaScript client discovers the authorization and token endpoints. The public client ID, my_web_app, identifies Clearleaf. It grants no access. The redirect returns to the portal and must match its registration.
>
> Authorize sends the browser to the authorization server. On return, Clearleaf checks state. Ready exchanges the code and PKCE verifier for an access token. Launch patient requests the patient context.
>
> These are patient read permissions. The server may grant fewer. Patient identifies the chart. Encounters organize visits. Conditions and procedures describe problems and care. Observations and reports supply results. Medication requests show orders and statements show reported use. The rest cover allergies, vaccines, care plans, documents, assessments and narrative sections.
>
> I read the authorized patient, then use that same patient identifier for related requests like this observation search. The client sends the token. Clearleaf verifies ownership and checks the links to subsequent pages.

## 6:28–6:56 · Show a limitation and close

Return to the chart from **Data & settings**. Relate the limits of the sandbox to the blank plan or the excluded provider records. Finish by signing out.

> All the data here is synthetic. The sandbox handles sign-in, the SMART token stays in the browser tab, and the shared model key stays on the server. I keep credentials out of the code and recording. Google verifies selected public records before sending them with the question through OpenRouter. For real patient data I’d require a hospital-controlled environment, an approved in-house model and a no-training agreement.
>
> My goal is for patients to walk into their next appointment knowing what happened, where it was documented and what they still need to ask.

## Submission checklist

1. Review the [HL7 credential requirements](https://confluence.hl7.org/spaces/HBC2C/pages/513541787/Week+12-13+Fall+2026+Credential+Requirements). Check that the recording shows and explains requirements 1–5, including all SMART settings and the access-token exchange. Requirement 6 is marked “Not applicable” in the README.
2. Check the [deployed app](https://jhffmn82.github.io/clearleaf/) and [repository](https://github.com/jhffmn82/clearleaf) from a fresh browser session. The public source and README must match the recorded application and include tested launch steps. If using a fork, test its matching deployment and links.
3. Upload the finished recording to YouTube. Watch the upload signed out. Check captions, audio, code readability, runtime and access without special permission. Confirm no private information or credentials appear.
4. Use the official submission form linked by the course. Supply the deployed application URL, repository URL with README and accessible YouTube link. The supplied Fall 2026 course requirements list December 27, 2026 at 11:59 p.m. EST as the deadline.
