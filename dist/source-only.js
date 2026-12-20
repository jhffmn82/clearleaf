// Render only the records returned by SMART. This view works with no index,
// stored chart, model, previous session or additional network requests.
(() => {
  'use strict';
  const labels={
    Patient:'Patient details',Encounter:'Visit',Condition:'Condition',Observation:'Observation',
    DiagnosticReport:'Report',Procedure:'Procedure',MedicationRequest:'Prescription',
    MedicationStatement:'Medication statement',AllergyIntolerance:'Allergy record',
    Immunization:'Immunization',CarePlan:'Care plan',DocumentReference:'Document',
    ClinicalImpression:'Clinical impression',Composition:'Clinical document'
  };
  const text=v=>typeof v==='string'?v.trim():'';
  const coded=v=>text(v?.text)||text(v?.coding?.[0]?.display)||text(v?.coding?.[0]?.code);
  function display(r){
    const title=text(r.title)||coded(r.code)||coded(r.medicationCodeableConcept)||
      text(r.medicationReference?.display)||coded(r.vaccineCode)||text(r.content?.[0]?.attachment?.title)||
      coded(r.type?.[0])||coded(r.type)||text(r.class?.display)||
      (r.resourceType==='DocumentReference'?text(r.description):'');
    const when=[r.effectiveDateTime,r.effectiveInstant,r.effectivePeriod?.start,r.performedDateTime,
      r.performedPeriod?.start,r.occurrenceDateTime,r.onsetDateTime,r.onsetPeriod?.start,r.period?.start,
      r.date,r.authoredOn,r.recordedDate,r.dateAsserted,r.issued,r.created,r.context?.period?.start,
      r.content?.[0]?.attachment?.creation].find(v=>typeof v==='string'&&/^\d{4}(-\d\d(-\d\d)?)?(T|$)/.test(v));
    const time=Date.parse(when);
    return {r,title,type:r.resourceType,date:when?.split('T')[0],time:Number.isFinite(time)?time:-Infinity};
  }
  function entry(d){
    const {r,type,title,date}=d,{e,dt,readableFields}=Views;
    const label=labels[type];
    const header=[type==='Patient'?'':dt(date),e(label),title!==label&&e(title)].filter(Boolean).join(' · ');
    const values=readableFields(r,d,null,false,true);
    const body=SourceBody.read(r);
    const narrative=r.text?.status==='empty'?'':SourceBody.markup(r.text?.div);
    const passages=[body,narrative.trim()!==body.trim()&&narrative].filter(Boolean);
    const unavailable=!passages.length&&type==='DocumentReference'?
      '<p>This document has no readable text in the records returned.</p>':'';
    return '<details><summary>'+header+'</summary>'+values+
      passages.map(p=>'<div class="bodytext">'+e(p)+'</div>').join('')+unavailable+
      (!values&&!passages.length&&!unavailable?'<p>No additional details were returned.</p>':'')+'</details>';
  }
  function html(list){
    PatientScope.validate(list);
    const {e,button}=Views;
    const [patient,...resources]=list;
    const records=resources.map(display).sort((a,b)=>b.time-a.time);
    return `<div class="welcome">
      <div class="welcome-top"><div class="brand"><i class="leaf"></i>Clearleaf</div>
        ${button('leave','Sign out','outline')}</div>
      <main class="welcome-main">
        <section class="hero"><div class="identity"><span class="eyebrow">My records · Read only</span>
          <h1>${e(ChartGraph.portalName(patient))}</h1></div></section>
        <div class="source-note indexing" role="status">${icon('info',20)}
          <span class="stretch"><strong>A prepared chart is unavailable for these records.</strong>
            You can read the current records below. No saved summary is shown.</span>
          ${button('refresh','Refresh records','inline')}</div>
        <section class="card atlas-records"><div class="heading"><h2>Original records</h2></div>
          ${entry(display(patient))}
          ${records.map(entry).join('')||'<p>No other records were returned.</p>'}
        </section>
        <footer>Synthetic data only. The sandbox may have returned an incomplete chart.</footer>
      </main></div>`;
  }
  globalThis.SourceOnly=Object.freeze({html,display,labels});
})();
