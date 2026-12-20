// Google Apps Script endpoint for shared, *public SMART simulator* use.
// Never forward a SMART bearer token or accept a caller-provided FHIR base, note, or model.
function doPost(e) {
  var output;
  try {
    var request = readRequest_(e && e.postData);
    output = request ? resolveAndAsk_(request) : {error:'invalid'};
  } catch (_) {
    output = {error:'unavailable'};
  }
  return ContentService.createTextOutput(JSON.stringify(output)).setMimeType(ContentService.MimeType.JSON);
}
function readRequest_(post) {
  if (!post || !/^text\/plain(; *charset=utf-8)?$/i.test(post.type) ||
      typeof post.contents!=='string' || post.contents.length>8000) return null;
  var v = JSON.parse(post.contents);
  if (!v || Object.keys(v).sort().join()!=='mode,question,sources' || !['patient','provider'].includes(v.mode) ||
      typeof v.question!=='string' || !v.question.trim() || v.question.length>480 ||
      !Array.isArray(v.sources) || !v.sources.length || v.sources.length>20) return null;
  var used = new Set(), owners = new Set();
  var types = 'ClinicalImpression Composition DocumentReference CarePlan Observation DiagnosticReport Encounter Condition Immunization MedicationRequest MedicationStatement AllergyIntolerance Procedure'.split(' ');
  function id(s) {return typeof s==='string' && /^[A-Za-z0-9.-]{1,64}$/.test(s) && s!=='.' && s!=='..';}
  for (const row of v.sources) {
    if (!row || Object.keys(row).sort().join()!=='digest,pid,source' || typeof row.source!=='string' ||
        !id(row.pid) || typeof row.digest!=='string' || !/^[0-9a-f]{64}$/.test(row.digest) || used.has(row.source)) return null;
    const parts=row.source.split('/');
    if (parts.length!==2 || !types.includes(parts[0]) || !id(parts[1])) return null;
    used.add(row.source); owners.add(row.pid);
  }
  return v.mode==='patient' && owners.size!==1 ? null : v;
}
function resolveAndAsk_(request) {
  const base='https://r4.smarthealthit.org/';
  const responses=UrlFetchApp.fetchAll(request.sources.map(row=>({
    url:base+row.source,method:'get',headers:{Accept:'application/fhir+json'},
    followRedirects:false,muteHttpExceptions:true
  })));
  const evidence=[],aliases=new Map();
  let size=0;
  for(let i=0;i<responses.length;i++) {
    const src=request.sources[i],response=responses[i];
    if(response.getResponseCode()!==200) return {error:'source'};
    const r=JSON.parse(response.getContentText());
    if (r.resourceType+'/'+r.id!==src.source || !PatientScope.matches(r,src.pid)) return {error:'source'};
    const graph=NoteGraph.build([{resourceType:'Patient',id:src.pid},r],{structured:true});
    const d=graph.documents[0];
    if (!d || d.id!==src.source || d.pid!=='Patient/'+src.pid) return {error:'source'};
    const encoded=JSON.stringify([d.kind,d.date,d.body]);
    const hash=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,encoded,Utilities.Charset.UTF_8)
      .map(v=>('0'+(v&255).toString(16)).slice(-2)).join('');
    if (hash!==src.digest) return {error:'stale'};
    size+=d.body.length;
    if (size>60000) return {error:'invalid'};
    if(!aliases.has(src.pid))aliases.set(src.pid,'P'+(aliases.size+1));
    evidence.push({number:i+1,alias:aliases.get(src.pid),date:d.date,kind:d.kind,text:d.body});
  }
  if (!evidence.length || evidence.length!==request.sources.length) return {error:'source'};
  return answerDemo_({question:request.question.trim(),evidence});
}
