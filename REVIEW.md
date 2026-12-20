# Clearleaf technical review

Use fictional data only. These checks follow two recorded runs on the public SMART R4 sandbox. Records, rankings and answers can change.

## Patient · Can the answer distinguish missing information?

Open the [patient portal](https://jhffmn82.github.io/clearleaf/). In the same tab, select **Bret Abdul Hayes** in the SMART simulator and approve read access. Check permissions under **Data & settings**. On **Overview**, choose **Ask an AI Agent**.

> What symptoms did I report at my October 2026 visit? What did the clinician think I had, and is there a follow-up plan in that note?

Open a citation, then **Open original document**. The October 10 **History and physical note** reports sinus pain, cough, pain with bright lights and headache. The assessment was viral sinusitis. The blank Plan section supports only “no follow-up documented in this note.” A claim that no follow-up occurred fails this check.

Follow **Open visit** to the linked condition, then **Back to answer**. Independently locate the same note under **Documents**.

## Provider · Can the answer connect two exams when the wording changes?

In the [provider view](https://jhffmn82.github.io/clearleaf/provider.html), choose **Document**, **From** December 11, 2026 and **Through** December 13, 2026. Leave **Patient name** and **Contains text** blank. Keep both patients selected. The recording showed nine documents across Alice Markham and Alexander Graham Bell.

> Who had purulent drainage from a foot wound? Compare the first and last exams. Describe the drainage and redness on each date and cite both notes.

1. Run **Find evidence** to inspect ranked sources. Run **Ask an AI Agent** with the same question to compare the findings.
2. Open both citations. Verify Bell’s December 11 purulent exudate and 3 cm of surrounding redness against December 13 minimal serous drainage and markedly reduced redness. Follow **Open visit** to the Hospital Day 3 note and return with **Back to answer**.
3. Enter `purulent` in **Filter these results**. Only two rows remained, December 11 and 12. The answer still linked the December 13 exam. This illustrates how RAG connects differently worded findings. A single-word filter cannot isolate the effect of semantic search.
4. Change **Through** to December 11. The previous answer and results should disappear. Four records remained searchable. Repeat **Find evidence** and check every date.

## Limits and trust boundaries

- [Retrieval](dist/note-rag.js) combines keywords, BGE Small similarity and MiniLM reranking. Large [provider searches](dist/provider.js) shortlist passages. The limit is 20 whole sources and 60,000 characters. The [directory](dist/panel.js) indexes available notes and linked visits. Check coverage warnings. Ranked matches cannot establish prevalence.
- The [comparison check](dist/provider-ai.js) uses first/last cues and topic overlap. For each qualifying patient cited, it requires citations at both ends of the matching retrieved dates. It allows one retry when the prompt fits, then rejects incomplete coverage. It cannot detect an omitted patient or prove a claim. Highlights are reading aids.
- The [patient session](dist/wiki-smart.js) uses SMART. The provider directory and [Google gateway](google/live.gs) are public. Google receives the question, mode, record references and digests, then rechecks ownership and content against public R4. Digests detect changes without granting access. OpenRouter receives the question and aliased evidence, which can contain names. Quotas can interrupt generation. Real use requires hospital access controls and an approved in-house model with no-training terms.

## Local checks

Run from the repository root with Node.js 24. The following 65 focused tests use fixtures for external services. Run the full suite with `node --test --test-concurrency=2 "tests/*.test.cjs"`. The recorded revision passed 437 tests.

```sh
node --test tests/wiki-smart.test.cjs tests/visit-window.test.cjs tests/note-rag.test.cjs tests/provider.test.cjs tests/panel-live.test.cjs tests/live-gateway.test.cjs
```
