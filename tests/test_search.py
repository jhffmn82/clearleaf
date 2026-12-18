"""Run with python -B -m unittest discover -s tests -p test_search.py."""
import json
import math
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

BACKEND = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND))
import search


def unit(x=1.0):
    v = np.zeros(search.DIM, dtype="<f4")
    v[:2] = x, math.sqrt(1 - x*x)
    return v


class TestSearch(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.executescript("""
            CREATE TABLE record(id INTEGER PRIMARY KEY, pid TEXT, kind TEXT, rid TEXT,
                                body TEXT, bundle TEXT, edges TEXT, UNIQUE(pid,rid));
            CREATE VIRTUAL TABLE search USING fts5(body,pid UNINDEXED);
            CREATE TABLE vec_row(id INTEGER PRIMARY KEY,record_id INTEGER,vector BLOB,bucket INTEGER);
            CREATE INDEX vector_record ON vec_row(record_id);
            CREATE INDEX vector_bucket ON vec_row(bucket);
        """)

    def add(self, pid, rid, body, vectors=(), edges=None, kind="fact"):
        pk = self.db.execute("INSERT INTO record VALUES (NULL,?,?,?,?,?,?)",
                             (pid, kind, rid, body, rid, json.dumps(edges or {}))).lastrowid
        self.db.execute("INSERT INTO search(rowid,body,pid) VALUES(?,?,?)", (pk, body, pid))
        self.db.executemany("INSERT INTO vec_row VALUES (NULL,?,?,?)",
                            ((pk, v.tobytes(), search.bucket(v)) for v in vectors))
        return pk

    def find(self, prompt="asthma", pid=None, vector=None):
        return search.search(self.db, prompt, pid, vector)["rows"]

    def test_scope_and_literal_query(self):
        for pid in ("A", "B", ""):
            self.add(pid, "note", "Asthma", [unit()])
        for v in (None, unit()):
            self.assertEqual({x["pid"] for x in self.find(vector=v)}, {"A", "B"})
            for pid in ("A", "B", ""):
                self.assertEqual([x["pid"] for x in self.find(pid=pid, vector=v)], [pid])
        self.assertFalse(self.find(pid="other"))
        self.assertFalse(self.find('() " ***'))
        self.assertEqual(self.find('aSthMa"):*', "A")[0]["via"], "Keyword")

    def test_best_window_across_batches_and_fusion(self):
        self.add("A", "best", "synthetic example", [unit(.1), unit(.99)])
        self.add("A", "second", "asthma", [unit(.8)])
        self.add("A", "pending", "asthma")
        with patch.object(search, "BATCH", 1):
            result = self.find(vector=unit())
        self.assertEqual(result[0]["rid"], "second")
        self.assertEqual(result[0]["via"], "Keyword + semantic")
        self.assertEqual(next(x for x in result if x["rid"] == "pending")["via"], "Keyword")
        self.assertEqual(next(x for x in result if x["rid"] == "best")["via"], "Semantic")
        self.assertEqual(len(result), 3)
        self.assertEqual(self.find("novel", vector=unit())[0]["rid"], "best")

    def test_unchanged_threadatlas_walk_uses_local_edges_only(self):
        self.add("A", "start", "asthma", [unit()], {"facts": ["one", "missing"]}, "cell")
        self.add("A", "one", "", [unit(.3)], {"next": ["two"]})
        self.add("A", "two", "", [unit(.2)], {"back": ["start"]})
        self.add("B", "missing", "", [unit(.1)])
        self.add("B", "one", "", [unit(.05)])
        original = search.atlas.edges_of
        with patch.object(search.config, "HITS", 1), patch.object(search.config, "HOPS", 2):
            result = self.find(vector=unit())
        self.assertIs(search.atlas.edges_of, original)
        self.assertEqual([(x["pid"], x["rid"], x["via"]) for x in result], [
            ("A", "start", "Keyword + semantic"), ("A", "one", "1 hop"), ("A", "two", "2 hops")
        ])

    def test_approximate_cohort_keeps_lexical_hits_and_exact_patient_scope(self):
        self.assertEqual(search.bucket(unit()), 4095)
        negative = -np.ones(search.DIM, dtype="<f4") / np.sqrt(np.float32(search.DIM))
        for i in range(6):
            self.add("A", str(i), "irrelevant", [unit(.5)])
        self.add("A", "tail", "asthma", [negative])
        self.add("", "excluded", "asthma", [unit()])
        with patch.object(search, "EXACT_LIMIT", 4):
            cohort = search.search(self.db, "asthma", None, unit())
            chart = search.search(self.db, "asthma", "A", unit())
            self.assertTrue(cohort["approximate"])
            self.assertEqual(cohort["rows"][0]["rid"], "tail")
            self.assertTrue(all(x["pid"] == "A" for x in cohort["rows"]))
            self.assertFalse(chart["approximate"])
            self.assertEqual(len(chart["rows"]), 7)
            self.assertFalse(search.search(self.db, "asthma", None, None)["approximate"])

    def test_limit_and_stable_ties(self):
        for i in reversed(range(120)):
            self.add("A", f"record-{i:03d}", "sample", [unit()])
        with patch.object(search.config, "HITS", 80):
            rows = self.find(vector=unit())
        self.assertEqual([r["rid"] for r in rows], [f"record-{i:03d}" for i in range(80)])
        self.assertTrue(all(set(x) == {"pid", "kind", "rid", "via", "score"} for x in rows))

    def test_json_lines_failure_redaction_and_recovery(self):
        self.add("A", "chosen", "asthma private chart content", [unit()])
        self.db.commit()
        with tempfile.TemporaryDirectory() as temp:
            file = Path(temp) / "sample data.sqlite"
            other = sqlite3.connect(file)
            self.db.backup(other)
            other.close()
            messages = [
                {"id": 1, "question": "private question", "vector": [1], "pid": "A"},
                {"id": 2, "question": "asthma", "pid": "A", "vector": unit().tolist()},
                {"id": 3, "question": "asthma", "pid": "", "vector": None},
            ]
            result = subprocess.run([sys.executable, "-B", "-u", str(BACKEND / "search.py"), str(file)],
                                    input="".join(json.dumps(m) + "\n" for m in messages),
                                    capture_output=True, text=True, timeout=30, check=True)
        self.assertEqual(result.stderr, "")
        self.assertNotIn("private", result.stdout)
        failed, found, empty = map(json.loads, result.stdout.splitlines())
        self.assertEqual(failed, {"id": 1, "error": "search failed"})
        self.assertEqual(found["rows"][0]["rid"], "chosen")
        self.assertEqual(empty, {"id": 3, "rows": [], "approximate": False})


if __name__ == "__main__":
    unittest.main()
