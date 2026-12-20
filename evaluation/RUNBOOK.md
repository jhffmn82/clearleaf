# Clearleaf synthetic pilot

**Historical evaluation.** The mention-labeling scores below apply to the earlier extraction implementation. Use the [ThreadAtlas method and replay](../THREADATLAS.md) for the current local pipeline. The earlier results remain here for comparison. No ThreadAtlas accuracy score on this full set is available.

**Release held.** A reviewer found an unsupported citation. The cohort classifier converted two unknown cases into explicit denials. Better passage coverage on the development replay does not resolve either problem. This build supports supervised testing on authored histories only.

## Try the two views

After the [local setup](../README.md#local-edition), run `node evaluation/preview.cjs` from the repository root. It binds two services to loopback and opens a separate store under `data/case-preview/`. It ignores the regular workspace and saved provider keys. It loads eight fictional readmission histories and two starter charts with no qualifying readmissions. Notes are searchable without generation. Decisions persist across launches. Stop both services with Ctrl+C.

1. At [Across visits](http://127.0.0.1:4176/stories.html) find evidence for June's question. Open the May 29 call and July 12 pharmacy note. Check duration, reason for stopping, cost and who experienced nausea. Repeat with the less specific wording. The browser displays the exact passages before any optional free provider call. No key is required to read them. This authored example is separate from SMART.
2. Select **Infection prevention**. Compare the right knee with the left shin. Switch between linked visits and the full chart to see why link completeness matters. A swab plan without a result leaves the outcome unknown.
3. At [Readmission review](http://127.0.0.1:4177/review.html) choose January 2026. Review Rae's bus problem and save a reason and passage. Confirm Bea remains eligible despite missing notes. Compare similar histories and inspect both passages. This process demonstrates source review and SQL counts. The preview has no model for cohort decisions. Follow the README for optional model modes.
4. The [recording guide](../DEMO.md) describes the separate SMART demonstration and course submission. No learner recording or live authorization is implied by a synthetic workflow test.

## What the tests showed

| Question | Original result | Development or replication |
|---|---|---|
| Did each required passage reach the prompt? | 193/220 across 48 wordings. 31 complete. | 216/220 and 44 complete on the same questions after development. |
| Did reranking improve the first five? | MiniLM 102/170 expected sources vs 119/170 before reranking. | Preserving the first five as a group restored 119/170. |
| Did local drafts answer both wordings? | 0/24 pairs. Of 47 calls there were 25 drafts and 22 rejections. One prompt had no evidence. | A stricter citation check rejects draft 36. Generation on the revised retrieval is untested. |
| Did SQL include exactly the right people? | 32/32 eligible, all eight controls excluded. | Same result on 40 new charts. |
| Did a model correctly categorize barriers? | Local Qwen 7/32. | OpenRouter free route 26/32 after a retry. Goals were 30/32 and 7/8 in every class. |
| Did similar histories match the reference? | 13/20 suggestions. | 13/20 before and 14/20 after MiniLM on the second cohort. Goal was 16. |
| Was the process faster than ordinary review? | No human observations. | 128 timed trials allocated, none scored. |

[Run details](results/summary.json) include ingestion, index coverage, failures, extraction accuracy bounds, sizes, timing and the measured environment. The [original](results/final-macro-metrics.json) and [revised](results/revised-metrics.json) results give each wording equal weight within each role. The clinical and population databases had 24 and 40 synthetic patients. Their 170 eligible notes are separate from the earlier 625-chart import. The latter had 23 completed extractions out of 23,389 eligible sources at the last inspection. Do not extrapolate capacity or cost.

The development replay gained 23 required passages with the full evidence selection policy compared with no expansion. It gained one compared with removing reranking. Removing the generic graph walk alone had no effect. The selection policy includes explicit visit links and bounded narrative matching, so this comparison cannot attribute all 23 to graph traversal. The same charts informed these changes. A new clinical holdout is needed.

## Reproduce the runs

Use the Node and Python versions from the [README](../README.md#local-edition) and set `CLEARLEAF_PYTHON` to your Python executable if needed. Keep the original fixtures read-only. Use fresh paths and the local model configuration in the README. The data manifests define the units and timing windows. The [first fixture](corpus.md) and [replication](replication/README.md) were authored separately. Human review of both keys is pending.

```sh
node --test --test-concurrency=1 tests/*.test.cjs evaluation/*.test.cjs evaluation/replication/*.test.cjs
python -m unittest discover -s tests -p "test*.py"
node evaluation/import.cjs ../pilot/clinical.sqlite charts 42
node evaluation/import.cjs ../pilot/cohort.sqlite population 87
node evaluation/extraction-recovery.cjs ../pilot/recovery.sqlite
node evaluation/extraction-replay.cjs ../pilot/extraction-replay.json ../pilot/clinical.sqlite ../pilot/cohort.sqlite ../pilot/recovery.sqlite
node evaluation/extraction-metrics.cjs ../pilot/extraction-metrics.json ../pilot/clinical.sqlite ../pilot/cohort.sqlite
node evaluation/extraction-coverage.cjs ../pilot/extraction-coverage.json ../pilot/clinical.sqlite ../pilot/cohort.sqlite
node evaluation/retrieval.cjs ../pilot/clinical.sqlite ../pilot/original.json --pilot
node evaluation/retrieval-metrics.cjs ../pilot/original.json ../pilot/original-score.json
node evaluation/retrieval.cjs ../pilot/clinical.sqlite ../pilot/revised.json
node evaluation/retrieval-metrics.cjs ../pilot/revised.json ../pilot/revised-score.json
node evaluation/generate.cjs ../pilot/revised.json ../pilot/new-drafts.json
node evaluation/answer-review.cjs --verify
node evaluation/mutations.cjs --out ../pilot/changed.json
node evaluation/timing.cjs
```

The [extraction protocol](extraction.md) explains the live requests and four order replays with captured outputs. The replay does not repeat model inference. The mutation command returns a failure code on stale or missed evidence. It does not test answer sensitivity. The [answer audit](answer-review/README.md) preserves the original drafts and errors. Rejected raw replies were discarded. The follow-up citation screen checks overlap, speaker cues and negation and can still miss errors or reject valid paraphrases. The original generation used a less restrictive check. The anonymized packets are ready for human scoring. One conflicting ankle reference affects case o92m84f41d-e68k. Excluding it gives 0/23 passing pairs.

### Population runs

```sh
node evaluation/import.cjs ../pilot/pop.sqlite population 7 index
node evaluation/population.cjs ../pilot/pop.sqlite ../pilot/transport
node evaluation/review-replay.cjs --out ../pilot/test-replay.json
```

The population classifier reads dated text between two stays. It needs no extracted mention labels. The initial run used BGE for similarity. The current command also evaluates the reranked shortlist. The [update trace](review-replay.observed.json) keeps the original classifications and uses scripted decisions solely on an added test case. A duplicate leaves the saved decision intact. A correction invalidates it. [Timing procedures](timing/README.md) compare ordinary SQL and chart review, text search, ranked evidence and generated answers.

The optional Windows command below sends only the frozen replication excerpts and question to OpenRouter and its providers. It requires a Windows-protected credential path, never a literal key. Only use fictional data. No paid fallback is configured.

```sh
node evaluation/replicate.cjs ../pilot/replica --send-fictional-to-openrouter-free PATH_TO_PROTECTED_FILE
```

An early format trial was stopped after 13 rows, including nine errors. The corrected free request ran on a fresh file. A rate limit left 14 pending and two processing errors. To resume, use a **new** output prefix and append the previous predictions file as the fourth argument. It verifies the input hashes, prompt version and every case fingerprint before reusing completed decisions. The final run had no pending cases or provider failures. Providers varied. This comparison changed the patient set, model and request settings, so it cannot establish a model effect. Retain all failed and interrupted attempts.

### Interpretation

The assisted review was performed by the fixture author. No human timing, independent clinical adjudication, end-to-end browser session switch on a live SMART grant, production security assessment or large-hospital throughput trial has been completed. Keep identified records inside an appropriately controlled health-system environment. This demonstration does not implement that deployment.

