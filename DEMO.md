# Clearleaf · Recording guide

[Patient portal](https://jhffmn82.github.io/clearleaf/) · [Provider view](https://jhffmn82.github.io/clearleaf/provider.html) · [SMART source](dist/wiki-smart.js) · [Resource table](README.md#requirement-2--fhir-retrieval-and-use)

Use OBS Studio to record the screen and microphone. The course asks for 6–8 minutes with a strict maximum of 10 minutes. A camera is optional. Demonstrate the live version, read the code at a legible size and describe the results you actually receive. The following timing plan runs about seven minutes.

## Before recording

- Open [the evaluator’s link](https://jhffmn82.github.io/clearleaf/) in a fresh tab. It starts standalone SMART authorization directly. Complete the simulator’s fictional sign-in and consent in that tab. Keep the browser address bar, credentials, callback parameters, tokens and private browser content out of the capture.
- Find a chart with readable notes from more than one date. Inspect **Documents** and **Encounters** before choosing a question. The simulator controls the available records. If a chart is sparse, choose a question the records can support or reconnect to another fictional chart.
- Have the [provider view](https://jhffmn82.github.io/clearleaf/provider.html), [SMART adapter](dist/wiki-smart.js) and [README](README.md) available in separate tabs. The provider view reads the public sandbox independently. Use only synthetic information. The hosted assistant has a shared model connection.
- Rehearse the complete path from a question through a numbered citation to a full note, a visit and a related record. Confirm the assistant can respond before recording. The first search may take longer while the ranking models load.

## 0:00–0:45 · Show the patient’s problem

Open on the working chart after showing the actual launch. Start with the patient’s need while the simulator connects. Keep setup details for the code walkthrough.

> Hi, I’m Jessica Hoffman. I’m an infection prevention analyst at UnityPoint Health, and I’m excited to share Clearleaf. It’s a patient portal with an AI assistant. If you’re heading to an appointment, you might remember reporting a problem but have no idea which note mentions it. Clearleaf uses retrieval-augmented generation, or RAG. It searches your chart, uses the records it finds to answer your question, and gives you a way to check what it says.

Enter a question about the patient’s actual notes. For example, ask *How did I describe my symptoms at first, what did the next exam show, and what follow-up was planned?* Include the relevant symptom or visit. Choose **Ask an AI Agent**.

## 0:45–2:20 · Verify the answer

Read a short part of the response aloud. Open a numbered citation, check the highlighted sentence and select **Open original document**. Point out the date, the author or speaker when available, and the surrounding language. Use **Open visit** to inspect the linked encounter and another record from that visit. Return to the answer and open a citation from a later date.

Explain which sentence supports the first claim and what changed later. If a next step was planned, show whether a later record actually documents the outcome. If a cited passage fails to support a claim, identify the error. Missing information should stay unknown.

## 2:20–3:20 · Show what the patient can do without AI

Find one of the same documents through **Documents** or **Encounters**. Use **Open full record** when inspecting a citation for structured evidence. Explain how the dated timeline, document reader, question field and linked citations extend the starter patient view.

> If I know the date and document, I can go straight to it. Where the assistant helps is bringing together the thread of a problem across visits. Keyword search finds exact phrases. BGE Small can identify similar wording, and MiniLM reranks the candidate records. A single matching sentence can bring the whole readable note into the answer, so the model can see who said what and what happened next.

If a relevant completed procedure is present, show **Ask about this procedure and linked visits** and **Use entire chart**. Explain how narrowing the scope changes which sources can support the answer.

## 3:20–5:05 · Compare records as a provider

Switch to **Provider view**. Show the directory loading from the public R4 server. Explain that directory searches cover indexed notes and linked visits. Opening an individual chart retrieves a broader set of records. A patient without indexed narrative may have other records.

1. Sort by **Notes**, change **Record type** to **With narrative text**, and narrow the date range. Show the matching record count change. Use **Contains text** to find a subject such as *drainage*. Retain the relevant patients and clear that text constraint before comparison so differently worded follow-up notes remain eligible.
2. During testing, *Alexander Graham Bell* had several wound-care notes dated December 11–13, 2026. If those records are available, narrow **Patient name** and ask *How did the right foot wound and drainage change from admission to the latest exam? Distinguish what the patient reported from what staff observed. Cite each date.* Otherwise choose another documented sequence.
3. Use **Find evidence** to show what search alone returns. Then choose **Ask an AI Agent** on the same question and scope. Read the generated comparison. Explain the work that would otherwise require opening and reconciling several notes.
4. Open the cited admission history and follow the linked visit to the later examination. In the tested example the history described purulent drainage and a later examination described a clean surgical wound with minimal serous drainage. Verify the wording in the current records before making that comparison. Use **Back to answer**. Neither a match count nor a generated answer establishes an infection diagnosis.

## 5:05–6:15 · Show the actual SMART and FHIR code

Show the [configuration and SDK calls](dist/wiki-smart.js), the [read scopes and their purposes](README.md#requirement-2--fhir-retrieval-and-use), then the patient read and related requests. Point to each relevant line as you speak. Use the actual callback URL displayed in the README.

> The launch you saw was standalone SMART. Clearleaf gets the SMART Health IT R4 server address from this preset. The FHIR JavaScript client discovers the authorization and token endpoints. The public client ID, my_web_app, identifies Clearleaf. It grants no access. The redirect returns to the portal and must match its registration.
>
> Authorize sends the browser to the authorization server. On return, Clearleaf checks state. Ready exchanges the code and PKCE verifier for an access token. Launch patient requests the patient context.
>
> These are patient read permissions. The server may grant fewer. Patient identifies the chart. Encounters organize visits. Conditions and procedures describe problems and care. Observations and reports supply results. Medication requests show orders and statements show reported use. The rest cover allergies, vaccines, care plans, documents, assessments and narrative sections.
>
> I read the authorized patient, then use that same patient identifier for related requests like this observation search. The client sends the token. Clearleaf verifies ownership and checks the links to subsequent pages.

## 6:15–7:00 · Show a limitation and close

Return to the chart. Open **Data & settings** and explain one status in the current response. Show the relationship between a returned record and the encounter it references. Avoid scrolling past the actual evidence while speaking.

> If an allergy search returns no record, I can’t conclude the patient has no allergies. All the data here is synthetic. The sandbox handles sign-in, the SMART token stays in the browser tab, and the shared model key stays on the server. I keep credentials out of the code and recording. Google verifies selected public records before sending them with the question through OpenRouter. For real patient data I’d require a hospital-controlled environment, an approved in-house model and a no-training agreement.
>
> My goal is for patients to walk into their next appointment knowing what happened, where it was documented and what they still need to ask.

## Submission checklist

1. Review the [HL7 credential requirements](https://confluence.hl7.org/spaces/HBC2C/pages/513541787/Week+12-13+Fall+2026+Credential+Requirements). Check that the recording shows and explains requirements 1–5, including all SMART settings and the access-token exchange. Requirement 6 is marked “Not applicable” in the README.
2. Check the [deployed app](https://jhffmn82.github.io/clearleaf/) and [repository](https://github.com/jhffmn82/clearleaf) from a fresh browser session. The public source and README must match the recorded application and include tested launch steps. If using a fork, test its matching deployment and links.
3. Upload the finished recording to YouTube. Watch the upload signed out. Check captions, audio, code readability, runtime and access without special permission. Confirm no private information or credentials appear.
4. Use the official submission form linked by the course. Supply the deployed application URL, repository URL with README and accessible YouTube link. The supplied Fall 2026 course requirements list December 27, 2026 at 11:59 p.m. EST as the deadline.
