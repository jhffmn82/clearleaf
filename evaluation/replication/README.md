# Readmission replication cohort

**clearleaf-replication-1** is a second set of 40 fictional histories for the [population and peer review protocol](../corpus.md#population-and-peer-review). It preserves the January 2026 admission rules and the transportation question. All 84 notes and the four peer questions were written afresh. The author froze the reference judgements before model evaluation. Independent review of their meaning is pending.

## Running a held-out comparison

1. Fix the model, prompts, retrieval settings and scoring rules before running this cohort. Use a fresh database with only [population.json](population.json). Load the questions and seed IDs from [inputs.json](inputs.json) in this directory. The empty `cases` array is intentional. This release covers cohort and peer review only.
2. Select patients from encounters using the [reference rules](../corpus-eligibility.sql). Review evidence from the index discharge through the first qualifying readmission, including both endpoints. Retain every eligible patient, including people with no notes. Record failed or incomplete processing separately.
3. Save the original predictions, cited passages and ranked peer results before opening `gold.json`. Keep the scoring key out of the chart store, retrieval index and model inputs. Record the [manifest](manifest.json) version with each run.
4. Compare patient IDs and encounter pairs, then report the four-way confusion matrix and failed reviews. For each peer question, exclude its seed and check the first five slots against that peer's own cited evidence. Empty and duplicate slots count as misses. Report each question separately as well as the total out of 20.

The cohort has 32 eligible patients and eight controls. The four evidence categories each contain eight patients. Two eligible patients have no notes. Each seed has six matching peers and 25 other eligible candidates. The balanced distribution is a test design choice and cannot estimate prevalence.

## Checking the freeze

From the repository root with Node 24, run the following command on the scoring side.

```sh
node --test evaluation/replication/replication.test.cjs
```

The checks cover the pinned file digests, ownership and references, SQL eligibility, all 96 annotated source spans and the peer partitions. They compare resource identifiers, patient names, normalized note bodies and exact normalized sentences with earlier development, demo and held-out inputs. They also compare the four new peer questions with the prior ones. These checks do not measure semantic similarity, clinical validity or model performance.
