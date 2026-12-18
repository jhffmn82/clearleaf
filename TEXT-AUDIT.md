# Which records contain unstructured text?

**December 17–18, 2026 · Synthetic data only**

This audit covers the separate local research workspace and a public Synthea bulk download. The [patient portal](https://jhffmn82.github.io/clearleaf/) reads only the single SMART-authorized chart. The [cohort explorer](https://jhffmn82.github.io/clearleaf/research.html) publishes aggregates from the bulk dataset. Its indexed rows include facts, passages, visit narratives and chart abstracts, so row counts can differ from the source counts below.

The local demo workspace had **22 records with prose among 99 sources**. Start with the 11 clinical documents and two standalone notes for narrative search. Seven of the eight report conclusions repeat structured lab values. Counting each mention as another test would overstate the number of measurements.

In the public sandbox sample, **81 of 625 patients** had readable text in at least one of four inspected source types. Most text consisted of short comments or rendered fields. A readable HTML table can repeat data already stored in structured records.

## Completed bulk import · December 18, 2026

The [public R4 sandbox](https://r4.smarthealthit.org/metadata) advertised 146 searchable types. All 213 tag and patient-reference requests finished across all pages. The two search paths overlapped. They returned 415,318 entries, representing **247,597 unique resources of 51 types**. The importer linked **196,920 records across 47 types to 625 patients**. A cross-check found no missing archive dispositions or mismatched chart owners.

The archive kept 40,945 claims and 604 imaging studies with patient references outside the selected set. Three appointments lacked a unique owner. The archive also includes 8,904 audit events, 102 organizations, 111 practitioners and eight operation outcomes that the chart importer skips. The remaining 18 claims and 139 imaging studies matched verified owners.

**23,389 sources across 340 patients have text eligible for extraction.** This includes 19,142 short appointment descriptions. The length column counts bodies of at least 500 characters to help locate longer material. 35 patients have at least one such source. Length alone says nothing about clinical content. The extraction queue measures eligibility, independently of whether a language model has processed a record.

For review, start [the local research workspace](README.md#local-research-workspace) with the Synthea database installed. Open a chart, then choose **All sources** and a source type. **Patients → Extract notes → Processing history** shows the status of individual sources. Extraction runs across eligible notes in the workspace. The counts below describe the completed import, independently of model processing.

| Resource type | Archived | Linked to chart | Text eligible | ≥500 chars | Patients with text |
|---|---:|---:|---:|---:|---:|
| Account | 5 | 5 | 0 | 0 | 0 |
| AdverseEvent | 231 | 231 | 123 | 0 | 8 |
| AllergyIntolerance | 369 | 369 | 0 | 0 | 0 |
| Appointment | 19,708 | 19,705 | 19,142 | 0 | 88 |
| AppointmentResponse | 5 | 5 | 0 | 0 | 0 |
| AuditEvent | 8,904 | 0 | 0 | 0 | 0 |
| Basic | 4 | 4 | 0 | 0 | 0 |
| CarePlan | 1,812 | 1,812 | 0 | 0 | 0 |
| CareTeam | 1,339 | 1,339 | 0 | 0 | 0 |
| ChargeItem | 19 | 19 | 0 | 0 | 0 |
| Claim | 40,963 | 18 | 0 | 0 | 0 |
| ClaimResponse | 1 | 1 | 1 | 1 | 1 |
| ClinicalImpression | 359 | 359 | 159 | 0 | 34 |
| Communication | 1,769 | 1,769 | 1,639 | 27 | 52 |
| CommunicationRequest | 19 | 19 | 4 | 2 | 3 |
| Composition | 45 | 45 | 12 | 3 | 7 |
| Condition | 4,761 | 4,761 | 0 | 0 | 0 |
| Consent | 371 | 371 | 15 | 0 | 4 |
| Coverage | 31 | 31 | 1 | 0 | 1 |
| CoverageEligibilityRequest | 1 | 1 | 0 | 0 | 0 |
| CoverageEligibilityResponse | 1 | 1 | 1 | 0 | 1 |
| Device | 75 | 75 | 10 | 0 | 7 |
| DeviceRequest | 48 | 48 | 0 | 0 | 0 |
| DiagnosticReport | 7,729 | 7,729 | 0 | 0 | 0 |
| DocumentReference | 11 | 11 | 11 | 10 | 10 |
| Encounter | 19,811 | 19,811 | 0 | 0 | 0 |
| EpisodeOfCare | 2 | 2 | 0 | 0 | 0 |
| Flag | 17 | 17 | 13 | 0 | 8 |
| Goal | 1,192 | 1,192 | 1,192 | 0 | 226 |
| ImagingStudy | 743 | 139 | 33 | 0 | 7 |
| Immunization | 7,455 | 7,455 | 0 | 0 | 0 |
| List | 37 | 37 | 2 | 0 | 1 |
| Media | 118 | 118 | 68 | 0 | 9 |
| MedicationAdministration | 343 | 343 | 15 | 0 | 5 |
| MedicationRequest | 4,878 | 4,878 | 0 | 0 | 0 |
| MedicationStatement | 1,536 | 1,536 | 143 | 0 | 37 |
| NutritionOrder | 34 | 34 | 22 | 6 | 11 |
| Observation | 104,878 | 104,878 | 5 | 0 | 1 |
| OperationOutcome | 8 | 0 | 0 | 0 | 0 |
| Organization | 102 | 0 | 0 | 0 | 0 |
| Patient | 625 | 625 | 0 | 0 | 0 |
| Practitioner | 111 | 0 | 0 | 0 | 0 |
| Procedure | 15,116 | 15,116 | 0 | 0 | 0 |
| QuestionnaireResponse | 44 | 44 | 28 | 0 | 1 |
| RelatedPerson | 52 | 52 | 0 | 0 | 0 |
| RequestGroup | 5 | 5 | 5 | 0 | 1 |
| ResearchSubject | 65 | 65 | 0 | 0 | 0 |
| RiskAssessment | 62 | 62 | 52 | 52 | 10 |
| ServiceRequest | 636 | 636 | 214 | 0 | 50 |
| Specimen | 92 | 92 | 92 | 0 | 24 |
| Task | 1,055 | 1,055 | 387 | 1 | 55 |
| **Total** | 247,597 | 196,920 | 23,389 | 102 | 340 |

## Local research workspace · demo charts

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
