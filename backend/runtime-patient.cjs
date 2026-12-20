'use strict';
// Stateless loopback relay for the synthetic demo. Accept selected originals,
// recheck ownership and reconstruct the exact text before a manual question.
require('../dist/answers.js');
function check(ok,status=400){
  if(!ok)throw Object.assign(Error('request'),{status});
}
function fields(value,...names){
  check(Object.keys(value).length===names.length&&names.every(k=>Object.hasOwn(value,k)));
}
function validate(list){
  require('../dist/patient-scope.js');
  check(Array.isArray(list)&&list.filter(r=>r?.resourceType==='Patient').length===1);
  const pid=PatientScope.validate(list);
  check(typeof pid==='string'&&/^Patient\/(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(pid));
  // OAuth tokens stay with the browser SDK. Closed request shapes also
  // prevent an SDK client or an entire token response being sent as a chart.
  const json=JSON.stringify(list);
  check(!/"(?:access_?token|refresh_?token|id_?token|client_?secret|api_?key)"\s*:|"\s*Bearer\s+\S+/i.test(json));
  return {pid};
}


class RuntimePatient{
  constructor({credentials,localModel=false}){
    this.credentials=credentials;
    this.localModel=localModel;
  }
  config(){
    return this.localModel?{localModel:true,keySaved:false}:{keySaved:this.credentials.saved()};
  }
  async request(action,body,handle){
    check(action==='notes',404);
    check(handle===undefined);
    fields(body,'question','list');
    check(typeof body.question==='string'&&body.question.trim()&&body.question.length<=1200);
    check(Array.isArray(body.list)&&body.list.length>=2&&body.list.length<=21);
    const {pid}=validate(body.list);
    const notes=require('../dist/note-graph.js').build(body.list,{structured:true});
    const byId=new Map(notes.documents.map(d=>[d.id,d]));
    const evidence=body.list.slice(1).map(r=>{
      const d=byId.get(r.resourceType+'/'+r.id);
      check(d&&d.pid===pid);
      return {alias:'P1',date:d.date,kind:d.kind,text:d.body};
    });
    check(evidence.reduce((n,x)=>n+x.text.length,0)<=60000);
    if(this.localModel)return require('./local-model.cjs').patient(body.question,evidence);
    const key=await this.credentials.read();
    check(key,403);
    try{return {claims:await WikiAnswers.ask(body.question,evidence,key)};}
    catch(error){check(false,error.status===429?429:502);}
  }
  async shutdown(){}
}
module.exports={RuntimePatient};
