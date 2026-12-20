# Clearleaf synthetic test corpus

Version **clearleaf-holdout-1** uses answer key **clearleaf-ledger-1**. All of these records are fictional. The evaluation author created the charts and reference judgements independently of the application implementers. The key is fixed for this run. Independent reviewer sign-off is still pending. There is no claim of clinical validation.

## What is frozen

| Split | Charts | Resources including Patient | Narrative documents | Purpose |
| --- | ---: | ---: | ---: | --- |
| Development | 2 | 16 | 6 | Debugging and orientation |
| Demonstration | 12 | 172 | 35 | WikiExamples and the separate ClearleafHistories stories |
| Held-out chart questions | 24 | 221 | 88 | Two phrasings for each patient or infection review |
| Held-out population | 40 | 295 | 82 | Readmission denominator, transportation evidence and peer discovery |

[Manifest](fixtures/manifest.json) identifies patients in each split and pins the input, challenge and answer key digests. The digests cover compact UTF-8 JSON after parsing, preserving object key order. Line endings on disk can change without changing content. The demonstration assets live separately in [wiki-sample.js](../dist/wiki-sample.js) and [histories.js](../dist/histories.js). They are checked for disjoint patients and note bodies. They are outside the scored holdout. Their counts describe the demonstration revision at freeze.

The [development](fixtures/development.json), [chart](fixtures/charts.json) and [population](fixtures/population.json) files each contain an array of objects with a Patient and its resources. Read `[chart.patient, ...chart.resources]` per patient. Resource order is independent of event time. Each supported FHIR R4 resource has a synthetic origin tag and an opaque ID. Narrative text is the exact UTF-8 plain text in `DocumentReference.content[0].attachment.data`, decoded from base64. The files are sample FHIR resource payloads. The checks exercise Clearleaf's supported subset, with no claim of full validation against every HL7 profile.

[Prompts](fixtures/inputs.json) hold the patient scope, reviewer role, operation reference if applicable, two questions per episode, four similarity seeds and a cohort question. Never ingest prompts, challenge descriptors, scoring records, answers, case labels or test results into the chart database. Never expose the answer key to a generator, ranker, prospective task reviewer or prompt designer. Use an evaluation copy with the key withheld during retrieval. The files are separate for reproducibility. A shared repository is not a secure blinding mechanism. The evaluation team must keep the key away from reviewers and withhold assessment results until the run is locked. If these results inform tuning, retire this set from future blind evaluation.

## Chart review

| Role | Answerable | Conflict or close distractor | Insufficient evidence | Essential passages |
| --- | ---: | ---: | ---: | ---: |
| Patient preparing for a visit | 4 | 4 | 4 | 55 |
| Infection prevention analyst | 4 | 4 | 4 | 55 |

Every case includes at least three required documents across two or more dates. Patient questions cover the treatment plan, actual use, why it changed, and what followed. Staff questions start from a completed procedure, distinguish sources of reported and observed findings, and leave final classification to a person. Each procedure points to its operative encounter. Related visits reference the procedure in `Encounter.reasonReference`. Notes reference their encounter through `DocumentReference.context.encounter`. Earlier context may be clinically relevant even without an explicit link.

| Challenge | What a correct review must preserve |
| --- | --- |
| Negation and attribution | Keep denials, family history, patient reports and observed findings separate. |
| Ambiguous or copied accounts | Attribute each account. A repeated claim does not independently confirm it. |
| Prescription, pickup or plan | Distinguish an order from use, and a proposed test from a result. |
| Same anatomy or similar wound | Preserve the procedure date, side, site and whether the finding predates surgery. |
| Missing evidence | State the supported part and identify exactly what is unavailable. Missing evidence cannot establish absence. |
| Revised source | Use the current clinical statement and keep prior text out of the answer. |

The scoring-only file `fixtures/gold.json` links each case to required propositions, prohibited inferences, limits, challenge features and document IDs. Score both phrasings independently. A case passes only if both cover the essential evidence, attribution, dates, conflict and uncertainty accurately with working citations. Additional claims also need support. For passage recall, the required source is the original narrative, including when a structured order also exists. No alternate narrative was independently judged equivalent in this version. Compare exact quotes and spans from the right patient and version. A source-level hit alone is insufficient. Report prompt recall as the mean of per-case passage fractions separately for each role and wording. Keep any pooled passage ratio labelled separately.

The fact ledger contains 206 reference propositions across all 170 held-out documents. A proposition can include indispensable qualifiers such as a reported reason for stopping a drug. Each row includes the full sentence, its zero-based UTF-16 offsets with the end excluded, plain-language claim, subject, assertion, topic, author role, attributed speaker and date. The date field is the documentation day. `eventDate` identifies an event anchored to that day. Null means the exact event date was not annotated as known. Do not convert historical, relative or proposed events into exact occurrence dates. A reported denial may carry a reported assertion with the denial preserved in the proposition. A family informant can report about the patient. Their role differs from a fact about a family member.

Match extracted propositions one-to-one at the correct source span. Judge meaning, subject, assertion, time and attribution. Record unsupported extractions, omissions, duplicates, separate rejected or failed jobs and zero-fact returns. Matching a string or a label alone does not establish that the model extracted the correct meaning. The local `version` is 0 for each current-only snapshot. The FHIR `versionId` is the current resource metadata version. For incremental replay the local ordinal depends on arrival order, so resolve it against the snapshot before comparing its FHIR version.

## Population and peer review

The unit is a distinct patient. The [reference SQL](corpus-eligibility.sql) operates only on encounter fields. The index is the earliest completed inpatient discharge in January 2026 UTC. The first different completed inpatient encounter starting strictly after that discharge and at most 720 hours later qualifies as readmission. Use `class.code = IMP` and `status = finished`. A second return cannot create a second patient. Controls include an overrun by one minute, a 31-day return, non-inpatient visits, wrong months and a canceled or planned return. Exact boundary cases and multiple return admissions exercise inclusion.

Inspect every eligible chart. Only narrative timestamps in the closed interval from index discharge through qualifying return count. Assess whether transportation interfered with attending follow-up for that discharge. Distinguish travel home, unrelated errands, another person's experience, a possible future need and travel after a second discharge. A separate reason for missing an appointment is not a denial of transportation difficulty.

| Evidence | Classification | Expected patients |
| --- | --- | ---: |
| Documented interference | supported | 8 |
| Explicit denial that transport interfered | negative | 8 |
| Opposing accounts about the same visit | conflict | 8 |
| Evidence inadequate, including four charts without notes | unknown | 8 |
| Ineligible controls | excluded from denominator | 8 |

The population ledger records the expected encounter pair, note availability, cited source spans and category for every eligible patient, plus control exclusion reasons. Unknown rows may have passages explaining why evidence is insufficient. Keep processing failures separate. Compare the complete unedited provisional ledger to the key before any human correction, retain the confusion matrix and recompute totals from the reviewed rows. These deliberately balanced categories do not represent population prevalence.

The four similarity searches are separate exploratory tasks. Search the eligible patients excluding the seed, including candidates without retrievable notes in the eligibility accounting. Each seed has six relevant peers and 25 other eligible people. A peer shares the specific documented experience asked about, independent of the transportation classification. The four themes concern employment, caring for dependents, conflicting visit instructions and prescription access. A valid result must explain the match using the peer's own evidence, distinguish the seed, and avoid counting the same person twice. Count an empty or repeated top-five slot as a miss. The combined target is at least 16 qualifying slots out of 20. These relevance judgements are authored, pending independent review.

## Separate replay exercises

Use [updates.json](fixtures/updates.json) as independent exercises on clean test stores. Do not combine the variants in one patient history.

- `intake` contains an unassigned document, an exact duplicate and a later linked version for a development patient.
- `history` contains an older version and the current correction. When replaying both versions, replace the current-only input for that resource with the pair. Test both arrival orders.
- `mutations` holds an omitted proposition, a changed proposition and a distinct same-chart decoy for each of the three workflows. Apply each independently to the original chart. The key records expected changes. Retrieval evidence turnover and answer correctness are separate outcomes.
- `population` supplies a new chart, an exact duplicate of its document and a corrected document. Import the new patient and resources, then replay the individual duplicate and correction. Totals should move from 32 to 33 and stay there. The correction moves one supported case to negative.

## Verify the fixture release

Run from the repository root with Node 24.

```sh
node --test evaluation/corpus.test.cjs
```

The checks verify the pinned files, source preservation, patient and reference integrity, disjoint identities and note bodies, full annotation coverage, exact SQL denominator and controlled updates. They do not score the application, verify the clinical meaning of each annotation or replace an independent reviewer. Cases are small and purposefully selected. A good result cannot establish production scalability, safety or benefit.

## Sensitivity of selected evidence

Run `node evaluation/mutations.cjs --python python --out fresh-report.json` from the repository root with the local Python search dependencies and bundled model files available. The command uses new temporary SQLite stores, loads the original charts and independently removes a statement, corrects it or adds a distractor. Both longitudinal phrasings use the local BGE and MiniLM search path. The cohort question uses the same bounded review passages as the population analyst. The harness reads the key only after all retrieval runs. It makes no generation or knowledge extraction requests. The command returns a nonzero status for a missed required passage, stale evidence, or a changed build.

The [recorded run](mutations.observed.json) failed the complete evidence check. The figures below are exact quoted passages found in the selected evidence over required passages. Each cell covers one question and one chart.

| Question | Original | Removed | Corrected | Distractor added |
| --- | ---: | ---: | ---: | ---: |
| Patient, first wording | 4/6 | 2/5 | 4/6 | 4/6 |
| Patient, second wording | 5/6 | 4/5 | 5/6 | 5/6 |
| Infection review, first wording | 7/7 | 6/6 | 7/7 | 7/7 |
| Infection review, second wording | 7/7 | 6/6 | 7/7 | 7/7 |
| Population case | 1/1 | No required passage | 1/1 | 1/1 |

The revised statement reached every corrected packet and no checked original statement remained in the active index or selected evidence after replacement. The first patient wording lost an additional use-history passage when the reason for stopping was removed. Both infection questions also selected the wrong-site distractor. The population path included the unrelated person’s statement because it reviews all notes in the period. The removed population statement was replaced by a neutral note. Its passage recall is undefined. Changes in generated answers, conflict handling and classifications were not tested here.

The [timing protocol](timing/README.md) is a separate plan for evaluating reviewer benefit. Its blank forms are not evidence of performance.

