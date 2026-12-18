# When the lab report arrives first

These fictional files are for the [local research workspace](../README.md#local-research-workspace). Run `node serve.cjs --workspace`, open [the demo charts](http://127.0.0.1:4177/) and use a fresh demo workspace. The SMART portal has no file intake. For each file, choose **Patients → Add records**, then **FHIR JSON** for the first three files or **Document** for the last. Import them one at a time. The patient ID determines the destination.

To keep this exercise local, use a workspace with no saved OpenRouter key and leave all key fields blank. With a saved key, importing eligible prose, including an unassigned note, can send it to OpenRouter and its providers automatically.

1. Import [01-report.json](01-report.json). Select **Open chart** for **Maya Sullivan** and open **Documents**. The **October LDL report** references `Patient/maya`. Its encounter is unresolved and the result has yet to arrive.
2. Return to **Patients** and import [02-visit-and-result.json](02-visit-and-result.json). In Maya’s **Encounters**, find **October lab visit** on October 7, 2026. The earlier report now links to the visit and shows **138 mg/dL** under **Linked results**.
3. Import [03-corrected-result.json](03-corrected-result.json). Reopen the report. Its October result now reads **136 mg/dL**. Select the result and use **Source version** to inspect the original value. Both versions refer to the same observation, `Observation/oct-ldl`. Reimporting file 02 leaves the correction current.
4. Return to **Patients**, select **Add records** and import [04-library-note.txt](04-library-note.txt). Search **Library** for `paperwork`. The note has no patient ID, so it stays outside patient charts and AI answers. Its date alone cannot establish ownership. Leave it unassigned until the patient can be verified.

To try a new patient, import a synthetic note starting with `Patient ID: example123` and optionally `Patient name: Jan Example` on the next line. A valid new ID creates a placeholder chart. A FHIR Patient with the same ID supplies the authoritative patient record when it arrives.
