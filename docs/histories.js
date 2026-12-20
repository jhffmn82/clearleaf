// Authored demonstration histories. These never enter a SMART session or the blind evaluation.
(() => {
  'use strict';
  function history(id,name,rows){
    const key='cldemo-'+id,patient={resourceType:'Patient',id:key,name:[{text:name,given:[name.split(' ')[0]],family:name.split(' ')[1]}]};
    const subject={reference:'Patient/'+key};
    const resources=rows.flatMap(([date,label,text])=>{
      const day=date+'T10:00:00Z',end=date+'T11:00:00Z',rid=key+'-'+date;
      const visit={resourceType:'Encounter',id:rid,subject,status:'finished',class:{code:'AMB'},type:[{text:label}],period:{start:day,end}};
      const note={resourceType:'DocumentReference',id:rid,status:'current',docStatus:'final',type:{text:label},
        description:label,date:day,subject,context:{encounter:[{reference:'Encounter/'+rid}]},
        content:[{attachment:{contentType:'text/plain',title:label,data:btoa(String.fromCharCode(...new TextEncoder().encode(text)))}}]};
      return [visit,note];
    });
    return {patient,resources};
  }
  const patient=history('treatment','June Ellis',[
    ['2025-05-07','Headache consultation','June described headaches after long shifts. The clinician prescribed propranolol. She planned to start after her trip.'],
    ['2025-05-29','Patient phone call','I took propranolol for nine days. I stopped it because I felt lightheaded at work.'],
    ['2025-06-14','Follow-up visit','June said the lightheadedness had stopped. A prescription for topiramate was sent.'],
    ['2025-07-12','Pharmacy follow-up','June said she never picked up the topiramate because the copay was too high. Her sister reported nausea while taking that drug.'],
    ['2025-08-03','Headache diary review','June reported fewer headaches since switching to daytime shifts. She was keeping a headache diary.']
  ]);
  // Every visit in the authored headache history records the same reason for care.
  const headache={resourceType:'Condition',id:'cldemo-headache',code:{text:'Recurring headaches'},subject:{reference:'Patient/'+patient.patient.id},onsetDateTime:'2025-05-07'};
  for(const v of patient.resources.filter(x=>x.resourceType==='Encounter'))v.diagnosis=[{condition:{reference:'Condition/'+headache.id}}];
  patient.resources.push(headache);
  // Orders are separate from the patient's later reports of use or non-use.
  for(const [date,drug] of [['2025-05-07','Propranolol'],['2025-06-14','Topiramate']]){
    patient.resources.push({resourceType:'MedicationRequest',id:'cldemo-rx-'+date,
      subject:{reference:'Patient/'+patient.patient.id},encounter:{reference:'Encounter/cldemo-treatment-'+date},
      authoredOn:date,status:'unknown',intent:'order',medicationCodeableConcept:{text:drug},
      reasonCode:[{text:'Recurring headaches'}]});
  }
  const infection=history('incision','Devon Park',[
    ['2026-01-04','Preoperative exam','A small abrasion on the left shin was draining clear fluid. The skin over the right knee was intact.'],
    ['2026-01-06','Operative report','Right knee arthroscopy was performed. The incision was dry at discharge.'],
    ['2026-01-09','Telephone triage','Devon reported a wet patch on the right knee dressing after getting home. The patient denied fever. No wound examination was possible by phone.'],
    ['2026-01-10','Wound clinic exam','The nurse documented intact wound edges and no visible drainage from the right knee incision. The left shin abrasion was still moist.'],
    ['2026-01-13','Surgical review','The surgeon observed a small opening at the right knee incision with a drop of clear fluid. A swab was planned.']
  ]);
  infection.resources.push({resourceType:'Procedure',id:'cldemo-op',subject:{reference:'Patient/'+infection.patient.id},status:'completed',code:{text:'Right knee arthroscopy'},performedDateTime:'2026-01-06T10:00:00Z',encounter:{reference:'Encounter/cldemo-incision-2026-01-06'}});
  for(const visit of infection.resources.filter(x=>x.resourceType==='Encounter'&&x.period.start>='2026-01-09'))visit.reasonReference=[{reference:'Procedure/cldemo-op'}];
  const samples=[
    ['Rae West','Rae missed the clinic appointment because the county bus no longer stopped near home.','The social worker arranged a ride for the next appointment.'],
    ['Owen Hall','Owen said his daughter drove him to follow-up and denied any transportation problem.','The visit was completed as planned.'],
    ['Lia Wu','Lia called to cancel follow-up because her ride did not arrive.','The discharge coordinator recorded that the same appointment was missed because of work. Lia denied any problem with her ride.'],
    ['Kai Ward','Kai moved the follow-up appointment to a later date.','The reason was not recorded.'],
    ['Amir Fox','Amir said he was unable to get to the appointment because he had no way to get there.','A volunteer driver was requested.'],
    ['Noel Lake','The family confirmed that transportation was never an issue for the clinic visit.','Noel had difficulty paying for medication.'],
    ['Ivy Day','The patient could not afford a taxi to the follow-up appointment.','The next appointment was changed to a video visit.'],
    ['Bea Reid',null,null]
  ];
  const population=samples.map(([name,a,b],i)=>{
    const x=history('review-'+i,name,a?[['2026-01-08','Follow-up call',a],['2026-01-12','Care coordination',b]]:[]);
    for(const [n,start,end] of [['index','01','05'],['return','20','21']]){
      x.resources.push({resourceType:'Encounter',id:x.patient.id+'-'+n,subject:{reference:'Patient/'+x.patient.id},class:{code:'IMP'},status:'finished',period:{start:'2026-01-'+start+'T07:00:00Z',end:'2026-01-'+end+'T18:00:00Z'}});
    }
    return x;
  });
  const atlas=history('atlas','Mara Lake',[
    ['2026-04-02','Clinic visit','Mara Lake reported headaches. Mara Lake received a prescription for propranolol. Mara Lake planned to start after her trip.'],
    ['2026-04-19','Follow-up call','Mara Lake took propranolol for nine days. Mara Lake stopped propranolol because she felt lightheaded. Mara Lake never picked up topiramate because of the copay. Her sister had nausea while taking topiramate.']
  ]);
  const demo={patient,infection,population,atlas};
  if(typeof module==='object'&&module.exports)module.exports=demo;
  else globalThis.ClearleafHistories=demo;
})();
