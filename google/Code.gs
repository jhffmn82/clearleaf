// Public endpoint for the three fictional case studies only. The deployment
// includes demoCases_() and demoSystem_() generated from the portal sources.
function doPost(event) {
  let result;
  try {
    const prompt = demoPrompt_(event && event.postData);
    result = prompt ? answerDemo_(prompt) : {error: 'invalid'};
  } catch (_) {
    // Never echo inputs, Apps Script exceptions or provider diagnostics.
    result = {error: 'unavailable'};
  }
  return ContentService.createTextOutput(JSON.stringify(result))
    .setMimeType(ContentService.MimeType.JSON);
}

function demoPrompt_(post) {
  // text/plain permits an ordinary cross-origin POST from GitHub Pages.
  if (!post || !/^text\/plain(?:\s*;\s*charset=utf-8)?$/i.test(post.type) ||
      typeof post.contents !== 'string' || post.contents.length > 8192) return null;
  let data;
  try { data = JSON.parse(post.contents); } catch (_) { return null; }
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).length !== 3) return null;
  const {caseId, question, sources} = data;
  if (!['atlas', 'treatment', 'infection'].includes(caseId) ||
      typeof question !== 'string' || !question.trim() || question.length > 480 ||
      !Array.isArray(sources) || !sources.length || sources.length > 20 ||
      new Set(sources).size !== sources.length) return null;

  // Preserve the tab's citation order. Only the question is free text.
  // The client cannot supply excerpts, aliases, a system prompt, a model or a URL.
  const chart = demoCases_()[caseId];
  const evidence = [];
  for (const id of sources) {
    if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(chart, id)) return null;
    const {date, kind, text} = chart[id];
    evidence.push({number: evidence.length + 1, alias: 'P1', date, kind, text});
  }
  return {question: question.trim(), evidence};
}

function answerDemo_(prompt) {
  const key = PropertiesService.getScriptProperties().getProperty('OPENROUTER_API_KEY');
  if (!key || !/^[!-~]{1,1024}$/.test(key)) return {error: 'unavailable'};
  const payload = {
    model: 'openrouter/free', temperature: 0, max_tokens: 1200,
    reasoning: {effort: 'none'}, response_format: {type: 'json_object'},
    messages: [
      {role: 'system', content: demoSystem_()},
      {role: 'user', content: JSON.stringify(prompt)}
    ]
  };
  let raw;
  try {
    const response = UrlFetchApp.fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'post', contentType: 'application/json', headers: {Authorization: 'Bearer ' + key},
      payload: JSON.stringify(payload), followRedirects: false, muteHttpExceptions: true,
      timeoutSeconds: 50
    });
    const status = response.getResponseCode();
    if (status === 429) return {error: 'limit'};
    if (status !== 200) return {error: 'provider'};
    raw = response.getContentText();
  } catch (_) {
    return {error: 'provider'};
  }
  try {
    const reply = JSON.parse(raw);
    if (reply.error) return {error: reply.error.code === 429 ? 'limit' : 'provider'};
    const content = reply.choices[0].message.content;
    if (typeof content !== 'string' || content.length > 32000) return {error: 'unverified'};
    const data = JSON.parse(content.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ''));
    if (!Array.isArray(data.claims) || data.claims.length > 60) return {error: 'unverified'};
    // Discard all provider metadata. WikiAnswers.parse additionally checks
    // dates and numeric claims against the exact cited passages in the tab.
    const claims = [];
    for (const {text, sources} of data.claims) {
      if (typeof text !== 'string' || !text.trim() || text.length > 750 || text.includes(key) ||
          !Array.isArray(sources) || !sources.length ||
          !sources.every(i => Number.isInteger(i) && i >= 1 && i <= prompt.evidence.length)) {
        return {error: 'unverified'};
      }
      claims.push({text, sources});
    }
    return {answer: JSON.stringify({claims})};
  } catch (_) {
    return {error: 'unverified'};
  }
}
