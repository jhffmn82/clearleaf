// Pure text projection shared by the SQLite worker and the browser. Nothing is
// parsed into a DOM, evaluated, fetched or rendered. Escape all output as text.
(() => {
  'use strict';
  if(typeof module==='object'&&module.exports)require('./extra-fhir.js');
  const names = new Map(Object.entries({
    amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', ensp:' ', emsp:' ', thinsp:' ',
    copy:'©', reg:'®', trade:'™', cent:'¢', pound:'£', euro:'€', sect:'§', para:'¶',
    ndash:'–', mdash:'—', minus:'−', hellip:'…', bull:'•', middot:'·', laquo:'«', raquo:'»',
    lsquo:'‘', rsquo:'’', ldquo:'“', rdquo:'”', prime:'′', Prime:'″', permil:'‰',
    deg:'°', plusmn:'±', times:'×', divide:'÷', frac12:'½', frac14:'¼', frac34:'¾',
    sup1:'¹', sup2:'²', sup3:'³', le:'≤', ge:'≥', ne:'≠', asymp:'≈', micro:'µ',
    mu:'μ', alpha:'α', beta:'β', gamma:'γ', delta:'δ', Delta:'Δ', sigma:'σ',
    uarr:'↑', darr:'↓', larr:'←', rarr:'→', sol:'/', percnt:'%', colon:':', shy:''
  }));
  const accents = 'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';
  accents.split(' ').forEach((name, i) => names.set(name, String.fromCharCode(192 + i)));
  function entities(value) {
    return value.replace(/&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, key) => {
      if (key[0] !== '#') return names.get(key) ?? names.get(key.toLowerCase()) ?? match;
      const n = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '\ufffd';
    });
  }

  const block = /^(?:address|article|aside|blockquote|br|caption|dd|div|dl|dt|figure|figcaption|footer|h[1-6]|header|hr|li|main|ol|p|pre|section|table|tbody|thead|tfoot|tr|ul)$/;
  const omit = /^(?:head|title|style|script|template|noscript|iframe|object|svg|canvas|textarea)$/;
  function markup(value) {
    if (typeof value !== 'string') return '';
    const output = [];
    const emit = s => output.push(entities(s).replace(/\s+/gu, ' '));
    const tag = /<(\/?)([a-z][\w.:-]*)|\x3c[!?]/iy;
    let cursor = 0, cell = false, columns = 0;
    while (cursor < value.length) {
      const open = value.indexOf('<', cursor);
      if (open === -1) { emit(value.slice(cursor)); break; }
      if (open > cursor) emit(value.slice(cursor, open));
      if (value.startsWith('<!--', open)) {
        const end = value.indexOf('-->', open + 4);
        if (end === -1) break;
        cursor = end + 3;
        continue;
      }
      tag.lastIndex = open;
      const token = tag.exec(value);
      if (!token) {
        output.push('<');
        cursor = open + 1;
        continue;
      }
      // Quoted attributes can contain '>' and never become part of the text.
      let quote = '', end = tag.lastIndex;
      for (; end < value.length; end++) {
        const ch = value[end];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '>') break;
      }
      if (end === value.length) break;
      cursor = end + 1;
      const closing = !!token[1];
      const name = (token[2] || '').toLowerCase().split(':').pop();
      if (omit.test(name) && !closing && value[end - 1] !== '/') {
        const stop = new RegExp('</(?:[a-z0-9_.-]+:)?' + name + '\\s*>', 'ig');
        stop.lastIndex = cursor;
        if (!stop.exec(value)) break;
        cursor = stop.lastIndex;
        continue;
      }
      if (name === 'th' || name === 'td') {
        cell = !closing;
        if (cell && columns++ > 0) output.push(' | ');
      } else if (block.test(name)) {
        if (name === 'tr' || name === 'table') {
          cell = false;
          columns = 0;
        }
        output.push(cell ? ' ' : '\n');
      }
    }
    // Decoded entity text is intentionally never tokenized as markup again.
    return output.join('').split('\n').map(x => x.trim().replace(/ +/g, ' ')).filter(Boolean).join('\n');
  }

  function fields(r) {
    const list = [];
    const array = value => Array.isArray(value) ? value : [];
    function add(path, text, format = 'text/plain') {
      if (typeof text !== 'string') return;
      if (format === 'text/html' || format === 'application/xhtml+xml') text = markup(text);
      if (text.trim()) list.push({ path, text, format });
    }
    function attachment(a, path) {
      if (typeof a?.contentType !== 'string' || typeof a.data !== 'string') return;
      const type = a.contentType.split(';')[0].trim().toLowerCase();
      if (!['text/plain', 'text/markdown', 'text/html', 'application/xhtml+xml'].includes(type)) return;
      try {
        const bytes = Uint8Array.from(atob(a.data), c => c.charCodeAt(0));
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
        add(path + '.data', text, type);
      } catch { /* Skip malformed or non-UTF-8 content. Never follow an attachment URL. */ }
    }
    if (!r || typeof r !== 'object') return list;
    if (r.resourceType === 'Note') {
      add('text', r.text);
      return list;
    }
    if (r.resourceType === 'DocumentReference') {
      array(r.content).forEach((entry, i) => attachment(entry?.attachment, 'content.' + i + '.attachment'));
    }
    if (r.resourceType === 'DiagnosticReport') {
      array(r.presentedForm).forEach((entry, i) => attachment(entry, 'presentedForm.' + i));
      add('conclusion', r.conclusion);
    }
    if (r.resourceType === 'CarePlan') add('description', r.description);
    if (r.resourceType === 'ClinicalImpression') add('summary', r.summary);
    if (r.resourceType === 'MedicationRequest') {
      array(r.dosageInstruction).forEach((entry, i) => add('dosageInstruction.' + i + '.text', entry?.text));
    }
    if (r.resourceType === 'Composition') {
      const stack = [];
      function queue(sections, prefix) {
        const items = array(sections);
        for (let i = items.length - 1; i >= 0; i--) stack.push([items[i], prefix + '.' + i]);
      }
      queue(r.section, 'section');
      while (stack.length) {
        const [part, path] = stack.pop();
        add(path + '.text.div', part?.text?.div, 'application/xhtml+xml');
        queue(part?.section, path + '.section');
      }
    }
    for(const field of ExtraFHIR.fields(r))add(field.path,field.text,field.format);
    array(r.note).forEach((entry, i) => add('note.' + i + '.text', entry?.text, 'text/markdown'));
    return list;
  }

  function read(r) {
    if (r?.resourceType === 'Note' && typeof r.text === 'string') return r.text;
    return fields(r).map(entry => entry.text).join('\n\n');
  }
  globalThis.SourceBody = Object.freeze({ fields, read, markup });
})();
