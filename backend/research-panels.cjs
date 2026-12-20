'use strict';
// Build the public lipid panel projection from the separate 5-2019 synthetic
// archive. The export contains only report dates and four numeric values.
const {DatabaseSync}=require('node:sqlite');
const path=require('node:path');
const fs=require('node:fs');
const tests=['2093-3','18262-6','2085-9','2571-8'];
const lipid='57698-3';
const code=r=>r.code?.coding?.find(c=>c.system==='http://loinc.org')?.code;
const original=(r,pid,key)=>r?.resourceType+'/'+r?.id===key&&r.subject?.reference===pid&&
  r.meta?.tag?.some(t=>t.system==='https://smarthealthit.org/tags'&&t.code==='synthea-5-2019');
function panel(pid,key,r,links,observation){
  // No joining by day or nearest encounter. Both the FHIR reference and the
  // imported graph must link each result. Reject a malformed or mixed graph.
  if(!original(r,pid,key)||r.resourceType!=='DiagnosticReport'||code(r)!==lipid||r.status!=='final'||
    !Array.isArray(links)||links.length!==4||r.result?.length!==4||new Set(links).size!==4||
    !links.every(k=>r.result.some(x=>x.reference===k)))return;
  const day=r.effectiveDateTime?.slice(0,10);
  if(!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(r.effectiveDateTime)))return;
  const values=new Map();
  for(const k of links){
    const {resource:o,reports}=observation(pid,k)||{};
    if(!o||!original(o,pid,k)||o.resourceType!=='Observation'||o.status!=='final'||
      !Array.isArray(reports)||!reports.includes(key)||o.effectiveDateTime!==r.effectiveDateTime)return;
    const q=o.valueQuantity;
    if(!tests.includes(code(o))||q?.system!=='http://unitsofmeasure.org'||q.code!=='mg/dL'||
      q.unit!=='mg/dL'||q.comparator||!Number.isFinite(q.value))return;
    values.set(code(o),q.value);
  }
  if(values.size===4)return [day,...tests.map(t=>values.get(t))];
}
function generate(db){
  db.exec('PRAGMA query_only=ON; BEGIN;');
  try{
    if(!db.prepare("SELECT 1 FROM metadata WHERE key='synthea' AND value='synthea-5-2019'").get()||
       db.prepare("SELECT 1 FROM archive_map WHERE done<>1 LIMIT 1").get()||
       db.prepare("SELECT 1 FROM resource WHERE json_array_length(snapshot,'$.versions') IS NOT 1 LIMIT 1").get())
      throw Error('Requires the complete, unedited synthetic archive.');
    const {population}=db.prepare("SELECT count(DISTINCT pid) AS population FROM archive_map WHERE disposition='chart' AND kind='Patient'").get();
    if(population!==625)throw Error('Unexpected archive size.');
    const get=db.prepare(`SELECT r.snapshot,g.data FROM resource r JOIN graph_node g USING(pid,key)
      WHERE r.pid=? AND r.key=?`);
    const observation=(pid,k)=>{
      const row=get.get(pid,k);
      if(row)return {resource:JSON.parse(row.snapshot).versions[0].raw,reports:JSON.parse(row.data).reports};
    };
    const reports=db.prepare(`SELECT r.pid,r.key,r.snapshot,g.data FROM resource r JOIN graph_node g USING(pid,key)
      WHERE r.key GLOB 'DiagnosticReport/*'
        AND r.pid IN (SELECT pid FROM archive_map WHERE disposition='chart' AND kind='Patient')
        AND json_extract(r.snapshot,'$.versions[0].raw.code.coding[0].code')='57698-3'
      ORDER BY r.pid,r.key`);
    const groups=new Map();
    for(const {pid,key,snapshot,data} of reports.iterate()){
      const r=JSON.parse(snapshot).versions[0].raw;
      const row=panel(pid,key,r,JSON.parse(data).results,observation);
      if(!row)continue;
      if(!groups.has(pid))groups.set(pid,[]);
      groups.get(pid).push(row);
    }
    const charts=[...groups.values()].map(rows=>rows.sort((a,b)=>a[0].localeCompare(b[0])));
    if(!charts.length)throw Error('No complete panels in archive.');
    return {population,charts};
  }finally{db.exec('ROLLBACK');}
}
module.exports={generate,panel};
if(require.main===module){
  const db=new DatabaseSync(process.argv[2]||path.resolve(__dirname,'../data/synthea.sqlite'),{readOnly:true});
  try{
    const data=generate(db);
    const str='// Synthetic Synthea 5-2019. Each chart contains linked final reports [day, total, LDL, HDL, triglycerides] in mg/dL.\n'+
      'globalThis.ClearleafPanels = '+JSON.stringify(data)+';\n';
    fs.writeFileSync(path.resolve(__dirname,'../dist/research-panel-data.js'),str);
    console.log(data.charts.length,'synthetic charts with',data.charts.flat().length,'complete lipid panels.');
  }finally{db.close();}
}
