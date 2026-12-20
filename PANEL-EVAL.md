# Finding the other tests in a lab panel

For each of twelve synthetic charts, Clearleaf received the same question with the date taken from that chart.

> What other tests were on the same panel as my total cholesterol result on YYYY-MM-DD?

Each question has five relevant sources. The requested total cholesterol observation is the **anchor**. The remaining four are its lipid panel report and the three other observations referenced by that report. A measurement on the same day counts only if the report references it.

## What appeared first

MiniLM reranking moved the requested cholesterol result closer to the top in eight of the twelve charts. The total number of relevant sources in the first five positions stayed at 44 of 60. Following the report links brought all five expected sources together on every chart.

| Stage | Relevant sources in first five | Precision at 5 | Charts with all five in first five | Anchor MRR |
|---|---:|---:|---:|---:|
| Keyword + BGE, no graph walk | 44 of 60 | 73.3% | 1 of 12 | 0.667 |
| Two graph hops | 44 of 60 | 73.3% | 1 of 12 | 0.667 |
| MiniLM reranking of the same two-hop pool | 44 of 60 | 73.3% | 3 of 12 | 0.958 |
| Patient preview after explicit report links | 60 of 60 | 100% | 12 of 12 | 1.000 |

Precision at 5 counts distinct expected sources in the first five positions per chart and divides their total by 60. Anchor mean reciprocal rank (MRR) averages 1 divided by the anchor’s position across charts. A missing anchor scores zero. The preview puts the anchor first by design.

Comparing each chart before and after reranking, the number of relevant sources in the first five increased on four charts, stayed the same on four and decreased on four. The anchor moved up on eight, stayed in place on three and moved down on one. The increase in complete panels therefore came with mixed results for other charts.

## What the full candidate pool contained

| Method | Other measurements found | Panels with all three | Linked reports found |
|---|---:|---:|---:|
| Keyword + BGE, no graph walk, top 20 sources | 33 of 36 | 9 of 12 | 12 of 12 |
| Same ranking with two graph hops, top 20 sources | 33 of 36 | 9 of 12 | 12 of 12 |
| MiniLM reranking of those 20 sources | 33 of 36 | 9 of 12 | 12 of 12 |
| Explicit report links in the patient answer preview | 36 of 36 | 12 of 12 | 12 of 12 |

The general graph walk made no difference to the total number of expected results retrieved in this sample. Reranking preserves candidate membership, so its top-20 coverage must stay the same. The preview can look beyond that cutoff. Following the report’s exact references recovered three missing measurements. The preview selected five rows per chart, with no unrelated measurements.

## How to repeat the check

Use the [local setup in the README](README.md#local-edition) with Node.js 24, Python 3.10 or newer and NumPy. Build the separate Synthea research snapshot and finish its embedding queue. The public aggregate counts do not contain the required patient records. From the checkout, run

```sh
python backend/panel-eval.py data/synthea.sqlite
```

Supply the path to your own synthetic snapshot if it is in a different directory. The script opens SQLite in read-only mode and uses the bundled BGE encoder and MiniLM reranker locally. It prints aggregate metrics and stops if reranking falls back or changes which sources are in the pool. No model provider or network service is needed. Use synthetic records only.

## Reproduction details and limits

1. The measured snapshot had 625 synthetic charts and 222,708 indexed rows. In ascending record ID order, select the first eligible total cholesterol fact for each of twelve distinct patients. Eligibility requires one linked lipid report with exactly three other indexed observations. Check the comparison targets against the original report stored in the import ledger. Import order and changes to the source dataset can change the sample.
2. Ask “What other tests were on the same panel as my total cholesterol result on YYYY-MM-DD?” using the date of the selected observation. Encode each question once. Use the same per-patient database snapshot and vector for the zero-hop and two-hop passes through [the search worker](backend/search.py). Retain the top twenty distinct sources in each pass, as the patient portal does.
3. Save the two-hop pool once per question. Pass exactly those twenty candidates to [the second ranking stage](dist/ranking.js). The [local MiniLM cross-encoder](dist/reranker.js) scores each question and passage together. Compare the original and reordered lists within each chart. Neither pass receives the expected source IDs.
4. Supply the reordered candidates and the same chart to [the patient evidence selector](dist/ask-view.js). It finds the named test and date in the chart, checks the single linked report and follows its explicit result references. Score the preview in citation order. The [local comparison helper](backend/panel-eval.cjs) checks the selected source IDs against the original FHIR membership.

This is a narrow retrieval check on complete, linked panels. The report links define the expected set and guide the preview, so the final stage measures how faithfully the app follows those links. This sample does not establish clinical accuracy, the quality of generated prose, or performance on incomplete panels, other question types or a representative patient population.
