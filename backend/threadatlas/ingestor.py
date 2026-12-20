# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Justin Hoffman. See LICENSE.txt.
# ThreadAtlas ingestor. Extracted verbatim by cell range. See upstream.json.
# These globals are provided by atlas_worker.py instead of a Kaggle kernel.
import numpy
from pathlib import Path
OUT = Path(".")
WORKERS = 1
LUNA = "derive"
TERRA = "judge"
SERVICE_TIER = "adapter"

# Block 1: where things are, and how a document is read.
import hashlib
import json
import os
import shutil
import sys
import time
import unicodedata
from datetime import datetime, timezone
from contextlib import redirect_stdout
from pathlib import Path

INGESTOR = "threadatlas-ingestor 1.14"


BOILERPLATE = ("front_matter", "license")   # never the work, whatever the document
TURNS = ("user", "assistant")                # a conversation's turns: always the work, each with one speaker


import threading
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor


CALLS = []                                   # every call this session, in the order it returned
MISSES = {"retries": 0, "rejections": 0}     # replies that did not fit their schema
LOG_LOCK = threading.Lock()
TYPES = {"object": dict, "array": list, "string": str, "integer": int, "number": (int, float)}


class SpendStop(Exception):
    pass


class SchemaError(ValueError):
    pass


def record(name, row):
    """Append one row to a run log under OUT, so it survives whatever ends the session."""
    with LOG_LOCK:
        with (OUT / name).open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def in_parallel(function, items, width=None):
    """function over each item, `width` at a time (WORKERS when not said), results in the items'
    order. An error in one (a spend stop included) is raised once the calls in flight have
    returned."""
    width = max(width or WORKERS, 1)
    if width <= 1 or len(items) <= 1:
        return [function(item) for item in items]
    with ThreadPoolExecutor(max_workers=width) as pool:
        return list(pool.map(function, items))


def spend(doc=None, unit=None, since=0):
    """($, calls) logged since `since`; only one document's own calls when `doc` is given, only
    one unit's when `unit` is too. Documents run together, so a global delta would count a
    neighbour's calls as a document's own."""
    rows = [c for c in CALLS[since:] if (doc is None or c.get("doc") == doc) and (unit is None or c.get("unit") == unit)]
    return sum(c["cost"] for c in rows), len(rows)


def start_block(budget):
    """A run block's own budget, counted from here. The stop is per block, not per session:
    a later block's budget cannot be eaten by an earlier one (ruling of 09-07)."""
    global SPEND_STOP, BLOCK_START
    SPEND_STOP, BLOCK_START = budget, spend()[0]


def is_of_type(value, name):
    if name == "null":
        return value is None
    if name == "boolean":
        return isinstance(value, bool)
    return name in TYPES and isinstance(value, TYPES[name]) and not isinstance(value, bool)


def check_schema(value, schema, path="$"):
    """A small validator for the reply shapes in block 5: type, required keys, items, enum.
    Raises SchemaError naming the path, which goes back to the model on the retry."""
    allowed = schema.get("type", "object")
    allowed = allowed if isinstance(allowed, list) else [allowed]
    if not any(is_of_type(value, t) for t in allowed):
        raise SchemaError(f"{path}: expected {'/'.join(allowed)}, got {type(value).__name__}")
    if "enum" in schema and value not in schema["enum"]:
        raise SchemaError(f"{path}: {value!r} is not one of {schema['enum']}")
    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                raise SchemaError(f"{path}.{key}: missing")
        for key, sub in schema.get("properties", {}).items():
            if key in value:
                check_schema(value[key], sub, f"{path}.{key}")
    if isinstance(value, list) and "items" in schema:
        for i, item in enumerate(value):
            check_schema(item, schema["items"], f"{path}[{i}]")


def generate(prompt, schema, stage, model=LUNA, effort="low", ctx=None):
    """The reply as a dict that fits `schema`, or None after one retry with the error appended."""
    ctx = ctx or {}
    for attempt in range(2):
        body = call("https://api.openai.com/v1/chat/completions",
                    {"model": model, "reasoning_effort": effort, "service_tier": SERVICE_TIER, "response_format": {"type": "json_object"},
                     "messages": [{"role": "user", "content": prompt}]}, model, stage, ctx, len(prompt))
        try:
            message = body["choices"][0]["message"]
            if not message.get("content"):
                raise SchemaError("empty reply" + (f" (refusal: {message.get('refusal')})" if message.get("refusal") else ""))
            reply = json.loads(message["content"])
            check_schema(reply, schema)
            return reply
        except (SchemaError, ValueError, TypeError, KeyError, IndexError) as e:
            error = f"{type(e).__name__}: {e}"
            kind = "retries" if attempt == 0 else "rejections"
            MISSES[kind] += 1
            record(f"{kind}.jsonl", {"stage": stage, "category": "schema", "detail": error[:200], **ctx})
            prompt += f"\n\nYour previous reply did not fit the required shape ({error}). Reply again, in exactly the shape asked for."
    return None


# Block 4: text helpers, and the quote gate.

REPLACEMENTS = {"‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-", "‒": "-", "−": "-", "‐": "-", "‑": "-", "­": "", " ": " "}
QUOTE_PAIRS = {"“": "”", '"': '"', "‘": "’", "'": "'"}
WORDS_NEEDED = 0.85                                  # the share of a quote's words a `words` match must hold, in order


def norm(s):
    """One space between words, case folded."""
    return " ".join(str(s or "").split()).casefold()


def word_count(s):
    return len(s.split())


def loose_name(name):
    """A name as the model may write it back: case folded, one space between words, a leading
    article dropped, so "The Scarecrow" finds "the Scarecrow"."""
    loose = norm(name)
    for article in ("the ", "a ", "an "):
        if loose.startswith(article):
            return loose[len(article):]
    return loose


def is_word_char(ch):
    return ch.isalnum() or ch == "_"


def snake_case(s):
    """A predicate name as lowercase_snake_case: letters, digits and underscores only."""
    out = []
    for ch in s.lower():
        if ch.isalnum():
            out.append(ch)
        elif out and out[-1] != "_":
            out.append("_")
    return "".join(out).strip("_")


def name_words(name):
    """The words of a name longer than three letters, case folded, punctuation stripped."""
    words = set()
    for token in name.replace("_", " ").casefold().split():
        word = "".join(ch for ch in token if ch.isalpha())
        if len(word) > 3:
            words.add(word)
    return words


def first_line(text):
    for line in text.split("\n"):
        if line.strip():
            return " ".join(line.split())[:120]
    return ""


def counts_text(counter):
    """'exact 6, normalised 2' from a dict of counts; 'none' when empty."""
    return ", ".join(f"{k} {v}" for k, v in counter.items()) or "none"


def tally(items):
    """{item: how many times it occurs}, in first-seen order."""
    counts = {}
    for item in items:
        counts[item] = counts.get(item, 0) + 1
    return counts


def hyphen_breaks(text):
    """The offsets of the hyphen and line break in every 'word-\\nword' run, so a word the PDF
    wrapped at a hyphen reads whole."""
    skip = set()
    for marker in ("-\n", "-\r\n"):
        i = text.find(marker)
        while i >= 0:
            before = text[i - 1] if i > 0 else ""
            after = text[i + len(marker)] if i + len(marker) < len(text) else ""
            if before.isalpha() and after.isalpha():
                skip.update(range(i, i + len(marker)))
            i = text.find(marker, i + 1)
    return skip


def normalised(text):
    """(normalised string, map from each of its characters to an offset in the original)."""
    skip = hyphen_breaks(text)
    out, back, in_space = [], [], True
    for i, ch in enumerate(text):
        if i in skip:
            continue
        ch = REPLACEMENTS.get(ch, ch)
        if ch == "-":                       # hyphens are left out on both sides, so a compound the PDF broke at its hyphen still matches
            continue
        if ch.isspace():
            if not in_space:
                out.append(" ")
                back.append(i)
                in_space = True
            continue
        in_space = False
        for c in unicodedata.normalize("NFKC", ch).casefold():
            out.append(c)
            back.append(i)
    if out and out[-1] == " ":
        out.pop()
        back.pop()
    return "".join(out), back


def normalised_unit(text, cache):
    """The unit's normalised copy, computed once per unit."""
    if "norm" not in cache:
        cache["norm"] = normalised(text)
    return cache["norm"]


def word_runs(s):
    """Every run of word characters in `s`, as (word, start, end); the gate's one tokeniser."""
    runs, i = [], 0
    while i < len(s):
        if is_word_char(s[i]):
            j = i
            while j < len(s) and is_word_char(s[j]):
                j += 1
            runs.append((s[i:j], i, j))
            i = j
        else:
            i += 1
    return runs


def words_only(s):
    return [word for word, start, end in word_runs(s)]


def unwrapped(written):
    """One layer of the model's own quotation marks off: a matched pair, or a stray double mark
    at either end. A single mark alone stays, since it may be the text's own apostrophe."""
    if len(written) >= 2 and written[0] in QUOTE_PAIRS and written[-1] == QUOTE_PAIRS[written[0]]:
        return written[1:-1].strip()
    bare = written
    if bare[:1] in "“\"":
        bare = bare[1:]
    if bare[-1:] in "”\"":
        bare = bare[:-1]
    return bare.strip()


def classify_miss(ntext, nquote):
    """'paraphrase' when at least seven in ten of the quote's words appear in order, else
    'not_found'."""
    wanted, matched = words_only(nquote), 0
    for word in words_only(ntext):
        if matched < len(wanted) and word == wanted[matched]:
            matched += 1
    return "paraphrase" if matched >= 0.7 * max(1, len(wanted)) else "not_found"


def find_exact_or_normalised(text, needle, cache):
    """(start, end, how) of the first exact or normalised hit of `needle`, else (None, None, why)."""
    needle = needle.strip()
    if not needle:
        return None, None, "empty"
    i = text.find(needle)
    if i >= 0:
        return i, i + len(needle), "exact"
    ntext, back = normalised_unit(text, cache)
    nneedle, _ = normalised(needle)
    i = ntext.find(nneedle) if nneedle else -1
    if i >= 0:
        return back[i], back[i + len(nneedle) - 1] + 1, "normalised"
    return None, None, classify_miss(ntext, nneedle)


def in_order(wanted, have):
    """How many of `wanted` occur in `have` in order (the longest common subsequence), with the
    first and last positions in `have` that take part, and how many of `wanted` they span."""
    n, m = len(wanted), len(have)
    table = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            table[i][j] = table[i + 1][j + 1] + 1 if wanted[i] == have[j] else max(table[i + 1][j], table[i][j + 1])
    i = j = 0
    taken = []
    while i < n and j < m:
        if wanted[i] == have[j]:
            taken.append((i, j))
            i, j = i + 1, j + 1
        elif table[i + 1][j] >= table[i][j + 1]:
            i += 1
        else:
            j += 1
    if not taken:
        return 0, 0, 0, 0
    return len(taken), taken[0][1], taken[-1][1], taken[-1][0] - taken[0][0] + 1


def words_hit(text, quote, cache):
    """The shortest passage holding at least WORDS_NEEDED of the quote's words in order, no
    longer than the quote plus three words, the quote's own unmatched words falling only at its
    front or its back (decision 47); (start, end) or (None, None)."""
    wanted = words_only(normalised(quote)[0])
    if len(wanted) < 4:
        return None, None
    ntext, back = normalised_unit(text, cache)
    words = word_runs(ntext)
    needed, best = max(4, int(WORDS_NEEDED * len(wanted) + 0.999)), None
    for at in range(len(words)):
        if words[at][0] not in wanted:
            continue
        window = [w[0] for w in words[at:at + len(wanted) + 3]]
        matched, first, last, spanned = in_order(wanted, window)
        if matched >= needed and spanned == matched and (best is None or (matched, first - last) > (best[0], best[1] - best[2])):
            best = (matched, at + first, at + last)
    if best is None:
        return None, None
    return back[words[best[1]][1]], back[words[best[2]][2] - 1] + 1


def surface_spans(text, surface, cache):
    """Every whole-word occurrence of a surface form in the unit, as offsets into the original
    text, found on the normalised copy so case and quotes do not matter."""
    nsurface, _ = normalised(surface or "")
    if not nsurface:
        return []
    ntext, back = normalised_unit(text, cache)
    spans, i = [], ntext.find(nsurface)
    while i >= 0:
        j = i + len(nsurface)
        before = ntext[i - 1] if i > 0 else " "
        after = ntext[j] if j < len(ntext) else " "
        if not is_word_char(before) and not is_word_char(after):
            spans.append((back[i], back[j - 1] + 1))
        i = ntext.find(nsurface, i + 1)
    return spans


def locate(text, quote, cache=None):
    """(start, end, how) with offsets into `text`, or (None, None, why). Every path stores a
    verbatim slice of the document; `words` only differs in how it FINDS one, and whether that
    passage states the fact is the support check's question, not the gate's. A quote written with
    an ellipsis is refused rather than stitched: the span between its pieces holds text the model
    never cited (ruling of 09-08)."""
    cache = {} if cache is None else cache
    written = (quote or "").strip()
    start, end, how = find_exact_or_normalised(text, written, cache)
    if start is not None:
        return start, end, how
    bare = unwrapped(written)
    if bare and bare != written:
        spans = surface_spans(text, bare, cache)
        if spans:
            return spans[0][0], spans[0][1], "unwrapped"
    start, end = words_hit(text, bare, cache)
    if start is not None:
        return start, end, "words"
    return None, None, how


# Block 5: the prompts.

ENTITY_SCHEMA = {"type": "object", "required": ["entities"], "properties": {"entities": {"type": "array", "items": {
    "type": "object", "required": ["name", "named", "kind", "surface_forms"], "properties": {
        "name": {"type": "string"}, "named": {"type": "boolean"}, "kind": {"type": "string"},
        "surface_forms": {"type": "array", "items": {"type": "string"}},
        "salience": {"type": ["string", "null"]}}}}}}

FACT_SCHEMA = {"type": "object", "required": ["facts"], "properties": {"facts": {"type": "array", "items": {
    "type": "object", "required": ["subject", "predicate", "object", "quote"], "properties": {
        "subject": {"type": "string"}, "predicate": {"type": "string"}, "object": {"type": "string"},
        "qualifiers": {"type": ["string", "null"]}, "quote": {"type": "string"},
        "valid_from": {"type": ["string", "null"]}}}}}}

CELLS_SCHEMA = {"type": "object", "required": ["summary", "cells"], "properties": {
    "summary": {"type": "string"},
    "cells": {"type": "array", "items": {"type": "object", "required": ["entity", "text"], "properties": {
        "entity": {"type": "string"}, "text": {"type": "string"}}}}}}

JUDGE_SCHEMA = {"type": "object", "required": ["verdicts"], "properties": {"verdicts": {"type": "array", "items": {
    "type": "object", "required": ["pair", "verdict"], "properties": {
        "pair": {"type": ["integer", "string"]}, "verdict": {"type": "string", "enum": ["same", "different", "unsure"]},
        "reason": {"type": "string"}}}}}}

FOLD_SCHEMA = {"type": "object", "required": ["summary"], "properties": {"summary": {"type": "string"}}}
ENTITY_ABSTRACT_SCHEMA = {"type": "object", "required": ["summary", "kind"], "properties": {
    "summary": {"type": "string"}, "kind": {"type": "string"}}}

TRIAGE_SCHEMA = {"type": "object", "required": ["exclude"], "properties": {"exclude": {"type": "array", "items": {
    "type": "object", "required": ["kind", "reason"], "properties": {"kind": {"type": "string"}, "reason": {"type": "string"}}}}}}

# only the reply's outer shape: each item is read on its own below, so one malformed entry costs
# one fact rather than the batch
SUPPORT_SCHEMA = {"type": "object", "required": ["unsupported"], "properties": {"unsupported": {"type": "array"}}}
CORRECT_SCHEMA = {"type": "object", "required": ["corrections"], "properties": {"corrections": {"type": "array"}}}
ADJUDICATE_SCHEMA = {"type": "object", "required": ["facts", "attributes", "contradictions"], "properties": {
    "unsupported": {"type": "array"},
    "facts": {"type": "array", "items": {"type": "object", "required": ["predicate", "object", "from"], "properties": {
        "predicate": {"type": "string"}, "object": {"type": "string"}, "qualifiers": {"type": ["string", "null"]},
        "from": {"type": "array"}}}},
    "attributes": {"type": "array", "items": {"type": "object", "required": ["attribute", "value", "from"], "properties": {
        "attribute": {"type": "string"}, "value": {"type": ["string", "null"]}, "from": {"type": "array"}}}},
    "contradictions": {"type": "array", "items": {"type": "object", "required": ["note", "from"], "properties": {
        "note": {"type": "string"}, "from": {"type": "array"},
        "holds": {"type": ["integer", "string", "null"]}, "because": {"type": ["string", "null"]}}}}}}

QUOTE_RULE = ("a passage states a fact when it carries the claim itself, in whatever words the document uses:"
              " it need not repeat the fact's wording, the subject may be a pronoun or a shorter form, and a table row,"
              " a heading or a caption states what it lists")


def triage_prompt(doc, kinds):
    """kinds: {kind: [(position, label, words, first line), ...]} for every unit."""
    lines = []
    for kind, units in kinds.items():
        lines.append(f"KIND {kind}: {len(units)} unit(s)")
        for position, label, words, first in units:
            lines.append(f"  unit {position} ({label[:40]}, {words:,} words): {first}")
        lines.append("")
    return f"""We are building the record of a work: the entities it is about and the facts it states about them, read from its text one unit at a time. Text that is not the work itself, such as publishing boilerplate, a license, a dedication, a table of contents, a reference list, an index, or an appendix of apparatus, would only pollute that record and should not be read at all.

THE DOCUMENT: {doc.get('title') or doc['source_uri']}, by {doc.get('author') or 'an unknown author'}; source class {doc.get('source_class')}; dated {doc.get('occurred_at') or 'unknown'}; {len(doc['units'])} units in all.

Its units, grouped by the kind the splitter gave them, each with its first line:

{chr(10).join(lines)}
Which kinds, if any, should be left out entirely? A kind is left out whole, so keep a kind in when any of its units is part of the work (an abstract, or an introduction by the author, for instance). Return JSON {{"exclude": [{{"kind", "reason"}}]}}; an empty list means read everything."""


def entity_prompt(unit):
    return f"""TEXT ({unit['label']}):
{unit['text']}

Above is one unit of a longer document. Identify the entities it involves: each person, group, place, thing, event, or topic that acts, is acted upon, or is discussed in its own right, plus any named person, place, group, or thing, however briefly mentioned. Parts, components, and possessions of a listed entity are not entities; they belong inside that entity's facts.

Return JSON {{"entities": [{{"name", "named", "kind", "salience", "surface_forms"}}]}} where:
- name: for a named entity, the fullest name the text uses; for an unnamed one, a head word plus a parenthetical anchoring it to a named entity, like "car (Sam's car)"
- named: true if the text gives it a proper name
- kind: determine the kind classification of this entity, as one lowercase word; examples of kind include but are not limited to person, group, place, object, topic, event
- salience: "major" only if it would appear in a two-sentence summary of this text, else "minor"
- surface_forms: every distinct verbatim string the text uses to refer to it, copied exactly, bare pronouns excluded; a string that refers to two different entities in this text is listed under only one of them"""


def fact_prompt(unit, names, majors):
    return f"""TEXT ({unit['label']}):
{unit['text']}

Above is one unit of a longer document; below, the entities identified in it. For each entity, distill every durable fact the text states about it: what it is, its attributes, its states, its situation, its parts and possessions, its relationships to the other listed entities. Not moment-to-moment actions or passing remarks; a lasting disposition, habit, or position counts.

Return JSON {{"facts": [{{"subject", "predicate", "object", "qualifiers", "quote", "valid_from"}}]}} where:
- subject: a name from ENTITIES, exactly as written
- predicate: a lowercase_snake_case relation in the present tense, named the way the text gives it; use is_a for what kind of thing the subject is
- object: another entity's name exactly as written when the fact relates two entities, else a short literal value that does not repeat the predicate; never a bare true or false
- qualifiers: one short phrase for role, manner or condition, as a string, else null; never an object
- quote: one continuous verbatim passage of the text that STATES the fact, copied exactly as it appears, punctuation and all, with nothing skipped; never use an ellipsis. {QUOTE_RULE}. Quote enough to carry the claim: for a table value, quote the heading it sits under as well as the value
- valid_from: an ISO date (YYYY, YYYY-MM or YYYY-MM-DD) only when the quote itself states when the fact began; otherwise null. Never infer a date.
- each fact is atomic: one attribute or one relationship, with a bare value rather than a phrase
- a relationship between a major entity and a minor one is stated once, under the major entity; only between two major entities may it be stated from both sides

ENTITIES: {", ".join(names)}
MAJOR: {", ".join(majors)}"""


def cells_prompt(unit, names):
    return f"""TEXT ({unit['label']}):
{unit['text']}

Above is one unit of a longer document. Write:
1. "summary": the unit in 3-5 concrete sentences, naming who and what it concerns.
2. "cells": for each entity below, 1-3 sentences in third person on what it does, what happens to it, or what is learned about it in this unit, written so it can be appended to that entity's running record.
Use only what the text says. Use no name that does not appear in the text.

Return JSON {{"summary": "...", "cells": [{{"entity", "text"}}]}}

ENTITIES: {", ".join(names)}"""


JUDGE_PROMPT = """Each PAIR below names two entity clusters built from different units of one document by their numbers in the DOSSIERS list. Decide for each pair whether the two describe the SAME individual thing. Weigh all the evidence: shared names and forms, what each is said to be, its facts, and above all who and what it relates to; a fact stating that one is the other is near-decisive. Kind labels are per-unit guesses and often differ for the same individual, so never decide on them alone. Answer unsure only when the evidence genuinely cannot settle it.

Return JSON {"verdicts": [{"pair": n, "verdict": "same" | "different" | "unsure", "reason": "one sentence"}]}
"""


def fold_prompt(what, children, limit):
    return f"""Below are the records of {what}, in reading order. Write one summary of the whole in at most {limit} words: what it is, who and what matter most, and how it unfolds from beginning to end. Ground every statement only in these records; use no outside knowledge and no name that does not appear below.

Return JSON {{"summary": "..."}}

RECORDS:
{chr(10).join(children)}"""


def entity_abstract_prompt(name, kinds, children, limit):
    """The entity's own abstract, and the one kind its merged instances settle on. The units were
    read apart and can name a kind differently; the document decides once, here."""
    return f"""Below are the records of one entity, {name}, in reading order. Reading the units one
at a time, we called it {', '.join(kinds)}.

Write one summary of the whole in at most {limit} words: what it is, what matters most about it, and
how it unfolds from beginning to end. Ground every statement only in these records; use no outside
knowledge and no name that does not appear below.

Then determine the kind classification of this entity, as one lowercase word; examples of kind
include but are not limited to person, group, place, object, topic, event.

Return JSON {{"summary": "...", "kind": "..."}}

RECORDS:
{chr(10).join(children)}"""


def adjudicate_prompt(name, kinds, facts, cells):
    return f"""Below is everything one document says about one entity, {name} ({', '.join(kinds)}): its facts, numbered, each with the unit it came from and the words it rests on, then its narrative cells in reading order. The units were read one at a time, so the facts repeat, overlap and sometimes disagree, and some are stated from the side of a lesser thing (marked inverse: the entity is the object of that statement).

Write the entity's consolidated record:
- "facts": each durable relationship or fact stated once, with "predicate" (lowercase_snake_case, present tense, as the listed facts name it), "object" (a string), "qualifiers" (one short phrase for role, manner or condition, as a string, else null; never an object), and "from": the numbers of every listed fact it is drawn from. A fact drawn from nothing listed is not allowed.
- "attributes": what the entity is, has or is like, as "attribute", "value" (or null when the attribute stands on its own) and "from", folding the lesser things named in the facts into the entity itself: a house that has a cellar has the attribute cellar, not a relationship to one.
- "contradictions": where listed facts disagree, a one-sentence "note" and the "from" numbers. This document is a snapshot with an end state, so say which of them holds at the END of it: "holds", the number of that one fact, and "because", one sentence saying how you know. Use null for "holds" when the document genuinely does not settle it. Both facts are kept either way; you are dating them, not deleting one.
- "unsupported": the numbers of listed facts whose own passage does not state them (a loose citation that says something else, or only part of it); draw on none of these.

Return JSON {{"facts": [...], "attributes": [...], "contradictions": [...], "unsupported": [...]}}

FACTS:
{chr(10).join(facts)}

CELLS:
{chr(10).join(cells) or '(none)'}"""


def support_prompt(facts):
    return f"""Below are statements one document makes, numbered, each with the passage it rests on.

Return JSON {{"unsupported": [numbers]}}: the numbers of the facts whose own passage does not state them (a loose citation that says something else, or only part of it).

{QUOTE_RULE}. A bare value is the usual near miss: a number quoted without the heading or label that names what it measures carries the figure but not the claim, and does not state it. Only call a fact unsupported when its passage genuinely does not carry the claim. Return an empty list when every passage states its fact.

FACTS:
{chr(10).join(facts)}"""


def correct_prompt(facts):
    return f"""Below are statements one document makes, numbered, each with the passage it rests on. An earlier and cheaper check suspected the passage does not state the statement. That check is often wrong, and this is the second look: decide each one on the passage in front of you.

{QUOTE_RULE}.

Answer for EVERY statement, with a "verdict":
- "stands": the passage does state the statement as written. This is the right answer whenever the claim is there, even if the passage says it in other words or says more besides.
- "corrected": the passage states something about the same subject, but not this. Give the "predicate" (lowercase_snake_case, present tense) and "object" it does state, with "qualifiers" or null. Keep the subject. The object is another entity's name exactly as the passage writes it, or a short value in the passage's own words, never in snake_case; the qualifiers are one short phrase or null, never a remark about the passage.
- "drop": the passage says nothing durable about that subject at all.

Return JSON {{"corrections": [{{"number", "verdict", "predicate", "object", "qualifiers"}}]}}, where "number" is the number of the statement you are answering, as it is printed below.

STATEMENTS:
{chr(10).join(facts)}"""


SESSION_SCHEMA = {"type": "object", "required": ["summary", "facts"],
                  "properties": {"summary": {"type": "string"}, "facts": {"type": "array"}}}
SESSION_WINDOW = 40000                        # characters of chat read in one call; a longer session is read in stretches


def session_prompt(turns_text):
    return f"""TEXT (a conversation between a user and an assistant; each turn opens with its SESSION ... TURN n line):
{turns_text}

Above is one conversation, or a stretch of one. The record is the user's memory. Record two kinds of fact, and nothing else:
- From the user's turns: what the user says about themselves, the people and things in their life, and their plans, preferences and decisions. In addition, for every sentence in which the user states a detail about themselves, their life, or the people and things in it, record one more fact with subject user, predicate stated, the whole sentence in the user's own words as its object, and the whole sentence as its quote; for these facts only, the object is that sentence rather than a bare value. A question or request to the assistant is not a detail, though a detail stated inside one is.
- From the assistant's turns: each specific name, number, amount, ratio, step or option the assistant gives this user, with the thing it is about as the subject. No descriptions or attributes of things, no definitions, nothing said in general.

Return JSON {{"summary": "...", "facts": [{{"turn", "subject", "predicate", "object", "qualifiers", "quote", "valid_from"}}]}} where:
- summary: the conversation in 3-5 concrete sentences, naming what the user said about themselves
- turn: the number in the TURN line of the turn the fact comes from
- subject: user for what the user says of themselves; otherwise the thing the fact is about, named as that turn names it
- predicate: a lowercase_snake_case relation in the present tense, named the way the text gives it
- object: a short literal value that does not repeat the predicate, or the name of another subject; never a bare true or false
- qualifiers: one short phrase for role, manner or condition, as a string, else null; never an object
- quote: one continuous verbatim passage of that turn that STATES the fact, copied exactly as it appears, punctuation and all, with nothing skipped; never use an ellipsis. {QUOTE_RULE}
- valid_from: an ISO date (YYYY, YYYY-MM or YYYY-MM-DD) only when the quote itself states when the fact began; otherwise null. Never infer a date.
- each fact other than a stated fact is atomic: one attribute or one relationship"""


SALIENCE_SCHEMA = {"type": "object", "required": ["entities"], "properties": {"entities": {"type": "array"}}}


def salience_prompt(summary, listing):
    return f"""Below is one conversation between a user and an assistant, as its summary and the facts read from it, grouped under the entity each fact is about. The record is the user's memory.

For each entity, give its kind and its salience:
- kind: one lowercase word for what sort of thing it is, such as person, place, organisation, store, product, work, event or project; never thing
- salience: "major" for something worth finding again in a later conversation: a named person, place, organisation, store, product, work, event or project, or a specific thing the user owns, plans, attends or returns to; "minor" for the scaffolding of this one conversation: a category, a section of the assistant's answer, one option among several, a step in a list, an abstract topic. When in doubt, minor.

Return JSON {{"entities": [{{"name", "kind", "salience"}}]}}, one for each entity below, its name exactly as written.

SUMMARY: {summary}

ENTITIES:
{chr(10).join(listing)}"""


# Block 6: derive one unit.


def doc_tag(doc):
    """The short form of the extractor's document id that prefixes every id this notebook mints."""
    return doc["doc_id"][:8]


def fact_line(f):
    """One fact as 'subject predicate object [qualifiers]'."""
    return f"{f['subject']} {f['predicate']} {f['object']}" + (f" [{f['qualifiers']}]" if f["qualifiers"] else "")


def quoted(f):
    """A fact's quote on one line, in the quotation marks the prompts print it in."""
    return f"(\"{' '.join(f['quote'].split())}\")"


def author_at(doc, offset):
    """The voice of an offset: the author of the piece holding it, else the document's."""
    for p in doc["pieces"]:
        if p["start"] <= offset < p["end"]:
            return p["author"] or doc.get("author")
    return doc.get("author")


def stated_date(value, quote):
    """An ISO date the model claims the quote states, kept only when its year is in the quote."""
    if not isinstance(value, str):
        return None
    value = value.strip()
    for shape in ("%Y", "%Y-%m", "%Y-%m-%d"):
        try:
            datetime.strptime(value, shape)
            return value if value[:4] in quote else None
        except ValueError:
            pass
    return None


def listed_names(names):
    """{loose form: listed name} for every name whose loose form is its own, so "the Scarecrow"
    finds "The Scarecrow" but a form two names share finds nothing."""
    loose = tally(loose_name(n) for n in names)
    return {loose_name(n): n for n in names if loose[loose_name(n)] == 1}


def drop_repeated_stated(facts):
    """(kept, repeated): a "stated" fact whose span is another kept fact's span is repeated;
    every other fact is kept, in order."""
    others = {(f["quote_start"], f["quote_end"]) for f in facts if f["predicate"] != "stated"}
    kept, repeated = [], []
    for f in facts:
        if f["predicate"] == "stated" and (f["quote_start"], f["quote_end"]) in others:
            repeated.append(f)
        else:
            kept.append(f)
    return kept, repeated


def unit_entities(unit, ctx, cache):
    """(entities, dropped): the entities the model names in the unit, each kept only with a surface
    form found in the unit text; when two claim the same occurrence, the first one listed keeps it."""
    reply = generate(entity_prompt(unit), ENTITY_SCHEMA, "entities", ctx=ctx)
    entities, dropped, claimed = [], [], set()      # claimed: every (start, end) an earlier entity got
    for e in (reply or {}).get("entities", []):
        name = " ".join(e["name"].split())
        if not name or name in {x["name"] for x in entities}:
            continue
        forms, spans, found_any = [], [], False
        for surface in dict.fromkeys([s for s in e["surface_forms"] if isinstance(s, str)] + [name]):
            hits = surface_spans(unit["text"], surface, cache)
            found_any = found_any or bool(hits)
            free = [span for span in hits if span not in claimed and span not in spans]
            if free:
                forms.append(surface)
                spans.extend(free)
        if not spans:
            dropped.append({"name": name, "category": "span_claimed" if found_any else "no_surface_form",
                            "why": "every span already claimed by an earlier entity" if found_any else "no surface form in unit",
                            "forms": e["surface_forms"][:5]})
            continue
        claimed.update(spans)
        entities.append({"name": name, "named": bool(e["named"]), "kind": str(e["kind"]).lower(),
                         "major": str(e.get("salience") or "").strip().casefold() == "major", "forms": forms, "mentions": len(spans)})
    return entities, dropped


def unit_facts(doc, unit, names, majors, listed, ctx, cache):
    """(facts, rejected): the facts the model states about the unit's entities, each kept only if its
    quote is located in the unit. A subject or object written loosely (case, a leading article) is
    the listed entity."""
    text, base, tag = unit["text"], unit["start"], doc_tag(doc)
    reply = generate(fact_prompt(unit, names, majors), FACT_SCHEMA, "facts", ctx=ctx)
    facts, rejected, seen = [], [], set()
    for f in (reply or {}).get("facts", []):
        written = str(f["subject"]).strip()
        subject = written if written in names else listed.get(loose_name(written))
        predicate = snake_case(f["predicate"]) or "related_to"
        obj = str(f["object"]).strip()
        if obj not in names and any(ch.isupper() for ch in obj):
            obj = listed.get(loose_name(obj), obj)
        rejection = {"subject": written, "predicate": predicate, "object": obj, "quote": f["quote"][:160]}
        start, end, how = locate(text, f["quote"], cache)
        if subject is None:
            rejection["category"] = "ambiguous_subject" if loose_name(written) in {loose_name(n) for n in names} else "unlisted_subject"
        elif norm(obj) == norm(subject):      # "Table 19 reports Table 19": the object says nothing
            rejection["category"] = "self_reference"
        elif start is None:
            rejection["category"] = how
        elif (subject, predicate, norm(obj)) in seen:
            rejection["category"] = "duplicate"
        else:
            seen.add((subject, predicate, norm(obj)))
            quote = text[start:end]
            facts.append({"fact_id": f"{tag}:u{unit['position']}:f{len(facts) + 1}",
                          "subject": subject, "predicate": predicate, "object": obj, "object_is_entity": obj in names,
                          "qualifiers": f.get("qualifiers") or None, "unit_id": unit["unit_id"], "quote": quote,
                          "quote_start": base + start, "quote_end": base + end, "matched_by": how,
                          "valid_from": stated_date(f.get("valid_from"), quote),
                          "author": author_at(doc, base + start), "tier": LUNA})
            continue
        rejected.append(rejection)
    facts, repeated = drop_repeated_stated(facts)
    rejected += [{"subject": f["subject"], "predicate": f["predicate"], "object": f["object"],
                  "quote": f["quote"][:160], "category": "duplicate"} for f in repeated]
    return facts, rejected


def unit_cells(unit, majors, listed, ctx):
    """(summary, cells): the unit in a few sentences, and a narrative cell for each of its majors
    (the model's own salience call)."""
    reply = generate(cells_prompt(unit, majors), CELLS_SCHEMA, "cells", ctx=ctx)
    if not reply:
        return None, []
    cells = []
    for c in reply["cells"]:
        written = str(c["entity"]).strip()
        entity = written if written in majors else listed.get(loose_name(written))
        if entity in majors and c["text"].strip():
            cells.append({"entity": entity, "text": " ".join(c["text"].split())})
    return " ".join(reply["summary"].split()), cells


def derive_unit(doc, unit, ctx):
    """One unit, read on its own: its entities, then its facts, then its cells, in one record."""
    cache = {}
    entities, dropped = unit_entities(unit, ctx, cache)
    rec = {"unit_id": unit["unit_id"], "position": unit["position"], "label": unit["label"], "kind": unit["kind"],
           "entities": entities, "dropped_entities": dropped, "facts": [], "rejected_facts": [],
           "summary": None, "cells": [], "empty": not entities}
    if not entities:
        return rec
    names = [e["name"] for e in entities]
    majors = [e["name"] for e in entities if e["major"]]
    listed = listed_names(names)
    rec["facts"], rec["rejected_facts"] = unit_facts(doc, unit, names, majors, listed, ctx, cache)
    rec["summary"], rec["cells"] = unit_cells(unit, majors, listed, ctx)
    rec["empty"] = not rec["facts"] and not rec["cells"]
    return rec


def session_windows(units):
    """The kept turns in reading order, cut into stretches of at most SESSION_WINDOW characters."""
    windows, current, size = [], [], 0
    for u in units:
        if current and size + len(u["text"]) > SESSION_WINDOW:
            windows.append(current)
            current, size = [], 0
        current.append(u)
        size += len(u["text"])
    if current:
        windows.append(current)
    return windows


def read_session(doc, units, ctx):
    """(records, summary): a chat session read in one Luna call per stretch of turns, each fact tied
    to its turn. A fact is kept only if its quote is located in that turn and its subject is the user,
    appears in that turn, or shares a word with it. One record per turn, the shape derive_unit gives, so the rest of
    the pipeline reads a chat like any document."""
    tag, by_turn = doc_tag(doc), {int(u["label"].split(" ")[3]): u for u in units}
    records = {u["unit_id"]: {"unit_id": u["unit_id"], "position": u["position"], "label": u["label"], "kind": u["kind"],
                              "entities": [], "dropped_entities": [], "facts": [], "rejected_facts": [],
                              "summary": None, "cells": [], "empty": True} for u in units}
    summaries, seen, caches = [], set(), {}
    for window in session_windows(units):
        prompt = session_prompt("".join(u["text"] for u in window))
        reply = generate(prompt, SESSION_SCHEMA, "session", model=LUNA, effort="medium", ctx=ctx)
        if not reply:
            continue
        summaries.append(" ".join(str(reply["summary"]).split()))
        for item in reply["facts"]:
            if not isinstance(item, dict) or not all(isinstance(item.get(k), str) for k in ("subject", "predicate", "object", "quote")):
                continue
            turn = item.get("turn")
            unit = by_turn.get(turn) if isinstance(turn, int) else None
            written, obj = item["subject"].strip(), item["object"].strip()
            predicate = snake_case(item["predicate"]) or "related_to"
            rejection = {"subject": written, "predicate": predicate, "object": obj, "quote": item["quote"][:160]}
            if unit is None:                          # a turn the session does not have
                rejection["category"] = "not_found"
                records[window[0]["unit_id"]]["rejected_facts"].append(rejection)
                continue
            rec, text = records[unit["unit_id"]], unit["text"]
            subject = "user" if written.casefold() == "user" else written
            start, end, how = locate(text, item["quote"], caches.setdefault(unit["unit_id"], {}))
            if subject != "user" and subject.casefold() not in text.casefold() and not name_words(subject) & name_words(text):
                rejection["category"] = "unlisted_subject"
            elif norm(obj) == norm(subject):
                rejection["category"] = "self_reference"
            elif start is None:
                rejection["category"] = how
            elif (unit["unit_id"], subject, predicate, norm(obj)) in seen:
                rejection["category"] = "duplicate"
            else:
                seen.add((unit["unit_id"], subject, predicate, norm(obj)))
                quote, qualifiers = text[start:end], item.get("qualifiers")
                qualifiers = " ".join(qualifiers.split()) or None if isinstance(qualifiers, str) else None
                rec["facts"].append({"fact_id": f"{tag}:u{unit['position']}:f{len(rec['facts']) + 1}",
                                     "subject": subject, "predicate": predicate, "object": obj, "object_is_entity": False,
                                     "qualifiers": qualifiers, "unit_id": unit["unit_id"], "quote": quote,
                                     "quote_start": unit["start"] + start, "quote_end": unit["start"] + end, "matched_by": how,
                                     "valid_from": stated_date(item.get("valid_from"), quote),
                                     "author": author_at(doc, unit["start"] + start), "tier": LUNA})
                continue
            rec["rejected_facts"].append(rejection)
    subjects = {f["subject"] for r in records.values() for f in r["facts"]}
    for rec in records.values():
        rec["facts"], repeated = drop_repeated_stated(rec["facts"])
        rec["rejected_facts"] += [{"subject": f["subject"], "predicate": f["predicate"], "object": f["object"],
                                   "quote": f["quote"][:160], "category": "duplicate"} for f in repeated]
        for f in rec["facts"]:
            f["object_is_entity"] = f["object"] in subjects
        rec["entities"] = [{"name": n, "named": True, "kind": "person" if n == "user" else None, "major": n == "user",
                            "forms": [n], "mentions": 1} for n in dict.fromkeys(f["subject"] for f in rec["facts"])]
        rec["empty"] = not rec["facts"]
    return [records[u["unit_id"]] for u in units], " ".join(summaries) or None


TIER = {"shared_surface": 1.0, "is_a_link": 0.85, "shared_word": 0.5}
PAIRS_PER_CALL = 10
SIMILAR_ENOUGH = 0.35                              # below this a pair is not worth a judge
MAX_TRIES = 5                                      # judged pairs a unit-local may take part in; the test set found 99.5% of its matches within 5, 98% within 3 (1.14)
EMBED_MODEL = "BAAI/bge-small-en-v1.5"             # the global layer's model
EMBEDDER = None
EMBED_LOCK = threading.Lock()


def fact_text(f):
    return f"{f['predicate']} {f['object']}" + (f" [{f['qualifiers']}]" if f["qualifiers"] else "")


def locals_of(records):
    """One record per entity per unit, with what the unit said about it."""
    out = []
    for rec in records:
        facts_of = {}
        for f in rec["facts"]:
            facts_of.setdefault(f["subject"], []).append(f)
        names_here = {e["name"] for e in rec["entities"]}
        for e in rec["entities"]:
            facts = facts_of.get(e["name"], [])
            out.append({"id": len(out), "ui": rec["position"], "unit_id": rec["unit_id"], "name": e["name"], "kind": e["kind"],
                        "named": e["named"], "major": e["major"], "forms": list(dict.fromkeys(e["forms"] + [e["name"]])),
                        "surfaces": {s.casefold() for s in e["forms"]} | {e["name"].casefold()},
                        "is_a": [f["object"] for f in facts if f["predicate"] == "is_a"], "facts": [fact_text(f) for f in facts],
                        "relations": [f"{f['predicate']} {f['object']}" for f in facts if f["object_is_entity"]],
                        "cooc": names_here - {e["name"]}, "n_facts": len(facts)})
    return out


def local_text(l):
    """What a unit-local is, as one line to embed: its name, its kind, and its facts in the unit."""
    return f"{l['name']} ({l['kind']}): " + "; ".join(l["facts"][:10])


def similarities(locals_):
    """The cosine of every pair of unit-locals, as a matrix indexed by their ids."""
    global EMBEDDER
    if not locals_:
        return numpy.zeros((0, 0), dtype=numpy.float32)
    texts = [local_text(l) for l in locals_]
    with EMBED_LOCK:
        if EMBEDDER is None:
            EMBEDDER = TextEmbedding(EMBED_MODEL)
        vectors = numpy.asarray(list(EMBEDDER.embed(texts, batch_size=256)), dtype=numpy.float32)
    lengths = numpy.linalg.norm(vectors, axis=1, keepdims=True)
    vectors = vectors / numpy.maximum(lengths, 1e-12)
    return vectors @ vectors.T


def anchored(x, y):
    """x is an unnamed thing anchored to y by its parenthetical ("car (Sam's car)" and "Sam"):
    not candidates for being the same thing."""
    name = x["name"]
    if not y["named"] or not name.endswith(")") or "(" not in name:
        return False
    head, inner = name[:-1].rsplit("(", 1)
    if norm(y["name"]) not in inner.casefold():
        return False
    return not (name_words(head) & name_words(y["name"])) and not (x["surfaces"] & y["surfaces"])


def candidate_reason(a, b):
    """Why two locals might be the same thing, or None. The vector is not a route (1.13): at a
    fixed floor a long, even text nominated nearly every pair (98,256 in one Greek volume)."""
    if a["surfaces"] & b["surfaces"]:
        return "shared_surface"
    if name_words(a["name"]) & name_words(b["name"]):
        return "shared_word"
    if any(x.casefold() in b["surfaces"] for x in a["is_a"]) or any(x.casefold() in a["surfaces"] for x in b["is_a"]):
        return "is_a_link"
    return None


def score_pair(a, b, reason, sims):
    """(cosine, co-occurrence, score): the queue's order within a tier is the cosine alone, and
    SIMILAR_ENOUGH cuts on it; a shared surface form counts as a perfect cosine. Co-occurrence is
    kept on the candidate row as a record, not scored (1.12): it rewards different things seen
    together, and the judge sees each side's neighbours in its dossier."""
    if reason == "shared_surface":
        cosine = 1.0
    else:
        cosine = max(0.0, float(sims[a["id"], b["id"]]))
    both = a["cooc"] | b["cooc"]
    cooc = len(a["cooc"] & b["cooc"]) / len(both) if both else 0.0
    return cosine, cooc, cosine


class Clusters:
    """Union-find over ids: every id starts alone, unite joins two groups, find gives the root."""

    def __init__(self, count):
        self.parent = list(range(count))

    def find(self, i):
        while self.parent[i] != i:
            self.parent[i] = self.parent[self.parent[i]]
            i = self.parent[i]
        return i

    def unite(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra

    def members(self, locals_):
        """{root: its locals}."""
        groups = {}
        for l in locals_:
            groups.setdefault(self.find(l["id"]), []).append(l)
        return groups


def ledger_row(locals_, a, b, verdict, how, evidence):
    return {"a": locals_[a]["name"], "a_unit": locals_[a]["ui"], "b": locals_[b]["name"], "b_unit": locals_[b]["ui"],
            "verdict": verdict, "how": how, "evidence": evidence}


def ineligible(members, ra, rb, ruled_apart):
    """Two clusters are never paired when they hold a local from one unit (that unit already
    listed them as two things) or a pair the judge ruled different (decisions 44 and 51)."""
    here, there = members.get(ra, []), members.get(rb, [])
    if {x["ui"] for x in here} & {y["ui"] for y in there}:
        return True
    return any(frozenset((x["id"], y["id"])) in ruled_apart for x in here for y in there)


def strongest_first(entry):
    """A scored pair's place in the queue: its tier, then its combined score, both descending."""
    return -entry[0], -entry[1]


def pair_up(locals_, clusters, ruled_apart, seen_pairs, sims, tries):
    """One round of the clustering: every entity still in consideration is scored against every
    other, the pairs at or above SIMILAR_ENOUGH are filtered by eligibility, and the strongest is
    taken with both its sides leaving consideration, until no eligible pair remains. A pair
    already judged and not merged is not a candidate, so its slot goes to the next-best one. A
    unit-local that has been in MAX_TRIES judged pairs is offered no more (1.14): pairs come
    strongest first, so its match, if it has one, has almost always come by then.
    (the pairs taken as (tier, combined, i, j, reason, scores), how many were eligible)."""
    members, scored = clusters.members(locals_), []
    for a in locals_:
        if tries[a["id"]] >= MAX_TRIES:
            continue
        for b in locals_[:a["id"]]:
            if tries[b["id"]] >= MAX_TRIES:
                continue
            ra, rb = clusters.find(a["id"]), clusters.find(b["id"])
            if ra == rb or not (a["major"] or b["major"]) or frozenset((ra, rb)) in seen_pairs:
                continue
            reason = candidate_reason(a, b)
            if reason is None or anchored(a, b) or anchored(b, a):
                continue
            scores = score_pair(a, b, reason, sims)
            if scores[-1] < SIMILAR_ENOUGH or ineligible(members, ra, rb, ruled_apart):
                continue
            scored.append((TIER[reason], scores[-1], b["id"], a["id"], reason, scores))
    scored.sort(key=strongest_first)
    taken, queue = set(), []
    for entry in scored:
        ra, rb = clusters.find(entry[2]), clusters.find(entry[3])
        if ra not in taken and rb not in taken:        # both sides leave consideration for this round
            taken.update((ra, rb))
            queue.append(entry)
    return queue, len(scored)


def dossier(members):
    """What a cluster is, for the judge."""
    return "\n".join([
        f"names: {', '.join(sorted({l['name'] for l in members}))}",
        f"forms: {', '.join(sorted({s for l in members for s in l['surfaces']})[:12])}",
        f"kinds: {', '.join(sorted({l['kind'] for l in members}))}",
        f"is: {', '.join(sorted({x for l in members for x in l['is_a']})[:6]) or '(nothing stated)'}",
        f"facts: {'; '.join(sorted({x for l in members for x in l['facts']})[:10]) or '(none)'}",
        f"relations: {'; '.join(sorted({x for l in members for x in l['relations']})[:10]) or '(none)'}",
        f"with: {', '.join(sorted({n for l in members for n in l['cooc']})[:10]) or '(nothing)'}",
        f"units: {', '.join(str(u) for u in sorted({l['ui'] for l in members}))}"])


def judge(batch, locals_, clusters, ctx):
    """One Terra call over up to PAIRS_PER_CALL pairs of cluster roots, every dossier sent once;
    ({pair number: (verdict, reason)} in batch order, how many numbers were out of range)."""
    roots = sorted({r for pair in batch for r in pair})
    number = {r: n for n, r in enumerate(roots, 1)}
    members = clusters.members(locals_)
    dossiers = "\n\n".join(f"[{number[r]}]\n{dossier(members[r])}" for r in roots)
    pairs = "\n".join(f"PAIR {n}: [{number[a]}] and [{number[b]}]" for n, (a, b) in enumerate(batch, 1))
    prompt = JUDGE_PROMPT + "\nDOSSIERS\n" + dossiers + "\n\nPAIRS\n" + pairs
    reply = generate(prompt, JUDGE_SCHEMA, "judge", model=TERRA, effort="medium", ctx=ctx)
    verdicts, misnumbered = {}, 0
    for v in (reply or {}).get("verdicts", []):
        numbered = valid_numbers([v.get("pair")], len(batch))
        if numbered:
            verdicts[numbered[0] - 1] = (v["verdict"], v.get("reason", ""))
        else:
            misnumbered += 1
    return verdicts, misnumbered


def valid_numbers(numbers, n):
    """The numbers a reply points at, as distinct integers within 1..n."""
    good = []
    for x in numbers if isinstance(numbers, list) else []:
        if isinstance(x, str) and x.strip().isdigit():
            x = int(x)
        if isinstance(x, int) and not isinstance(x, bool) and 1 <= x <= n and x not in good:
            good.append(x)
    return good


def reconcile(records, ctx, watch=False):
    """The document's entities from its unit-locals: (entities, ledger, candidates, stats)."""
    locals_ = locals_of(records)
    sims = similarities(locals_)
    clusters = Clusters(len(locals_))
    ledger, candidates, ruled_apart = [], [], set()

    # 1. the same proper name and kind, nothing in their is_a conflicting: one entity, no judge
    first_named = {}
    for l in locals_:
        if not l["named"]:
            continue
        first = first_named.setdefault((norm(l["name"]), l["kind"]), l)
        if first is l:
            continue
        if first["is_a"] and l["is_a"] and not set(first["is_a"]) & set(l["is_a"]):
            ledger.append(ledger_row(locals_, first["id"], l["id"], "unsure", "same_name_conflicting_is_a",
                                     f"both named {l['name']!r} but {first['is_a'][:2]} against {l['is_a'][:2]}: the judge decides"))
        else:
            clusters.unite(first["id"], l["id"])
            ledger.append(ledger_row(locals_, first["id"], l["id"], "same", "same_name", f"both named {l['name']!r}, both {l['kind']}"))

    # 2. the judge over a batch: same unites, different stays apart, unsure waits for the last
    #    look. The "different" verdicts are applied first, so the batch is order-independent: a
    #    "different" is a constraint and a "same" is a merge, and in batch order two earlier
    #    "same" verdicts could unite the two sides a later "different" ruled apart.
    apart, deferred = [], []
    stats = {"locals": len(locals_), "candidate_pairs": 0, "judged_pairs": 0, "judge_calls": 0, "judge_rounds": 0, "judge_misnumbered": 0}

    def decide(batch, final):
        verdicts, misnumbered = judge(batch, locals_, clusters, ctx)
        stats["judge_calls"] += 1
        stats["judged_pairs"] += len(batch)
        stats["judge_misnumbered"] += misnumbered
        rank = {"different": 0, "same": 1, "unsure": 2}
        answered = [(n, ra, rb, *verdicts.get(n, ("unsure", "no verdict returned"))) for n, (ra, rb) in enumerate(batch)]

        def differents_first(answer):
            return rank.get(answer[3], 2), answer[0]

        for n, ra, rb, verdict, reason in sorted(answered, key=differents_first):
            how = "judged again" if final else "judged"
            if verdict == "same" and ineligible(clusters.members(locals_), clusters.find(ra), clusters.find(rb), ruled_apart):
                # the pairing rules should prevent this, yet it fired once in the run of 09-11
                how, reason = "refused", reason + "; would join locals a unit kept apart or the judge ruled different"
                apart.append((ra, rb))
                ruled_apart.add(frozenset((ra, rb)))
            elif verdict == "same":
                clusters.unite(ra, rb)
            elif verdict == "different" or final:
                apart.append((ra, rb))
                ruled_apart.add(frozenset((ra, rb)))
            else:
                deferred.append((ra, rb))
            ledger.append(ledger_row(locals_, ra, rb, verdict, how, reason))

    def judge_all(pairs, final):
        k = 0
        while k < len(pairs):
            settled = {frozenset((clusters.find(x), clusters.find(y))) for x, y in apart + deferred}
            batch, keys = [], set()
            while k < len(pairs) and len(batch) < PAIRS_PER_CALL:
                ra, rb = clusters.find(pairs[k][0]), clusters.find(pairs[k][1])
                k += 1
                key = frozenset((ra, rb))
                if ra != rb and key not in keys and key not in settled:
                    batch.append((ra, rb))
                    keys.add(key)
            if batch:
                decide(batch, final)
                if watch and stats["judge_calls"] % 5 == 0:
                    print(f"    judge call {stats['judge_calls']}: {k} of {len(pairs)} pairs seen, ${spend()[0]:.2f} spent this session")

    # 3. round after round, each pairing off the entities still in consideration; the merges of
    #    one round cannot conflict, since no entity is in two of its pairs. Stop when a round
    #    queues nothing, which is when nothing eligible is left above the threshold.
    seen_pairs = set()
    tries = [0] * len(locals_)
    while True:
        queue, eligible = pair_up(locals_, clusters, ruled_apart, seen_pairs, sims, tries)
        if not queue:
            break
        stats["judge_rounds"] += 1
        stats["candidate_pairs"] += len(queue)
        fresh = []
        for tier, combined, i, j, reason, (cosine, cooc, _) in queue:
            seen_pairs.add(frozenset((clusters.find(i), clusters.find(j))))
            tries[i] += 1
            tries[j] += 1
            fresh.append((i, j))
            candidates.append({"a": locals_[i]["name"], "a_unit": locals_[i]["ui"], "b": locals_[j]["name"], "b_unit": locals_[j]["ui"],
                               "round": stats["judge_rounds"], "tier": tier, "reason": reason, "cosine": round(cosine, 3),
                               "cooc_score": round(cooc, 3), "combined": round(combined, 3)})
        if watch:
            print(f"judge round {stats['judge_rounds']}: {eligible} eligible pairs, {len(fresh)} taken (one to an entity),"
                  f" {PAIRS_PER_CALL} a call")
        judge_all(fresh, final=False)

    # 4. the deferred pairs' last look against the finished clusters
    last_look, deferred = list(deferred), []
    judge_all(last_look, final=True)
    return cluster_entities(locals_, clusters), ledger, candidates, stats


def canonical_name(counts):
    """The most used of a cluster's names, the longest on a tie, the first seen on a full tie."""
    best = None
    for name in counts:
        if best is None or (counts[name], len(name)) > (counts[best], len(best)):
            best = name
    return best


def cluster_entities(locals_, clusters):
    """One document entity per cluster, numbered in order of first appearance: its canonical name
    (the most used proper name, the longest on a tie), its names, forms, units and facts, and
    where each form first appeared."""
    entities = []
    for index, members in enumerate(clusters.members(locals_).values()):
        named = [l for l in members if l["named"]] or members
        counts = tally(l["name"] for l in named)
        first_unit_of, unit_ids = {}, list(dict.fromkeys(l["unit_id"] for l in members))
        for l in members:
            for form in l["forms"]:
                first_unit_of.setdefault(form, l["unit_id"])
        kinds = tally(l["kind"] for l in members)
        entities.append({"index": index, "name": canonical_name(counts),
                         "kinds": [k for n, k in sorted((-n, k) for k, n in kinds.items())], "named": any(l["named"] for l in members),
                         "major": any(l["major"] for l in members),      # major in some unit: a major of the document (ruling of 09-07)
                         "units": sorted({l["ui"] for l in members}), "unit_ids": unit_ids,
                         "names": sorted({l["name"] for l in members}), "surfaces": sorted({s for l in members for s in l["surfaces"]}),
                         "first_unit_of": first_unit_of, "members": [(l["ui"], l["name"]) for l in members],
                         "n_facts": sum(l["n_facts"] for l in members), "is_a": sorted({x for l in members for x in l["is_a"]})})
    return entities


def session_entities(records):
    """(entities, ledger, stats) for a chat: one entity per name its reading used. The same name in
    two turns is one entity, with no judge, since one reply named them all."""
    locals_ = locals_of(records)
    clusters, first, ledger = Clusters(len(locals_)), {}, []
    for l in locals_:
        earlier = first.setdefault(norm(l["name"]), l)
        if earlier is not l:
            clusters.unite(earlier["id"], l["id"])
            ledger.append(ledger_row(locals_, earlier["id"], l["id"], "same", "same_name", f"both named {l['name']!r} by one reading"))
    stats = {"locals": len(locals_), "candidate_pairs": 0, "judged_pairs": 0, "judge_calls": 0, "judge_rounds": 0, "judge_misnumbered": 0}
    return cluster_entities(locals_, clusters), ledger, stats


def mark_salience(records, summary, ctx):
    """A chat's entities, after the reading: one Luna call gives each a kind and a salience, with
    the summary and every fact about it in view. A kind of thing is refused and left null; an entity
    the reply leaves out is minor; the user stays a major person. Returns the names whose kind was
    refused."""
    facts_of = {}
    for r in records:
        for f in r["facts"]:
            if f["subject"] != "user":
                facts_of.setdefault(f["subject"], []).append(f)
    if not facts_of:
        return []
    listing = []
    for name, facts in facts_of.items():
        listing.append(name)
        listing += [f"  - {fact_text(f)} {quoted(f)}" for f in facts]
    reply = generate(salience_prompt(summary or "(none)", listing), SALIENCE_SCHEMA, "salience", model=LUNA, ctx=ctx)
    marks = {}
    for item in (reply or {}).get("entities", []):
        if isinstance(item, dict) and isinstance(item.get("name"), str):
            marks.setdefault(norm(item["name"]), item)
    refused = set()
    for r in records:
        for e in r["entities"]:
            if e["name"] == "user":
                continue
            item = marks.get(norm(e["name"]), {})
            kind = str(item.get("kind") or "").strip().casefold()
            if kind == "thing":
                refused.add(e["name"])
            e["kind"] = kind if kind and kind != "thing" else None
            e["major"] = str(item.get("salience") or "").strip().casefold() == "major"
    return sorted(refused)


# Block 8: fold the document, adjudicate its majors, and check the facts against their passages.
ADJUDICATE_MIN_FACTS = 4                      # fewer than this: nothing to consolidate
VERIFY_BATCH = 60                             # facts to a support or correction call


def empty_turn(doc, unit):
    """True for a chat turn with nothing said in it: its opening line, the speaker's "role:",
    then only blanks or a zero-width space. The 1.7 export has 55, in 48 sessions. It is not a
    unit to read, so no call is spent on it."""
    if unit["kind"] not in ("user", "assistant"):
        return False
    text = doc["text"][unit["start"]:unit["end"]]
    said = text.split("\n", 1)[1] if "\n" in text else ""
    said = said.split(":", 1)[1] if ":" in said else said
    return said.replace("\N{ZERO WIDTH SPACE}", "").strip() == ""


def one_reading(doc):
    """True when setting the boilerplate and the empty turns aside leaves a single unit to read.
    Such a document has nothing to merge, so it takes the short path (ruling of 09-07)."""
    return sum(1 for u in doc["units"] if u["kind"] not in BOILERPLATE and not empty_turn(doc, u)) == 1


def summarise(what, children, ctx, stage="fold", model=TERRA):
    """(summary, the word limit it was asked for); the summary None when the model did not answer."""
    limit = min(400, max(20, sum(word_count(c) for c in children) // 2))
    reply = generate(fold_prompt(what, children, limit), FOLD_SCHEMA, stage, model=model, ctx=ctx)
    return (" ".join(reply["summary"].split()) if reply else None), limit


def fold_document(records, entities, ctx, light=False, chat=False):
    """The abstract, the majors and minors, each major's cells and its abstract."""
    out = {"abstract": None, "majors": [], "minors": [], "entity_abstracts": [], "demoted": [], "cells_of": {}}
    summarised = [r for r in records if r["summary"]]
    if len(summarised) == 1:                      # one summarised unit: its summary is the abstract, no call
        out["abstract"] = {"text": summarised[0]["summary"], "limit": None, "tier": LUNA}
    elif summarised:
        text, limit = summarise("one document", [f"[{r['label']}] {r['summary']}" for r in summarised], ctx)
        if text:
            out["abstract"] = {"text": text, "limit": limit, "tier": TERRA}

    # each major's cells and facts, by entity index (two clusters may share a name)
    member_of = {(ui, local_name): e["index"] for e in entities for ui, local_name in e["members"]}
    cells_of, facts_of = {}, {}
    for r in records:
        for c in r["cells"]:
            if (r["position"], c["entity"]) in member_of:
                cells_of.setdefault(member_of[(r["position"], c["entity"])], []).append(f"[{r['label']}] {c['text']}")
        for f in r["facts"]:
            if (r["position"], f["subject"]) in member_of:
                facts_of.setdefault(member_of[(r["position"], f["subject"])], []).append(fact_text(f))
    out["cells_of"] = cells_of
    for e in entities:
        e["children"] = list(dict.fromkeys(facts_of.get(e["index"], []))) + cells_of.get(e["index"], [])
        if e["major"] and not e["children"]:      # nothing to summarise: not a major (decision 52)
            e["major"] = False
            out["demoted"].append(e["name"])
        (out["majors"] if e["major"] else out["minors"]).append(e)


    def abstract_of(e):
        """(text, kind, tier). Two records or fewer stand as the abstract without a call; on the
        one-reading path the entity's own cells are its abstract, a chat's entities get none, and an entity
        with only facts gets none, since a run of predicate strings is not a summary of anything (09-07)."""
        cells = cells_of.get(e["index"], [])
        if chat:
            return None, None, LUNA
        if light:
            if not cells and len(e["children"]) > 2:
                return None, None, LUNA
            return " ".join(c.split("] ", 1)[-1] for c in cells or e["children"]) or None, None, LUNA
        if len(e["children"]) <= 2:
            return " ".join(c.split("] ", 1)[-1] for c in e["children"]), None, LUNA
        limit = min(400, max(20, sum(word_count(c) for c in e["children"]) // 2))
        reply = generate(entity_abstract_prompt(e["name"], e["kinds"], e["children"], limit),
                         ENTITY_ABSTRACT_SCHEMA, "entity_abstract", model=TERRA, ctx={**ctx, "entity": e["name"]})
        if not reply:
            return None, None, TERRA
        return " ".join(reply["summary"].split()), str(reply["kind"]).strip().lower() or None, TERRA

    for e, (text, kind, tier) in zip(out["majors"], in_parallel(abstract_of, out["majors"])):
        e["kind"] = kind or e["kinds"][0]     # one kind for the merged entity; the units' most common if no call
        if text:
            out["entity_abstracts"].append({"index": e["index"], "name": e["name"], "text": text, "tier": tier})
    return out


def landings(records, folded):
    """Where every kept fact lands: {major index: [(fact, direction, unit label)], "doc": [...]}. A
    fact whose subject is a major lands forward. In a chat, a fact whose subject is minor lands on
    the session's document node as mentioned (09-14). Otherwise one that points AT a major lands
    under it as inverse, with the lesser thing's name as its value, and a fact between two lesser
    things is not stored."""
    entity_of = {(ui, local_name): e["index"] for e in folded["majors"] + folded["minors"] for ui, local_name in e["members"]}
    landed = {e["index"]: [] for e in folded["majors"]}
    landed["doc"] = []
    chat = any(r["kind"] in TURNS for r in records)
    for r in records:
        for f in r["facts"]:
            subject = entity_of.get((r["position"], f["subject"]))
            obj = entity_of.get((r["position"], f["object"])) if f["object_is_entity"] else None
            if subject in landed:
                landed[subject].append((f, "forward", r["label"]))
            elif chat and subject is not None:
                landed["doc"].append((f, "mentioned", r["label"]))
            elif obj in landed:
                landed[obj].append((f, "inverse", r["label"]))
    return landed


def unsupported_of(facts, ctx, stage="support"):
    """(the ids of the facts whose own passage does not state them, whether any batch was
    refused, how many calls it took). `facts` are (fact, id) pairs; each is judged on its own
    terms, subject first, whichever major it landed under. A refusal is reported rather than
    read as a clean pass, because for the facts left standing this is the only check."""
    flagged, refused, calls = [], False, 0
    for at in range(0, len(facts), VERIFY_BATCH):
        batch = facts[at:at + VERIFY_BATCH]
        listing = [f"{n}. {fact_line(f)}  {quoted(f)}" for n, (f, fid) in enumerate(batch, 1)]
        reply = generate(support_prompt(listing), SUPPORT_SCHEMA, stage, ctx=ctx)
        calls += 1
        if reply is None:
            refused = True
            continue
        flagged += [batch[n - 1][1] for n in valid_numbers(reply.get("unsupported"), len(batch))]
    return flagged, refused, calls


def adjudicate(records, folded, ctx, watch=False, light=False, chat=False):
    """{major index: its consolidated record}: facts, attributes and contradictions pointing at
    raw fact ids, the raw facts set aside as unsupported, and how the major was handled."""
    landed, cells_of = landings(records, folded), folded["cells_of"]
    out, standing, to_judge = {}, [], []
    for e in folded["majors"]:
        raws = landed[e["index"]]
        out[e["index"]] = {"facts": [], "attributes": [], "contradictions": [], "unsupported": [], "dropped": 0,
                           "raw": len(raws), "skipped": None, "rejected": False, "support_calls": 0}
        if light or chat:
            out[e["index"]]["skipped"] = ("one reading: the facts stand, verified in one pass" if light
                                          else "a chat: the facts stand as said, verified in one pass")
            standing.append(e)
        elif not raws:
            continue
        elif len(raws) < ADJUDICATE_MIN_FACTS:
            out[e["index"]]["skipped"] = f"fewer than {ADJUDICATE_MIN_FACTS} facts: the raw facts stand, their support checked"
            standing.append(e)
        else:
            to_judge.append(e)

    def adjudicate_one(e):
        raws, result = landed[e["index"]], out[e["index"]]
        listing = []
        for n, (f, direction, label) in enumerate(raws, 1):
            if direction == "forward":
                head = f"{e['name']} {f['predicate']} {f['object']}"
            else:
                head = f"(inverse) {f['subject']} {f['predicate']} {e['name']}"
            qualifiers = f" [{f['qualifiers']}]" if f["qualifiers"] else ""
            listing.append(f"{n}. {head}{qualifiers}  ({label}: \"{' '.join(f['quote'].split())}\")")
        reply = generate(adjudicate_prompt(e["name"], e["kinds"], listing, cells_of.get(e["index"], [])), ADJUDICATE_SCHEMA, "adjudicate",
                         model=TERRA, effort="medium", ctx={**ctx, "entity": e["name"]})
        result["rejected"] = reply is None
        ids = [f["fact_id"] for f, direction, label in raws]
        result["unsupported"] = [ids[n - 1] for n in valid_numbers((reply or {}).get("unsupported"), len(ids))]
        aside = set(result["unsupported"])
        for key in ("facts", "attributes", "contradictions"):
            for item in (reply or {}).get(key, []):
                if key == "contradictions":                    # which of its own sources holds at the end (R4)
                    settles = valid_numbers([item.get("holds")], len(ids))
                    item["holds_fact"] = ids[settles[0] - 1] if settles else None
                # a consolidated item is redundant raw facts merged, so one supported source
                # carries it; the ones set aside come out of its sources (decision 45)
                sources = [ids[n - 1] for n in valid_numbers(item.get("from"), len(ids)) if ids[n - 1] not in aside]
                if not sources:
                    result["dropped"] += 1
                    continue
                result[key].append({**{k: v for k, v in item.items() if k != "from"}, "from_facts": sources})
        return result

    if to_judge:
        if watch:
            print(f"adjudicate: {len(to_judge)} majors, {WORKERS} at a time; {len(standing)} with fewer than"
                  f" {ADJUDICATE_MIN_FACTS} facts stand, checked together after")
        in_parallel(adjudicate_one, to_judge)

    # the facts left to stand are checked in one pass over the whole document (ruling of 09-08),
    # a chat's mentioned facts among them
    facts = [(f, f["fact_id"]) for e in standing for f, direction, label in landed[e["index"]]]
    if landed["doc"]:
        out["doc"] = {"facts": [], "attributes": [], "contradictions": [], "unsupported": [], "dropped": 0,
                      "raw": len(landed["doc"]), "skipped": "mentioned on the session: the facts stand as said, verified in one pass",
                      "rejected": False, "support_calls": 0}
        facts += [(f, f["fact_id"]) for f, direction, label in landed["doc"]]
    if facts:
        if watch:
            print(f"support: {len(facts)} facts of {len(standing)} entities left to stand, one pass on {LUNA}")
        flagged, refused, calls = unsupported_of(facts, ctx)
        aside = set(flagged)
        for key in [e["index"] for e in standing] + (["doc"] if landed["doc"] else []):
            out[key]["rejected"] = refused
            out[key]["unsupported"] = [f["fact_id"] for f, direction, label in landed[key] if f["fact_id"] in aside]
        out[standing[0]["index"] if standing else "doc"]["support_calls"] = calls          # the one pass, counted once
    return out


def flagged_facts(records, folded, adjudicated):
    """{fact id: the raw fact} for every fact a check set aside."""
    landed = landings(records, folded)
    by_id = {f["fact_id"]: f for key in landed for f, direction, label in landed[key]}
    flagged = {x for result in adjudicated.values() for x in result["unsupported"]}
    return {fid: by_id[fid] for fid in flagged if fid in by_id}


def one_phrase(value):
    """A qualifier as one short phrase, or None. Nothing types this field in CORRECT_SCHEMA, so a
    list is joined, and a dict, the printed form of one, or a remark about the passage is refused."""
    if value is None or isinstance(value, dict):
        return None
    if isinstance(value, (list, tuple)):
        value = ", ".join(str(x).strip() for x in value if str(x).strip())
    phrase = str(value).strip()
    if phrase[:1] in ("{", "[") or phrase.casefold().startswith("the passage"):
        return None
    return phrase or None


def corrected_fact(f, item, listed=None):
    """(the corrected statement, None) when the correction passes the checks a fact must still
    pass without the gate, else (None, why). It must say something, its object may restate
    neither its subject nor its predicate, it may not be a bare boolean, and it may not move the
    subject: the subject decided which node the fact landed on, and this runs after landing. An
    object written in snake_case gets its spaces back, and one naming an entity of its unit
    (`listed`, from listed_names) becomes that entity's name."""
    subject = str(item.get("subject") or f["subject"]).strip()
    predicate = snake_case(str(item.get("predicate") or "")) or f["predicate"]
    obj = str(item.get("object") or "").strip()
    if "_" in obj and " " not in obj:
        obj = obj.replace("_", " ")
    obj = (listed or {}).get(loose_name(obj), obj)
    if not obj:
        return None, "no object"
    if obj.casefold() in ("true", "false"):
        return None, "bare boolean"
    if norm(subject) != norm(f["subject"]):
        return None, "subject moved"
    said = norm(obj).replace("_", " ")            # the predicate written as words is still the predicate
    if said == norm(subject).replace("_", " ") or said == norm(predicate).replace("_", " "):
        return None, "object restates subject or predicate"
    return {"subject": subject, "predicate": predicate, "object": obj,
            "qualifiers": one_phrase(item.get("qualifiers"))}, None


def statement_number(item, n):
    """The statement an answer is about, as a number in 1..n, or None. The model is asked for
    "number"; "fact" is what the field used to be called, and a value like "3." or "3)" is three."""
    for key in ("number", "fact", "n", "id"):
        if key not in item:
            continue
        value = item[key]
        if isinstance(value, str):                   # the digits it opens with: "3." and "3)" are three
            digits = ""
            for ch in value.strip():
                if not ch.isdigit():
                    break
                digits += ch
            value = digits
        found = valid_numbers([value], n)
        if found:
            return found[0]
    return None


def corrections_of(flagged, ctx, watch=False, listed_of=None):
    """({fact id: the corrected statement, or None to keep it as written}, calls, notes). The
    second look at what the support check flagged: a fact whose passage does state it stands
    unchanged, one whose passage states something else is rewritten to that, and one whose
    passage carries nothing is left out of the result and so dropped, as is one whose rewording
    the checks refuse (ruling of 09-08). A refused call is not evidence against a fact: its batch
    stands. A fact the reply leaves out is dropped (ruling of 09-11)."""
    items, out, calls, notes, told_to_drop = sorted(flagged.items()), {}, 0, {"offered": 0}, set()
    if watch and items:
        print(f"correct: {len(items)} facts their passage does not state, on {LUNA}")
    for at in range(0, len(items), VERIFY_BATCH):
        batch = items[at:at + VERIFY_BATCH]
        listing = [f"{n}. {fact_line(f)}  {quoted(f)}" for n, (fid, f) in enumerate(batch, 1)]
        reply = generate(correct_prompt(listing), CORRECT_SCHEMA, "correct", effort="medium", ctx=ctx)
        calls += 1
        if reply is None:
            notes["call refused"] = notes.get("call refused", 0) + len(batch)
            out.update({fid: None for fid, f in batch})
            continue
        for item in reply.get("corrections", []):
            if not isinstance(item, dict):
                continue
            notes["offered"] += 1
            numbered = statement_number(item, len(batch))
            if numbered is None:
                notes["misnumbered"] = notes.get("misnumbered", 0) + 1
                continue
            fid, f = batch[numbered - 1]
            verdict = str(item.get("verdict") or "").strip().lower()
            if verdict == "drop":
                told_to_drop.add(fid)
            elif verdict != "corrected":                    # "stands", or an answer that cannot be read: the fact stands
                out[fid] = None
                if verdict != "stands":
                    notes["no verdict"] = notes.get("no verdict", 0) + 1
            else:
                fixed, why = corrected_fact(f, item, (listed_of or {}).get(f.get("unit_id")))
                if fixed is None:                           # no rewording the checks accept: dropped
                    notes[why] = notes.get(why, 0) + 1
                    told_to_drop.add(fid)
                elif fixed["predicate"] == f["predicate"] and norm(fixed["object"]) == norm(f["object"]).replace("_", " "):
                    out[fid] = None                         # the same fact back again: it stands
                else:
                    out[fid] = fixed
    unanswered = [fid for fid, f in items if fid not in out and fid not in told_to_drop]
    if unanswered:                                  # no verdict reached it: dropped (ruling of 09-11)
        notes["unanswered"] = len(unanswered)
    if watch:
        unchanged = sum(1 for v in out.values() if v is None)
        print(f"    {len(items)} flagged, {notes['offered']} answered: {unchanged} unchanged, {len(out) - unchanged} reworded,"
              f" {len(items) - len(out)} dropped outright; {notes}")
    return out, calls, notes


def verify(records, folded, adjudicated, ctx, watch=False):
    """The facts a check flagged, and what became of each: ({fact id: raw fact}, {fact id:
    correction or None to keep it as written}, calls, notes). A flagged fact missing from the
    corrections is dumped. Every fact the second look kept, as written or reworded, is checked
    against its passage once more before it is kept (ruling of 09-08); a refused check is not
    evidence against it."""
    flagged = flagged_facts(records, folded, adjudicated)
    if not flagged:
        return {}, {}, 0, {}
    listed_of = {r["unit_id"]: listed_names([e["name"] for e in r["entities"]]) for r in records or []}
    corrections, calls, notes = corrections_of(flagged, ctx, watch=watch, listed_of=listed_of)
    if corrections:
        checked = [({**flagged[fid], **(fix or {})}, fid) for fid, fix in corrections.items()]
        failed, refused, more = unsupported_of(checked, ctx, stage="verify")
        calls += more
        if not refused:
            for fid in failed:
                corrections.pop(fid, None)
        notes["failed the second check"] = 0 if refused else len(failed)
        if watch:
            print(f"    {len(checked)} kept facts checked against their passages once more; {len(checked) - len(corrections)} dropped")
    if watch:
        print(f"    {len(corrections)} of {len(flagged)} stand or are corrected against their passage;"
              f" {len(flagged) - len(corrections)} dumped")
    return flagged, corrections, calls, notes


# Block 9: the package.


def package_path(doc):
    """Every document keeps its own folder, named after its file: the package
    and the graph sit together, under the corpus the document came from."""
    parts = doc["source_uri"].split("/")
    stem = Path(parts[-1]).stem
    return OUT / (parts[-2] if len(parts) > 1 else "misc") / stem / (stem + ".jsonl")


HISTORIES = OUT / "histories"
HISTORY_LOCK = threading.Lock()


def is_chat(doc):
    return doc["source_uri"].startswith("chats/")


def history_file(doc):
    """A chat session's package goes into its history's one file: the full run is 500 files in the
    output, not 48,000 (execution plan 2e). The history is the session's folder."""
    return HISTORIES / (doc["source_uri"].split("/")[-2] + ".jsonl")


def history_packages(path):
    """The finished packages in a history's file, each its rows from the document record to the
    completion record. A package cut short by a stopped session is left out."""
    packages = []
    current = None
    for row in read_jsonl(path, tolerant=True):
        if row.get("record") == "document":
            current = [row]
        elif current is not None:
            current.append(row)
            if row.get("record") == "completion":
                packages.append(current)
                current = None
    return packages


def append_package(path, text):
    """One session's package added to its history's file in one write. If a stopped session left
    a broken last line, it is cut off first, so every line stays one whole record."""
    with HISTORY_LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists() and path.stat().st_size > 0:
            with path.open("rb+") as f:
                f.seek(-1, os.SEEK_END)
                if f.read(1) != b"\n":
                    f.seek(0)
                    data = f.read()
                    f.truncate(data.rfind(b"\n") + 1)
        with path.open("a", encoding="utf-8", newline="\n") as f:
            f.write(text)


def node_id(doc, entity):
    return f"{doc_tag(doc)}:n{entity['index']}"


def graph_lines(doc, folded, doc_node):
    """(lines, node_of): the document's node, each major's node, aliases and edge, then the
    document's edges to its units; node_of maps a unit-local name, (unit position, name), to its node."""
    position_of = {u["unit_id"]: u["position"] for u in doc["units"]}
    lines = [{"record": "node", "node_id": doc_node, "name": doc.get("title") or doc["source_uri"], "kind": "document",
              "created_from_unit": doc["units"][0]["unit_id"] if doc["units"] else None, "provenance": {"ingestor": INGESTOR}}]
    node_of = {}
    for e in folded["majors"]:
        nid = node_id(doc, e)
        node_of.update({(ui, local_name): nid for ui, local_name in e["members"]})
        lines.append({"record": "node", "node_id": nid, "name": e["name"], "kind": e["kind"],
                      "created_from_unit": min(e["unit_ids"], key=position_of.get),
                      "provenance": {"ingestor": INGESTOR, "names": e["names"][:12]}})
        lines += [{"record": "alias", "alias": form, "node_id": nid, "first_seen_unit": uid} for form, uid in e["first_unit_of"].items()]
        lines.append({"record": "edge", "predicate": "appears_in", "subject": nid, "object": doc_node, "units": e["unit_ids"]})
    lines += [{"record": "edge", "predicate": "has_unit", "subject": doc_node, "object": u["unit_id"], "position": u["position"]}
              for u in doc["units"]]
    return lines, node_of


def cell_lines(records, node_of, doc_node):
    """Per unit: the summary cell on the document's node, and each major's cells on its node."""
    lines = []
    for r in records:
        if r["summary"]:
            lines.append({"record": "cell", "node_id": doc_node, "unit_id": r["unit_id"], "text": r["summary"], "tier": LUNA,
                          "provenance": {"ingestor": INGESTOR, "kind": "unit_summary"}})
        cells_by_node = {}
        for c in r["cells"]:
            if node_of.get((r["position"], c["entity"])):
                cells_by_node.setdefault(node_of[(r["position"], c["entity"])], []).append(c)
        for nid, cells in cells_by_node.items():
            text = " ".join(c["text"] for c in cells)
            lines.append({"record": "cell", "node_id": nid, "unit_id": r["unit_id"], "text": text, "tier": LUNA,
                          "provenance": {"ingestor": INGESTOR, "entity_names": [c["entity"] for c in cells]}})
    return lines


def consolidated_lines(doc, folded, adjudicated, dumped_ids):
    """Each major's consolidated facts, attributes and contradictions. An item may not cite a fact
    this package will not carry, so the dumped facts come out of its sources first, and an item
    left with none goes."""
    lines = []
    for e in folded["majors"]:
        nid, result = node_id(doc, e), adjudicated[e["index"]]
        for item in result["facts"]:
            sources = [i for i in item["from_facts"] if i not in dumped_ids]
            if sources:
                lines.append({"record": "adjudicated_fact", "node_id": nid, "predicate": snake_case(item["predicate"]) or "related_to",
                              "object": item["object"], "qualifiers": item.get("qualifiers") or None, "from_facts": sources, "tier": TERRA})
        for item in result["attributes"]:
            sources = [i for i in item["from_facts"] if i not in dumped_ids]
            if sources:
                lines.append({"record": "attribute", "node_id": nid, "attribute": item["attribute"], "value": item["value"],
                              "from_facts": sources, "tier": TERRA})
        for item in result["contradictions"]:
            # the document's own resolution, recorded here and not on the fact: both facts stay
            # active, and the global layer sees that this document said both things (R4, 09-07)
            sources = [i for i in item["from_facts"] if i not in dumped_ids]
            if len(sources) >= 2:
                holds = item.get("holds_fact") if item.get("holds_fact") in sources else None
                lines.append({"record": "contradiction", "node_id": nid, "note": item["note"], "from_facts": sources,
                              "holds": holds, "because": (item.get("because") or None) if holds else None})
    return lines


def fact_lines(doc, records, folded, node_of, corrections, dumped_ids):
    """(facts, dumped): each kept fact under the major it lands on. A fact whose passage does not
    state it is written only if it was corrected against that passage; otherwise it is dumped and
    recorded as a rejection, never written with a flag (R3, ruling of 09-07)."""
    position_of = {u["unit_id"]: u["position"] for u in doc["units"]}
    when_of = {u["unit_id"]: u.get("occurred_at") for u in doc["units"]}
    landed, facts, dumped = landings(records, folded), [], []
    targets = [(node_id(doc, e), landed[e["index"]]) for e in folded["majors"]] + [(f"{doc_tag(doc)}:doc", landed["doc"])]
    for nid, landed_here in targets:
        for f, direction, label in landed_here:
            if f["fact_id"] in dumped_ids:
                dumped.append({"record": "rejection", "stage": "verify", "unit_id": f["unit_id"], "category": "unsupported",
                               "subject": f["subject"], "predicate": f["predicate"], "object": f["object"], "quote": f["quote"],
                               "why": "the passage does not state it and it could not be corrected"})
                continue
            fix = corrections.get(f["fact_id"])
            object_node = node_of.get((position_of[f["unit_id"]], f["object"])) if f["object_is_entity"] else None
            # a correction may move the predicate, the qualifiers and the object, never the
            # subject; on an inverse landing the object slot holds the other entity's name
            if direction == "inverse":
                obj, is_node = f["subject"], False
            elif fix:                                     # a corrected object naming a major is its node
                fixed_node = node_of.get((position_of[f["unit_id"]], fix["object"]))
                obj, is_node = fixed_node or fix["object"], fixed_node is not None
            else:
                obj, is_node = object_node or f["object"], object_node is not None
            facts.append({"record": "fact", "fact_id": f["fact_id"], "subject": nid,
                          "predicate": fix["predicate"] if fix else f["predicate"], "object": obj, "object_is_node": is_node,
                          "direction": direction, "qualifiers": fix["qualifiers"] if fix else f["qualifiers"], "rank": "active",
                          "unit_id": f["unit_id"], "quote": f["quote"], "quote_start": f["quote_start"], "quote_end": f["quote_end"],
                          "valid_from": f["valid_from"],                          # when it began, if the text says
                          "occurred_at": when_of.get(f["unit_id"]),               # when it was said (R2, 09-07)
                          "tier": f["tier"], "author": f["author"],
                          "provenance": {"ingestor": INGESTOR, "matched_by": f["matched_by"], "subject_name": f["subject"],
                                         "corrected_from": {k: f[k] for k in ("predicate", "object", "qualifiers")} if fix else None}})
    return facts, dumped


def document_facts(doc, doc_node):
    """The document's own facts on its node, from the export and without a model call: title, author,
    date, source class, and for a chat its history (the folder it sits in). They carry no quote;
    provenance names the document record, and the date carries the extractor's date flags (09-14)."""
    tag, chat = doc_tag(doc), doc["source_uri"].startswith("chats/")
    values = [("has_title", doc.get("title"), None), ("has_author", doc.get("author"), None),
              ("has_date", doc.get("occurred_at"), [x for x in doc.get("flags", []) if x.startswith("date:")]),
              ("has_source_class", doc.get("source_class"), None),
              ("belongs_to_history", doc["source_uri"].split("/")[-2] if chat else None, None)]
    facts = []
    for predicate, value, flags in values:
        if not value:
            continue
        provenance = {"ingestor": INGESTOR, "from": "document record", "matched_by": None,
                      "subject_name": doc.get("title") or doc["source_uri"], "corrected_from": None}
        if flags:
            provenance["flags"] = flags
        facts.append({"record": "fact", "fact_id": f"{tag}:doc:f{len(facts) + 1}", "subject": doc_node, "predicate": predicate,
                      "object": str(value), "object_is_node": False, "direction": "forward", "qualifiers": None, "rank": "active",
                      "unit_id": None, "quote": None, "quote_start": None, "quote_end": None, "valid_from": None,
                      "occurred_at": doc.get("occurred_at"), "tier": None, "author": None, "provenance": provenance})
    return facts


def package_counts(records, entities, folded, adjudicated, excluded, lines, stored, dumped, flagged, corrections):
    """The completion record's counts, over the lines written before it."""
    kept = sum(len(r["facts"]) for r in records)
    written = tally(l["record"] for l in lines)
    return {"units": len(records), "entities": len(entities), "majors": len(folded["majors"]), "minors": len(folded["minors"]),
            "mentions": sum(e["mentions"] for r in records for e in r["entities"]),
            "facts_kept": kept, "facts_stored": stored, "facts_no_major": kept - stored - len(dumped),
            "facts_rejected": sum(len(r["rejected_facts"]) for r in records) + len(dumped),
            "cells": written.get("cell", 0), "empty_units": sum(r["empty"] for r in records), "units_excluded": len(excluded),
            "demoted": len(folded["demoted"]), "adjudicated_facts": written.get("adjudicated_fact", 0),
            "attributes": written.get("attribute", 0), "contradictions": written.get("contradiction", 0),
            "contradictions_resolved": sum(1 for l in lines if l["record"] == "contradiction" and l["holds"]),
            "adjudications_rejected": sum(1 for a in adjudicated.values() if a["rejected"]),
            "support_calls": sum(a["support_calls"] for a in adjudicated.values()),
            "facts_flagged": len(flagged), "facts_upheld": sum(1 for v in corrections.values() if v is None),
            "facts_corrected": sum(1 for v in corrections.values() if v is not None), "facts_dumped": len(dumped),
            "has_abstract": folded["abstract"] is not None}


def write_package(doc, records, entities, folded, adjudicated, ledger, candidates, excluded, stats, flagged, corrections):
    """The document's package, in order: the document and its layout, the graph, the cells, the
    consolidated records, the abstracts, the ledger and the candidates, the facts, the rejections,
    and the completion record with the counts."""
    if is_chat(doc):
        path = history_file(doc)
    else:
        path = package_path(doc)
    path.parent.mkdir(parents=True, exist_ok=True)
    written_at, doc_node = datetime.now(timezone.utc).isoformat(timespec="seconds"), f"{doc_tag(doc)}:doc"
    dumped_ids = set(flagged) - set(corrections)
    fields = ("doc_id", "source_uri", "sha256", "title", "author", "source_class", "ingested_at", "occurred_at", "loader")
    lines = [{"record": "document", **{k: doc[k] for k in fields}, "flags": doc.get("flags", []), "text_length": len(doc["text"])}]
    lines += [{"record": "unit", **u} for u in doc["units"]] + [{"record": "piece", **p} for p in doc["pieces"]]
    graph, node_of = graph_lines(doc, folded, doc_node)
    lines += graph + cell_lines(records, node_of, doc_node) + consolidated_lines(doc, folded, adjudicated, dumped_ids)
    if folded["abstract"]:
        lines.append({"record": "abstract", "node_id": doc_node, "text": folded["abstract"]["text"],
                      "tier": folded["abstract"]["tier"], "updated_at": written_at})
    lines += [{"record": "abstract", "node_id": f"{doc_tag(doc)}:n{a['index']}", "text": a["text"], "tier": a["tier"],
               "updated_at": written_at} for a in folded["entity_abstracts"]]
    lines += [{"record": "ledger", **entry} for entry in ledger] + [{"record": "candidate", **entry} for entry in candidates]
    facts, dumped = fact_lines(doc, records, folded, node_of, corrections, dumped_ids)
    own = document_facts(doc, doc_node)
    lines += own + facts + dumped
    for r in records:
        lines += [{"record": "rejection", "stage": "facts", "unit_id": r["unit_id"], **x} for x in r["rejected_facts"]]
        lines += [{"record": "rejection", "stage": "entities", "unit_id": r["unit_id"], **x} for x in r["dropped_entities"]]
    counts = package_counts(records, entities, folded, adjudicated, excluded, lines, len(facts), dumped, flagged, corrections)
    counts["document_facts"] = len(own)
    counts["facts_mentioned"] = sum(1 for f in facts if f["direction"] == "mentioned")
    lines.append({"record": "completion", "doc_id": doc["doc_id"], "ingestor": INGESTOR, "counts": counts, "stats": stats,
                  "empty": not facts and counts["cells"] == 0, "excluded": excluded, "demoted": folded["demoted"]})
    text = "\n".join(json.dumps(l, ensure_ascii=False) for l in lines) + "\n"
    if is_chat(doc):
        append_package(path, text)
        SESSIONS_DONE[doc["source_uri"]] = [u["unit_id"] for u in doc["units"]]
    else:
        path.write_text(text, encoding="utf-8", newline="\n")
    return path, counts


def completed(doc):
    """Is there already a finished package for this document, over these units? The version that
    wrote it is not part of the question, so a version bump re-buys nothing (ruling of 09-08)."""
    if is_chat(doc):
        return SESSIONS_DONE.get(doc["source_uri"]) == [u["unit_id"] for u in doc["units"]]
    path = package_path(doc)
    rows = read_jsonl(path, tolerant=True) if path.exists() else []
    if not rows or rows[-1].get("record") != "completion":
        return False
    return [r["unit_id"] for r in rows if r["record"] == "unit"] == [u["unit_id"] for u in doc["units"]]


def finished_sessions():
    """source_uri -> unit ids, for every session already in a history's file, copied in from an
    earlier run or written this session. Read once, so a session is not looked up in its file."""
    done = {}
    for path in sorted(HISTORIES.glob("*.jsonl")):
        for package in history_packages(path):
            done[package[0]["source_uri"]] = [r["unit_id"] for r in package if r["record"] == "unit"]
    return done


# Block 10: the pipeline as one function, ingest(doc).
LOG = OUT / "ingest.log"
WATCH = True                                  # narrate each stage as the run goes
RESULTS = []                                  # (source_uri, records, counts, stats) for every book and paper this session ingested


def triage(doc, ctx):
    """Which kinds of unit are not the work: ({kind: reason}, flags). Boilerplate goes by rule,
    and a conversation's turns are always read.
    A document with more than one kind left after that asks the judge; the answer stands, short
    of leaving out more than half the document."""
    excluded = {u["kind"]: f"{u['kind'].replace('_', ' ')}: not the work itself" for u in doc["units"] if u["kind"] in BOILERPLATE}
    kinds = {}
    for u in doc["units"]:
        if u["kind"] in TURNS:                    # a turn is the conversation itself: never offered to be left out
            continue
        text = doc["text"][u["start"]:u["end"]]
        kinds.setdefault(u["kind"], []).append((u["position"], u["label"], word_count(text), first_line(text)))
    if one_reading(doc):                          # one unit to read: no choice to make, the boilerplate goes by rule
        return excluded, []
    if len(kinds) < 2:
        return {}, []
    reply = generate(triage_prompt(doc, kinds), TRIAGE_SCHEMA, "triage", ctx=ctx)
    excluded, flags = {}, [] if reply else ["triage reply rejected twice; every kind was read"]
    for item in (reply or {}).get("exclude", []):
        named = str(item["kind"]).strip().strip("'\"").casefold()
        matched = [kind for kind in kinds if kind.casefold() == named]
        if matched:
            excluded[matched[0]] = item["reason"]
        else:
            flags.append(f"triage named a kind the document does not have: {item['kind']!r}")
    left_out = sum(len(kinds[kind]) for kind in excluded)
    if left_out * 2 > len(doc["units"]):      # an answer that drops most of a document is a mistake more often than a judgement
        flags.append(f"triage would leave out {left_out} of {len(doc['units'])} units, more than half; ignored")
        excluded = {}
    return excluded, flags


def show_unit(rec, unit, unit_cost, total_cost):
    """One unit as it lands."""
    by_category = tally(x["category"] for x in rec["rejected_facts"])
    by_path = tally(f["matched_by"] for f in rec["facts"])
    print(f"[{rec['position']}] {rec['label'][:40]} ({rec['kind']}): {word_count(unit['text']):,} words;"
          f" {len(rec['entities'])} entities ({len(rec['dropped_entities'])} dropped);"
          f" {len(rec['facts'])} facts kept ({counts_text(by_path)}), {len(rec['rejected_facts'])} rejected ({counts_text(by_category)});"
          f" {len(rec['cells'])} cells; ${unit_cost:.3f} this unit, ${total_cost:.3f} so far")
    for e in rec["entities"]:
        print(f"    {e['name'][:34]:<34} {e['kind'][:9]:<9} {'named' if e['named'] else 'unnamed':<8}"
              f" {'major' if e['major'] else 'minor':<6} x{e['mentions']:<3} forms: {' | '.join(e['forms'][:4])[:70]}")
    for d in rec["dropped_entities"]:
        print(f"    DROPPED {d['name'][:34]}: {d['why']} {d['forms'][:3]}")
    for f in rec["facts"]:
        print(f"    {f['subject']} -{f['predicate']}-> {f['object']}{' [' + f['qualifiers'] + ']' if f['qualifiers'] else ''}"
              f"  ({f['matched_by']})  \"{' '.join(f['quote'].split())[:90]}\"")
    for x in rec["rejected_facts"]:
        print(f"    REJECTED {x['category']}: {x['subject']} -{x['predicate']}-> {x['object']}  \"{' '.join(x['quote'].split())[:90]}\"")
    if rec["summary"]:
        print(f"    SUMMARY {rec['summary']}")
        for c in rec["cells"]:
            print(f"    [{c['entity']}] {c['text']}")


def show_document(entities, ledger, stats, folded, adjudicated):
    by_how = tally(f"{entry['how']} {entry['verdict']}" for entry in ledger)
    print(f"reconcile: {stats['locals']} unit-locals -> {len(entities)} document entities; ledger {counts_text(by_how)};"
          f" {stats['candidate_pairs']} pairs queued over {stats['judge_rounds']} rounds, {stats['judged_pairs']} judged in {stats['judge_calls']} calls")
    if folded["abstract"]:
        abstract = folded["abstract"]
        print(f"abstract ({word_count(abstract['text'])} words, limit {abstract['limit']}): {abstract['text']}")
    else:
        print("abstract: none (no unit summaries)")
    print(f"salience: {len(folded['majors'])} major, {len(folded['minors'])} minor, {len(folded['demoted'])} demoted for want of anything to summarise;"
          f" {len(folded['entity_abstracts'])} entity abstracts")
    for e in folded["majors"]:
        others = [n for n in e["names"] if n != e["name"]]
        print(f"    {e['name'][:34]:<34} {'/'.join(e['kinds'])[:16]:<16} units {len(e['units']):>3} facts {e['n_facts']:>3}  "
              + (f"also: {', '.join(others)[:60]}" if others else ""))
    total = {"raw": 0, "facts": 0, "attributes": 0, "contradictions": 0, "unsupported": 0, "dropped": 0}
    for e in folded["majors"]:
        a = adjudicated[e["index"]]
        for key in total:
            total[key] += a[key] if key in ("raw", "dropped") else len(a[key])
        if a["skipped"]:
            print(f"    {e['name'][:34]:<34} {a['raw']:>3} raw facts stand: {a['skipped']}")
        else:
            print(f"    {e['name'][:34]:<34} {a['raw']:>3} raw facts -> {len(a['facts']):>3} facts, {len(a['attributes']):>3} attributes,"
                  f" {len(a['contradictions'])} contradictions" + (f", {a['dropped']} dropped for pointing at nothing" if a["dropped"] else ""))
    print(f"adjudicated: {total['raw']} raw facts -> {total['facts']} facts, {total['attributes']} attributes,"
          f" {total['contradictions']} contradictions; {total['unsupported']} raw facts their passage does not state, to be corrected or dumped;"
          f" {total['dropped']} dropped; {sum(1 for a in adjudicated.values() if a['skipped'])} majors left to their raw facts")


def ingest(doc, ctx=None):
    """One document, start to finish: the units on their own, then everything merged at the end.
    (path, counts, stats, records, entities, folded)."""
    ctx = {"doc": doc["source_uri"], **(ctx or {})}
    logged_before = len(CALLS)                  # this document's own calls start here
    light = one_reading(doc)                    # one unit to read: nothing to merge, so the short path
    chat = any(u["kind"] in TURNS for u in doc["units"])   # a chat: one reading over all its turns, nothing consolidated

    # which kinds of unit to read, and which turns say nothing
    excluded, flags = triage(doc, ctx)
    kept = [u for u in doc["units"] if u["kind"] not in excluded and not empty_turn(doc, u)]
    left_out = [{"position": u["position"], "kind": u["kind"], "label": u["label"],
                 "reason": excluded.get(u["kind"], "nothing said in the turn")}
                for u in doc["units"] if u["kind"] in excluded or empty_turn(doc, u)]
    if WATCH:
        kinds = counts_text(tally(u["kind"] for u in doc["units"]))
        print(f"triage: {kinds}; " + (f"left out {len(left_out)} unit(s)" if left_out else "nothing left out"))
        for kind, reason in excluded.items():
            print(f"    {kind}: {reason}")
        for flag in flags:
            print(f"    FLAG {flag}")

    if chat:                                    # a chat: every turn in one reading, each fact tied to its turn
        turns = [{**u, "text": doc["text"][u["start"]:u["end"]]} for u in kept]
        records, summary = read_session(doc, turns, ctx)
        refused_kinds = mark_salience(records, summary, ctx)
        entities, ledger, stats = session_entities(records)
        stats["kinds_refused"] = refused_kinds
        candidates = []
    else:
        # the units, each on its own, WORKERS at a time, landing in reading order
        def derive_one(unit):
            try:
                return derive_unit(doc, unit, {**ctx, "unit": unit["position"]})
            except SpendStop as stop:
                return stop          # raised once the rest of the batch has landed

        records, width = [], max(WORKERS, 1)
        for at in range(0, len(kept), width):
            batch = [{**u, "text": doc["text"][u["start"]:u["end"]]} for u in kept[at:at + width]]
            for unit, rec in zip(batch, in_parallel(derive_one, batch)):
                if isinstance(rec, SpendStop):
                    raise rec
                records.append(rec)
                if WATCH:
                    show_unit(rec, unit, spend(doc["source_uri"], unit["position"])[0], spend(doc["source_uri"], since=logged_before)[0])
        entities, ledger, candidates, stats = reconcile(records, ctx, watch=WATCH)
        summary = None

    # the document, all at the end: fold, adjudicate, verify, write
    folded = fold_document(records, entities, ctx, light=light, chat=chat)
    if summary:                                 # a chat's abstract is its reading's summary: no fold call
        folded["abstract"] = {"text": summary, "limit": None, "tier": LUNA}
    adjudicated = adjudicate(records, folded, ctx, watch=WATCH, light=light, chat=chat)
    if WATCH:
        show_document(entities, ledger, stats, folded, adjudicated)
    flagged, corrections, correct_calls, notes = verify(records, folded, adjudicated, ctx, watch=WATCH)
    cost, calls = spend(doc["source_uri"], since=logged_before)
    stats.update({"one_reading": light, "calls": calls, "cost": round(cost, 4),
                  "matched_by": tally(f["matched_by"] for r in records for f in r["facts"]),
                  "rejected_by": tally(x["category"] for r in records for x in r["rejected_facts"]),
                  "units_excluded": len(left_out), "triage_flags": flags, "correct_calls": correct_calls, "correction_notes": notes})
    path, counts = write_package(doc, records, entities, folded, adjudicated, ledger, candidates, left_out, stats, flagged, corrections)
    if WATCH:
        print(f"package {path}: {counts}")
    if not is_chat(doc):                       # a chat gets no graph, and 24,000 sessions' records are not kept
        RESULTS.append((doc["source_uri"], records, counts, stats))
    return path, counts, stats, records, entities, folded

