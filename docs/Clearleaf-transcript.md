# Clearleaf · Presentation transcript

Stock AI narration by ElevenLabs Talia. All records are synthetic.

## 00:00   Jessica Hoffman / Infection prevention

Hi, I’m Jessica Hoffman. I’m an infection prevention analyst with Trinity, and I’m excited to share my project, Clearleaf. I’d like to start with a question a patient might ask. What was my total cholesterol in November of 2018?

## 00:14   One sign-in builds one portal

Clearleaf builds a searchable portal directly from the records a patient authorizes. Beyond the starter app, it links visits, documents and results into a knowledge graph. Every finding has a path back to its source.

## 00:28   Standalone patient launch

I’m showing the local edition. The deployed site starts the same way. Connect my health records opens the SMART Health IT R4 sandbox. This is a standalone launch. The patient starts it here, outside an electronic health record.

## 00:42   Request read access

I select a fictional patient and review the permissions. I’ll approve read access to this one chart. All the data in this demonstration is synthetic.

## 00:52   A chart assembled from FHIR

Here’s Abdul’s chart, with sixteen encounters. The abstract has numbered references. The map connects visits to sources. My search and citations stay within this one chart.

## 01:03   Visits, documents and results

When I expand the record map, I can select a visit or follow a linked result. Let me show how those records got here, starting with the authorization code.

## 01:12   SMART settings / Server and client

In wiki-smart.js, the preset selects patient standalone launch. The issuer, or iss, is the sandbox FHIR base URL. The JavaScript client uses it to discover authorization and token endpoints. The client ID, my web app, publicly identifies Clearleaf. It’s neither a secret nor an access token.

## 01:34   SMART settings / Read scopes

Launch patient requests the patient context. Then the code builds read scopes. Patient gives me identity. Encounter places visits on the timeline. Observation supplies values and units. Diagnostic Report groups related results. Condition, Procedure, Allergy Intolerance, and Immunization give each of those categories its history.

## 01:55   What the chart is allowed to read

Medication Request shows orders. Medication Statement records reported use. Care Plan brings in planned care. Document Reference locates documents. Clinical Impression adds assessments, and Composition provides structured sections of a clinical document. The server decides which scopes it actually grants.

## 02:15   Start authorization / authorize()

The redirect URI points to the app directory. It must match the registered return address so the code reaches the right place. Clearleaf generates random state for this tab. The authorize call starts the redirect with a proof key challenge.

## 02:30   Check state / ready()

After approval, the browser returns with a temporary code. Clearleaf checks that state matches this tab. The ready function exchanges the code and matching verifier for an access token. That’s PKCE. Clearleaf checks the server and token expiration.

## 02:45   Read the authorized patient / search()

Patient dot read retrieves the authorized patient. Search adds that patient ID to each request. For example, Observation requests up to a hundred records per page. Client dot request sends the access token. Clearleaf checks record ownership and each next page link.

## 03:02   Returned data and coverage

Data and settings shows ninety-four observations and five diagnostic reports. An interrupted search can leave a partial set. I can check coverage by resource type and compare the requested and granted scopes.

## 03:15   Find the measurement

Back to the patient’s question. Under Results and vitals, I select Total Cholesterol. Clearleaf groups comparable measurements by code and unit. There are three dated results. The point on the right is November twenty-third, 2018. The value shown is approximately 173.81 milligrams per deciliter.

## 03:36   Verify the original Observation

I click that point. The highlighted FHIR fields show the date, quantity and unit. The original value has more decimal places, so the chart flags the rounded display. The source is a final Observation, and there’s a link below it to the report.

## 03:51   Follow the report back to the visit

The lipid panel’s result references connect total cholesterol, triglycerides, LDL and HDL. These measurements belong to the same report. The encounter link leads back to the visit.

## 04:04   Unstructured text and structured facts

A note takes a different path through the pipeline. Clearleaf keeps the original text and splits it into searchable passages. When extraction is enabled, a language model proposes individual mentions and labels uncertainty and negation. Clearleaf checks each quote against the original passage. A matching quote can still have the wrong label.

## 04:24   A correct quote can have a wrong label

Here’s an example from this run. The original text says “patient-reported over-the-counter medication.” The model found the right words, but labeled them as a care plan. Two other notes failed extraction. I can still read the sources, and I would review these labels before relying on them.

## 04:40   The patient’s evidence table

The evidence table shows what gets indexed. Facts, passages, visit narratives and the patient abstract are searchable. I can filter individual rows and open their sources. The local edition stores this index in SQLite.

## 04:55   Ask about my own history

Now I’ll type the question in plain language. What was my total cholesterol in November 2018? I’ll select Ask AI. Retrieval happens before any answer is generated.

## 05:06   Retrieval-augmented generation

This is retrieval-augmented generation, or RAG. Keyword search finds exact words. The BGE small model also finds passages with similar meaning. ThreadAtlas combines those rankings and follows links in the graph. The patient search returns up to twenty distinct sources.

## 05:24   Review what the model will receive

The search returns twenty ranked sources. The measurement name and date narrow the answer preview to one excerpt. Here I can check the value, the date and the unit before I send my question to the model.

## 05:37   A cited patient answer

The answer gives me the November value, about 173.81 milligrams per deciliter. I can follow the citation to verify that number. The app checks citations and numeric values against the evidence. It can’t guarantee that a model has understood the question or the medical context.

## 05:56   An empty category is not a diagnosis

Look at Allergies. Zero matching entries doesn’t mean Abdul has no allergies. Missing data or limited permission can leave the same gap. The app tells me what was available.

## 06:07   A separate research question

Here’s how the same pipeline supports research and administration. This separate dataset contains 625 fictional patients. Signing in doesn’t add anyone to this dataset. The public explorer contains aggregate counts only.

## 06:22   Show the query before the answer

I’ll ask, how many patients have medication facts? The app translates that question into filters and shows the equivalent SQL. The hosted page uses totals computed from SQLite. The query counts distinct patients because one person can have several entries. It returns 6,756 matching rows across 591 patients.

## 06:45   Cite the database result

When I choose Generate answer, the language model receives the normalized question and the numbered results. Here, it cites the row supporting 591 patients. The database did the counting. Searching just the top twenty passages could never give me that total.

## 07:01   Patients, rows and overlapping groups

One patient can have both an order and a medication statement. Adding group counts could count that person twice. An order alone doesn’t establish that someone took a medication.

## 07:12   Privacy and model boundaries

The demo supports OpenRouter’s free models for synthetic data. When that service reached its daily limit, I used a model running locally for the answers shown here. For identified patient data, I would require an in-house language model running inside the healthcare organization, with access restricted to authorized records.

## 07:30   Sign out / Keep the source in reach

The sandbox handles passwords. The browser keeps tokens in tab storage. I keep keys out of source files and hide credentials and callback URLs when recording. Signing out clears the chart. My goal is simple. Ask a question, see where the answer came from, and check it for yourself. Thank you.
