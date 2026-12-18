// Read-only SMART on FHIR R4 adapter for the SMART Health IT synthetic sandbox.
(() => {
  'use strict';
  const types = [
    'Encounter', 'Condition', 'Observation', 'DiagnosticReport', 'Procedure',
    'MedicationRequest', 'MedicationStatement', 'AllergyIntolerance',
    'Immunization', 'CarePlan', 'DocumentReference', 'ClinicalImpression', 'Composition'
  ];
  const PAGE_SIZE = 100, PAGE_LIMIT = 50, WORKERS = 3;
  const sessionKey = 'wiki.smart';

  // Preset 3 selects standalone patient launch in the SMART Health IT launcher.
  const preset = [3, '', '', 'AUTO', 0, 0, 0, '', '', '', '', '', '', '', 0, 1, ''];
  const encoded = btoa(JSON.stringify(preset)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const settings = Object.freeze({
    iss: 'https://launch.smarthealthit.org/v/r4/sim/' + encoded + '/fhir',
    clientId: 'my_web_app', // Public identifier, never a client secret.
    scope: ['launch/patient', ...['Patient', ...types].map(type => 'patient/' + type + '.read')].join(' '),
    redirectUri: new URL('./', location.href).href,
    pkceMode: 'required',
    completeInTarget: true
  });
  const base = new URL(settings.iss + '/');

  function active() {
    try { return Boolean(sessionStorage.getItem(sessionKey)); } catch { return false; }
  }

  function disconnect() {
    const key = sessionStorage.getItem(sessionKey);
    if (key) {
      sessionStorage.removeItem(key);
      if (sessionStorage.getItem('SMART_KEY') === JSON.stringify(key)) sessionStorage.removeItem('SMART_KEY');
    }
    sessionStorage.removeItem(sessionKey);
  }

  async function connect() {
    if (location.protocol === 'file:') throw Error('server');
    disconnect();
    // Discard any launch overrides in the address bar before SDK discovery.
    history.replaceState(null, '', location.pathname);
    const stateKey = crypto.randomUUID();
    sessionStorage.setItem(sessionKey, stateKey);
    try {
      await FHIR.oauth2.authorize({ ...settings, stateKey });
    } catch {
      if (sessionStorage.getItem(sessionKey) === stateKey) disconnect();
      throw Error('auth');
    }
  }

  async function authorizedClient(stateKey) {
    const params = new URLSearchParams(location.search);
    try {
      if (!stateKey || params.has('error') || params.getAll('state').length > 1 ||
          params.getAll('code').length > 1 ||
          ((params.has('code') || params.has('state')) && params.get('state') !== stateKey)) {
        throw Error('auth');
      }
      // Exchange the single-use code with PKCE, or resume this tab's session.
      const client = await FHIR.oauth2.ready({ stateKey });
      const { tokenResponse, serverUrl, expiresAt } = client.state;
      if (serverUrl !== settings.iss || !tokenResponse?.access_token ||
          (expiresAt && expiresAt <= Date.now() / 1000)) throw Error('auth');
      return client;
    } catch {
      if (sessionStorage.getItem(sessionKey) === stateKey) disconnect();
      throw Error('auth'); // Do not surface an SDK exception or its request data.
    } finally {
      history.replaceState(null, '', location.pathname);
    }
  }

  const validId = id => typeof id === 'string' && /^[A-Za-z0-9.-]{1,64}$/.test(id) && id !== '.' && id !== '..';
  function matchesPatient(resource, id) {
    if (globalThis.PatientScope && !PatientScope.matches(resource, id)) return false;
    // Two of these R4 resources use patient instead of subject.
    const field = ['AllergyIntolerance', 'Immunization'].includes(resource.resourceType) ? 'patient' : 'subject';
    const ref = resource[field]?.reference;
    if (typeof ref !== 'string') return false;
    // Compare local, versioned and absolute references as strings. Never load them.
    const path = ref.replace(/\/_history\/[A-Za-z0-9.-]{1,64}$/, '');
    const patient = 'Patient/' + id;
    return path === patient || path === '/' + patient || path === base.href + patient ||
      path === 'https://r4.smarthealthit.org/' + patient || path === 'http://r4.smarthealthit.org/' + patient;
  }

  function nextPage(link, previous, type, id) {
    if (typeof link !== 'string' || !link.trim()) throw Error('page');
    const url = new URL(link, previous);
    // A server can return a type-specific URL or a cursor at the FHIR root.
    const paths = [base.pathname + type, base.pathname + type + '/', base.pathname, base.pathname.slice(0, -1)];
    if (url.origin !== base.origin || !paths.includes(url.pathname) || url.username || url.password || url.hash) {
      throw Error('page');
    }
    for (const key of ['patient', 'subject']) {
      for (const value of url.searchParams.getAll(key)) {
        if (value !== id && value !== 'Patient/' + id) throw Error('page');
      }
    }
    return url.href;
  }

  function requestOptions() {
    return { signal: AbortSignal.timeout(25000), redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer' };
  }

  async function search(client, id, type, stateKey) {
    // Every query is scoped to the authorized patient. No code or date filter.
    const query = new URLSearchParams({ patient: id, _count: String(PAGE_SIZE) });
    let url = new URL(type + '?' + query, base).href;
    const visited = new Set(), resources = new Map();
    let status = 'ok', pages = 0, total = 0;
    try {
      while (url && pages < PAGE_LIMIT) {
        if (visited.has(url) || sessionStorage.getItem(sessionKey) !== stateKey) throw Error('page');
        visited.add(url);
        // Ask the SDK for one page only. Inspect next links before sending a token.
        const page = await client.request({ url, ...requestOptions() }, { pageLimit: 1 });
        if (page?.resourceType !== 'Bundle' || page.type !== 'searchset' ||
            (page.entry != null && !Array.isArray(page.entry))) throw Error('format');
        pages++;
        if (Number.isInteger(page.total)) total = Math.max(total, page.total);
        for (const entry of page.entry || []) {
          const resource = entry?.resource;
          if (entry?.search?.mode === 'include') continue;
          if (resource?.resourceType !== type || !validId(resource.id) || !matchesPatient(resource, id)) {
            // Includes OperationOutcome warnings and records whose owner cannot be verified.
            status = 'partial';
            continue;
          }
          resources.set(resource.id, resource);
        }
        const next = page.link?.find(link => link?.relation === 'next');
        url = next ? nextPage(next.url, url, type, id) : '';
      }
      if (url || total > resources.size) status = 'partial';
    } catch {
      status = pages ? 'partial' : 'failed';
    }
    return { resources: [...resources.values()], coverage: { type, count: resources.size, status } };
  }

  async function complete() {
    if (location.protocol === 'file:') throw Error('server');
    const stateKey = sessionStorage.getItem(sessionKey);
    const client = await authorizedClient(stateKey);
    const id = client.patient?.id;
    if (!validId(id) || (client.state.tokenResponse.patient != null && client.state.tokenResponse.patient !== id)) throw Error('context');
    let patient;
    try {
      patient = await client.patient.read(requestOptions());
    } catch {
      throw Error('patient');
    }
    if (patient?.resourceType !== 'Patient' || patient.id !== id || (globalThis.PatientScope && !PatientScope.matches(patient, id))) throw Error('context');

    // Limit concurrency and preserve schema order independently of response timing.
    const results = [];
    let cursor = 0;
    async function worker() {
      while (cursor < types.length) {
        const index = cursor++;
        results[index] = await search(client, id, types[index], stateKey);
      }
    }
    await Promise.all(Array.from({ length: WORKERS }, worker));
    if (sessionStorage.getItem(sessionKey) !== stateKey) throw Error('auth');
    const scope = client.state.tokenResponse?.scope;
    return {
      patient, resources: results.flatMap(item => item.resources),
      granted: typeof scope === 'string' ? scope : '',
      coverage: results.map(item => item.coverage)
    };
  }

  globalThis.WikiSmart = { settings, connect, active, disconnect, complete };
})();
