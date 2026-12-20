# Empowering Patients Through Knowledge Extraction and RAG

[Watch the Clearleaf walkthrough](https://jhffmn82.github.io/clearleaf/Clearleaf-feedback.mp4?v=panels) · [Timed captions](Clearleaf-feedback.vtt)

This narrated rehearsal uses fictional records, the SMART Health IT simulator and the local edition of Clearleaf.

**00:00** Hi, I’m excited to share my project, Empowering Patients Through Knowledge Extraction and RAG. The app is called Clearleaf. It lets you check an answer against your own medical records.

**00:14** Say I remember getting my cholesterol checked. What else was on that panel? Two tests on the same day could belong to different reports.

**00:22** I’m starting outside the electronic health record. That’s a standalone SMART launch. In real life, I’d sign in with my health system’s patient portal account. Clearleaf never sees my password. I can only share a chart I’m authorized to access.

**00:37** This is the SMART Health IT R4 sandbox. Only the simulator lets me pick a fictional patient from a list like this. I’ll use Abdul Koepp. Now I can review what Clearleaf wants to read and decide whether to allow it.

**00:51** Clearleaf builds a searchable portal from those records. It extends the starter app by linking visits, results, and notes in a knowledge graph. These citations take me back to the originals.

**01:03** Here’s the actual code. This preset supplies the sandbox FHIR base address, the issuer. The FHIR JavaScript client reads its SMART configuration to find the authorization and token endpoints.

**01:15** my_web_app is a public client identifier. It’s neither a secret nor an access token. launch/patient requests the patient context.

**01:24** Each read permission supports something on the screen. Patient gives me the name and birth date. Encounter gives me visits. Condition describes problems and their status. Observation supplies measurements, and Diagnostic Report connects those measurements to a panel.

**01:41** Procedure tells me what was done. Medication Request shows an order, while Medication Statement describes reported use. Allergy Intolerance gives me recorded reactions, and Immunization gives me vaccine history.

**01:55** Care Plan describes what’s planned. Document Reference helps me locate notes. Clinical Impression supplies assessments, and Composition organizes a document into sections.

**02:07** The redirect address returns me to the app’s starting page. Here it’s local port 4176. On GitHub Pages it’s the Clearleaf folder. It must match the registered address.

**02:19** Clearleaf creates a random state value for this tab. Authorize sends the browser to the sandbox authorization server with a proof key challenge.

**02:27** After approval, the browser returns with a temporary code. We check the state. Ready exchanges that code and its matching verifier for an access token. That’s PKCE. We check the server and token expiration.

**02:42** The token response supplies the patient context. Here I take the patient ID from the client, read that patient’s record, and confirm it’s the right one.

**02:51** I use that same ID for related requests. Here I’m reading observations, a hundred per page. The client sends the token. Clearleaf checks patient ownership and each link to the next page.

**03:05** Here are the results. 94 observations and five diagnostic reports. The server granted the permissions I requested. It could have granted fewer, or a search could have stopped partway through.

**03:17** Now, back to the question. What other tests were on the same panel as my total cholesterol on November 23, 2018? I can ask in everyday language.

**03:27** Here’s the trail. Clearleaf found the total cholesterol result for that date, followed it back to the lipid panel, then retrieved the other tests referenced by that exact report.

**03:38** Under How the evidence was found, I can see two ranks. First, ThreadAtlas combines keyword matches with BGE semantic search and follows chart links. Then a MiniLM reranker reads my question alongside each candidate and puts the most relevant ones first. A high score alone can’t tell me two tests belong together.

**03:59** We tested twelve synthetic charts. Reranking moved the requested measurement up in eight, down in one, and left three unchanged. Overall, the top five still contained 44 of 60 expected sources. Following the actual report links brought in all sixty. This small test measures retrieval. It doesn’t tell us how often an answer is correct.

**04:22** Here’s what the language model will see. One original measurement, one report, and three related results. I can inspect them before I ask for a summary. This is retrieval-augmented generation, or RAG.

**04:36** I’ll generate the answer locally. The model writes a sentence using those five sources. Clearleaf checks the test names and attaches links to the evidence.

**04:45** Triglycerides, LDL cholesterol, and HDL cholesterol. Let’s check. I’ll open the report citation. There are the other three tests, alongside total cholesterol. I can open a result, see the original value and units, and follow it to the visit.

**05:02** Here, the model found the words over-the-counter medication. Clicking the mention highlights the actual sentence. Two other notes failed extraction. I can still read them, and I wouldn’t treat a missing label as evidence.

**05:16** Here’s another limit. There’s no allergy information available in this chart. That doesn’t mean the patient has no allergies. We may be missing records or permission to see them.

**05:28** Now a research question. Where did LDL and triglycerides move in opposite directions? These 625 fictional charts come from a separate import. My patient session stays separate.

**05:41** Clearleaf matches measurements inside each report and compares the two most recent qualifying panels for each chart. 408 charts have a usable pair. In 216, the two measurements moved in opposite directions.

**05:56** I’ll ask the model to summarize two contrasting examples. Each has its own pair of dated reports. The computer already did the counting.

**06:04** In the first chart, LDL fell while triglycerides rose. In the second, the reverse. Click either citation to check the values. These changes don’t explain their cause.

**06:16** The public portal offers optional answers through OpenRouter, which sends synthetic excerpts to a model provider. Here I used a local model. For identified patient data, I’d require an in-house model within the healthcare organization, restricted to authorized records.

**06:32** The access token stays in this browser tab. The repository contains no private keys, and I’ve kept authorization codes off screen. Signing out ends this Clearleaf session. The health system has its own sign out.

**06:46** That’s Clearleaf. Start with a question, follow the connections, and check the answer for yourself. Thank you.
