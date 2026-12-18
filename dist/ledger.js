// Append-only snapshots for one local workspace. No network or storage side effects.
(() => {
  'use strict';
  if(typeof module==='object'&&module.exports)require('./extra-fhir.js');
  const types = Object.freeze([
    'Patient', 'Encounter', 'Condition', 'Observation', 'DiagnosticReport',
    'Procedure', 'MedicationRequest', 'MedicationStatement', 'AllergyIntolerance',
    'Immunization', 'CarePlan', 'DocumentReference', 'ClinicalImpression', 'Composition',
    ...ExtraFHIR.types
  ]);
  const validId = id => typeof id === 'string' && /^[A-Za-z0-9.-]{1,64}$/.test(id)
    && id !== '.' && id !== '..';
  const valid = (resource, local = false) => resource && typeof resource === 'object'
    && !Array.isArray(resource) && validId(resource.id)
    && (types.includes(resource.resourceType) || (local && resource.resourceType === 'Note'));

  // This checks import shape and identity, not full FHIR profiles. Reject an
  // invalid batch before import rather than losing unsupported entries silently.
  function parse(value) {
    const input = typeof value === 'string' ? JSON.parse(value) : value;
    let items;
    if (input?.resourceType === 'Bundle') {
      if (input.entry === undefined) return [];
      if (!Array.isArray(input.entry)) throw Error('Expected a FHIR Bundle entry array.');
      items = input.entry.map(entry => entry?.resource);
    } else {
      items = Array.isArray(input) ? input : [input];
    }
    for (const item of items) {
      if (!valid(item)) throw Error('Each record needs a supported FHIR resource type and a valid ID.');
    }
    return items;
  }

  // Compare JSON structurally. Key order is immaterial, array order is retained.
  function canonical(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
    return '{' + Object.keys(value).sort()
      .map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }

  function freeze(value) {
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  }

  function raw(row) {
    return row?.versions?.[row.current]?.raw;
  }

  function addPatients(set, resource) {
    if (resource.resourceType === 'Patient') set.add('Patient/' + resource.id);
    for (const field of [resource.subject, resource.patient,...ExtraFHIR.patientRefs(resource)]) {
      const ref = typeof field === 'string' ? field : field?.reference;
      if (typeof ref !== 'string' || !ref.trim()) continue;
      // A local or absolute Patient reference can include a history suffix.
      // Treat unresolved references as opaque and never follow them.
      const match = /(?:^|\/)Patient\/([A-Za-z0-9.-]{1,64})(?:\/_history\/[A-Za-z0-9.-]{1,64})?$/.exec(ref);
      set.add(match ? 'Patient/' + match[1] : ref);
    }
  }

  // Prefer server timestamps. FHIR version IDs can be opaque, so a numeric
  // tie-break applies only to two decimal strings, never to arbitrary IDs.
  function newer(incoming, current) {
    const a = incoming.meta || {}, b = current.meta || {};
    const stamp = v => typeof v === 'string' ? Date.parse(v) : NaN;
    const t = stamp(a.lastUpdated), u = stamp(b.lastUpdated);
    if (Number.isFinite(t) && Number.isFinite(u) && t !== u) return t > u;
    const numeric = v => typeof v === 'string' && /^\d{1,64}$/.test(v);
    if (numeric(a.versionId) && numeric(b.versionId)) {
      const x = BigInt(a.versionId), y = BigInt(b.versionId);
      if (x !== y) return x > y;
    }
    if (Number.isFinite(t) !== Number.isFinite(u)) return Number.isFinite(t);
    if (Boolean(a.versionId) !== Boolean(b.versionId)) return Boolean(a.versionId);
    // Local notes and snapshots with no comparable server metadata use import order.
    return true;
  }

  function ingest(rows, resources) {
    const next = rows.slice();
    const positions = new Map(next.map((r, i) => [r.key, i]));
    const result = { rows: next, added: 0, revised: 0, ignored: 0, rejected: 0 };
    for (const resource of resources) {
      if (!valid(resource, true)) {
        result.ignored++;
        continue;
      }
      const key = resource.resourceType + '/' + resource.id;
      const index = positions.get(key);
      const row = next[index];
      const versions = row?.versions || [];
      const patients = new Set();
      if (row?.link?.patient) patients.add(row.link.patient);
      addPatients(patients, resource);
      for (const prior of versions) addPatients(patients, prior.raw);
      if (patients.size > 1) {
        result.rejected++;
        continue;
      }
      // Copy incoming JSON so edits to a draft cannot rewrite an earlier citation.
      const incoming = JSON.parse(JSON.stringify(resource));
      const signature = canonical(incoming);
      if (versions.some(v => canonical(v.raw) === signature)) {
        result.ignored++;
        continue;
      }
      const version = Object.freeze({ raw: freeze(incoming) });
      const history = Object.freeze([...versions, version]);
      if (!row) {
        positions.set(key, next.length);
        next.push({ key, versions: history, current: 0 });
        result.added++;
      } else {
        const current = newer(incoming, raw(row)) ? versions.length : row.current;
        next[index] = { ...row, versions: history, current };
        result.revised++;
      }
    }
    return result;
  }

  globalThis.Ledger = Object.freeze({ types, parse, ingest, raw });
})();
