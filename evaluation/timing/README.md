# Timed hospital workflow pilot

**Status — planned only.** There are 128 allocated trials, zero reviewer observations and no estimate of time saved. These are instructions for a future controlled comparison on synthetic charts. The scripts generate the task assignment and perform arithmetic. They do not simulate people or establish clinical safety.

## Before collecting any data

1. Use a fresh study copy of the [frozen corpus](../corpus.md) and the task files in this directory. Hold the reference ledger separately from task reviewers, builders and model prompts. This repository contains a copy of the ledger. Anyone who has seen a task, key or corresponding scored output cannot review that task blind. Use new unseen cases for a later tuned candidate.
2. Recruit four independent reviewers per workflow. Use people familiar with the intended patient or staff role. Keep the three groups separate. Staff scenarios need appropriately qualified reviewers. The coordinator keeps the mapping to participant codes privately. Log build, model, prompt, resource and input digests, hardware, operating mode, role training, local latency conditions, accessibility settings and any interruptions. Use fictional data only.
3. Prepare all four methods on the **same** authorized snapshot for each task. Confirm identical available notes, source versions, record links and patient boundaries. Supply the same read-only structured fields, chronological notes, links and per-patient chart scope. Demonstrate all methods on unscored development material. Check that everyone can open citations before timing begins.
4. Lock the study materials and review rubric. Agree on original-source citations for essential points, what would count as an unsafe claim and how to handle an unsupported inference. Preserve one verified excerpt packet per task under the frozen retrieval settings, with a fingerprint over its ordered patient, source, version, date, text and offset fields. A packet stores evidence, never a draft answer. Generate responses during the timed trial. Obtain approval under the local study procedures before recruiting reviewers.

## What the reviewer actually does

[Task file](tasks.json) gives the assigned scope, prompt and anchor where relevant. For each trial show only the assigned task. Open charts at their neutral landing screen. Start the clock at task reveal **before retrieval**, with no pre-opened answer, documents or search results. Keep question formulation consistent across arms. Allow additional navigation through the original chart, including correction of a draft, until submission. Stop when a response and supporting original-source citations are saved. Include reading, searching, system latency, checking, editing and citation verification. Retain a common response format across methods. A missed time limit, a failed tool or an inaccurate answer incurs the entire time cap.

| Workflow | Tasks per reviewer | Time cap per task | Required deliverable |
| --- | ---: | ---: | --- |
| Patient preparation | 12 | 300 s | Write a visit briefing in plain language for the assigned question. Separate orders, use, reasons, subsequent course and unknowns. Link each supported claim to original dated text. |
| Infection review | 12 | 300 s | For the assigned operation, give a dated narrative separating patient reports from observed findings. Preserve conflicts and distinguish unrelated sites or earlier events. Provide evidence for a human reviewer. Leave surveillance adjudication open. |
| Population review | 8 | 600 s | For the assigned five-chart batch, identify the eligible patients, classify the documented barrier in each eligible case, support each decision with current text or an explicit evidence gap, and report the batch totals. |

The population batches partition all 40 charts once per reviewer, without using eligibility or category labels to form the groups. The shared question concerns transportation difficulties that interfered with attending follow-up after discharge. Use the January 2026 UTC index and the 720-hour readmission rule from [the corpus protocol](../corpus.md). All methods receive identical structured eligibility criteria and deterministic cohort functionality. For each patient, review only evidence between the index discharge and the first qualifying return, inclusive. The permitted classifications are supported, explicit denial, conflict or unknown. Report processing failures separately. Each five-chart task includes its roster and no other accessible charts. This measures repeated case review. It does not time an all-hospital analysis or exploratory patient matching.

## Four comparison methods

| Method ID | Tools supplied |
| --- | --- |
| portal | Structured SQL lookups and the ordinary portal, including manual browsing of readable original records. |
| fulltext | The same portal and structured queries plus ordinary keyword chart search. No semantic ranking or generated draft. |
| excerpts | The same portal plus ranked evidence and original source links. No generated draft. |
| synthesis | The same ranked evidence and links plus a generated draft using only that evidence. The reviewer verifies and can edit it. |

Both excerpt methods must recompute the identical frozen selection for the trial, compare its digest against the locked packet and log any differences. Apply the same token budget and the same maximum of 20 excerpts per chart. For population review keep the entire in-window evidence available per eligible chart, with the same ordering and input text in both methods. Restrict the pilot to the bounded synthetic batches here. The time budget includes retrieval and generation. Disable prior-session answer caches and give every method the same starting conditions. If a required method cannot be supplied under these conditions, leave comparative benefit untested.

## Assignment and independent grading

[Allocation](allocation.csv) contains the coordinator's schedule. The task IDs are opaque and do not encode expected answers. Seed 7429231 determines the role-specific order, selected wording, method labels and task permutations. Each reviewer gets every task in their role once. Each task occurs once with each method across the four reviewers. Blocks of four rotate both tasks and methods using orthogonal Latin squares, so each method occurs once at every position within a role across reviewers. Breaks are allowed between blocks. No feedback on correctness until all reviewers finish. Timed tasks use one fixed wording each. The independent automated challenge uses both phrasings.

Give the blinded assessors the neutral trial ID, task statement, uniform submitted answer and original source citations. Remove method labels, model labels, participant IDs, time and order. Provide the sealed rubric separately. Two independent graders should record decisions and resolve differences with a third adjudicator before joining ratings with durations. Retain original grades and reason codes outside this repository. The [ratings sheet](ratings.csv) has a separate shuffled order.

For patient and infection review, count the reference passages in the case as the required evidence units. A passage counts once when the submitted point is supported, attributed and correctly linked. For population review count one eligibility decision per roster entry, one classification per eligible patient, plus each required supporting statement for non-unknown judgments. For an unknown case count one explicit, verified gap in place of a supporting statement. Also require correct per-category totals, denominator and reconciliation for full credit. Give every arm the same denominator per task. The task is fully correct only if every essential point is present, original citations support it, explicit limitations are preserved, and no additional claim is materially wrong. Record failures and unsupported statements even if the reviewer catches them during editing. Report draft defects separately from submitted-answer errors. Stop the affected release if a hard stop in the acceptance criteria is observed.

## Recording and analysis

Copy all four data files to a fresh private study folder. Keep the distributed templates blank. Put answer text and citations in the separate study record. Store only pseudonymous IDs and machine-readable values in these simple CSVs. Use one unquoted value per cell and no embedded commas. Do not store names or identifiers of actual patients or reviewers here.

- [Observation sheet](observations.csv) requires a positive elapsed time in seconds, one status from `submitted`, `timeout`, `unfinished` or `tool_failure`, and a unique response or failure receipt ID. Enter the 64-character lowercase SHA-256 evidence fingerprint in `packetHash` for both excerpt methods. Enter `na` for the others. If retrieval fails before a packet exists, record the expected locked hash on the failure receipt and flag the incident. A mismatched packet invalidates the comparison.
- [Ratings sheet](ratings.csv) requires `fullyCorrect` and `materialError` as 0 or 1, the integer counts `covered` and `required`, and an adjudication receipt ID. Missing and unfinished responses still need an adjudicated score against the original fixed denominator. Preserve all trial IDs and task IDs.
- Run `node evaluation/timing.cjs` from the repository root to verify the untouched templates and design. Run `node evaluation/timing.cjs --score path/to/private-study-copy` after collection. The scorer returns untested if a trial is incomplete. Save all observed and charged times, evidence coverage, failure records and independent grading decisions.

Within each workflow compare median charged seconds for synthesis against the fastest simpler method. The target is a reduction of at least 20%, with at least as many fully correct tasks and at least as high a mean of per-task evidence fractions as **each** simpler method. A correct task earns its actual completion time. Every other task is charged its full cap. A hard stop blocks a positive decision. Report all four arms and any exceptions. A numerical threshold alone does not validate the conduct of the study, the safety of a clinical system or performance outside these tasks.

