'use strict';
// Aggregate-only read of the public synthetic cohort. Never follow references
// or attachment URLs. No patient identifiers, names or source text are logged.
const run = require('node:util').promisify(require('node:child_process').execFile);
const { createHash } = require('node:crypto');
const server = 'https://r4.smarthealthit.org/';
const tag = 'synthea-5-2019';
const patients = new Set(), prior = new Set(), additional = new Set(), any = new Set();
const clean = x => typeof x === 'string' ? x
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>|<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\s+/g, ' ').trim() : '';
const log = x => console.log(JSON.stringify(x));
const array = x => Array.isArray(x) ? x : [];
const overlap = (a, b) => [...a].filter(x => b.has(x)).length;

async function get(url) {
  if (!url.startsWith(server)) throw Error('host');
  const { stdout } = await run('curl.exe', ['--compressed', '--max-time', '24', '--retry', '1', '-fsS', url],
    { maxBuffer: 32e6, windowsHide: true });
  return JSON.parse(stdout);
}

async function read(type, fields, collect) {
  const root = type === 'Patient';
  const ref = ['AllergyIntolerance', 'Immunization'].includes(type) ? 'patient' : 'subject';
  let url = server + type + '?' + new URLSearchParams({
    [root ? '_tag' : 'patient._tag']: tag, _count: 500, _format: 'json',
    _elements: root ? 'id,meta' : 'id,' + ref + ',' + fields
  });
  const seen = new Set();
  let total, verified = 0, pages = 0;
  while (url && pages++ < 65) {
    const bundle = await get(url);
    if (bundle.resourceType !== 'Bundle') throw Error('response');
    total ??= bundle.total;
    for (const { resource: r } of array(bundle.entry)) {
      if (r?.resourceType !== type || !r.id || seen.has(r.id)) continue;
      seen.add(r.id);
      if (root) {
        if (!array(r.meta?.tag).some(t => t.code === tag)) continue;
        patients.add(r.id);
      } else {
        const pid = /(?:^|\/)Patient\/([A-Za-z0-9.-]+)(?:\/_history\/[A-Za-z0-9.-]+)?$/.exec(r[ref]?.reference)?.[1];
        if (!pid || !patients.has(pid)) continue;
        collect(r, pid);
      }
      verified++;
    }
    const next = array(bundle.link).find(x => x.relation === 'next')?.url;
    url = next ? new URL(next, server).href.replace('http://r4.smarthealthit.org/', server) : '';
  }
  return { type, total, verified, seen: seen.size, complete: !url && (!Number.isInteger(total) || total === seen.size) };
}

const old = {
  DocumentReference: 'content', Composition: 'section',
  ClinicalImpression: 'summary,note', MedicationStatement: 'note'
};
const checks = {
  ImagingStudy: 'note,description,series,modality,text',
  MedicationAdministration: 'note,dosage,medicationCodeableConcept,medicationReference,text',
  CareTeam: 'note,participant,text',
  QuestionnaireResponse: 'item,text',
  RiskAssessment: 'note,prediction,mitigation,text',
  ServiceRequest: 'note,patientInstruction,code,text',
  AllergyIntolerance: 'note,reaction,code,text',
  Immunization: 'note,vaccineCode,text',
  Procedure: 'note,report,outcome,code,text'
};

async function audit(type, fields, previous = false) {
  const all = new Set(), withText = new Set(), narrative = new Set(), noted = new Set(), distinct = new Set();
  const counts = {};
  function count(k, yes) { if (yes) counts[k] = (counts[k] || 0) + 1; }
  const result = await read(type, fields, (r, pid) => {
    all.add(pid);
    const pieces = [];
    function add(label, values) {
      const parts = values.map(clean).filter(Boolean);
      if (parts.length) {
        count(label, true);
        pieces.push(...parts);
      }
    }
    const notes = array(r.note).map(n => clean(n.text)).filter(Boolean);
    add('note', notes);
    if (notes.length) noted.add(pid);
    if (clean(r.text?.div)) {
      narrative.add(pid);
      count('narrative', true);
      count('generated', r.text.status === 'generated');
    }
    if (previous) {
      add('summary', [r.summary]);
      const sections = [...array(r.section)], rendered = [];
      while (sections.length) {
        const item = sections.pop();
        rendered.push(item.text?.div);
        sections.push(...array(item.section));
      }
      add('sections', rendered);
      add('attachment', array(r.content).map(x => x.attachment).filter(a =>
        a?.data && /^text\/(plain|markdown|html)/i.test(a.contentType)).map(a => Buffer.from(a.data, 'base64').toString('utf8')));
    } else {
      add('description', [r.description]);
      add('seriesDescription', array(r.series).map(s => s.description));
      add('dosageText', [r.dosage?.text]);
      add('instructions', [r.patientInstruction]);
      add('mitigation', [r.mitigation]);
      add('rationale', array(r.prediction).map(v => v.rationale));
      add('reactionDescription', array(r.reaction).map(v => v.description));
      add('reactionNote', array(r.reaction).flatMap(v => array(v.note).map(n => n.text)));
      const items = [...array(r.item)], responses = [];
      let answered = false;
      while (items.length) {
        const item = items.pop();
        items.push(...array(item.item));
        for (const a of array(item.answer)) {
          answered = true;
          responses.push(a.valueString);
          items.push(...array(a.item));
        }
      }
      add('stringAnswer', responses);
      count('answers', answered);
      count('series', r.series?.length);
      count('modality', r.modality?.length);
      count('medication', r.medicationCodeableConcept || r.medicationReference);
      count('dose', r.dosage?.dose);
      count('participants', r.participant?.length);
      count('predictions', r.prediction?.length);
      count('codedOrLabeled', r.code || r.vaccineCode);
      count('reaction', r.reaction?.length);
      count('reportReferences', array(r.report).some(v => v.reference));
      count('outcome', r.outcome);
    }
    if (!pieces.length) return;
    const text = pieces.join(' ');
    count('textRecords', true);
    count('atLeast80', text.length >= 80);
    count('atLeast300', text.length >= 300);
    distinct.add(createHash('sha256').update(text).digest('hex'));
    withText.add(pid);
    (previous ? prior : additional).add(pid);
  });
  if (!previous) all.forEach(pid => any.add(pid));
  log({ ...result, patients: all.size, notePatients: noted.size, textPatients: withText.size,
    narrativePatients: narrative.size, distinctBodies: distinct.size, ...counts });
  if (!result.complete || result.verified !== result.seen) process.exitCode = 1;
  return { type, withText };
}

(async () => {
  const cohort = await read('Patient');
  log(cohort);
  if (!cohort.complete || patients.size !== 625) throw Error('cohort');
  const config = await get(server + 'metadata?_format=json');
  const supported = new Set(array(config.rest).flatMap(group => array(group.resource))
    .filter(r => array(r.searchParam).some(x => x.name === 'patient')).map(r => r.type));
  const unsupported = Object.keys(checks).filter(type => !supported.has(type));
  log({ unsupportedPatientSearch: unsupported });
  const tasks = [...Object.entries(checks), ...Object.entries(old)];
  const completed = [];
  async function worker() {
    while (tasks.length) {
      const [type, fields] = tasks.shift();
      if (!supported.has(type)) { process.exitCode = 1; continue; }
      try { completed.push(await audit(type, fields, type in old)); }
      catch { log({ type, error: 'incomplete' }); process.exitCode = 1; }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  const shared = overlap(additional, prior);
  log({ complete: !process.exitCode, additionalPatients: any.size, baselineTextPatients: prior.size,
    additionalTextPatients: additional.size, sharedTextPatients: shared, newTextPatients: additional.size - shared,
    combinedTextPatients: prior.size + additional.size - shared, overlapByType: Object.fromEntries(completed
      .filter(x => x.type in checks).map(x => [x.type, overlap(x.withText, prior)])) });
})().catch(() => { console.error('Unable to verify the public cohort or capability statement.'); process.exitCode = 1; });
