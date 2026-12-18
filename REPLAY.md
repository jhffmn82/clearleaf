# Testing out-of-order record arrivals

This test exercises the local research workspace’s versioned import ledger. The patient portal replaces its single authorized snapshot on refresh and has no manual intake.

Clearleaf processed the same **104 events** in their original order and eight shuffled orders. Each run started with an empty database. All nine runs produced matching patient and searchable record content. Four shuffled runs received the corrected LDL result first. All nine retained the original 138 mg/dL and displayed the correction of **136 mg/dL** as current.

## Repeat the test

From the project directory, run the following with Node.js 24.

```sh
node backend/replay.cjs
```

To retain the last shuffled database after verification, use `node backend/replay.cjs --snapshot replay.sqlite` with a new output filename. Inspect the `resource`, `graph_node`, `record`, `search`, `vec_row` and `wiki` tables directly in a SQLite viewer. The snapshot contains only the fictional replay inputs.

The [replay script](backend/replay.cjs) creates temporary SQLite databases, prints JSON results and removes its files on exit. It uses the bundled local model, with no SMART login, external AI request or existing patient store. A failed assertion stops the test with a nonzero exit code.

**Extraction status.** All 22 eligible text sources are pending in the snapshot. The replay makes zero external requests. Its fact count includes only structured entries. All prose is searchable as bounded raw passages. The [extraction tests](tests/extraction.test.cjs) use mocked responses to check the additional graph changes after a model reply. No live OpenRouter output is in this snapshot.

## What arrived

Each event is a separate import. The two built-in synthetic charts supply 97 resources including the Patient records. The four files in [examples](examples/README.md) supply a report, an encounter, two versions of one observation and an unassigned note. A second text note has only a patient ID for identity, creating a placeholder chart. A repeated DocumentReference tests duplicate handling. The text notes pass through the same header parser as ordinary intake.

The script uses a Fisher–Yates shuffle with fixed seeds 7, 19, 42, 101, 2718, 31415, 880301 and 20261217. Fixed seeds let reviewers reproduce the arrival sequences.

## What the test verified

| Check | Observed in each completed database |
|---|---|
| Identity | Two supplied patients, one placeholder and one separate Library note |
| Version history | 102 distinct source keys, one revision and one ignored duplicate |
| Indexed graph | 104 search records with 360 directed links, each resolving inside its own patient or Library |
| Evidence | 135 citation occurrences tied to the current source version, including 22 exact text spans |
| Repeated import | The duplicate left the source ledger, directory, records, graph nodes, counters and queues unchanged |

The script compares SHA-256 hashes of the directory in patient ID order and search records in patient and record ID order. It excludes internal row numbers. It verifies each citation’s version against the current source before removing that arrival-dependent ordinal from the hash. For example, a correction is version index 0 if it arrived first and 1 if it arrived second. Text offsets must recover the exact quote from the original note or decoded body. For HTML, the offsets refer to displayed plain text after markup removal.

## Building the wiki after intake

Only the final shuffled run built vectors and wiki pages. The local embedding worker produced **144 vectors for all 104 records** in five batches. Once the queue was empty, the script called `Store.publish()` and checked for one local wiki page each for Maya, Eli and the ID-only patient. No Library page was published. Calling `Store.rebuild()` produced all three pages again. The ordered graph content had the same SHA-256 hash before and after rebuilding.

On the measured Windows x64 run with Node.js 24.24.0, the full test took **21.05 seconds**. Embedding took 11.47 seconds, publication took 11.4 milliseconds and rebuilding took 7.3 milliseconds. These timings describe one small local run. The test checks reproducibility for these specific inputs and orders. It does not measure concurrent imports, live server updates or clinical accuracy. See the separate [directory benchmark](BENCHMARK.md) for scale measurements.
