# SQLite patient directory benchmark

This benchmark measures the local research workspace’s directory. The SMART patient portal serves one authorized chart per tab. The [public cohort explorer](https://jhffmn82.github.io/clearleaf/research.html) uses a separate 625-chart aggregate snapshot.

The local SQLite directory held **1,000,000 synthetic patient entries** in a test run on Windows x64 with Node.js 24.24.0 and SQLite 3.54.1. Of these, **2,000** included a visit and a note. The other 998,000 exercised only the directory and its name and ID indexes.

## Measured results

| Work | Elapsed time | Database size after checkpoint |
|---|---:|---:|
| Import 2,000 small charts through `Store.ingest` | 1.366 s | 15.06 MB |
| Add 998,000 directory entries directly through SQL | 23.592 s | 339.90 MB |

The run took 25.526 seconds including checks and queries. The largest sampled size of the temporary database and SQLite sidecars was 347.90 MB. Peak process resident memory was 129.72 MB. Sizes use decimal MB.

| Directory request | Rows returned | Median | 95th percentile |
|---|---:|---:|---:|
| First page | 30 | 0.099 ms | 0.330 ms |
| Second page using the continuation cursor | 30 | 0.090 ms | 0.256 ms |
| Name search for `Ava Nelson` | 30 | 3.562 ms | 53.059 ms |
| ID search for `B1000000` | 1 | 0.199 ms | 0.338 ms |
| No match for `Unlistedxyz` | 0 | 0.164 ms | 0.196 ms |

Each timing covers a direct call to `Store.directory`. Each query ran once to warm the cache, then 20 times with the same arguments. The 95th percentile is the 19th sorted observation. The test checked both patient and FTS5 table counts, confirmed every imported chart had a visit and a document, and checked that the first two pages contained 60 distinct IDs.

## Reproduce

Run from the project directory with Node.js 24 and at least 700 MB free. The first command runs a smaller check. The second repeats the full scale test.

```sh
node backend/bench.cjs
node backend/bench.cjs --million
```

[The script](backend/bench.cjs) creates a fresh temporary database and removes it on normal exit. It imports batches of 50 charts, each containing a Patient, an Encounter and a short local note. The remaining patients arrive in SQL batches of up to 10,000 using generated names, birth dates and distinct IDs. The application’s directory indexes, counts and FTS5 triggers remain active. The script checkpoints SQLite’s write-ahead log before reporting database size.

## Limits

These measurements cover one local process with repeated, warm queries and a predictable synthetic name distribution. They exclude network requests, browser rendering, concurrent users, chart-wide search, LLM extraction, embedding generation and wiki publication. The 998,000 extra directory rows have no imported document history. Capacity and latency for a million fully populated charts remain untested.
