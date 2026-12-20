'use strict';
// Use the same fixed provider, model and citation checks as the one-time
// browser path. This endpoint never accepts provider settings or a raw prompt.
require('../dist/answers.js');
const {ask} = globalThis.WikiAnswers;

function exact(value, fields) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(k => Object.hasOwn(value,k));
}
function check(ok) {
  if (!ok) throw Error('request');
}
function reviewed(body) {
  check(exact(body, ['question','scope','evidence']));
  const {question,scope,evidence} = body;
  check(scope === 'chart' || scope === 'directory');
  check(typeof question === 'string' && question.length <= 4096 && question.trim());
  check(Array.isArray(evidence) && evidence.length && evidence.length <= (scope === 'chart' ? 20 : 260));
  const counts = new Map();
  let size = 0;
  // Match AskView's per-chart limits and WikiAnswers.combine's input budget.
  // Alias numbering can have gaps after low-relevance hits are excluded.
  for (const row of evidence) {
    check(exact(row, ['alias','date','kind','text']));
    const {alias,date,kind,text} = row;
    check(typeof alias === 'string' && /^P(?:[1-9]|[1-7]\d|80)$/.test(alias));
    if (scope === 'chart') check(alias === 'P1');
    counts.set(alias,(counts.get(alias)||0)+1);
    check(counts.get(alias) <= (scope === 'chart' ? 20 : 6));
    check(typeof date === 'string' && /^(?:\d{4}(?:-\d\d(?:-\d\d)?)?)?$/.test(date));
    check(typeof kind === 'string' && /^[A-Za-z][A-Za-z0-9 /()-]{0,79}$/.test(kind));
    check(typeof text === 'string' && text.length <= 4096 && text.trim());
    size += text.length + 100;
    check(size <= 26000);
  }
}

async function askSaved(body, credentials, panel=false) {
  reviewed(body);
  let key;
  try { key = await credentials.read(); }
  catch { throw Error('credentials'); }
  if (typeof key !== 'string' || !key.trim()) throw Error('credentials');
  try {
    const claims = await ask(body.question,body.evidence,key,undefined,panel);
    return {claims};
  } catch (error) {
    if(error?.status===429)throw Object.assign(Error('rate_limit'),{status:429});
    // Keep upstream errors, response bodies and credentials on the server.
    throw Error('answer');
  }
}
module.exports = {askSaved};
