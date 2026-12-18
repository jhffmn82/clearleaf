"""Read-only SQLite search worker. One UTF-8 JSON request and response per line.

ThreadAtlas owns ranking and graph traversal. This adapter supplies clinical
record keys (kind, patient namespace, local identifier), edges and vector rows.
Only short candidate lists survive each scoring batch. The query encoder and
record encoder both supply normalized 384-dimensional BGE vectors.
"""
import itertools
import json
import sqlite3
import sys
from pathlib import Path

import numpy as np

from threadatlas import config, retrieval as atlas

DIM = config.DIMENSION
LIMIT = 80
BATCH = 512
EXACT_LIMIT = 15_000
BITS = 12


def keyword_hits(db, question, pid):
    # Bind quoted words so a typed question cannot become an FTS expression.
    words = atlas.question_words(question)
    if not words:
        return []
    match = " OR ".join('"' + word + '"' for word in words[:128])
    scope = "r.pid<>''" if pid is None else "r.pid=?"
    params = [match] if pid is None else [match, pid]
    return db.execute(
        "SELECT r.kind,r.pid,r.rid FROM search JOIN record r ON r.id=search.rowid "
        "WHERE search MATCH ? AND search.pid=r.pid AND " + scope +
        " ORDER BY bm25(search),r.kind,r.pid,r.rid LIMIT ?",
        (*params, atlas.K_ENTRY),
    ).fetchall()


def score_batches(cursor, query):
    """ThreadAtlas scores each record by its strongest sentence or window."""
    while batch := cursor.fetchmany(BATCH):
        keys, blobs, positions = [], [], {}
        for kind, pid, rid, blob in batch:
            if not isinstance(blob, bytes) or len(blob) != DIM * 4:
                continue
            key = (kind, pid, rid)
            positions.setdefault(key, []).append(len(keys))
            keys.append(key)
            blobs.append(blob)
        if not keys:
            yield len(batch), {}
            continue
        matrix = np.frombuffer(b"".join(blobs), dtype="<f4").reshape(-1, DIM)
        scores = np.einsum("ij,j->i", matrix, query)
        if not np.isfinite(scores).all():
            raise ValueError("invalid vector")
        batch_store = {"record_of_row": keys, "rows_of_record": positions}
        yield len(batch), {key: atlas.record_score(batch_store, scores, key)
                           for key in atlas.vector_entries(batch_store, scores)}


def merge(best, candidates):
    for key, value in candidates.items():
        best[key] = max(best.get(key, -float("inf")), value)
    if len(best) > atlas.K_ENTRY:
        keep = atlas.best_first(best, best)[:atlas.K_ENTRY]
        return {key: best[key] for key in keep}
    return best


def bucket(vector):
    # Identical to backend/embed.cjs, including exact zeros.
    return sum(1 << i for i in range(BITS) if vector[i] >= 0)


def probes(query):
    """Probe by Hamming distance. Each group fits a small SQLite parameter list."""
    center = bucket(query)
    for distance in range(BITS + 1):
        neighbors = [center ^ sum(1 << i for i in bits)
                     for bits in itertools.combinations(range(BITS), distance)]
        for start in range(0, len(neighbors), BATCH):
            yield distance, neighbors[start:start + BATCH]


def semantic_hits(db, query, pid):
    sql = "SELECT r.kind,r.pid,r.rid,v.vector FROM vec_row v JOIN record r ON r.id=v.record_id WHERE "
    best = {}
    # Scope before choosing candidates. A single chart and the unassigned
    # library always use an exact streaming scan, independent of corpus size.
    large = pid is None and db.execute(
        "SELECT count(*) FROM (SELECT 1 FROM vec_row v JOIN record r ON r.id=v.record_id "
        "WHERE r.pid<>'' LIMIT ?)", (EXACT_LIMIT + 1,)
    ).fetchone()[0] > EXACT_LIMIT
    if not large:
        cursor = db.execute(sql + "r.pid<>''") if pid is None else db.execute(sql + "r.pid=?", (pid,))
        for _, batch in score_batches(cursor, query):
            best = merge(best, batch)
        return best, False

    # Cohort mode only. Probe through distance two and widen sparse buckets.
    # Explicitly cap rows even when a large corpus shares one sign pattern.
    remaining = EXACT_LIMIT
    for distance, buckets in probes(query):
        if not remaining or (distance > 2 and len(best) >= atlas.K_ENTRY):
            break
        slots = ",".join("?" for _ in buckets)
        cursor = db.execute(sql + "r.pid<>'' AND v.bucket IN (" + slots + ") LIMIT ?", (*buckets, remaining))
        for size, scores in score_batches(cursor, query):
            remaining -= size
            best = merge(best, scores)
    return best, True


def named_hits(db, query, pid, identifiers):
    """Look up only the requested edge endpoints, always in their own namespace."""
    targets = list(dict.fromkeys(identifiers))
    best = {}
    for start in range(0, len(targets), BATCH):
        group = targets[start:start + BATCH]
        slots = ",".join("?" for _ in group)
        cursor = db.execute(
            "SELECT r.kind,r.pid,r.rid,v.vector FROM record r JOIN vec_row v ON v.record_id=r.id "
            "WHERE r.pid=? AND r.rid IN (" + slots + ")", (pid, *group)
        )
        for _, batch in score_batches(cursor, query):
            best = merge(best, batch)
    return best


class ChartGraph:
    """Resolve only the frontier requested by the original ThreadAtlas walk."""

    def __init__(self, db, query, similarities, entries):
        self.db, self.query = db, query
        self.depth = dict.fromkeys(entries, 0)
        self.store = {"rows_of_record": {}}
        self.scores = {}
        for key in entries:
            self.register(key, similarities.get(key, 0.0))

    def register(self, key, score):
        # Each row group has already been reduced to its maximum by record_score.
        self.store["rows_of_record"][key] = key
        self.scores[key] = np.asarray([score], dtype=np.float32)

    def edges(self, store, key):
        _, pid, rid = key
        data = self.db.execute("SELECT edges FROM record WHERE pid=? AND rid=?", (pid, rid)).fetchone()
        links = json.loads(data[0] or "{}") if data else {}
        result = {}
        for label, targets in links.items():
            if not isinstance(targets, list):
                continue
            matches = named_hits(self.db, self.query, pid,
                                 (v for v in targets if isinstance(v, str) and v != rid))
            closest = atlas.best_first(matches, matches)[:atlas.K_HOP]
            for target in closest:
                self.register(target, matches[target])
                self.depth.setdefault(target, self.depth[key] + 1)
            result[label] = closest
        return result

    def expand(self, pool):
        # The upstream walk calls its module's edges_of directly. This worker
        # runs one request at a time and restores that hook even on failure.
        original = atlas.edges_of
        try:
            atlas.edges_of = self.edges
            atlas.walk(self.store, self.scores, pool, config.HOPS)
        finally:
            atlas.edges_of = original


def search(db, question, pid, vector):
    if not isinstance(question, str) or (pid is not None and not isinstance(pid, str)):
        raise ValueError("invalid input")
    if not question.strip():
        return {"rows": [], "approximate": False}
    candidates = 20 if pid else config.HITS
    keywords = keyword_hits(db, question, pid)[:candidates]
    similarities, approximate, query = {}, False, None
    if vector is not None:
        query = np.asarray(vector, dtype=np.float64)
        if query.shape != (DIM,) or not np.isfinite(query).all() or not 0 < np.linalg.norm(query) < 1e6:
            raise ValueError("invalid query vector")
        query = (query / np.linalg.norm(query)).astype(np.float32)
        similarities, approximate = semantic_hits(db, query, pid)
        # Re-score all lexical hits exactly, even outside the probed buckets.
        for owner in {key[1] for key in keywords}:
            ids = [rid for _, p, rid in keywords if p == owner]
            similarities.update(named_hits(db, query, owner, ids))
    semantic = atlas.best_first(similarities, similarities)[:candidates]
    entries, rrf = atlas.fuse(semantic, keywords)
    graph = ChartGraph(db, query, similarities, entries)
    pool = {key: {"score": atlas.ranked_score(rrf[key], atlas.record_score(graph.store, graph.scores, key))}
            for key in entries}
    if query is not None and similarities:
        graph.expand(pool)
    rows = []
    for key in atlas.best_first(pool, atlas.pool_scores(pool))[:LIMIT]:
        kind, owner, rid = key
        if key in keywords:
            via = "Keyword + semantic" if key in semantic else "Keyword"
        elif key in semantic:
            via = "Semantic"
        else:
            depth = graph.depth[key]
            via = f"{depth} hop" + ("s" if depth != 1 else "")
        rows.append(dict(pid=owner, rid=rid, kind=kind, via=via, score=pool[key]["score"]))
    return {"rows": rows, "approximate": approximate}


def main(filename):
    # Read one consistent snapshot per question, including during background indexing.
    db = None
    for line in sys.stdin.buffer:
        request_id = None
        try:
            request = json.loads(line)
            request_id = request["id"]
            if db is None:
                db = sqlite3.connect(Path(filename).resolve().as_uri() + "?mode=ro", uri=True)
                db.execute("PRAGMA query_only=ON")
            with db:
                db.execute("BEGIN")
                result = search(db, request["question"], request["pid"], request["vector"])
            reply = json.dumps({"id": request_id, **result}, allow_nan=False)
        except Exception:
            # Never log user text, chart identifiers, model values or SQL errors.
            reply = json.dumps({"id": request_id, "error": "search failed"})
        print(reply, flush=True)
    if db is not None:
        db.close()


if __name__ == "__main__":
    main(sys.argv[1])
