// Read-only R4 projections for the additional patient-linked sandbox types.
// Only explicit field paths are inspected. References never trigger requests.
(() => {
  'use strict';
  // Display kind, topic, date candidates in order, coded fields.
  const rules = {
    Account: ['Account', 'notes', 'servicePeriod.start', 'type'],
    AdverseEvent: ['Adverse event', 'notes', 'date detected recordedDate', 'event category seriousness severity outcome'],
    Appointment: ['Appointment', 'care', 'start created', 'appointmentType serviceType reasonCode cancelationReason'],
    AppointmentResponse: ['Appointment response', 'care', 'start', 'participantType'],
    Basic: ['Basic record', 'notes', 'created', 'code'],
    BodyStructure: ['Body structure', 'notes', '', 'location morphology locationQualifier'],
    CareTeam: ['Care team', 'care', 'period.start', 'category reasonCode'],
    ChargeItem: ['Charge item', 'notes', 'occurrenceDateTime occurrencePeriod.start enteredDate', 'code'],
    Claim: ['Claim', 'notes', 'created billablePeriod.start', 'type subType'],
    ClaimResponse: ['Claim response', 'notes', 'created', 'type subType'],
    Communication: ['Communication', 'notes', 'sent received', 'category topic medium'],
    CommunicationRequest: ['Communication request', 'notes', 'authoredOn occurrenceDateTime occurrencePeriod.start', 'category medium'],
    Consent: ['Consent', 'notes', 'dateTime', 'scope category'],
    Contract: ['Contract', 'notes', 'issued applies.start', 'type subType'],
    Coverage: ['Coverage', 'notes', 'period.start', 'type'],
    CoverageEligibilityRequest: ['Coverage eligibility request', 'notes', 'created servicedDate servicedPeriod.start', 'priority'],
    CoverageEligibilityResponse: ['Coverage eligibility response', 'notes', 'created servicedDate servicedPeriod.start', ''],
    DetectedIssue: ['Detected issue', 'notes', 'identifiedDateTime identifiedPeriod.start', 'code'],
    Device: ['Device', 'care', '', 'type statusReason'],
    DeviceRequest: ['Device request', 'care', 'authoredOn occurrenceDateTime occurrencePeriod.start', 'codeCodeableConcept reasonCode'],
    DeviceUseStatement: ['Device use statement', 'care', 'timingDateTime timingPeriod.start recordedOn', 'bodySite reasonCode'],
    DocumentManifest: ['Document manifest', 'notes', 'created', 'type'],
    EnrollmentRequest: ['Enrollment request', 'notes', 'created', ''],
    EpisodeOfCare: ['Episode of care', 'care', 'period.start', 'type'],
    ExplanationOfBenefit: ['Explanation of benefit', 'notes', 'created billablePeriod.start', 'type subType'],
    FamilyMemberHistory: ['Family member history', 'notes', 'date', 'relationship condition.code'],
    Flag: ['Flag', 'notes', 'period.start', 'code category'],
    Goal: ['Goal', 'care', 'startDate statusDate', 'description achievementStatus category priority'],
    GuidanceResponse: ['Guidance response', 'notes', 'occurrenceDateTime', 'moduleCodeableConcept reasonCode'],
    ImagingStudy: ['Imaging study', 'results', 'started', 'procedureCode modality reasonCode'],
    ImmunizationEvaluation: ['Immunization evaluation', 'immunizations', 'date', 'targetDisease doseStatus doseStatusReason'],
    ImmunizationRecommendation: ['Immunization recommendation', 'immunizations', 'date', 'recommendation.vaccineCode recommendation.forecastStatus'],
    Invoice: ['Invoice', 'notes', 'date', 'type'],
    List: ['List', 'notes', 'date', 'code'],
    MeasureReport: ['Measure report', 'notes', 'date period.start', 'improvementNotation'],
    Media: ['Media', 'notes', 'createdDateTime createdPeriod.start issued', 'type modality bodySite'],
    MedicationAdministration: ['Medication administration', 'medications', 'effectiveDateTime effectivePeriod.start', 'medicationCodeableConcept statusReason'],
    MedicationDispense: ['Medication dispense', 'medications', 'whenHandedOver whenPrepared', 'medicationCodeableConcept type statusReasonCodeableConcept'],
    MolecularSequence: ['Molecular sequence', 'results', '', 'referenceSeq.chromosome'],
    NutritionOrder: ['Nutrition order', 'care', 'dateTime', 'oralDiet.type supplement.type enteralFormula.baseFormulaType'],
    Person: ['Person link', 'notes', '', ''],
    Provenance: ['Provenance', 'notes', 'recorded occurredDateTime occurredPeriod.start', 'activity reason'],
    QuestionnaireResponse: ['Questionnaire response', 'notes', 'authored', ''],
    RelatedPerson: ['Related person', 'notes', 'period.start', 'relationship'],
    RequestGroup: ['Request group', 'care', 'authoredOn', 'code reasonCode'],
    ResearchSubject: ['Research participation', 'notes', 'period.start', ''],
    RiskAssessment: ['Risk assessment', 'results', 'occurrenceDateTime occurrencePeriod.start', 'code method'],
    ServiceRequest: ['Service request', 'care', 'authoredOn occurrenceDateTime occurrencePeriod.start', 'code category orderDetail reasonCode bodySite'],
    Specimen: ['Specimen', 'results', 'collection.collectedDateTime collection.collectedPeriod.start receivedTime', 'type collection.method collection.bodySite'],
    SupplyDelivery: ['Supply delivery', 'care', 'occurrenceDateTime occurrencePeriod.start', 'type suppliedItem.itemCodeableConcept'],
    SupplyRequest: ['Supply request', 'care', 'authoredOn occurrenceDateTime occurrencePeriod.start', 'itemCodeableConcept category'],
    Task: ['Task', 'care', 'authoredOn executionPeriod.start lastModified', 'code statusReason businessStatus'],
    VisionPrescription: ['Vision prescription', 'care', 'dateWritten created', 'lensSpecification.product']
  };
  const types = Object.freeze(Object.keys(rules));
  const supported = r => typeof r?.resourceType === 'string' && Object.hasOwn(rules, r.resourceType);
  const array = a => Array.isArray(a) ? a : [];
  const words = s => s ? s.split(' ') : [];
  // Walk only named fields, retaining the exact source positions for each
  // repeated entry, for example item.0.productOrService or prediction.1.outcome.
  function walk(value, paths, visit) {
    function descend(v, names, path) {
      if (v == null) return;
      if (Array.isArray(v)) return v.forEach((entry, i) => descend(entry, names, path + '.' + i));
      if (!names.length) return visit(v, path);
      const [key, ...rest] = names;
      descend(v[key], rest, path ? path + '.' + key : key);
    }
    for (const route of words(paths)) descend(value, route.split('.'), '');
  }
  const ownerFields = new Map(Object.entries({
    Account: 'subject', Contract: 'subject', Coverage: 'beneficiary', ResearchSubject: 'individual',
    Appointment: 'participant.actor', AppointmentResponse: 'actor', EnrollmentRequest: 'candidate',
    Person: 'link.target', Provenance: 'target', SupplyRequest: 'deliverTo', Task: 'for'
  }));
  function patientRefs(r) {
    // The caller handles scalar subject and patient. Do not use a policy
    // holder, payee, requester or message recipient as the patient.
    const owners = new Set();
    walk(r, ownerFields.get(r?.resourceType), value => {
      const ref = value?.reference;
      if (typeof ref === 'string' && !/[?#@\s]/.test(ref) &&
          /(?:^|\/)Patient\/[A-Za-z0-9.-]{1,64}(?:\/_history\/[A-Za-z0-9.-]{1,64})?$/.test(ref)) owners.add(ref);
    });
    return [...owners];
  }
  const unsafe = /(?:\b(?:authorization|password|passwd|(?:access[_ -]?|refresh[_ -]?)?token|api[_ -]?key|client[_ -]?secret)["']?\s*[:=]|\bbearer\s+\S+|\bsk-(?:or-|proj-)?[a-z0-9_-]{10,}|https?:\/\/[^\s/]+@|\beyJ[\w-]+\.[\w-]+\.[\w-]+)/i;
  const plain = v => typeof v === 'string' && !unsafe.test(v) ? v : '';
  const label = v => {
    const s = plain(v).trim();
    return s.length <= 240 && !/[\r\n]/.test(s) ? s : '';
  };
  const scalar = v => typeof v === 'boolean' || Number.isFinite(v) ? String(v) : label(v);
  const coding = v => label(v?.display) || label(v?.code);
  const coded = v => array(v?.coding).map(coding).find(Boolean) || coding(v);
  const qty = q => {
    if (!Number.isFinite(q?.value)) return '';
    return [label(q.comparator) + q.value, label(q.unit) || label(q.code) || label(q.currency)].filter(Boolean).join(' ');
  };
  const range = v => [qty(v?.low) && 'low ' + qty(v.low), qty(v?.high) && 'high ' + qty(v.high)].filter(Boolean).join(', ');
  const day = value => {
    const date = plain(value).split('T')[0];
    if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(date) || date.startsWith('0000')) return '';
    const full = date + '2000-01-01'.slice(date.length);
    return Number.isFinite(Date.parse(full)) && new Date(full).toISOString().slice(0, 10) === full ? date : '';
  };
  // Questionnaire branches can nest both directly and beneath a selected answer.
  function answers(r, visit) {
    const pending = [];
    function enqueue(items, prefix) {
      for (let i = array(items).length - 1; i >= 0; --i) pending.push([items[i], prefix + '.' + i]);
    }
    enqueue(r.item, 'item');
    while (pending.length) {
      const [question, base] = pending.pop();
      enqueue(question?.item, base + '.item');
      array(question?.answer).forEach((answer, i) => {
        const path = base + '.answer.' + i;
        if (!answer) return;
        visit(question, base, answer, path);
        enqueue(answer.item, path + '.item');
      });
    }
  }
  const prose = new Map(Object.entries({
    Account: 'description', Appointment: 'description comment patientInstruction', AppointmentResponse: 'comment',
    BodyStructure: 'description', ChargeItem: 'overrideReason', ClaimResponse: 'disposition processNote.text',
    Communication: 'payload.contentString', CommunicationRequest: 'payload.contentString',
    CoverageEligibilityResponse: 'disposition', DetectedIssue: 'detail', DocumentManifest: 'description',
    ExplanationOfBenefit: 'disposition processNote.text', Goal: 'statusReason target.detailString',
    ImagingStudy: 'description series.description', ImmunizationEvaluation: 'description',
    ImmunizationRecommendation: 'recommendation.description', Invoice: 'paymentTerms',
    MedicationAdministration: 'dosage.text', MedicationDispense: 'dosageInstruction.text dosageInstruction.patientInstruction',
    NutritionOrder: 'oralDiet.instruction supplement.instruction enteralFormula.administrationInstruction',
    RequestGroup: 'action.description action.textEquivalent', RiskAssessment: 'prediction.rationale mitigation',
    ServiceRequest: 'patientInstruction', Task: 'description'
  }));
  function fields(r) {
    if (!supported(r)) return [];
    const result = [];
    const add = (value, path) => {
      if (plain(value).trim()) result.push({ path, format: 'text/plain', text: value });
    };
    walk(r, prose.get(r.resourceType), add);
    // Preserve uncoded descriptions as passages, never inferred coded facts.
    walk(r, rules[r.resourceType][3], (value, path) => {
      if (!coded(value)) add(value?.text, path + '.text');
    });
    if (r.resourceType === 'QuestionnaireResponse') {
      answers(r, (_, __, answer, path) => add(answer.valueString, path + '.valueString'));
    }
    return result;
  }
  function references(r) {
    const refs = new Set();
    const routes = [
      'encounter context basedOn partOf reasonReference supportingInfo supportingInfo.valueReference',
      'addresses focus target item.encounter item.detail.encounter diagnosis.condition diagnosis.diagnosisReference',
      'procedure.procedureReference procedureReference request claim insurance.coverage coverage',
      'priorRequest prescription authorizingPrescription specimen study report device deviceReference',
      'resultReference outcomeReference evidence.detail immunizationEvent assessment basis parent',
      'appointment supportingInformation content related.ref entry.item action.resource'
    ];
    walk(r, routes.join(' '), value => {
      const ref = value?.reference;
      if (typeof ref === 'string' && /^(?:(?:https?:\/\/r4\.smarthealthit\.org)?\/)?[A-Z][A-Za-z]+\/[A-Za-z0-9.-]{1,64}(?:\/_history\/[A-Za-z0-9.-]{1,64})?$/.test(ref)
          && !/(?:^|\/)Patient\//.test(ref)) refs.add(ref);
    });
    return [...refs];
  }

  function describe(r) {
    if (!supported(r)) return { title: '', kind: '', date: '', parts: [], references: [] };
    const type = r.resourceType;
    const [kind, category, dates, codes] = rules[type];
    const parts = [], common = [], status = [], attributes = [];
    let date = '', title = kind;
    walk(r, dates, (value, path) => {
      if (!date && day(value)) { date = day(value); common.push(path); }
    });
    const result = { title, kind, date, parts, references: references(r) };
    if (r.status === 'entered-in-error' || r.lifecycleStatus === 'entered-in-error') return result;
    const states = { status: 'status', lifecycleStatus: 'status', participantStatus: 'response',
      intent: 'intent', priority: 'priority', actuality: 'actuality', active: 'active', use: 'use', outcome: 'outcome' };
    for (const [path, name] of Object.entries(states)) {
      if (!scalar(r[path])) continue;
      status.push(name + ' ' + scalar(r[path]));
      common.push(path);
    }
    if (r.doNotPerform === true) { status.unshift('Do not perform'); common.push('doNotPerform'); }
    function add(values, paths, topic = category) {
      const labels = values.filter(Boolean);
      if (!labels.length && !status.length) return;
      parts.push({ category: topic, text: [kind, ...status, ...labels].join(' · '),
        paths: [...new Set([...common, ...paths])] });
    }
    function collect(paths, render, prefix = '') {
      walk(r, paths, (v, path) => {
        const value = render(v);
        if (!value) return;
        attributes.push([prefix + value, path]);
      });
    }
    collect(codes, coded);
    if (attributes.length) title += ' · ' + attributes[0][0];
    switch (type) {
      case 'ImagingStudy':
        collect('numberOfSeries', scalar, 'series ');
        collect('numberOfInstances', scalar, 'instances ');
        break;
      case 'MedicationAdministration':
      case 'MedicationDispense':
        collect('medicationReference', v => label(v.display));
        collect('dosage.dose', qty, 'dose ');
        collect('dosage.route dosageInstruction.route', coded, 'route ');
        collect('dosage.site', coded, 'site ');
        collect('dosage.rateQuantity', qty, 'rate ');
        collect('quantity', qty, 'quantity ');
        collect('daysSupply', qty, 'days supplied ');
        break;
      case 'ServiceRequest':
        collect('quantityQuantity', qty, 'quantity ');
        collect('occurrenceDateTime occurrencePeriod.start', day, 'requested for ');
        break;
      case 'CareTeam': collect('name', label); break;
      case 'Claim':
      case 'ExplanationOfBenefit':
        collect('total', qty, 'claim total ');
        collect('payment.amount', qty, 'payment amount ');
        collect('billablePeriod.start', day, 'billing period starts ');
        collect('billablePeriod.end', day, 'billing period ends ');
        break;
      case 'Coverage':
        collect('payor', v => label(v.display), 'payer ');
        collect('period.start', day, 'starts ');
        collect('period.end', day, 'ends ');
        break;
      case 'Device':
        collect('deviceName.name', label);
        collect('manufacturer', label, 'manufacturer ');
        collect('modelNumber', label, 'model ');
        break;
      case 'DeviceUseStatement':
        collect('device', v => label(v.display));
        break;
      case 'SupplyRequest':
      case 'SupplyDelivery':
        collect('quantity suppliedItem.quantity', qty, 'quantity ');
        break;
      case 'Invoice': collect('totalGross', qty, 'total '); break;
    }
    if (attributes.length) add(attributes.map(([value]) => value), attributes.map(([, path]) => path));
    // Each repeated row retains its own field paths and the enclosing status.
    function detail(v, prefix, labelText, specs) {
      const values = [], paths = [];
      for (const [route, render, lead = ''] of specs) {
        walk(v, route, (item, path) => {
          const value = render(item);
          if (value) { values.push(lead + value); paths.push(prefix + '.' + path); }
        });
      }
      if (values.length) add([labelText, ...values], paths);
    }
    const each = (route, name, specs) => walk(r, route, (v, path) => detail(v, path, name, specs));
    if (type === 'ImagingStudy') each('series', 'Series', [
      ['modality bodySite laterality', coded], ['numberOfInstances', scalar, 'instances ']
    ]);
    if (type === 'CareTeam') each('participant', 'Participant', [
      ['role', coded], ['member', x => label(x.display)], ['period.start', day, 'from '], ['period.end', day, 'to ']
    ]);
    if (type === 'RiskAssessment') each('prediction', 'Prediction', [
      ['outcome', coded, 'outcome '], ['probabilityDecimal', scalar, 'probability '],
      ['probabilityRange', range, 'probability '], ['qualitativeRisk', coded, 'risk '],
      ['relativeRisk', scalar, 'relative risk '], ['whenPeriod.start', day, 'from '], ['whenPeriod.end', day, 'to ']
    ]);
    if (type === 'Goal') each('target', 'Target', [
      ['measure', coded], ['detailQuantity', qty], ['detailRange', range], ['detailCodeableConcept', coded],
      ['detailBoolean detailInteger', scalar], ['dueDate', day, 'due '], ['dueDuration', qty, 'due in ']
    ]);
    if (type === 'Claim' || type === 'ExplanationOfBenefit') {
      each('item', r.use === 'preauthorization' || r.use === 'predetermination' ? 'Requested item' : 'Billing item', [
        ['productOrService', coded], ['servicedDate servicedPeriod.start', day, 'service date '],
        ['quantity', qty, 'quantity '], ['net', qty, 'net ']
      ]);
      each('diagnosis', 'Billing diagnosis code', [['diagnosisCodeableConcept', coded]]);
      each('procedure', 'Billing procedure code', [['procedureCodeableConcept', coded], ['date', day]]);
      if (type === 'ExplanationOfBenefit') each('total', 'Total', [['category', coded], ['amount', qty]]);
    }
    if (type === 'QuestionnaireResponse') answers(r, (q, base, answer, path) => {
      const prompt = label(q.text) || label(q.linkId);
      const questionPath = base + (label(q.text) ? '.text' : '.linkId');
      for (const [key, render] of Object.entries({
        valueBoolean: scalar, valueDecimal: scalar, valueInteger: scalar, valueDate: day,
        valueDateTime: day, valueTime: label, valueCoding: coded, valueQuantity: qty
      })) {
        const value = render(answer[key]);
        if (value) add([prompt && 'Question “' + prompt + '”', 'Answer ' + value],
          [path + '.' + key, ...(prompt ? [questionPath] : [])]);
      }
    });
    if (!parts.length) add([], []);
    result.title = title;
    return result;
  }

  globalThis.ExtraFHIR = Object.freeze({ types, describe, fields, patientRefs });
})();
