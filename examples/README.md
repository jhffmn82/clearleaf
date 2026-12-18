# When the lab report arrives first

Use a fresh demo workspace. Disconnect from SMART first if necessary. All four files are fictional. Start each import on **Patients** with **Add records**. Import one file at a time so you can check what changed. Clearleaf reads the patient ID from the source. You do not choose a patient at intake.

1. Import [01-report.json](01-report.json). Select **Open chart** for **Maya Sullivan** and open **Documents**. The **October LDL report** references `Patient/maya`. Its encounter is unresolved and the result has yet to arrive.
2. Return to **Patients** and import [02-visit-and-result.json](02-visit-and-result.json). In Maya’s **Encounters**, find **October lab visit** on October 7, 2026. The earlier report now links to the visit and shows **138 mg/dL** under **Linked results**.
3. Import [03-corrected-result.json](03-corrected-result.json). Reopen the report. Its October result now reads **136 mg/dL**. Select the result and use **Source version** to inspect the original value. Both versions refer to the same observation, `Observation/oct-ldl`. Reimporting file 02 leaves the correction current.
4. Return to **Patients**, select **Add records** and import [04-library-note.txt](04-library-note.txt). Search **Library** for `paperwork`. The note has no patient ID, so it stays outside patient charts and AI answers. Its date alone cannot establish ownership. Leave it unassigned until the patient can be verified.

To try a new patient, import a synthetic note starting with `Patient ID: example123` and optionally `Patient name: Jan Example` on the next line. A valid new ID creates a placeholder chart. A FHIR Patient with the same ID supplies the authoritative patient record when it arrives.
