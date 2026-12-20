'use strict';
const fs=require('node:fs'),path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8').replace(/\r\n/g,'\n');
require('../dist/answers.js');
function bundle(){
  const apis=read('Code.gs');
  const reply=apis.slice(apis.indexOf('function answerDemo_'));
  // Share the actual source projection with both browsers. Apps Script has no DOM.
  const shared=['extra-fhir','patient-scope','source-body','note-graph']
    .map(f=>read('../dist/'+f+'.js')).join('\n')
    .replace('start ??= left;', 'if(start==null)start=left;')
    .replace("btoa(JSON.stringify(", "Utilities.base64Encode(JSON.stringify(")
    .replace(/const bytes = Uint8Array\.from\(atob\(a\.data\)[^;]+;\n\s*const text = new TextDecoder\([^\n]+;/, 'const text=Utilities.newBlob(Utilities.base64Decode(a.data)).getDataAsString("UTF-8");');
  if(shared.includes('new TextDecoder')||shared.includes('btoa('))throw Error('projection changed');
  return read('live.gs')+'\n'+reply+'\nfunction demoSystem_(){return '+JSON.stringify(WikiAnswers.systemPrompt)+';}\n'+shared;
}
module.exports={bundle};
if(require.main===module)process.stdout.write(bundle());
