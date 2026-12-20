'use strict';
// Fixed public fiction. No test keys, encounter IDs or labels in the note body.
const patient={resourceType:'Patient',id:'atlas-lake',name:[{text:'Mara Lake',family:'Lake',given:['Mara']}]};
const subject={reference:'Patient/'+patient.id};
const notes=[
 ['2026-04-02','Clinic visit','Mara Lake reported headaches. Mara Lake received a prescription for propranolol. Mara Lake planned to start after her trip.'],
 ['2026-04-19','Follow-up call','Mara Lake took propranolol for nine days. Mara Lake stopped propranolol because she felt lightheaded. Mara Lake never picked up topiramate because of the copay. Her sister had nausea while taking topiramate.']
];
function visit(i,text=notes[i][2]){
 const [day,label]=notes[i],date=day+'T12:00:00Z',id='atlas-visit-'+(i+1);
 return [
 {resourceType:'Encounter',id,period:{start:date,end:day+'T12:30:00Z'},subject,status:'finished',class:{code:'AMB'},type:[{text:label}]},
 {resourceType:'DocumentReference',id,status:'current',docStatus:'final',subject,date,description:label,type:{text:label},
  meta:{versionId:'1',lastUpdated:date},context:{encounter:[{reference:'Encounter/'+id}]},
  content:[{attachment:{contentType:'text/plain',title:label,data:Buffer.from(text).toString('base64')}}]}
 ];
}
module.exports={patient,notes,visit,subject};
