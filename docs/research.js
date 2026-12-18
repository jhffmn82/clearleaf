// The exporter and the SQL panel use the same dimensions. No patient-level
// records, tokens or search terms are loaded by the standalone page.
(() => {
  'use strict';
  const fields = ['kind', 'source', 'category', 'period'];
  const periods = ['1900–1999', '2000–2009', '2010–2019', '2020–2026', 'Unclassified'];
  const base = `WITH cohort AS (
  SELECT DISTINCT pid FROM archive_map
  WHERE kind = 'Patient' AND disposition = 'chart' AND done = 1
), indexed AS (
  SELECT r.pid, r.kind,
    substr(r.bundle, 1, instr(r.bundle, '/') - 1) AS source,
    CASE WHEN r.kind = 'fact'
      THEN json_extract(r.evidence, '$[0].category')
      ELSE '-' END AS category,
    CASE WHEN r.kind <> 'abstract'
      THEN substr(json_extract(r.evidence, '$[0].date'), 1, 4)
    END AS yr
  FROM record AS r JOIN cohort ON cohort.pid = r.pid
), rows_by_period AS (
  SELECT pid, kind, source, category,
    CASE WHEN yr GLOB '[12][0-9][0-9][0-9]' THEN
      CASE WHEN yr BETWEEN '1900' AND '1999' THEN '1900–1999'
           WHEN yr BETWEEN '2000' AND '2009' THEN '2000–2009'
           WHEN yr BETWEEN '2010' AND '2019' THEN '2010–2019'
           WHEN yr BETWEEN '2020' AND '2026' THEN '2020–2026'
           ELSE 'Unclassified' END
    ELSE 'Unclassified' END AS period
  FROM indexed
)`;
  function sql(filters = {}, group) {
    if (group && !fields.includes(group)) throw Error('Invalid group');
    const clauses = fields.filter(key => filters[key]).map(key =>
      key + " = '" + String(filters[key]).replaceAll("'", "''") + "'");
    return base + '\nSELECT ' + (group ? group + ',\n       ' : '') +
      'COUNT(*) AS indexed_rows,\n       COUNT(DISTINCT pid) AS patients,\n' +
      "       COUNT(DISTINCT source) AS source_types,\n       COUNT(CASE WHEN period <> 'Unclassified' THEN 1 END) AS dated_rows\n" +
      'FROM rows_by_period' + (clauses.length ? '\nWHERE ' + clauses.join('\n  AND ') : '') +
      (group ? '\nGROUP BY ' + group + '\nORDER BY indexed_rows DESC, ' + group : '') + ';';
  }
  function createIndex(snapshot) {
    const key = filters => fields.map(f => filters[f] || '').join('|');
    const cells = new Map(), options = Object.fromEntries(fields.map(f => [f,new Set()]));
    for (const [kind, source, category, period, rows, patients, types, dated] of snapshot.cells) {
      const filters = {kind, source, category, period};
      for (const field of fields) if (filters[field]) options[field].add(filters[field]);
      cells.set(key(filters), {rows, patients, types, dated});
    }
    const values = field => field === 'period' ? periods.filter(p => options.period.has(p)) : [...options[field]].sort();
    function lookup(filters = {}) {
      return cells.get(key(filters)) || {rows:0, patients:0, types:0, dated:0};
    }
    function breakdown(filters, group) {
      const valuesToShow = filters[group] ? [filters[group]] : values(group);
      return valuesToShow.map(value => ({value, ...lookup({...filters, [group]:value})}))
        .filter(row => row.rows).sort((a,b) => b.rows - a.rows || (a.value < b.value ? -1 : 1));
    }
    return {lookup, values, breakdown};
  }
  function service(snapshot, db = createIndex(snapshot)) {
    const options = Object.freeze(Object.fromEntries(fields.map(field =>
      [field,Object.freeze(db.values(field).filter(x => x !== '-'))])));
    function query(filters = {}, group = 'source') {
      if (!filters || typeof filters !== 'object' || Array.isArray(filters) ||
          !fields.includes(group) || Object.keys(filters).some(k =>
            !fields.includes(k) || (filters[k] !== '' && !options[k].includes(filters[k]))) ||
          (filters.category && filters.kind && filters.kind !== 'fact')) throw Error('Unsupported filter');
      const safe = Object.fromEntries(Object.entries(filters));
      return {sql:sql(safe),groupSQL:sql(safe,group),...db.lookup(safe),groups:db.breakdown(safe,group)};
    }
    return {options, query, charts:snapshot.charts, asOf:snapshot.asOf};
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = {base, fields, periods, sql, createIndex, service};
    return;
  }
  const byId = id => document.getElementById(id);
  const snapshot = globalThis.ClearleafCounts;
  if (!snapshot?.cells?.length) {
    byId('loading').textContent = 'The count snapshot is unavailable. Please reopen this page with its bundled files.';
    return;
  }
  const db = createIndex(snapshot);
  const fmt = n => n.toLocaleString('en-US');
  const pct = n => n.toLocaleString('en-US',{style:'percent',maximumFractionDigits:1});
  const labels = {
    kind:{fact:'Fact', abstract:'Chart abstract', cell:'Visit narrative', chunk:'Source passage'},
    category:{'-':'Outside facts', results:'Results & vitals', notes:'Other notes', allergies:'Allergies',
      conditions:'Conditions', care:'Care', medications:'Medications', procedures:'Procedures', immunizations:'Immunizations'}
  };
  const title = (field, value) => labels[field]?.[value] || value;
  const examples = {
    facts:[{kind:'fact'},'category'],
    medicines:[{kind:'fact',category:'medications'},'source'],
    measurements:[{kind:'fact',category:'results',period:'2020–2026'},'source'],
    undated:[{kind:'chunk',period:'Unclassified'},'source'],
    all:[{},'kind']
  };
  const controls = byId('controls');
  const read = () => Object.fromEntries(fields.map(field => [field,byId(field).value]));
  const buttons = [...document.querySelectorAll('[data-query]')];
  for (const field of fields) {
    for (const value of db.values(field)) {
      if (value !== '-') byId(field).add(new Option(title(field,value),value));
    }
  }
  let showAll = false, rows = [], group, metric;
  function drawRows() {
    const table = byId('distribution'), maximum = Math.max(1,...rows.map(row => row[metric]));
    const limit = showAll ? rows.length : 8;
    table.replaceChildren();
    for (const row of rows.slice(0,limit)) {
      const tr = table.insertRow();
      const name = document.createElement('th');
      name.scope = 'row';
      name.textContent = title(group,row.value);
      tr.append(name);
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.style.setProperty('--amount', 100 * row[metric] / maximum + '%');
      tr.insertCell().append(bar);
      for (const m of ['rows','patients']) {
        const cell = tr.insertCell();
        cell.textContent = fmt(row[m]);
        if (m === metric) cell.className = 'chosen';
      }
    }
    byId('more').hidden = rows.length <= 8;
    byId('more').textContent = showAll ? 'Show top 8' : 'Show all ' + rows.length + ' groups';
    byId('results').hidden = !rows.length;
    byId('empty').hidden = !!rows.length;
    byId('visible').textContent = rows.length ? 'Showing ' + Math.min(rows.length,limit) + ' of ' + rows.length + ' groups' : '';
  }
  function refresh() {
    const filters = read(), result = db.lookup(filters);
    group = byId('group').value;
    metric = byId('metric').value;
    showAll = false;
    for (const button of buttons) {
      const [preset] = examples[button.dataset.query];
      button.setAttribute('aria-pressed', String(fields.every(k => filters[k] === (preset[k] || ''))));
    }
    byId('category').disabled = !!filters.kind && filters.kind !== 'fact';
    byId('patients').textContent = fmt(result.patients);
    byId('share').textContent = pct(result.patients / snapshot.charts) + ' of ' + fmt(snapshot.charts) + ' charts';
    byId('rows').textContent = fmt(result.rows);
    byId('fraction').textContent = pct(result.rows / db.lookup().rows) + ' of all indexed rows';
    byId('types').textContent = fmt(result.types);
    byId('dated').textContent = fmt(result.dated);
    byId('gap').textContent = fmt(result.rows - result.dated) + ' outside date bands';
    byId('heading').textContent = byId('group').selectedOptions[0].textContent;
    rows = db.breakdown(filters,group);
    if (metric === 'patients') rows.sort((a,b) => b.patients-a.patients || b.rows-a.rows);
    drawRows();
    byId('query').textContent = sql(filters,byId('sql-mode').value === 'groups' ? group : null);
    byId('copied').textContent = '';
  }
  const api = service(snapshot,db);
  function apply(filters = {}, group = 'source') {
    const result = api.query(filters,group);
    for (const field of fields) byId(field).value = Object.hasOwn(filters,field) ? filters[field] : '';
    byId('group').value = group;
    byId('metric').value = 'rows';
    refresh();
    return result;
  }
  globalThis.ResearchData = Object.freeze({...api,apply});
  function preset(id) { apply(...examples[id]); }
  controls.addEventListener('change',event => {
    if (event.target.id === 'kind' && !['','fact'].includes(event.target.value)) byId('category').value = '';
    if (event.target.id === 'category' && event.target.value) byId('kind').value = 'fact';
    refresh();
  });
  buttons.forEach(b => b.addEventListener('click',() => preset(b.dataset.query)));
  byId('group').onchange = byId('metric').onchange = byId('sql-mode').onchange = refresh;
  byId('more').onclick = () => { showAll = !showAll; drawRows(); };
  byId('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(byId('query').textContent);
      byId('copied').textContent = 'SQL copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(byId('query'));
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(range);
      byId('copied').textContent = 'SQL selected. Copy with Ctrl+C or ⌘C.';
    }
  };
  byId('population').textContent = fmt(snapshot.charts);
  byId('total').textContent = fmt(db.lookup().rows);
  byId('as-of').textContent = snapshot.asOf + ' UTC';
  preset('facts');
  byId('loading').hidden = true;
  byId('analysis').hidden = false;
})();
