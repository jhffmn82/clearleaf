// Fictional FHIR R4 records for the offline wiki. All references stay inside one chart.
(() => {
  'use strict';
  const loinc = 'http://loinc.org';
  const ucum = 'http://unitsofmeasure.org';
  const terms = 'http://terminology.hl7.org/CodeSystem/';
  const concept = (text, system, code) => system ? { text, coding: [{ system, code, display: text }] } : { text };
  const at = (date, time = '10:00') => date + 'T' + time + ':00Z';
  const ref = (resource, display) => ({
    reference: resource.resourceType + '/' + resource.id,
    ...(display ? { display } : {})
  });
  const staff = display => ({ display });
  const quantity = (value, unit, code = unit) => ({ value, unit, system: ucum, code });
  const encoded = text => btoa(String.fromCharCode(...new TextEncoder().encode(text)));

  function chart(id, given, family, gender, birthDate) {
    const patient = {
      resourceType: 'Patient', id, active: true, gender, birthDate,
      name: [{ use: 'official', text: given + ' ' + family, family, given: [given] }],
      identifier: [{ system: 'https://example.org/demo-id', value: id.toUpperCase() }]
    };
    const resources = [];
    const subject = ref(patient, given + ' ' + family);
    function add(resourceType, id, fields) {
      const r = { resourceType, id, ...fields };
      resources.push(r);
      return r;
    }
    function visit(id, date, title, clinician, facility, reason) {
      const encounter = add('Encounter', id, {
        status: 'finished',
        class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB', display: 'ambulatory' },
        type: [concept(title)], subject, period: { start: at(date), end: at(date, '11:00') },
        participant: [{ individual: staff(clinician) }], serviceProvider: staff(facility),
        reasonCode: [concept(reason)]
      });
      const link = ref(encounter, title);
      const common = { subject, encounter: link };
      const performed = { performer: [staff(clinician)] };
      function diagnosis(condition) {
        (encounter.diagnosis ||= []).push({ condition: ref(condition, condition.code.text) });
      }
      function condition(id, label, icd, onset, resolved) {
        const r = add('Condition', id, {
          ...common, code: concept(label, 'http://hl7.org/fhir/sid/icd-10-cm', icd),
          clinicalStatus: concept(resolved ? 'Resolved' : 'Active', terms + 'condition-clinical', resolved ? 'resolved' : 'active'),
          verificationStatus: concept('Confirmed', terms + 'condition-ver-status', 'confirmed'),
          category: [concept('Problem list item', terms + 'condition-category', 'problem-list-item')],
          onsetDateTime: onset, recordedDate: at(date, '10:18'), recorder: staff(clinician),
          ...(resolved ? { abatementDateTime: resolved } : {})
        });
        diagnosis(r);
        return r;
      }
      function observation(suffix, label, code, value, lab = false) {
        return add('Observation', id + '-' + suffix, {
          ...common, status: 'final', code: concept(label, code ? loinc : undefined, code),
          category: [lab ? concept('Laboratory', terms + 'observation-category', 'laboratory')
            : concept('Vital Signs', terms + 'observation-category', 'vital-signs')],
          effectiveDateTime: at(date, lab ? '10:30' : '10:06'),
          issued: at(date, lab ? '14:10' : '10:07'),
          ...(lab ? { performer: [staff('Meadow Park Laboratory')] } : performed), ...value
        });
      }
      function vitals(sys, dia, pulse, weight, height) {
        observation('bp', 'Blood pressure', '85354-9', { component: [
          { code: concept('Systolic blood pressure', loinc, '8480-6'), valueQuantity: quantity(sys, 'mmHg', 'mm[Hg]') },
          { code: concept('Diastolic blood pressure', loinc, '8462-4'), valueQuantity: quantity(dia, 'mmHg', 'mm[Hg]') }
        ] });
        observation('pulse', 'Heart rate', '8867-4', { valueQuantity: quantity(pulse, 'beats/min', '/min') });
        observation('weight', 'Body weight', '29463-7', { valueQuantity: quantity(weight, 'kg') });
        observation('height', 'Body height', '8302-2', { valueQuantity: quantity(height, 'cm') });
        observation('bmi', 'Body mass index', '39156-5', {
          valueQuantity: quantity(Number((weight / ((height / 100) ** 2)).toFixed(1)), 'kg/m²', 'kg/m2')
        });
      }
      function report(suffix, label, code, results, conclusion, imaging = false) {
        return add('DiagnosticReport', id + '-' + suffix, {
          ...common, status: 'final', code: concept(label, code ? loinc : undefined, code),
          category: [concept(imaging ? 'Radiology' : 'Laboratory', 'http://terminology.hl7.org/CodeSystem/v2-0074', imaging ? 'RAD' : 'LAB')],
          effectiveDateTime: at(date, '10:30'), issued: at(date, '14:30'),
          performer: [staff(imaging ? facility : 'Meadow Park Laboratory')],
          result: results.map(r => ref(r, r.code.text)), conclusion
        });
      }
      function labs(ldl, hdl, triglycerides, a1c) {
        const total = ldl + hdl + triglycerides / 5;
        const blood = (key, label, code, value, unit = 'mg/dL') =>
          observation(key, label, code, { valueQuantity: quantity(value, unit) }, true);
        report('lipids', 'Lipid panel', '24331-1', [
          blood('total', 'Total cholesterol', '2093-3', total),
          blood('hdl', 'HDL cholesterol', '2085-9', hdl),
          blood('ldl', 'LDL cholesterol', '13457-7', ldl),
          blood('tg', 'Triglycerides', '2571-8', triglycerides)
        ], 'Calculated LDL was ' + ldl + ' mg/dL. HDL was ' + hdl + ' mg/dL.');
        if (a1c !== undefined) {
          report('a1c-report', 'Hemoglobin A1c', '4548-4', [
            blood('a1c', 'Hemoglobin A1c', '4548-4', a1c, '%')
          ], 'Hemoglobin A1c was ' + a1c + '%.');
        }
      }
      function note(suffix, label, text, type = 'Progress note') {
        return add('DocumentReference', id + '-' + suffix, {
          subject, status: 'current', docStatus: 'final', description: label,
          type: concept(type), date: at(date, '15:00'), author: [staff(clinician)],
          context: { encounter: [link], period: encounter.period },
          content: [{ attachment: { contentType: 'text/plain', language: 'en', title: label,
            data: encoded(text), creation: at(date, '15:00') } }]
        });
      }
      function medicine(id, label, reason) {
        add('MedicationRequest', id, {
          ...common, status: 'active', intent: 'order', medicationCodeableConcept: concept(label),
          authoredOn: at(date, '10:25'), requester: staff(clinician), reasonReference: [ref(reason, reason.code.text)]
        });
      }
      function procedure(id, label, reason) {
        return add('Procedure', id, {
          ...common, status: 'completed', code: concept(label), performedDateTime: at(date, '10:30'),
          performer: [{ actor: staff(clinician) }], ...(reason ? { reasonReference: [ref(reason, reason.code.text)] } : {})
        });
      }
      function vaccine(id, label, cvx) {
        add('Immunization', id, {
          patient: subject, encounter: link, status: 'completed', occurrenceDateTime: at(date, '10:40'),
          primarySource: true, vaccineCode: concept(label, 'http://hl7.org/fhir/sid/cvx', cvx),
          performer: [{ actor: staff(clinician) }]
        });
      }
      function allergy(id, label, reaction, category) {
        add('AllergyIntolerance', id, {
          patient: subject, encounter: link, code: concept(label), type: 'allergy', category: [category],
          clinicalStatus: concept('Active', terms + 'allergyintolerance-clinical', 'active'),
          verificationStatus: concept('Confirmed', terms + 'allergyintolerance-verification', 'confirmed'),
          recordedDate: at(date, '10:20'), recorder: staff(clinician),
          reaction: [{ manifestation: [concept(reaction)] }]
        });
      }
      function plan(id, title, description, reason) {
        add('CarePlan', id, {
          ...common, title, description, status: 'active', intent: 'plan',
          created: at(date, '10:50'), author: staff(clinician), period: { start: date },
          addresses: [ref(reason, reason.code.text)]
        });
      }
      return { diagnosis, condition, vitals, report, labs, note, medicine, procedure, vaccine, allergy, plan };
    }
    return { record: { patient, resources }, visit };
  }

  const maya = chart('maya', 'Maya', 'Sullivan', 'female', '1988-04-14');
  const primary = ['Dr. Lena Ortiz', 'Willow Creek Family Medicine'];
  const allergyClinic = ['Dr. Benjamin Cole', 'Oak Street Allergy Clinic'];

  const intake = maya.visit('intake', '2024-12-19', 'New patient visit', ...primary, 'Establish primary care');
  intake.vitals(118, 76, 72, 68.2, 166);
  intake.labs(143, 58, 105, 5.2);
  const migraine = intake.condition('migraine', 'Migraine without aura', 'G43.009', '2020');
  intake.allergy('penicillin', 'Penicillin', 'Rash', 'medication');
  intake.vaccine('tdap', 'Tdap vaccine', '115');
  intake.note('history', 'Medical history', 'Maya transferred care after moving to the area. She reports intermittent migraines since 2020 and a rash after taking penicillin as a teenager.', 'History and physical');

  const spring = maya.visit('allergy', '2025-03-27', 'Allergy evaluation', ...allergyClinic, 'Springtime sneezing and itchy eyes');
  const rhinitis = spring.condition('rhinitis', 'Seasonal allergic rhinitis', 'J30.1', '2025-03-14');
  spring.procedure('skin-test', 'Allergy skin testing', rhinitis);
  spring.allergy('grass', 'Grass pollen', 'Sneezing and itchy eyes', 'environment');
  spring.medicine('cetirizine', 'Cetirizine 10 mg tablet', rhinitis);
  spring.note('consult', 'Allergy consultation', 'Maya described sneezing and itchy eyes on days spent outdoors. Skin testing showed a response to grass pollen. Cetirizine was added to the medication list.', 'Consultation note');

  const summer = maya.visit('headache', '2025-08-14', 'Migraine follow-up', ...primary, 'Review of headache diary');
  summer.diagnosis(migraine);
  summer.vitals(116, 74, 69, 67.9, 166);
  summer.medicine('sumatriptan', 'Sumatriptan 50 mg tablet', migraine);
  summer.note('diary', 'Headache diary review', 'Maya brought a diary covering June and July. She recorded three headaches, two after long travel days. She reported no visual aura.');

  const annual = maya.visit('exam25', '2025-12-10', 'Preventive exam', ...primary, 'Yearly exam and repeat blood work');
  annual.vitals(122, 78, 74, 69.4, 166);
  annual.labs(151, 57, 115, 5.4);
  const lipids = annual.condition('lipids', 'Hyperlipidemia', 'E78.5', '2025-12-10');
  annual.vaccine('flu25', 'Influenza vaccine', '88');
  annual.note('review', 'Preventive visit summary', 'Maya reported occasional migraines and seasonal allergies. The lipid panel showed LDL of 151 mg/dL, compared with 143 mg/dL in December 2024.');

  const follow = maya.visit('spring26', '2026-04-09', 'Allergy follow-up', ...allergyClinic, 'Seasonal symptom review');
  follow.diagnosis(rhinitis);
  follow.note('review', 'Seasonal allergy update', 'Symptoms returned in late March. Maya reported fewer days with itchy eyes this spring and described using cetirizine during pollen season.');

  const lipidVisit = maya.visit('aug26', '2026-08-21', 'Cholesterol follow-up', ...primary, 'Repeat lipid panel');
  lipidVisit.diagnosis(lipids);
  lipidVisit.vitals(120, 76, 70, 68.7, 166);
  lipidVisit.labs(139, 59, 110);
  lipidVisit.procedure('draw-aug', 'Blood draw', lipids);
  lipidVisit.plan('lipid-plan', 'Cholesterol monitoring', 'Follow-up of lipid results over time with the primary care team.', lipids);
  lipidVisit.note('review', 'Cholesterol review', 'The August panel recorded LDL of 139 mg/dL and HDL of 59 mg/dL. Maya shared that she has been walking to work several times a week.');

  const recent = maya.visit('dec26', '2026-12-12', 'Annual wellness visit', ...primary, 'Preventive care and lab review');
  recent.diagnosis(lipids);
  recent.diagnosis(migraine);
  recent.vitals(118, 74, 68, 67.8, 166);
  recent.labs(133, 61, 95, 5.3);
  recent.vaccine('flu26', 'Influenza vaccine', '88');
  recent.procedure('draw-dec', 'Blood draw', lipids);
  recent.note('summary', 'Annual wellness summary', 'Maya reported one migraine since August and no new concerns. Medications and allergies were reviewed. Blood pressure was 118/74 mmHg. The influenza vaccine was given at this visit.', 'Visit summary');
  recent.note('results', 'December lab review', 'LDL was 133 mg/dL, down from 139 mg/dL in August. HDL was 61 mg/dL and triglycerides were 95 mg/dL. A1c was 5.3%, compared with 5.4% last December.', 'Results note');

  // A short episode of care with no lab history, prescriptions, allergies or immunizations on file.
  const eli = chart('eli', 'Eli', 'Brooks', 'male', '1997-01-29');
  const injury = eli.visit('wrist', '2026-09-04', 'Left wrist injury', 'Dr. Priya Rao', 'Harbor Walk Urgent Care', 'Wrist pain after a fall');
  injury.vitals(112, 72, 78, 77.4, 181);
  const sprain = injury.condition('sprain', 'Left wrist sprain', 'S63.502A', '2026-09-04', '2026-10-16');
  const xray = injury.procedure('wrist-xray', 'Left wrist radiographs', sprain);
  const imaging = injury.report('imaging', 'Left wrist X-ray', null, [], 'No acute fracture or dislocation was seen.', true);
  delete imaging.result;
  xray.report = [ref(imaging, imaging.code.text)];
  injury.note('assessment', 'Urgent care summary', 'Eli described falling onto his left hand while skating. Examination showed mild swelling around the wrist. Radiographs showed no acute fracture.', 'Visit summary');

  const therapy = eli.visit('therapy', '2026-09-18', 'Hand therapy visit', 'Noah Walsh, OT', 'Harbor Rehabilitation', 'Left wrist mobility');
  therapy.diagnosis(sprain);
  therapy.procedure('mobility', 'Wrist mobility assessment', sprain);
  therapy.note('assessment', 'Hand therapy assessment', 'Eli reported less swelling and some discomfort with prolonged typing. The therapist recorded limited left wrist extension compared with the right side.', 'Therapy note');
  const check = eli.visit('recheck', '2026-10-16', 'Wrist follow-up', 'Dr. Priya Rao', 'Harbor Walk Urgent Care', 'Review of wrist recovery');
  check.diagnosis(sprain);
  check.note('recovery', 'Recovery summary', 'Eli reported that daily activities were comfortable again. The clinician documented full wrist movement and marked the sprain as resolved.');

  globalThis.WikiSample = maya.record;
  globalThis.WikiExamples = [globalThis.WikiSample, eli.record];
})();
