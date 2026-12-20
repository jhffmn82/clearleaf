# Clearleaf with ThreadAtlas

**OpenRouter edition · one fictional patient · two notes**

Run `node openrouter.cjs` for the [OpenRouter workspace](http://127.0.0.1:4187/) and the [separate SMART patient portal](http://127.0.0.1:4186/). Both use the free OpenRouter route for language generation. BGE, MiniLM, ThreadAtlas and SQLite run locally. OpenRouter chooses the underlying free model. A Windows key saved in the app is available to both services. Only use fictional data.

The [launcher](openrouter.cjs) seeds the workspace once with two synthetic notes and previously captured free-provider replies. Of ten accepted free replies, eight apply to this two-note chart. The other two belong to the earlier single-note pass. Neither local Qwen response enters the OpenRouter database. The latest live attempt returned HTTP 429 for the daily allowance while requesting the entity abstract. Full OpenRouter adjudication and generation are still unverified. No partial ThreadAtlas package is published. Original notes remain available. **Note processing → Extract all** resumes incomplete work after the allowance resets. **Check status** reloads the chart.

### Ask about one patient

Open **Mara Lake** in the workspace. Type a question about what happened after the prescription. Press **Enter** or select **Ask an AI Agent**. With a key configured, Clearleaf retrieves and reranks passages internally and requests an answer in one step. Follow an inline citation to its source. Expand **Sources** to read the selected excerpts. In the SMART patient portal, **All sources** and **Evidence table** let you search the chart separately.

The [hosted two-note case](https://jhffmn82.github.io/clearleaf/stories.html#atlas) runs browser retrieval over fictional records. Type your own question, enter your own key under **One-time OpenRouter key** and select **Ask an AI Agent**. GitHub Pages supplies no credential. The case timeline remains readable without a key or if OpenRouter returns HTTP 429. The Python and SQLite extraction pipeline requires the local service.

## Earlier mixed-model experiment

The following artifacts record an earlier experiment. They are separate from the OpenRouter application and include a Qwen answer.
[Source check](evaluation/atlas-evidence/source-check.json) · [Model responses](evaluation/atlas-evidence/responses.json) · [Results and comparison](evaluation/atlas-evidence/run.json) · [Replay code](evaluation/atlas-replay.cjs)

A patient preparing for a visit wants to explain what happened after a prescription. The order alone cannot tell the story. One note records the plan. A later phone call describes actual use, a reason for stopping, an unfilled prescription and a family member’s experience. A person can read these two short notes quickly. The demonstration tests whether software can keep these events and people separate. Any time savings across a long chart remain unmeasured.

### Reproduce the historical experiment separately

Stop the OpenRouter demo before running this historical replay because both use port 4187. Use Node 24 and Python with NumPy as described in [local setup](README.md#local-edition). From this directory run

```sh
node evaluation/atlas-replay.cjs --serve
```

Open the [isolated workspace](http://127.0.0.1:4187/). This opens a temporary research workspace with one fictional patient. It skips SMART sign-in. The real patient app uses the [separate SMART launch](README.md#reviewer-launch).

1. Open **Mara Lake**. Expand **Extracted facts** under **From the notes**. Select the link for stopping propranolol. The highlight must identify the sentence that mentions lightheadedness.
2. For the historical question and its original answer, open the [recorded run](evaluation/atlas-evidence/run.json). Compare the `retrieval.promptEvidence` excerpts with the cited claims under `generation`.
3. Compare `retrieval.bundles` with `withoutExtraction.bundles` in that file. The later call came first after reranking. The recorded ranks are available for inspection separately from the patient interface.
4. To repeat generation in this historical environment, start [the local model](README.md#reproduce-the-narrated-examples-with-a-local-model) and launch the replay with `node evaluation/atlas-replay.cjs --answer --serve`. Enter the recorded question and select **Ask an AI Agent**. Follow any inline citations and expand **Sources**. An exact, unique, complete sentence can have its own highlight. Paraphrases retain their source passage.
5. Stop the replay with Ctrl+C. The replay uses a new temporary database, reads no saved credential and blocks server-side cloud inference. Leave browser model key fields blank. With no generator installed, inspect the saved answer under `generation` in the [recorded run](evaluation/atlas-evidence/run.json).

Run `node evaluation/atlas-replay.cjs` for a terminal-only check. It uses previously captured extraction responses, runs both insertion orders and the comparison, and makes no new model requests. BGE and MiniLM run on this computer. The optional `--write` flag replaces the recorded results. Omit it to preserve the original run.

## What ran

The [pinned ThreadAtlas notebook](https://github.com/jhffmn82/threadatlas/blob/df55caf07f798ef731ea8ca0684b37293ef99708/development_code/threadatlas-document-ingestor.ipynb) supplies the extraction logic. The [source manifest](backend/threadatlas/upstream.json) specifies 12 verbatim code ranges. The [checker](evaluation/check-threadatlas.py) compared the original notebook Git blob, each selected range and 106 function and class definitions. Supply the raw notebook at that commit to reproduce the check.

```sh
python evaluation/check-threadatlas.py path/to/threadatlas-document-ingestor.ipynb
```

| Step | Executed code and boundary |
|---|---|
| Assemble a chart | [The FHIR adapter](backend/atlas_worker.py) replaces the notebook file loader and splitter. Each eligible note supplies one ordered unit. Library documents remain isolated. Dates, source IDs, versions and offsets travel with the input. |
| Extract | [ThreadAtlas 1.14](backend/threadatlas/ingestor.py) runs its own `ingest`, `derive_unit`, entity, fact and narrative prompts. Its executable path makes separate calls even for one short unit. |
| Reconcile and check | ThreadAtlas reconciles entities, folds narratives and handles support, adjudication and corrections. For this two-note case, a major entity with at least four facts went to adjudication. No separate support call ran for it. A valid JSON reply can still be empty or wrong. |
| Transport | [The bridge](backend/atlas.cjs) substitutes one worker, local BGE inference, a protected parent-process transport and scoped prompt caching for the notebook runtime. The original provider setup, machine and model choices differ. Schema failures after the corrective retry abort the package. |
| Publish | [The projection](backend/atlas-projection.cjs) checks source ownership, version, body digest, character offsets and graph references. [The queue](backend/atlas-jobs.cjs) keeps the original package, invalidates changed chart outputs and publishes the current projection after its index is ready. |
| Retrieve | SQLite FTS5 and BGE Small supply candidates to [ThreadAtlas retrieval](backend/threadatlas/retrieval.py). Graph traversal follows links. The portal checks versions and keeps up to 20 distinct sources. [MiniLM](dist/ranking.js) scores question and passage pairs. Narrative queries sort the first five and remaining candidates separately. |
| Generate | The [evidence selector](dist/ask-view.js) returns original text. A generated row can help find a note. The answer model receives the question and selected excerpts. The single-chart local route checks source identity and version before and after generation. |

## Observations and failures

- **First note.** Five successful free OpenRouter calls covered entities, facts, narratives, support and correction. Four proposed facts became three. ThreadAtlas discarded a proposed plan to start propranolol. The quote said only “Mara Lake planned to start after her trip.”
- **Second note.** The first three calls were reusable. Five additional OpenRouter responses covered the new note, reconciliation and folding. The provider returned HTTP 429 at entity summarization and confirmed a daily limit on retry. The free-only run stopped there. A separate attempt to extract from scratch with local Qwen also failed on its first call.
- **Separate mixed experiment.** The two-note replay uses those eight free-model responses plus two real local Qwen 2.5 0.5B responses for entity summarization and adjudication. Qwen returned empty arrays for consolidated facts, attributes, contradictions and unsupported facts. Seven raw facts remained, including the previously discarded medication plan. This is an observed model failure. The standard live path never switches providers automatically.
- **Additional Clearleaf check.** An exact quote must contain the linked target’s name or an unambiguous alias. The check withheld that plan and its affected entity abstract. It can lose valid pronoun references. Matching names cannot prove timing, truth, negation or who experienced a symptom. Generated narratives and abstracts can still include the plan. Their links identify contributing source text and do not certify each sentence.
- **Index and order.** The first chart had 3 facts, 4 narratives and 4 abstracts. The updated chart had **6 facts, 8 narratives and 4 abstracts**. All 18 updated rows had matching FTS entries and vectors. Those six include a generic person fact. They are not six clinical findings. A reversed burst of the same five resources produced identical projected records. This tests one alternate order, without proving arbitrary arrival sequences.
- **Answer.** A fresh Qwen call produced three cited statements. It identified nine days of use, stopping because of lightheadedness and a copay preventing pickup of the other medicine. It did not attribute the sister’s nausea to the patient. The original evidence validator rejected exact patient sentences because a different sentence mentioned a relative. The updated check confines an exact quote to whole sentence boundaries and retains broader checks for paraphrases.

## Did extraction add value here?

| Same question, same source notes | Follow-up call before MiniLM | After MiniLM | Original notes in answer preview |
|---|---:|---:|---:|
| With ThreadAtlas extraction | 2 | 1 | 2 of 2 |
| With original passages and structured entries alone | 1 | 1 | 2 of 2 |

Both previews contain the same two notes. Their display order differs. **The example shows no gain in passage coverage.** The comparison keeps retrieval and reranking enabled in both runs. It does not establish a benefit from graph traversal or better answer quality. The [larger historical evaluation](evaluation/RUNBOOK.md) used different extraction code and cannot supply that evidence.

A meaningful next evaluation needs independently labeled notes, frozen questions that use different wording from the source, enough distractors to exceed the 20-source limit and review of missing evidence, wrong-person attribution and unsupported claims. Compare structured search, original text retrieval, added extraction, graph traversal and reranking on the same cases. SQL remains the direct way to count eligible encounters. Chart review remains necessary to judge whether a statement supports a proposed conclusion.

## Operating limits

The default local servers use this ingestor when configured for extraction. GitHub Pages has browser search and optional mention labeling. The legacy mention pipeline remains available under `--legacy-mentions`. Neither a new deployment nor a full cohort rebuild is represented here. The two-note replay demonstrates no production capacity or million-patient throughput.

Use only fictional data. Names can occur inside the original source text even when identifiers are removed from request fields. Identified patient records would require an approved in-house model and appropriately controlled storage, access, auditing and retention. The single-user loopback workspace has no hospital authentication or authorization layer.

