// Only explicit patient references establish ownership. Names are display hints.
(() => {
  'use strict';
  const valid = id => /^[A-Za-z0-9.-]{1,64}$/.test(id) && id !== '.' && id !== '..';
  const clean = s => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '';
  const day = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !s.startsWith('0000') &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

  function fromText(text) {
    const fields = new Map(), ids = new Set(), visits = new Set();
    let header = true, invalid = false;
    for (const line of String(text ?? '').split(/\r\n?|\n|\u2028|\u2029/)) {
      if (!line.trim()) continue;
      const label = /^(patient id|patient name|encounter id|document date)\s*:\s*(.*)$/i.exec(line.trim());
      if (!label) { header = false; continue; }
      const key = label[1].toLowerCase(), value = label[2].trim();
      if (key === 'patient id' || key === 'encounter id') {
        // A second header in pasted text could describe a different person.
        // Never accept identifiers embedded in a narrative or a later header.
        const patient = key === 'patient id', prefix = patient ? 'Patient/' : 'Encounter/';
        const id = value.startsWith(prefix) ? value.slice(prefix.length) : value;
        if (!header || !valid(id) || /^(?:unknown|none|null|undefined|missing|unassigned|-+)$/i.test(id)) invalid = true;
        (patient ? ids : visits).add(prefix + id);
      } else if (header) {
        if (key === 'patient name' && fields.has(key) &&
            clean(fields.get(key)).toLowerCase() !== clean(value).toLowerCase()) invalid = true;
        fields.set(key, value);
      }
    }
    const date = fields.get('document date');
    const result = { patient: '', name: '', date: day(date) ? date : '', encounter: '', reason: '' };
    if (invalid || ids.size > 1 || visits.size > 1) {
      result.reason = 'Invalid or conflicting identifiers. Review the document before linking it.';
    } else if (!ids.size) {
      result.reason = 'No patient ID in the header. This document will stay in the library.';
    } else {
      result.patient = [...ids][0];
      result.name = clean(fields.get('patient name'));
      result.encounter = [...visits][0] || '';
    }
    return result;
  }

  function inactive(r) {
    const excluded = code => ['inactive', 'entered-in-error', 'superseded'].includes(code);
    return r.active === false || excluded(r.status) || excluded(r.docStatus) ||
      [r.verificationStatus, r.clinicalStatus].some(s =>
        Array.isArray(s?.coding) && s.coding.some(c => excluded(c?.code)));
  }

  // Rebuild on every read of the ledger. Never ingest the projected rows into
  // the persistent store. A Patient resource takes precedence as soon as it arrives.
  function project(rows) {
    const known = new Set(rows.filter(row => Ledger.raw(row)?.resourceType === 'Patient').map(row => row.key));
    const groups = new Map();
    for (const row of rows) {
      const r = Ledger.raw(row);
      if (!r || r.resourceType === 'Patient' || inactive(r)) continue;
      const key = ChartGraph.patientRef(r);
      if (!key || known.has(key) || !valid(key.slice('Patient/'.length))) continue;
      const refs = ChartGraph.ownerFields(r);
      if (!refs.length || refs.some(x => ChartGraph.patientRef({ subject: x }) !== key)) continue;
      if (!groups.has(key)) groups.set(key, { sources: new Set(), names: new Map() });
      const group = groups.get(key);
      group.sources.add(row.key);
      for (const reference of refs) {
        const name = clean(reference.display);
        if (name && !group.names.has(name.toLowerCase())) group.names.set(name.toLowerCase(), name);
      }
    }
    const generated = [];
    for (const [key, { sources, names }] of groups) {
      const patient = {
        resourceType: 'Patient', id: key.slice('Patient/'.length), generated: true,
        derivedFrom: [...sources]
      };
      if (names.size === 1) patient.name = [{ text: names.values().next().value }];
      if (names.size > 1) patient.conflict = true;
      generated.push(patient);
    }
    return rows.concat(Ledger.ingest([], generated).rows);
  }

  globalThis.Identity = Object.freeze({ fromText, project });
})();
