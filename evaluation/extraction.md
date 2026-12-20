# How to audit ingestion and extraction

Use the synthetic fixtures in this directory. The checks below run from the repository root on Node 24. Use a fresh directory for each trial and keep the SQLite files and report JSON together. Report files can contain synthetic quotations and identifiers.

## Capture the local model's work

The three capture commands need a local server at `http://127.0.0.1:47907/v1/chat/completions` serving `qwen2.5-0.5b-instruct` with constrained JSON generation. The project also needs its bundled BGE encoder and vocabulary in `dist/vendor`. No hosted provider credentials are used.

```sh
node evaluation/import.cjs ../pilot/clinical.sqlite charts 42
node evaluation/import.cjs ../pilot/cohort.sqlite population 7
node evaluation/extraction-recovery.cjs ../pilot/recovery.sqlite
```

The importer submits one resource at a time and schedules eligible narrative sources automatically. Structured FHIR fields still produce deterministic records. For notes the local model chooses an exact phrase, category, subject and assertion, or skips a clause. Explicit language and source text constrain its choices. The code attaches the sentence, offsets and documentation date. A single phrase can omit an important qualifier. A documentation date alone does not establish when the event happened.

Inspect both `.sqlite.import.json` files. Check the number of inputs, queued sources, completions with and without facts, failures and requests. The recovery run requires its own fresh file. It simulates an interruption by closing and reopening SQLite during a stalled request and then injects an HTTP 503. It retries with the live local model, processes an unassigned note, repeats it and imports a linked revision. The `.sqlite.trace.json` log distinguishes simulated faults from actual model calls. Only a retry of outstanding jobs should run after failure. An unchanged duplicate should cause no call.

## Check the persisted results

Wait for both imports and recovery to finish. The following commands open the capture databases read-only.

```sh
node evaluation/extraction-replay.cjs ../pilot/extraction-replay.json ../pilot/clinical.sqlite ../pilot/cohort.sqlite ../pilot/recovery.sqlite
node evaluation/extraction-coverage.cjs ../pilot/extraction-coverage.json ../pilot/clinical.sqlite ../pilot/cohort.sqlite
node evaluation/extraction-metrics.cjs ../pilot/extraction-metrics.json ../pilot/clinical.sqlite ../pilot/cohort.sqlite
```

* Replay starts with empty SQLite databases and reuses each completed extraction by digest of the original FHIR resource and decoded text. It checks chronological input and shuffles with seeds 7, 19 and 42. Seed 7 forces the correction to arrive first. It compares ownership, source histories, current versions, links, indexed text, normalized extraction results and evidence. Arrival-dependent version ordinals are verified before they are removed for comparison. This isolates ingestion order from model variability. The before-and-after answer still needs a separate generation test. The `--partial` option is for diagnostics during import and reports how many charts remain.
* Coverage checks every indexed row against the SQLite full-text index, its normalized 384-dimensional vectors and its current evidence. It runs an exact lexical query and a local BGE query on one sampled record of each kind per database, ranked within that patient. Reusing stored text checks that a record can be found. Real patient questions and paraphrases have their own retrieval evaluation.
* Accuracy compares all captured current mentions with the frozen reference ledger. Each reference can receive at most one match. Wrong subjects, assertions, source versions, documentation days or spans fail automatically. Extra outputs count against precision and missing events count against recall. The reported upper bounds treat every eligible candidate as correct up to the one-match limit. A bound below 95% precision or 90% recall rules out a pass. Higher bounds still need event review.

The diagnostic counts distinguish missing spans from labels that disagree on an exact span. Subject, assertion and documentation date errors can overlap on the same reference. A split across phrases means that each field appears correctly somewhere on the span, but no one phrase contains all three correct fields.

## Review meaning and time

Copy the top-level `adjudication` object from the metrics report into `../pilot/decisions.json`. Keep the digest and identifiers intact. Set `reviewer` to the reviewer's identifier. Join each decision's `ref` and `observed` numbers to the ledger entry and observed phrase in the same report. Check the complete source and attribution. A patient reporting a relative's illness and a relative reporting the patient's illness are different facts.

Set `eventSupported` to true only when the extraction captures the relevant event with its indispensable qualifiers. Set `eventDateCorrect` to true only if the stated timing agrees with the reference or preserves an unknown date appropriately. Never assume an occurrence date from a note timestamp. Use false for an unsupported event, missing required timing or a duplicate candidate. No more than one candidate per reference can receive two true values.

```sh
node evaluation/extraction-metrics.cjs ../pilot/reviewed.json ../pilot/clinical.sqlite ../pilot/cohort.sqlite --review ../pilot/decisions.json
```

The CLI rejects stale decisions. An incomplete review cannot produce an adjudicated pass. Keep the reviewed decisions and a list of errors alongside the report. This evaluation does not measure clinical safety, chart access controls, a browser's source highlighting or production scale.
