"""Compare fixed-budget retrieval with explicit FHIR panel membership on synthetic data."""
import argparse
import json
import sqlite3
import subprocess
from collections import Counter
from contextlib import closing
from pathlib import Path

import search


def cases(db, count):
    """Replay the original sample rule. Verify expected membership in the raw report."""
    seen = set()
    sql = """SELECT pid, rid, bundle, evidence, edges FROM record
             WHERE kind='fact' AND bundle LIKE 'Observation/%'
               AND body LIKE '%total cholesterol%' AND edges LIKE '%reports%'
             ORDER BY id"""
    for pid, rid, anchor, raw, edges in db.execute(sql):
        if pid in seen:
            continue
        reports = json.loads(edges)['reports']
        if len(reports) != 1:
            continue
        report = db.execute('SELECT edges, body, bundle FROM record WHERE pid=? AND rid=?',
                            (pid, reports[0])).fetchone()
        if not report or 'lipid' not in report[1].lower():
            continue
        if len(set(json.loads(report[0]).get('observations', [])) - {rid}) != 3:
            continue
        snapshot = json.loads(db.execute('SELECT snapshot FROM resource WHERE pid=? AND key=?',
                                         (pid, report[2])).fetchone()[0])
        fhir = snapshot['versions'][snapshot['current']]['raw']
        expected = {x['reference'] for x in fhir['result']}
        if len(expected) != 4 or anchor not in expected:
            raise ValueError('Expected four direct Observation references in the original synthetic report.')
        day = json.loads(raw)[0]['date']
        seen.add(pid)
        yield pid, anchor, report[2], expected - {anchor}, (
            'What other tests were on the same panel as my total cholesterol result on ' + day + '?')
        if len(seen) == count:
            break


def node(mode, data):
    # The local helper reads only these in-memory items, never the SQLite file.
    result = subprocess.run(['node', str(Path(__file__).with_suffix('.cjs')), mode],
                            input=json.dumps(data).encode('utf-8'), stdout=subprocess.PIPE, check=True)
    return json.loads(result.stdout)


def ranked(db, pid, question, vector, hops):
    old = search.config.HOPS
    try:
        search.config.HOPS = hops
        rows = search.search(db, question, pid, vector)['rows']
    finally:
        search.config.HOPS = old
    distinct = {}
    for hit in rows:
        if hit['pid'] != pid:
            raise ValueError('Unexpected owner.')
        bundle, evidence, body = db.execute('SELECT bundle,evidence,body FROM record WHERE pid=? AND rid=?',
                                            (pid, hit['rid'])).fetchone()
        distinct.setdefault(bundle, dict(hit, bundle=bundle, evidence=json.loads(evidence), body=body))
        if len(distinct) == 20:
            break
    return distinct


def study_row(trial):
    """Export only the two anchor ranks and the three relevant-source counts."""
    def rank(stage):
        # The helper returns 1/rank at full precision, before any averaging.
        rr = stage['anchor_rr']
        if rr == 0:
            return 0
        position = round(1 / rr)
        if not 1 <= position <= stage['selected'] or 1 / position != rr:
            raise ValueError('Invalid reciprocal rank.')
        return position

    before, after = trial['two_hops'], trial['reranked']
    correct = [stage['top5_correct'] for stage in (before, after, trial['report_links'])]
    if any(type(n) is not int or not 0 <= n <= 5 for n in correct):
        raise ValueError('Invalid top-five count.')
    return [rank(before), rank(after), *correct]


def evaluate(db, count, *, rows_only=False):
    db.execute('BEGIN')
    if db.execute('SELECT 1 FROM embedding_queue LIMIT 1').fetchone():
        raise ValueError('Finish embedding the synthetic snapshot before comparing rankings.')
    trials = list(cases(db, count))
    if len(trials) != count:
        raise ValueError('Not enough eligible synthetic panels in this snapshot.')
    vectors = node('vectors', [item[-1] for item in trials])
    batches = []
    for (pid, anchor, report, expected, question), vector in zip(trials, vectors, strict=True):
        zero = ranked(db, pid, question, vector, 0)
        # Materialize this pool only once. The second pass may reorder it, never replace it.
        hits = ranked(db, pid, question, vector, 2)
        rows = [json.loads(x[0]) for x in db.execute(
            'SELECT snapshot FROM resource WHERE pid=? ORDER BY key', (pid,))]
        batches.append(dict(pid=pid, rows=rows, zero=list(zero), hits=list(hits.values()), question=question,
                            anchor=anchor, report=report, expected=sorted(expected)))
    results = {name: Counter() for name in ('zero_hops', 'two_hops', 'reranked', 'report_links')}
    paired = {name: Counter(improved=0, tied=0, declined=0) for name in ('top5_correct', 'anchor_rr')}
    scores = node('preview', batches)
    if len(scores) != count:
        raise ValueError('Incomplete panel comparison.')
    if rows_only:
        return [study_row(trial) for trial in scores]
    for trial in scores:
        for method, totals in results.items():
            totals.update(trial[method])
        for metric, changes in paired.items():
            delta = trial['reranked'][metric] - trial['two_hops'][metric]
            changes['improved' if delta > 0 else 'declined' if delta < 0 else 'tied'] += 1
    for totals in results.values():
        totals['precision_at_5'] = round(totals['top5_correct'] / (5 * count), 6)
        totals['anchor_mrr'] = round(totals.pop('anchor_rr') / count, 6)
    return {'charts': count, 'expected_siblings': 3 * count, 'expected_sources': 5 * count,
            'results': results, 'reranked_vs_two_hops': paired}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('synthetic_database', type=Path)
    parser.add_argument('--count', type=int, default=12, choices=range(1, 51), metavar='1..50')
    parser.add_argument('--rows', action='store_true', help='Print anonymous per-question ranks and counts as JavaScript.')
    args = parser.parse_args()
    uri = args.synthetic_database.resolve(strict=True).as_uri() + '?mode=ro'
    with closing(sqlite3.connect(uri, uri=True)) as conn:
        output = evaluate(conn, args.count, rows_only=args.rows)
    if args.rows:
        print('globalThis.StudyData = [\n  ' + ',\n  '.join(map(json.dumps, output)) + '\n];')
    else:
        print(json.dumps(output, indent=2))
