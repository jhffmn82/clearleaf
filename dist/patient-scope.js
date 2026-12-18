// Shared ownership checks for SMART results and the isolated local pipeline.
(() => {
  'use strict';
  const types = new Set(['Encounter','Condition','Observation','DiagnosticReport','Procedure',
    'MedicationRequest','MedicationStatement','AllergyIntolerance','Immunization','CarePlan',
    'DocumentReference','ClinicalImpression','Composition']);
  const path = 'https://launch.smarthealthit.org/v/r4/sim/' +
    btoa(JSON.stringify([3,'','','AUTO',0,0,0,'','','','','','','',0,1,''])).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_') + '/fhir/';
  const valid = id => typeof id === 'string' && /^[A-Za-z0-9.-]{1,64}$/.test(id) && id!=='.' && id!=='..';
  function mine(reference, pid) {
    if (typeof reference!=='string') return false;
    const value=reference.replace(/\/_history\/[A-Za-z0-9.-]{1,64}$/,'');
    return [pid,'/'+pid,path+pid,'https://r4.smarthealthit.org/'+pid,'http://r4.smarthealthit.org/'+pid].includes(value);
  }
  function matches(r,id) {
    if(!valid(id)||!r||typeof r!=='object'||Array.isArray(r)||!valid(r.id))return false;
    const pid='Patient/'+id;
    if(r.resourceType==='Patient'){
      if(r.id!==id)return false;
    }else{
      if(!types.has(r.resourceType))return false;
      const key=['AllergyIntolerance','Immunization'].includes(r.resourceType)?'patient':'subject';
      if(!mine(r[key]?.reference,pid))return false;
    }
    // Source views can expose nested resources and links as raw JSON as well.
    const todo=[r];
    while(todo.length){
      const item=todo.pop();
      if(item!==r && item.resourceType==='Patient'&&item.id!==id)return false;
      for(const field of ['subject','patient']){
        if(item[field]!=null&&!mine(item[field]?.reference,pid))return false;
      }
      if(typeof item.reference==='string'&&/(?:^|\/)Patient\//.test(item.reference)&&!mine(item.reference,pid))return false;
      for(const v of Object.values(item))if(v && typeof v==='object')todo.push(v);
    }
    return true;
  }
  function validate(list){
    if(!Array.isArray(list)||list[0]?.resourceType!=='Patient')throw Error('context');
    const id=list[0].id,seen=new Set();
    for(const row of list){
      if(!matches(row,id))throw Error('context');
      const key=row.resourceType+'/'+row.id;
      if(seen.has(key))throw Error('context');
      seen.add(key);
    }
    return 'Patient/'+id;
  }
  globalThis.PatientScope=Object.freeze({validate,matches});
})();
