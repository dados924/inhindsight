// OpenRouter client: free models only, rotated by health, routed only to providers that don't collect data.
import { st, save, items, refls } from './state.js';
import { arr, slug, dayKey } from './util.js';

const API = 'https://openrouter.ai/api/v1';
const MODELS_TTL = 6 * 3600e3;
export class AIError extends Error { constructor(code, msg, extra = {}) { super(msg || code); this.code = code; Object.assign(this, extra); } }

const utcDay = () => new Date().toISOString().slice(0, 10);
function countReq() { const d = utcDay(); if (st.meta.req.day !== d) st.meta.req = { day: d, n: 0 }; st.meta.req.n++; if (st.meta.quota && st.meta.quota.remaining != null) st.meta.quota.remaining = Math.max(0, st.meta.quota.remaining - 1); save(); }
export function requestsToday() { return st.meta.req.day === utcDay() ? st.meta.req.n : 0; }

const headers = () => ({ 'Authorization': 'Bearer ' + st.secret.orKey, 'Content-Type': 'application/json', 'X-Title': 'InHindsight' });

export async function refreshModels(force = false) {
  if (!force && st.meta.models.length && Date.now() - st.meta.modelsAt < MODELS_TTL) return st.meta.models;
  const r = await fetch(API + '/models', { referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new AIError('models_failed', 'Could not load the model list (' + r.status + ')');
  const j = await r.json();
  const free = arr(j.data).filter(m => {
    const p = m.pricing || {}; const zero = v => v == null || Number(v) === 0;
    if (/^stealth\/|toolcall|embed|guard|moderation|rerank/i.test(m.id)) return false; // cloaked alphas answer empty; tool-only and non-chat models fail
    return m.id !== 'openrouter/auto' && (m.id.endsWith(':free') || (zero(p.prompt) && zero(p.completion) && zero(p.request)));
  }).map(m => ({
    id: m.id, name: m.name || m.id, ctx: m.context_length || 0,
    json: arr(m.supported_parameters).some(p => p === 'response_format' || p === 'structured_outputs'),
    vision: arr(m.architecture && m.architecture.input_modalities).includes('image'),
  }));
  st.meta.models = free; st.meta.modelsAt = Date.now(); save();
  return free;
}

const stat = id => (st.meta.stats[id] = st.meta.stats[id] || { ok: 0, fail: 0, policy: 0, rate: 0, ms: 0, cool: 0, last: 0 });
function score(m) {
  const s = stat(m.id);
  let v = (s.ok + 1) / (s.ok + s.fail + s.policy + 2);
  if (s.policy >= 2 && s.ok === 0) v -= 2;           // never passed the no-training filter
  if (m.id === 'openrouter/free') v -= 0.05;          // keep the generic router as a late fallback
  v += Math.min(m.ctx, 256000) / 256000 * 0.15;       // prefer long context a little
  if (s.ms) v -= Math.min(s.ms, 60000) / 60000 * 0.1; // and speed a little
  return v;
}
export function ranked({ vision = false } = {}) {
  const now = Date.now();
  let list = st.meta.models.filter(m => (!vision || m.vision) && stat(m.id).cool < now);
  list.sort((a, b) => score(b) - score(a));
  if (st.settings.pinned) { const p = list.find(m => m.id === st.settings.pinned); if (p) list = [p, ...list.filter(m => m !== p)]; }
  return list;
}
export function modelHealth() {
  return st.meta.models.map(m => ({ ...m, ...stat(m.id), score: score(m) })).sort((a, b) => b.score - a.score);
}

export async function fetchQuota() {
  if (!st.secret.orKey) return null;
  const r = await fetch(API + '/key', { headers: headers(), referrerPolicy: 'no-referrer' });
  if (r.status === 401) throw new AIError('bad_key', 'OpenRouter rejected this key.');
  if (!r.ok) throw new AIError('quota_failed', 'Could not read the quota (' + r.status + ')');
  const d = (await r.json()).data || {};
  const f = d.free_model_daily_requests || {};
  st.meta.quota = { used: f.used ?? null, limit: f.limit ?? (d.is_free_tier === false ? 1000 : 50), remaining: f.remaining ?? null, freeTier: d.is_free_tier !== false, label: d.label || '' };
  st.meta.quotaAt = Date.now(); save();
  return st.meta.quota;
}
export function quotaLeft() {
  const q = st.meta.quota; if (!q) return null;
  if (q.remaining != null && st.meta.quotaAt && dayKeyUTC(st.meta.quotaAt) === utcDay()) return q.remaining;
  return Math.max(0, (q.limit || 50) - requestsToday());
}
const dayKeyUTC = t => new Date(t).toISOString().slice(0, 10);

async function call(batch, messages, { json, maxTokens }) {
  const body = { models: batch.map(m => m.id), messages, provider: { data_collection: 'deny' }, temperature: 0.3, max_tokens: maxTokens, reasoning: { effort: 'low' } }; // reasoning models otherwise burn the whole budget thinking
  if (json && batch[0].json) body.response_format = { type: 'json_object' };
  const t0 = performance.now();
  let r; try { r = await fetch(API + '/chat/completions', { method: 'POST', headers: headers(), body: JSON.stringify(body), referrerPolicy: 'no-referrer' }); }
  catch (e) { throw new AIError('network', 'Network error. Check your connection.'); }
  countReq();
  let j = null; try { j = await r.json(); } catch (e) {}
  const errMsg = (j && j.error && (j.error.message || j.error.code)) || '';
  if (!r.ok || (j && j.error)) {
    const msg = String(errMsg || r.status);
    if (r.status === 401) throw new AIError('bad_key', 'OpenRouter rejected the key. Check it in Setup, AI.');
    if (r.status === 402) throw new AIError('credits', 'OpenRouter says the account balance is negative. Free models stop until it is topped up.');
    if (r.status === 429 && /per[- ]day|daily|free-models-per-day/i.test(msg)) throw new AIError('daily_cap', 'Today\'s free AI requests are used up.');
    if (r.status === 429) { batch.forEach(m => { const s = stat(m.id); s.rate++; s.cool = Date.now() + 90e3; }); throw new AIError('rate', msg, { retry: true }); }
    if (r.status === 404 || /data policy|no endpoints|privacy/i.test(msg)) { batch.forEach(m => { const s = stat(m.id); s.policy++; s.cool = Date.now() + 6 * 3600e3; }); throw new AIError('policy', msg, { retry: true }); }
    batch.forEach(m => { const s = stat(m.id); s.fail++; s.cool = Date.now() + 30e3; });
    throw new AIError('upstream', msg, { retry: true });
  }
  const ch = j.choices && j.choices[0];
  const text = ch && ch.message && (ch.message.content || '');
  if (ch && ch.error) { batch.forEach(m => stat(m.id).fail++); throw new AIError('upstream', String(ch.error.message || 'model error'), { retry: true }); }
  if (!text) { const um = stat(j.model || batch[0].id); um.fail++; um.cool = Date.now() + 10 * 60e3; save(); throw new AIError('empty', 'The model returned nothing.', { retry: true }); }
  const used = j.model || batch[0].id; const s = stat(used); s.ok++; s.last = Date.now(); s.ms = Math.round(performance.now() - t0);
  save();
  return { text, model: used };
}

// Try up to 3 batches of 3 free models each, skipping cooled-down or privacy-blocked ones.
export async function chat(messages, { json = true, images = [], maxTokens = st.settings.maxTokens } = {}) {
  if (!st.secret.orKey) throw new AIError('no_key', 'Add your free OpenRouter key in Setup, AI.');
  if (!navigator.onLine) throw new AIError('offline', 'You are offline.');
  if (quotaLeft() === 0) throw new AIError('daily_cap', 'Today\'s free AI requests are used up.');
  await refreshModels().catch(() => {});
  const vision = images.length > 0;
  let pool = ranked({ vision });
  if (vision && !pool.length) { pool = ranked(); images = []; }
  if (!pool.length) throw new AIError('no_models', 'No free models are available right now.');
  if (images.length) {
    const u = messages[messages.length - 1];
    const parts = [{ type: 'text', text: u.content }];
    for (const b of images) parts.push({ type: 'image_url', image_url: { url: await toDataURL(b) } });
    messages = [...messages.slice(0, -1), { role: 'user', content: parts }];
  }
  let last;
  for (let a = 0; a < 3 && pool.length; a++) {
    const batch = pool.slice(0, 3);
    pool = ranked({ vision: images.length > 0 }).filter(m => !batch.includes(m)); // re-rank: models that just failed are cooling down
    try { return await call(batch, messages, { json, maxTokens }); }
    catch (e) { last = e; if (!e.retry) throw e; }
  }
  throw last || new AIError('upstream', 'Every free model failed.');
}
const toDataURL = b => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });

export function parseJSON(t) {
  let s = String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^```(?:json)?|```$/gim, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b < a) throw new Error('no json');
  s = s.slice(a, b + 1);
  try { return JSON.parse(s); } catch (e) {}
  s = s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(s);
}
export async function askJSON(system, user, opts = {}) {
  const msgs = [{ role: 'system', content: system }, { role: 'user', content: user }];
  const r = await chat(msgs, opts);
  try { return { data: parseJSON(r.text), model: r.model }; }
  catch (e) {
    if (quotaLeft() === 0) throw new AIError('bad_json', 'The model answered in the wrong format.');
    const r2 = await chat([...msgs, { role: 'assistant', content: r.text.slice(0, 6000) }, { role: 'user', content: 'That was not valid JSON. Reply with ONLY the JSON object, nothing else.' }], { ...opts, images: [] });
    return { data: parseJSON(r2.text), model: r2.model };
  }
}

// ---------- prompts ----------
const words = s => new Set((String(s).toLowerCase().match(/\b[a-z0-9]{4,}\b/g) || []));
export function related(text) {
  const w = words(text), score = x => { let n = 0; words(x).forEach(k => { if (w.has(k)) n++; }); return n; };
  const sops = items('sop').map(s => ({ s, n: score(s.title + ' ' + (s.versions.at(-1)?.md || '').slice(0, 800)) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 3).map(x => x.s);
  const past = refls().map(r => ({ r, n: score(r.title + ' ' + (r.tags || []).join(' ') + ' ' + r.summary) })).filter(x => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 5).map(x => x.r);
  return { sops, past };
}
const SCHEMA = `{"title":"short task title","summary":"2 sentences","category":"one word","tags":["3-5 tags"],"minutesSpent":number|null,
"steps":[{"text":"what was done","owner":"human|agent|hybrid (who should do it NEXT time)","minutes":number|null,"note":"how to speed it up"}],
"wentWell":["..."],"friction":["what slowed or confused"],"improvements":[{"text":"concrete change","impact":"high|medium|low","effort":"high|medium|low"}],
"agentCandidates":[{"name":"kebab-case-skill-name","trigger":"when it runs","does":"what the agent does","humanCheckpoint":"where a human approves","confidence":"high|medium|low","skillMd":"full SKILL.md: --- name/description frontmatter ---, steps, inputs, safety rules"}],
"securityFlags":[{"severity":"high|medium|low","issue":"...","framework":"CIS v8 / NIST CSF 2.0 / SOC 2 ref only if it truly applies","fix":"..."}],
"sopUpdate":{"action":"create|update|none","sopTitle":"...","matchedSopId":"existing SOP id if updating, else empty","reason":"...","markdown":"the FULL new SOP in markdown"},
"followUps":["do now"],"questions":["only what is truly missing"],"repeatSignal":"if past reflections show this repeats, how often; else empty",
"minutesSavedNextTime":number}`;
export const SYSTEM = `You are InHindsight, an after-action reviewer for an IT and cybersecurity professional who runs a small IT services business. After every task ask: what could be done better next time, which steps an AI agent or script could take over, what was insecure or non-compliant, and which SOP should change.
Rules: the debrief was scrubbed on the user's device; tokens like [IP-1] or [NAME-2] stand for hidden values: keep them exactly and never guess them. Use only facts in the debrief and context; unknowns go in "questions" (max 3). Reuse existing skills instead of duplicating them. Be concrete and brief. A human approves every change. Reply with ONE JSON object and nothing else.`;
export function reflectPrompt(r) {
  const rel = related(r.input), sk = items('skill').filter(s => s.enabled);
  return `${st.settings.name ? 'Person: ' + st.settings.name + '\n' : ''}MEMORY:
${st.memory.map(m => '- ' + m.text).join('\n') || '- none yet'}
ENABLED SKILLS:
${sk.map(s => '- ' + s.name + ': ' + (s.description || '')).join('\n') || '- none yet'}
RELATED SOPS:
${rel.sops.map(s => `### [${s.id}] ${s.title}\n${(s.versions.at(-1)?.md || '').slice(0, 2500)}`).join('\n\n') || 'none yet'}
RELATED PAST REFLECTIONS:
${rel.past.map(p => `- ${dayKey(p.created)} ${p.title}: ${p.summary}`).join('\n') || 'none'}
DEBRIEF (context: ${r.meta.ctx}; mode: ${r.meta.mode}; ticket: ${r.meta.ticket || 'none'}):
"""
${r.input}
"""
${arr(r.answers).length ? 'ANSWERS TO YOUR EARLIER QUESTIONS:\n' + r.answers.map(a => 'Q: ' + a.q + '\nA: ' + a.a).join('\n') : ''}
Return ONLY this JSON shape:
${SCHEMA}`;
}
export function norm(o) {
  o = o || {}; const s = o.sopUpdate || {};
  const one = (v, ok, d) => ok.includes(v) ? v : d;
  return {
    title: String(o.title || 'Untitled task').slice(0, 120), summary: String(o.summary || ''), category: String(o.category || 'general'), tags: arr(o.tags).map(String).slice(0, 6),
    minutesSpent: typeof o.minutesSpent === 'number' ? o.minutesSpent : null,
    steps: arr(o.steps).map(x => typeof x === 'string' ? { text: x } : x || {}).map(x => ({ text: String(x.text || ''), owner: one(x.owner, ['human', 'agent', 'hybrid'], 'hybrid'), minutes: typeof x.minutes === 'number' ? x.minutes : null, note: String(x.note || '') })),
    wentWell: arr(o.wentWell).map(String), friction: arr(o.friction).map(String),
    improvements: arr(o.improvements).map(x => typeof x === 'string' ? { text: x } : x || {}).map(x => ({ text: String(x.text || ''), impact: one(x.impact, ['high', 'medium', 'low'], 'medium'), effort: one(x.effort, ['high', 'medium', 'low'], 'medium') })),
    agentCandidates: arr(o.agentCandidates).map(x => ({ name: slug(x.name || 'agent'), trigger: String(x.trigger || ''), does: String(x.does || ''), humanCheckpoint: String(x.humanCheckpoint || ''), confidence: one(x.confidence, ['high', 'medium', 'low'], 'medium'), skillMd: String(x.skillMd || ''), made: !!x.made })),
    securityFlags: arr(o.securityFlags).map(x => ({ severity: one(x.severity, ['high', 'medium', 'low'], 'medium'), issue: String(x.issue || ''), framework: String(x.framework || ''), fix: String(x.fix || ''), resolved: !!x.resolved })),
    sopUpdate: { action: one(s.action, ['create', 'update'], 'none'), sopTitle: String(s.sopTitle || ''), matchedSopId: String(s.matchedSopId || ''), reason: String(s.reason || ''), markdown: String(s.markdown || '') },
    followUps: arr(o.followUps).map(String), questions: arr(o.questions).map(String).slice(0, 3), repeatSignal: String(o.repeatSignal || ''),
    savedNext: Math.max(0, Math.min(600, Number(o.minutesSavedNextTime) || 0)),
  };
}

export const FORGE_TARGETS = {
  powershell: { label: 'PowerShell script', ext: 'ps1' },
  bash: { label: 'Bash script', ext: 'sh' },
  python: { label: 'Python script', ext: 'py' },
  claude: { label: 'Claude Code subagent', ext: 'md' },
};
export function forgePrompt(skill, target) {
  const t = FORGE_TARGETS[target];
  return `Turn this skill into a ${t.label}.
Safety rules (mandatory): read-only by default; any change needs an explicit --apply / -Apply switch (PowerShell: also support -WhatIf); never hard-code secrets, read them from environment variables or a vault by name; log every action; stop on the first error; keep tokens like [IP-1] as placeholders and turn them into parameters.
${target === 'claude' ? 'For a Claude Code subagent, write a markdown file with YAML frontmatter (name, description, tools) and a system prompt that follows the same safety rules.' : ''}
SKILL:
"""
${skill.md.slice(0, 6000)}
"""
Return ONLY JSON: {"filename":"name.${t.ext}","code":"the full file","inputs":[{"name":"...","description":"...","secret":true|false}],"dryRun":[{"step":"...","wouldDo":"what happens in dry-run","changes":true|false,"reversible":true|false}],"risks":["..."],"runbook":"short markdown: how to run it safely, first in dry-run"}`;
}
