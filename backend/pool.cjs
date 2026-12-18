'use strict';
const { fork, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');

function pool(dbFile, store, python = process.env.CLEARLEAF_PYTHON) {
  const supplied = path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
  const choices = python ? [python] : [...(fs.existsSync(supplied) ? [supplied] : []), 'python3', 'python'];
  const script = path.join(__dirname, 'search.py');
  const children = new Set(), jobs = new Map();
  let encoder, reader, serial = 0, stopped = false;

  function finish(child, reply) {
    const job = jobs.get(reply?.id);
    if (!job || job.child !== child) return;
    clearTimeout(job.timer);
    jobs.delete(reply.id);
    job.resolve(reply.error ? null : reply);
  }
  function track(child) {
    children.add(child);
    const release = () => {
      if (!children.delete(child)) return;
      if (child === reader) reader = undefined;
      if (child === encoder) encoder = undefined;
      for (const [id, job] of jobs) if (job.child === child) finish(child, { id, error: true });
    };
    child.once('exit', release);
    child.once('error', release);
    return child;
  }
  function launchEncoder() {
    const child = track(fork(path.join(__dirname, 'embed.cjs'), [dbFile], {
      windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc']
    }));
    child.on('message', message => finish(child, message));
    child.once('exit', () => {
      if (!stopped) setTimeout(() => { if (!stopped) launchEncoder(); }, 2000).unref();
    });
    encoder = child;
  }
  function launchReader() {
    if (stopped || !choices.length || !fs.existsSync(script)) return;
    const child = track(spawn(choices.shift(), ['-u', script, dbFile], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, PYTHONUTF8: '1' }
    }));
    reader = child;
    child.stdin.on('error', () => child.kill());
    child.once('close', launchReader);
    createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
      try { finish(child, JSON.parse(line)); } catch { /* Ignore non-protocol output. */ }
    });
  }
  function request(child, input, ms) {
    if (!child?.pid || stopped || jobs.size >= 64) return Promise.resolve(null);
    return new Promise(resolve => {
      const id = ++serial;
      const fail = () => finish(child, { id, error: true });
      const timer = setTimeout(fail, ms);
      jobs.set(id, { child, resolve, timer });
      const message = { id, ...input };
      try {
        if (child === encoder) child.send(message, error => { if (error) fail(); });
        else child.stdin.write(JSON.stringify(message) + '\n', error => { if (error) fail(); });
      } catch { fail(); }
    });
  }

  // Parameterized scope and quoted search terms match the visible search mode.
  function lexical(question, pid) {
    const terms = question.match(/[\p{L}\p{N}]+/gu)?.slice(0, 64) || [];
    if (!terms.length) return [];
    return store.stmt("SELECT r.pid,r.rid,r.kind,'Keyword' AS via,-bm25(search) AS score " +
      "FROM search JOIN record r ON r.id=search.rowid WHERE search MATCH ? AND ((? IS NULL AND r.pid<>'') OR r.pid=?) " +
      'ORDER BY bm25(search),r.id LIMIT 40').all(terms.map(term => '"' + term + '"').join(' OR '), pid, pid);
  }
  async function search(question, pid) {
    const encoded = reader ? await request(encoder, { question }, 15000) : null;
    const vector = encoded?.vector?.length === 384 && encoded.vector.every(Number.isFinite) ? encoded.vector : null;
    const result = await request(reader, { question, pid, vector }, 20000);
    const fallback = !Array.isArray(result?.rows);
    const rows = fallback ? lexical(question, pid) : result.rows.filter(r =>
      typeof r?.pid === 'string' && (pid === null ? r.pid !== '' : r.pid === pid) && typeof r.rid === 'string');
    return { hits: store.hits(rows), approximate: !fallback && !!result.approximate,
      semantic: !fallback && !!vector, pending: store.stats().pending, fallback };
  }
  function close() {
    stopped = true;
    for (const [id, job] of jobs) finish(job.child, { id, error: true });
    for (const child of children) {
      if (child.connected) child.disconnect();
      child.stdin?.end();
      if (child.exitCode === null) child.kill();
    }
  }
  launchEncoder();
  launchReader();
  return { search, close, get python() { return !!reader?.pid; } };
}
module.exports = { pool };
