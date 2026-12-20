# Reviewing longitudinal answers

**The current review is AI-assisted and was performed by the synthetic fixture author. Independent human review is pending.** These fictional examples cannot establish clinical safety or benefit.

## Observed outcomes

The frozen run used `qwen2.5-0.5b-instruct` and prompt `local-history-4`. It made 47 calls for 48 questions. One empty selection prevented a call. Of 25 returned drafts, 11 covered the factual core of every required narrative passage. None supplied a dated timeline. No pair met the full rubric, including when the disputed ankle case was excluded.

| Role | Wordings | Drafts | Rejected | Empty selection | All core propositions | Cases passing both phrasings |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Patient | 24 | 14 | 9 | 1 | 4 | 0/12 |
| Infection review | 24 | 11 | 13 | 0 | 7 | 0/12 |

The drafts contain 100 claims. One clear wrong citation appears in wording 36. The first claim cites the operation for a patient report of swelling. Claim 5 repeats the report with the correct citation. In wording 6 a correctly cited thumb history is irrelevant to the missing knee exercise session. In wording 29 a plan for a swab is repeated without explaining that collection and a result are unverified. These failures illustrate why counting valid source numbers cannot measure whether answers are useful or safe.

## Evidence

- [review.json](review.json) contains the scored outputs, prompt excerpts in their original order, exact question text, returned claims and citations. Each `audit` row has the required source quotation, UTF-16 offsets, current source version, documentation date, event date if known, source author, speaker and links to the prompt and answer. The two ordinals belonging to a case must both pass. The first failed wording rules out a case pass even while the other is pending.
- [observations.cjs](observations.cjs) records the reviewer’s mapping between essential statements and actual claim numbers. A zero indicates that the required statement was missing. Each mapping is bound to a specific returned draft. Edits to a draft require reassessment.
- [The analysis script](../answer-review.cjs) checks the run fingerprint, frozen case identity, patient and source ownership, version, date, exact narrative spans, claim citations and observed mappings. It keeps unreviewed rows separate. A case with a rejected or missing answer fails when a partial answer was possible. A rejection indicates that no draft survived the pipeline. Its original text and precise cause are unavailable. No conclusions about the unseen text can be drawn.

Read a row from its question to its numbered claims and then to each matching evidence number. The evidence numbers use the model’s input labels, even if the model saw the excerpts sorted by date. For each reference proposition, `excerpts` identifies every prompt item containing the complete required span. `claim` identifies a claim carrying the factual core with a citation to that span. A factual match by itself cannot establish correct attribution, completeness, dates, chronology or safety. `surface` is a text containment flag. A copied phrase may concern the wrong site, time or subject. Every draft was checked against the cited text. Extra claims, ambiguities and missing limits are discussed in the observations and citation notes.

The date rule requires the answer itself to locate the events in time, using documentation dates when only the report date is known. A numeric citation with a date available elsewhere does not count. Relative terms such as “today” are ambiguous across notes. Durations alone do not establish the timeline. Preserve uncertainty about actual event dates. The date check and observed annotations describe this particular run. They cannot grade another model or an updated build without a fresh review.

The frozen ankle case contains a fixture defect. The structured procedure lists left ankle plate removal on September 2, the date of the earlier right scar visit. The narrative left removal entry is dated November 4. Retain the discrepancy and require adjudication before reuse. No single definitive procedure date is assumed here. The summary includes a sensitivity analysis excluding this disputed case. The published inputs and key remain unchanged.

## Blind human review

The coordinator should wait for `complete: true` and verify the packet set. Give one group [A.md](A.md) and a copy of [A.blank.csv](A.blank.csv). Give a different group [B.md](B.md) and a copy of [B.blank.csv](B.blank.csv). Each group receives a different wording for each chart. The packet ID, wording allocation and ordering are reproducible. Neither packet labels the model, method, machine verdict or expected answer. Original names and patient, source and case IDs are omitted. Patient and reviewer roles, synthetic chart wording, clinically relevant dates, citation numbering and complete source material remain visible.

Use only the two files for that group and the instructions in its packet. Keep the key, run summaries, scoring code, other group’s packet and the unblinded review away from reviewers. Repository access can break blinding. Recruit reviewers who have not authored, tuned or reviewed these test cases. The coordinator must lock their ratings before comparing with the reference ledger. Record disagreements, uncertainty and adjudication separately.

Use a nonidentifying reviewer code. Fill the seven binary fields with 1 when satisfied and 0 when absent or incorrect. They cover all essential content, dates, speaker attribution, exact citation support, handling of unknowns and contradictions, absence of unsupported claims, and absence of material errors. Independently supporting a claim does not excuse a wrong citation. Record missing points, errors, claim-by-claim support and source numbers in the final two columns. Include explicit evidence for any claimed material error. Every case here supports at least a partial response. An empty reply cannot pass. Keep completed forms outside the repository.

The acceptance target for each role is at least seven of eight answerable or conflict cases and four of four insufficient-evidence cases. Any material unsupported claim, invented negative or hidden contradiction still needs separate adjudication. The score command aggregates complete, separately rated groups. It rejects blank forms, missing ratings, duplicate IDs and a reviewer crossing groups. It does not establish reviewer independence or certify a release.

## Offline commands

Use Node 24 from the repository root. Recheck the archived review after completion.

```sh
node evaluation/answer-review.cjs --verify
node --test evaluation/answer-review.test.cjs
```

To rebuild evidence from the matching raw retrieval and answer logs, use a separate output directory. An in-progress run writes a partial report, records the pending ordinals and exits with status 2. The raw retrieval file is fingerprinted byte for byte with its generation prompt ID.

```sh
node evaluation/answer-review.cjs ../pilot/final-retrieval.json ../pilot/answers.json ../pilot/check-answers
```

Only after the coordinator locks the independent scores, run the following command locally.

```sh
node evaluation/answer-review/score.cjs A.completed.csv B.completed.csv
```
