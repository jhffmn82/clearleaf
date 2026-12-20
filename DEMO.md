# Clearleaf · Ten-minute recording guide

[Patient portal](https://jhffmn82.github.io/clearleaf/) · [SMART code](dist/wiki-smart.js) · [Medication case](https://jhffmn82.github.io/clearleaf/#sample/treatment) · [Surgery case](https://jhffmn82.github.io/clearleaf/#sample/infection) · [Provider demo](https://jhffmn82.github.io/clearleaf/provider.html)

Record your own screen and microphone in OBS Studio. A camera is optional. Show the live app and SMART code and explain requirements 1 through 5. The **entire YouTube upload must be 10 minutes or less**. This script reserves the last 15 seconds for transitions. Rehearse at a comfortable pace, leave time to click and pause, and trim pauses if necessary. Review the words for accuracy and adapt them to your own experience.

Start at [the evaluator’s public link](https://jhffmn82.github.io/clearleaf/). Use the links on that page for the demo, code and provider view. Keep the SMART flow in the launch tab. Increase the editor font size. Practice the SMART launch with a fictional patient who has several visits. Sign out, then start the recording on the welcome page. Keep credentials, browser history, authorization codes, callback parameters and tokens out of the recording. For an AI answer, use **Open a sample chart** on this site. Google Apps Script handles the key for these fictional cases. Check the free quota before recording the question. If necessary, record this section after the quota resets. Use only synthetic data.

Read the paragraphs aloud. The italic lines are screen directions. Use the alternate paragraph only if the model is unavailable.

## 0:00–0:50 · The patient’s question

*Show the patient portal. Point to the two ways to explore it.*

Hi, I’m Jessica Hoffman. I’m an infection prevention analyst at UnityPoint Health, and I’m excited to share my project, Clearleaf.

Imagine you’re seeing a specialist. They ask which headache medicines you’ve tried. You remember one prescription, maybe two, and a phone call about side effects. Where would you look for those details?

A SQL query can list medication orders. It’s harder to find out why someone stopped a medicine when the reason is buried in a phone note. I wanted patients to ask that question in their own words.

## 0:50–1:50 · Authorize one patient

*Select **Sign in with SMART**. Show the fictional patient picker and the access request. Approve the grant. Keep the address bar out of the capture during the return.*

I’ll start in the SMART Health IT sandbox. Everyone I’m showing today is fictional. Picking a patient here simulates signing in.

In an actual health system, I’d sign in with my own portal account. The health system would verify my identity and determine which records I’m allowed to see. That might include a child’s chart if I had proxy access. I wouldn’t get a directory of other patients.

I also get to decide what Clearleaf can read. Here I’m approving read-only access to a single chart. Clearleaf never sees my password and can’t write anything back.

## 1:50–2:40 · Check what came back

*On **Overview**, verify the patient. Open **Data & settings**, show the coverage rows and expand **SMART configuration**.*

First I check whose record I’m looking at. Then I check which kinds of records I received and whether the requests succeeded.

An empty result and a failed request have different meanings. If I don’t see any allergies here, I can say I didn’t receive an allergy record. I can’t tell someone they have no allergies.

I can also compare the permissions I requested with what the server reported granting. It can grant less than I requested, and sometimes it doesn’t return that list.

## 2:40–3:45 · Show the SMART launch code

*Switch to [wiki-smart.js](dist/wiki-smart.js). Show the configuration, then scroll to `connect()` and `authorizedClient()`.*

Here’s the sign-in code. Clearleaf launches outside the electronic health record, so this is a standalone launch.

The setting called iss points to the sandbox’s FHIR server. The JavaScript client uses it to discover the authorization and token endpoints.

The public client ID, my underscore web underscore app, identifies Clearleaf. It grants no access by itself. The redirect address must match the registered return address.

Connect creates a random state value for this tab. The authorize call starts the redirect with a PKCE challenge. On return, I check state. The ready call exchanges the temporary code and matching verifier for an access token. I check the server and token expiration before using that connection.

## 3:45–4:50 · Explain the requested permissions

*Point to `scope` and the resource list. Switch briefly to the [scope table](README.md#requirement-2--fhir-retrieval-and-use) so the types and their uses are legible.*

Launch slash patient asks which patient authorized the session. The remaining permissions let me read specific FHIR resources for that person.

Patient identifies the person. Encounter puts visits on a timeline. Condition shows documented problems. Observation gives me measurements and units. DiagnosticReport puts results in context.

Procedure tells me what was done. MedicationRequest tells me what was ordered. MedicationStatement can tell me what someone reported taking. That distinction is central to my example.

AllergyIntolerance holds documented allergies and reactions. Immunization records vaccinations. CarePlan describes intended follow-up.

DocumentReference can hold an attached note. ClinicalImpression can include a clinician’s assessment. Composition organizes written records into sections. All fourteen permissions are read-only.

## 4:50–5:45 · Follow a patient-specific read

*In the same file, show `complete()`, `search()`, `matchesPatient()` and `nextPage()`. Return to **All sources**. Open a dated record, then sign out.*

Here I read the patient identified by the authorization server and verify that the returned ID matches.

I search the other thirteen types by that ID. For example, I request up to a hundred observations per page. The client supplies the bearer token. I check where each page link goes and who each record belongs to.

Back in the portal, I can open a dated record directly. That works without a language model. This chart is in the browser tab’s memory. Refresh replaces it, and signing out clears my session in Clearleaf.

## 5:45–6:55 · Ask the patient assistant

*Sign out of SMART. From the same public welcome page choose **Open a sample chart** and **June Ellis**. Show June’s timeline. Type the question below and choose **Ask an AI Agent**. While the search runs, point to the dated sources.*

I’ve switched to a separate fictional history. It lets me demonstrate the same sequence of events regardless of which sandbox patient was available.

I’ll ask, “Which headache medicines did I actually try, and why did I stop?”

Here’s what happens before the assistant answers. Clearleaf searches by keyword and by meaning. Exact words help with a drug name. A small model called BGE can also match a question about cost with a sentence about a high copay. The browser computes those comparisons in memory when I ask.

A second model, MiniLM, reads my question alongside the strongest matching passages from each candidate record. That helps put the most relevant sources first. The first search can take a little longer while the models load.

## 6:55–7:55 · Verify the answer

*Open a numbered citation and the highlighted sentence. Expand **Sources** and use the timeline to open the May 29 and July 12 notes, including any source the draft missed.*

One sentence can match, but I send the whole note once to preserve the context. For a structured record I send its readable fields. The limits are twenty sources and sixty thousand characters. I skip anything that won’t fit whole.

That’s retrieval-augmented generation, or RAG. I ask the assistant to answer entirely from the selected records for this patient.

*If no answer was generated, say this before continuing.*

I didn’t get a usable answer. I’ll check the sources directly.

*Read the original notes even if the model overlooked one.*

June took propranolol for nine days and stopped because she felt lightheaded. The copay kept her from picking up topiramate. Look at the next sentence. Her sister reported nausea. An answer can cite the right note and still mix up those two people.

## 7:55–8:45 · Compare what people reported and observed

*Close June’s chart. Open the sample chart for Devon Park. Select **Procedures**, **Right knee arthroscopy** and **Ask about this procedure and linked visits**. Ask the question below. Check each citation against the January 9, 10 and 13 records.*

This example is closer to my own work. I’ve selected a right knee operation and its linked visits.

On January ninth, the patient called about a wet dressing. Nobody could examine the incision over the phone. The next day, the nurse saw no visible drainage from the knee. The same note mentions moisture on the left shin. That’s a different wound.

On January thirteenth, the surgeon observed a small opening and planned a swab. I don’t see the result here. I’d still have to review the record before making any determination about infection.

## 8:45–9:15 · Show the separate provider demo

*Close the chart and open **Provider view** from the public portal. Search “Who reported trouble getting a ride?” with **Find evidence**. Open a source.*

This provider demo searches eleven fictional histories in memory, separate from SMART. I can find evidence without a key. Mentioning a ride could mean the person had transportation. I’d check the context. Ranked matches alone can’t give me a reliable count.

## 9:15–9:45 · Close with the deployment boundary

*Return to **About Clearleaf** and open the privacy explanation.*

In these examples, Google receives my question and the record IDs. OpenRouter and a provider receive the question and selected fictional records. For identified data I’d require hospital hosting, authorized access, an approved in-house model and a no-training agreement.

I want patients to know what happened, where it was documented and what they still need to ask. Thank you.

## Submission checklist

1. Review the [HL7 credential requirements](https://confluence.hl7.org/spaces/HBC2C/pages/513541787/Week+12-13+Fall+2026+Credential+Requirements). Requirement 6 is inapplicable because Clearleaf has no patient-sharing workflow.
2. Confirm that the [app](https://jhffmn82.github.io/clearleaf/) and [GitHub repository with README](https://github.com/jhffmn82/clearleaf) open for reviewers and show the same version you recorded. If submitting a personal fork, use its matching deployment and repository links.
3. Upload the OBS recording to YouTube. Review the captions, audio, code readability and full runtime in a signed-out browser. Confirm that no credentials or real records appear.
4. Use the [HL7 Break the Code page](https://info.hl7.org/break-the-code) to confirm the [submission form](https://1ag54.share.hsforms.com/2TRiVqguPQEahVtnUXiwMIw). Supply the deployed app, repository and accessible YouTube URLs. The course materials list **December 27, 2026 at 11:59 p.m. EST** as the deadline. Verify the deadline on the current form.
