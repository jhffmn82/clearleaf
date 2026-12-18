'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {DatabaseSync} = require('node:sqlite');
const {generate} = require('../backend/cohort-counts.cjs');
const {service,fields} = require('../dist/research.js');

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE metadata(key,value);
    INSERT INTO metadata VALUES ('synthea','synthea-5-2019');
    CREATE TABLE archive_map(pid,kind,disposition,done);
    CREATE TABLE resource(pid,key,snapshot);
    CREATE TABLE record(pid,kind,bundle,evidence,body);
  `);
  const source = (pid,type,id,kind,category,date) => {
    const key = type + '/' + id;
    db.prepare('INSERT INTO archive_map VALUES (?,?,?,1)').run(pid,type,'chart');
    db.prepare('INSERT INTO resource VALUES (?,?,?)').run(pid,key,'{"versions":[{}]}');
    db.prepare('INSERT INTO record VALUES (?,?,?,?,?)').run(pid,kind,key,
      JSON.stringify([{category,date,text:'DO-NOT-PUBLISH',source:key}]), 'secret note');
  };
  source('Patient/one','Patient','one','abstract',undefined,'2023-01-01');
  source('Patient/two','Patient','two','abstract',undefined,'2021-05-03');
  source('Patient/one','Observation','test1','fact','results','2018-12-12');
  source('Patient/one','Observation','test2','fact','results','2020-02-12');
  source('Patient/one','ImagingStudy','test3','fact','results','2020');
  source('Patient/two','ImagingStudy','test4','fact','results','2024-01');
  source('Patient/two','DiagnosticReport','test5','chunk',undefined,'0008-02-01');
  db.exec("INSERT INTO record VALUES ('Patient/smart','fact','Condition/other','[]','Excluded')");
  return db;
}
test('distinct charts are counted once across overlapping types and periods',t => {
  const snapshot = generate(fixture(t)), api = service(snapshot);
  assert.doesNotMatch(JSON.stringify(snapshot),/Patient\/|test\d|DO-NOT-PUBLISH|secret note|smart|Excluded|2018-12-12/);
  assert.equal(api.charts,2);
  assert.equal(api.query().rows,7);
  assert.equal(api.query().dated,4);
  const q = api.query({category:'results'});
  assert.equal(q.rows,4);
  assert.equal(q.patients,2);
  assert.equal(q.types,2);
  assert.equal(q.groups.reduce((s,r) => s+r.patients,0),3);
  assert.equal(api.query({kind:'fact',period:'2020–2026'}).rows,3);
  assert.equal(api.query({period:'Unclassified'}).rows,3);
  assert.equal(api.query({category:'results',source:'DiagnosticReport'}).rows,0);
  assert.throws(() => api.query({pid:'Patient/one'}));
  assert.throws(() => api.query({kind:"fact' OR true"}));
  assert.throws(() => api.query({kind:'chunk',category:'results'}));
  assert.throws(() => api.query({},'body'));
});
test('rendered SQL reproduces totals and breakdowns, including empty filters',t => {
  const db = fixture(t), api = service(generate(db));
  for (const filters of [{},{kind:'fact'},{period:'2020–2026'},{source:'ImagingStudy'},
    {source:'DiagnosticReport',category:'results'},{kind:'abstract',period:'Unclassified'}]) {
    for (const group of fields) {
      const {sql,groupSQL,groups,...totals} = api.query(filters,group);
      const metrics = r => ({rows:r.indexed_rows,patients:r.patients,types:r.source_types,dated:r.dated_rows});
      assert.deepEqual(totals,metrics(db.prepare(sql).get()));
      assert.deepEqual(groups,db.prepare(groupSQL).all().map(r => ({value:r[group],...metrics(r)})));
    }
  }
});
test('rejects mixed workspaces, edits and untrusted dimensions',t => {
  const db = fixture(t);
  db.exec("INSERT INTO resource VALUES ('Patient/smart','Patient/smart','{}')");
  assert.throws(() => generate(db),/unmodified/);
  db.exec("DELETE FROM resource WHERE pid='Patient/smart'; UPDATE resource SET snapshot='{}'");
  assert.throws(() => generate(db),/unmodified/);
  const other = fixture(t);
  other.exec("UPDATE record SET bundle='UnknownPrivateValue/test' WHERE kind='fact'");
  assert.throws(() => generate(other),/Unknown aggregate/);
  other.exec('DELETE FROM metadata');
  assert.throws(() => generate(other),/complete Synthea/);
});
test('bundled snapshot carries only dimension tokens and integer counts',() => {
  require('../dist/cohort-counts.js');
  const data = globalThis.ClearleafCounts, api = service(data);
  assert.deepEqual(Object.keys(data).sort(),['asOf','cells','charts']);
  assert.match(data.asOf,/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.equal(api.charts,625);
  assert.equal(api.query().patients,625);
  for (const [kind,type,category,period,...counts] of data.cells) {
    assert.ok(['','abstract','fact','cell','chunk'].includes(kind));
    assert.ok(!type || Ledger.types.includes(type));
    assert.ok(['','-','allergies','care','conditions','immunizations','medications','notes','procedures','results'].includes(category));
    assert.ok(['','1900–1999','2000–2009','2010–2019','2020–2026','Unclassified'].includes(period));
    assert.equal(counts.length,4);
    assert.ok(counts.every(n => Number.isSafeInteger(n) && n >= 0));
    assert.ok(counts[1] <= 625 && counts[1] <= counts[0] && counts[3] <= counts[0]);
  }
});
