# Which records contain unstructured text?

**December 17, 2026 · Synthetic data only**

The local workspace had **22 records with prose among 99 sources**. Start with the 11 clinical documents and two standalone notes for narrative search. Seven of the eight report conclusions repeat structured lab values. Counting each mention as another test would overstate the number of measurements.

In the public sandbox sample, **81 of 625 patients** had readable text in at least one of four inspected source types. Most text consisted of short comments or rendered fields. A readable HTML table can repeat data already stored in structured records.

## Local workspace

The [built-in examples](dist/wiki-sample.js) contain 97 sources. Maya Sullivan has 16 text-bearing records and Eli Brooks has four. Two additional notes brought the observed workspace to 99 sources and 22 text-bearing records. A fresh workspace can differ if the consultation example has not been imported.

### Clinical documents

These 11 DocumentReference records carry inline text in their attachments.

| Chart | Date | Title | Source key |
|---|---|---|---|
| Maya Sullivan | 2024-12-19 | Medical history | `DocumentReference/intake-history` |
| Maya Sullivan | 2025-03-27 | Allergy consultation | `DocumentReference/allergy-consult` |
| Maya Sullivan | 2025-08-14 | Headache diary review | `DocumentReference/headache-diary` |
| Maya Sullivan | 2025-12-10 | Preventive visit summary | `DocumentReference/exam25-review` |
| Maya Sullivan | 2026-04-09 | Seasonal allergy update | `DocumentReference/spring26-review` |
| Maya Sullivan | 2026-08-21 | Cholesterol review | `DocumentReference/aug26-review` |
| Maya Sullivan | 2026-12-12 | Annual wellness summary | `DocumentReference/dec26-summary` |
| Maya Sullivan | 2026-12-12 | December lab review | `DocumentReference/dec26-results` |
| Eli Brooks | 2026-09-04 | Urgent care summary | `DocumentReference/wrist-assessment` |
| Eli Brooks | 2026-09-18 | Hand therapy assessment | `DocumentReference/therapy-assessment` |
| Eli Brooks | 2026-10-16 | Recovery summary | `DocumentReference/recheck-recovery` |

### Report conclusions and care plan

Maya’s four lipid panels and three A1c reports summarize values also present in Observations. Eli’s X-ray conclusion provides a useful test of negation. The full finding reads “No acute fracture or dislocation was seen.” An excerpt that retained only “fracture or dislocation” would reverse its meaning. The care plan contains a brief free-text description of follow-up.

| Chart | Date | Title | Source key |
|---|---|---|---|
| Maya Sullivan | 2024-12-19 | Lipid panel | `DiagnosticReport/intake-lipids` |
| Maya Sullivan | 2024-12-19 | Hemoglobin A1c | `DiagnosticReport/intake-a1c-report` |
| Maya Sullivan | 2025-12-10 | Lipid panel | `DiagnosticReport/exam25-lipids` |
| Maya Sullivan | 2025-12-10 | Hemoglobin A1c | `DiagnosticReport/exam25-a1c-report` |
| Maya Sullivan | 2026-08-21 | Lipid panel | `DiagnosticReport/aug26-lipids` |
| Maya Sullivan | 2026-08-21 | Cholesterol monitoring | `CarePlan/lipid-plan` |
| Maya Sullivan | 2026-12-12 | Lipid panel | `DiagnosticReport/dec26-lipids` |
| Maya Sullivan | 2026-12-12 | Hemoglobin A1c | `DiagnosticReport/dec26-a1c-report` |
| Eli Brooks | 2026-09-04 | Left wrist X-ray | `DiagnosticReport/wrist-imaging` |

### Additional notes in the observed workspace

| Location | Title | Source key |
|---|---|---|
| Unassigned Library | After-visit instructions | `Note/aftercare` |
| River Chen | Consultation summary | `Note/51692048e630458befd8ab054da9a0a2` |

The [store](backend/store.cjs) seeds the after-visit note. The [intake example](dist/app.js) supplies River Chen’s consultation. The Library note contributes to the workspace inventory and stays outside patient searches.

## Public SMART Health IT R4 sample

The [read-only audit](backend/audit-public.cjs) inspected selected fields on the [public R4 server](https://r4.smarthealthit.org/) for patients tagged `synthea-5-2019`. It verified 625 patient IDs and counted records whose patient references matched that set. The two patient columns distinguish patients with a record of that type from patients with readable text in it.

| Resource | Records checked | Patients represented | Records with text | Patients with text | Distinct normalized bodies |
|---|---:|---:|---:|---:|---:|
| DocumentReference | 11 | 10 | 11 | 10 | 11 |
| Composition | 45 | 22 | 14 | 7 | 12 |
| ClinicalImpression | 359 | 35 | 159 | 34 | 60 |
| MedicationStatement | 1,536 | 60 | 143 | 37 | 52 |

Some patients appear in several rows. The combined count is **81 distinct patients**, about **13%** of the tagged sample.

- **DocumentReference.** All 11 attachments were readable. Eight contained HTML tables. The three plain-text attachments measured 696, 92 and 888 characters after normalization.
- **Composition.** Fourteen records contained readable section text across 29 generated sections. Generated summaries may reproduce existing chart fields.
- **ClinicalImpression.** Of 159 records with a summary, 142 also contained a note. Only 37 combined summary and note texts reached 80 characters. None reached 300.
- **MedicationStatement.** Of 143 records with a note, four reached 80 characters. None reached 300.

### Other fields checked

| Resource | Records checked | Finding |
|---|---:|---|
| DiagnosticReport | 7,726 | All referenced results. No readable conclusions or supported inline text attachments were found. |
| CarePlan | 1,812 | All had generated resource narratives. No description or note text was found. |
| MedicationRequest | 4,874 | No text in dosage instructions or notes. |
| Condition | 4,757 | No note text. |

## How to interpret the counts

The audit counted text in specific fields, excluding titles and general generated resource narratives from the prose totals. It removed markup and normalized spacing to compare bodies. Identical wording can occur on different records. Distinct wording does not guarantee distinct clinical events. The audit did not follow attachment URLs, perform optical character recognition or check every FHIR field. The live public dataset can change.

This aggregate inventory is separate from the app’s single-patient SMART authorization flow. It does not indicate what any individual session can retrieve. The [replay test](REPLAY.md) uses a different synthetic input set and fresh databases to check arrival order, corrections and citations. Its event counts describe that test alone.
