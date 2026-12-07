// Everything that turns state into HTML. All user and model text goes through esc().
import { $, esc, fmt, dayKey, arr, md2html } from './util.js';
import { st, items, refls, xpTotal, level, streak } from './state.js';
import { modelHealth, quotaLeft, requestsToday, FORGE_TARGETS } from './ai.js';
import { TEMPLATES, lintCode } from './scrub.js';
import { voiceList, sttSupported, ttsSupported } from './voice.js';

export const ui = { libTab: 'sops', libOpen: null, libEdit: false, sTab: 'ai', cardFilter: '', cardQ: '', forgeTarget: 'powershell', busy: {} };

// ---------- shared numbers ----------
export function weekStats() {
  const since = Date.now() - 7 * 864e5, R = refls().filter(r => r.created >= since);
  const own = { human: 0, agent: 0, hybrid: 0 }; R.forEach(r => r.steps.forEach(s => own[s.owner] += s.minutes || 5));
  const tags = {}; R.forEach(r => r.tags.forEach(t => tags[t] = (tags[t] || 0) + 1));
  const sev = { high: 0, medium: 0, low: 0 }; refls().forEach(r => r.securityFlags.forEach(f => { if (!f.resolved) sev[f.severity]++; }));
  const cands = refls().flatMap(r => r.agentCandidates.filter(a => !a.made).map((a, i) => ({ ...a, rid: r.id, from: r.title })));
  return { R, own, tags, sev, cands, min: R.reduce((a, r) => a + (r.minutesSpent || 0), 0) };
}
// Minutes "banked": the reflection's estimated saving counts once you act on it (SOP applied or a skill made).
export const banked = r => (r.status === 'applied' || r.sopApplied || r.agentCandidates.some(a => a.made)) ? (r.savedNext || 0) : 0;
export function savedByWeek(n = 8) {
  const out = []; const now = new Date(); now.setHours(0, 0, 0, 0); const dow = (now.getDay() + 6) % 7; const start = now.getTime() - dow * 864e5;
  for (let i = n - 1; i >= 0; i--) { const a = start - i * 7 * 864e5, b = a + 7 * 864e5; out.push({ label: new Date(a).toLocaleDateString([], { month: 'short', day: 'numeric' }), min: refls().filter(r => r.created >= a && r.created < b).reduce((x, r) => x + banked(r), 0) }); }
  return out;
}
const hrs = m => m >= 60 ? (m / 60).toFixed(m >= 600 ? 0 : 1) + 'h' : Math.round(m) + 'm';

// ---------- header bits ----------
export function renderQuota() {
  const q = $('#quota'); if (!q) return;
  if (st.settings.engine === 'local') { q.textContent = 'On-device'; q.className = 'pill quota'; return; }
  if (!st.secret.orKey) { q.textContent = 'Add AI key'; q.className = 'pill quota low'; return; }
  const left = quotaLeft(), lim = st.meta.quota ? st.meta.quota.limit : null;
  q.textContent = left == null ? 'AI ' + requestsToday() + ' used' : `AI ${left}/${lim}`;
  q.className = 'pill quota' + (left === 0 ? ' out' : left != null && left < 8 ? ' low' : '');
}
export function renderHud() {
  const lv = level(), all = refls();
  $('#hud').innerHTML = [[all.length, 'reflections'], [streak() + 'd', 'day streak'], ['L' + lv.lv, xpTotal() + ' xp'], [hrs(all.reduce((a, r) => a + banked(r), 0)), 'time saved']]
    .map(([b, s]) => `<div class="st"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
}
export function renderTemplates() {
  const all = [...TEMPLATES, ...st.settings.templates.map(t => ({ ...t, custom: true }))];
  $('#tpls').innerHTML = all.map(t => `<button data-act="tpl" data-id="${esc(t.id)}">${esc(t.t)}</button>`).join('');
}
export function renderNightly() {
  const h = new Date().getHours(), n = refls().filter(r => dayKey(r.created) === dayKey()).length;
  $('#nightly').innerHTML = h >= st.settings.nightlyHour && st.meta.lastNightly !== dayKey() && n
    ? `<div class="card banner"><span class="eyebrow" style="margin:0">Tonight</span><b>${n} reflection${n > 1 ? 's' : ''} today.</b><span class="mut">The review asks only what's missing.</span><button class="btn sm pri" data-act="nightly" style="margin-left:auto">Run it</button></div>` : '';
}

// ---------- reflections ----------
export function reflMd(r) {
  const L = [`# ${r.title}`, `${fmt(r.created)} · ${r.meta.ctx}${r.meta.ticket ? ' · ' + r.meta.ticket : ''} · ${r.engine}`, '', r.summary, ''];
  if (r.steps.length) { L.push('## Steps'); r.steps.forEach(s => L.push(`- [${s.owner}] ${s.text}${s.minutes != null ? ' (' + s.minutes + ' min)' : ''}${s.note ? ' — ' + s.note : ''}`)); L.push(''); }
  if (r.friction.length) { L.push('## Friction'); r.friction.forEach(x => L.push('- ' + x)); L.push(''); }
  if (r.improvements.length) { L.push('## Do better next time'); r.improvements.forEach(x => L.push(`- ${x.text} (impact ${x.impact}, effort ${x.effort})`)); L.push(''); }
  if (r.agentCandidates.length) { L.push('## Agent candidates'); r.agentCandidates.forEach(a => L.push(`- **${a.name}**: ${a.does}. Trigger: ${a.trigger}. Human checkpoint: ${a.humanCheckpoint}`)); L.push(''); }
  if (r.securityFlags.length) { L.push('## Security and compliance'); r.securityFlags.forEach(f => L.push(`- [${f.severity}] ${f.issue}${f.framework ? ' (' + f.framework + ')' : ''}: ${f.fix}`)); L.push(''); }
  if (r.followUps.length) { L.push('## Follow-ups'); r.followUps.forEach(x => L.push('- [ ] ' + x)); L.push(''); }
  if (r.savedNext) L.push(`_Estimated time saved next time: ${r.savedNext} min_`);
  return L.join('\n');
}
export function cardHTML(r, { sample = false, inList = false } = {}) {
  const own = { human: 'chip s', agent: 'chip', hybrid: 'chip a' }, sev = { high: 'c', medium: 'a', low: 's' };
  const red = Object.values(r.redactions || {}).reduce((a, n) => a + n, 0), sop = r.sopUpdate, act = a => sample ? '' : a, id = esc(r.id);
  return `<article class="card rc" ${inList ? `id="card-${id}"` : ''}>
  <div class="row">${sample ? '<span class="chip a">Sample. Your first reflection replaces it.</span>' : ''}<span class="chip ${r.status === 'flag' ? 'c' : r.status === 'applied' ? '' : 's'}">${r.status === 'flag' ? 'High risk' : r.status === 'applied' ? 'Applied' : 'Needs review'}</span><span class="mut sm">${esc(fmt(r.created))} · ${esc(r.meta.ctx || '')}${r.meta.ticket ? ' · ' + esc(r.meta.ticket) : ''}</span>${red ? `<span class="chip s">${red} hidden</span>` : ''}<span class="chip s" title="${esc(r.engine)}">${esc(String(r.engine).split('/').pop().replace(':free', ''))}</span></div>
  <h3>${esc(r.title)}</h3><p style="margin:0">${esc(r.summary)}</p>
  ${r.savedNext ? `<p class="row" style="margin:12px 0 0"><span class="saved">${r.savedNext} min</span><span class="mut sm">saved next time if you act on this${banked(r) ? ' · banked' : ''}</span></p>` : ''}
  ${r.repeatSignal ? `<p class="chip a" style="margin-top:10px;white-space:normal">${esc(r.repeatSignal)}</p>` : ''}
  ${r.steps.length ? `<div class="sec"><h4>Steps · who should own them next time${r.minutesSpent != null ? ` · ${r.minutesSpent} min` : ''}</h4><ol class="steps">${r.steps.map(s => `<li><span class="${own[s.owner]}">${s.owner}</span><span>${esc(s.text)}${s.note ? `<br><span class="mut sm">${esc(s.note)}</span>` : ''}</span><span class="m">${s.minutes != null ? s.minutes + 'm' : ''}</span></li>`).join('')}</ol></div>` : ''}
  ${r.friction.length || r.improvements.length ? `<div class="sec"><h4>Do better next time</h4><ul class="list">${r.friction.map(f => `<li class="mut">${esc(f)}</li>`).join('')}${r.improvements.map(i => `<li><b>${esc(i.text)}</b> <span class="chip ${i.impact === 'high' ? '' : 's'}">${esc(i.impact)} impact</span></li>`).join('')}</ul></div>` : ''}
  ${r.agentCandidates.length ? `<div class="sec"><h4>Hand it to an agent</h4>${r.agentCandidates.map((a, i) => `<div class="cand"><b>${esc(a.name)}</b> <span class="chip s">${esc(a.confidence)} confidence</span><p style="margin:6px 0">${esc(a.does)}</p><p class="mut sm" style="margin:0 0 8px">Runs: ${esc(a.trigger)}. Human approves: ${esc(a.humanCheckpoint)}</p>${a.made ? '<span class="chip">Skill created</span>' : act(`<button class="btn sm" data-act="make-skill" data-id="${id}" data-i="${i}">Create skill</button>`)}</div>`).join('')}</div>` : ''}
  ${r.securityFlags.length ? `<div class="sec"><h4>Security and compliance</h4>${r.securityFlags.map((f, i) => `<div class="flag ${f.severity} ${f.resolved ? 'done' : ''}"><span class="chip ${sev[f.severity]}">${f.severity}</span> <b>${esc(f.issue)}</b>${f.framework ? ` <span class="mut sm">${esc(f.framework)}</span>` : ''}<p style="margin:4px 0 6px">${esc(f.fix)}</p>${act(`<button class="btn sm ghost" data-act="flag" data-id="${id}" data-i="${i}">${f.resolved ? 'Reopen' : 'Mark fixed'}</button>`)}</div>`).join('')}</div>` : ''}
  ${sop.action !== 'none' && sop.markdown ? `<div class="sec"><h4>SOP ${sop.action === 'update' ? 'update' : 'draft'}: ${esc(sop.sopTitle)}</h4><p class="mut" style="margin:0 0 8px">${esc(sop.reason)}</p>${r.sopApplied ? '<span class="chip">Applied to library</span>' : act(`<button class="btn sm pri" data-act="sop" data-id="${id}">Review the change</button>`)}</div>` : sop.reason ? `<div class="sec"><p class="mut sm" style="margin:0">${esc(sop.reason)}</p></div>` : ''}
  ${r.followUps.length ? `<div class="sec"><h4>Follow-ups</h4><ul class="list">${r.followUps.map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>` : ''}
  ${r.questions.length && !sample ? `<div class="sec"><h4>Questions that sharpen this</h4>${r.questions.map(q => `<div class="q"><label>${esc(q)}</label><input data-qa="${id}" data-q="${esc(q)}" value="${esc((arr(r.answers).find(a => a.q === q) || {}).a || '')}"></div>`).join('')}<button class="btn sm" data-act="rerun" data-id="${id}">Re-reflect with answers</button></div>` : ''}
  ${sample ? '' : `<div class="sec row"><button class="btn sm ghost" data-act="speak" data-id="${id}" ${ttsSupported ? '' : 'hidden'}>Read aloud</button><button class="btn sm ghost" data-act="copy" data-id="${id}">Copy markdown</button><button class="btn sm ghost" data-act="share-refl" data-id="${id}">Share</button><button class="btn sm ghost dan" data-act="del" data-id="${id}">Delete</button></div>`}
  </article>`;
}
export const SAMPLE = {
  id: 'sample', kind: 'refl', created: Date.now(), meta: { ctx: 'M2SP client', ticket: '#1042', mode: 'debrief' }, engine: 'sample', status: 'new', redactions: { IP: 1, NAME: 2 }, answers: [],
  title: '#1042 VPN drops for front desk', summary: 'Reset MFA for the front-desk user and re-issued the VPN profile. Most of the time went to finding which tenant held the license.', category: 'vpn', tags: ['vpn', 'mfa', 'licensing'], minutesSpent: 42,
  steps: [{ text: 'Found the user and tenant across three admin portals', owner: 'agent', minutes: 18, note: 'A lookup skill could search every tenant at once.' }, { text: 'Reset MFA after verifying identity by callback', owner: 'human', minutes: 9, note: 'Keep the callback human.' }, { text: 'Re-issued the VPN profile and tested', owner: 'hybrid', minutes: 15, note: 'Script the profile push; a human confirms the test.' }],
  wentWell: [], friction: [], improvements: [{ text: 'Keep a tenant-to-client map in the SOP', impact: 'high', effort: 'low' }],
  agentCandidates: [{ name: 'tenant-license-lookup', trigger: 'A ticket names a user but not the tenant', does: 'Searches every tenant for the user and reports licenses', humanCheckpoint: 'Read-only, so none', confidence: 'high', skillMd: '', made: false }],
  securityFlags: [{ severity: 'medium', issue: 'MFA reset by phone with no note of how identity was checked', framework: 'SOC 2 CC6.2', fix: 'Log the verification method in the ticket every time.', resolved: false }],
  sopUpdate: { action: 'create', sopTitle: 'VPN and MFA reset', matchedSopId: '', reason: 'No SOP covers this yet.', markdown: 'x' }, followUps: [], questions: [], repeatSignal: '', savedNext: 14,
};
export function renderCards() {
  const q = ui.cardQ, list = refls().filter(r => (!ui.cardFilter || r.status === ui.cardFilter) && (!q || (r.title + ' ' + r.summary + ' ' + r.tags.join(' ')).toLowerCase().includes(q)));
  $('#cardList').innerHTML = list.length ? list.map(r => cardHTML(r, { inList: true })).join('') : refls().length ? '<div class="card empty">No reflections match.</div>' : cardHTML(SAMPLE, { sample: true });
  const last = refls()[0]; $('#latest').innerHTML = last ? cardHTML(last) : cardHTML(SAMPLE, { sample: true });
}

// ---------- library ----------
export function renderLib() {
  document.querySelectorAll('[data-lib]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lib === ui.libTab));
  const L = items(ui.libTab === 'sops' ? 'sop' : 'skill').sort((a, b) => (b.updated || 0) - (a.updated || 0));
  if (ui.libOpen && !st.items.get(ui.libOpen)) ui.libOpen = null; if (!ui.libOpen && L[0]) ui.libOpen = L[0].id;
  $('#libItems').innerHTML = L.length ? L.map(x => `<button data-act="lib-open" data-id="${esc(x.id)}" aria-current="${x.id === ui.libOpen}"><b>${esc(x.title || x.name)}</b><small>${ui.libTab === 'sops' ? 'v' + (x.versions.at(-1)?.v || 1) + ' · ' + esc(fmt(x.updated || x.created)) : (x.enabled ? 'On' : 'Off') + (arr(x.forged).length ? ' · forged ' + x.forged.length + 'x' : '') + (x.shared ? ' · imported' : '')}</small></button>`).join('')
    : `<p class="mut" style="padding:8px">${ui.libTab === 'sops' ? 'No SOPs yet. Approve a draft from a reflection, or tap New.' : 'No skills yet. Create one from an agent candidate, tap New, or import a SKILL.md.'}</p>`;
  const x = ui.libOpen && st.items.get(ui.libOpen), B = $('#libBody');
  if (!x) { B.innerHTML = '<p class="mut">Nothing open.</p>'; return; }
  const id = esc(x.id);
  if (x.kind === 'sop') {
    const cur = x.versions.at(-1) || { md: '', v: 1 };
    B.innerHTML = ui.libEdit ? `<label for="eT">Title</label><input id="eT" value="${esc(x.title)}"><label for="eM" style="margin-top:12px">Markdown</label><textarea id="eM" class="mono" rows="18">${esc(cur.md)}</textarea><div class="row" style="margin-top:12px"><button class="btn pri" data-act="sop-save" data-id="${id}">Save as v${cur.v + 1}</button><button class="btn ghost" data-act="lib-cancel">Cancel</button></div>`
      : `<div class="eyebrow">SOP · v${cur.v}</div><h2 class="h">${esc(x.title)}</h2>
      <div class="row" style="margin:14px 0"><button class="btn sm" data-act="lib-edit">Edit</button><button class="btn sm ghost" data-act="share-file" data-id="${id}">Share file</button><button class="btn sm ghost" data-act="share-link" data-id="${id}">Share link</button><button class="btn sm ghost" data-act="lib-copy" data-id="${id}">Copy</button><button class="btn sm ghost dan" data-act="lib-del" data-id="${id}">Delete</button></div>
      <div class="md">${md2html(cur.md)}</div>
      ${x.versions.length > 1 ? `<div style="margin-top:20px;border-top:1px solid var(--line);padding-top:14px"><div class="eyebrow">History</div>${x.versions.slice().reverse().map(v => `<div class="row" style="padding:6px 0"><b>v${v.v}</b><span class="mut sm">${esc(fmt(v.at))} · ${esc(v.note || '')}</span>${v.v > 1 ? `<button class="btn sm ghost" data-act="ver-diff" data-id="${id}" data-v="${v.v}">What changed</button>` : ''}${v.v !== cur.v ? `<button class="btn sm ghost" data-act="ver-restore" data-id="${id}" data-v="${v.v}">Restore</button>` : ''}</div>`).join('')}</div>` : ''}`;
    return;
  }
  const fg = arr(x.forged), f = fg.at(-1);
  B.innerHTML = ui.libEdit ? `<label for="eN">Name</label><input id="eN" value="${esc(x.name)}"><label for="eD" style="margin-top:12px">When to use it</label><input id="eD" value="${esc(x.description || '')}"><label for="eM" style="margin-top:12px">SKILL.md</label><textarea id="eM" class="mono" rows="18">${esc(x.md)}</textarea><div class="row" style="margin-top:12px"><button class="btn pri" data-act="skill-save" data-id="${id}">Save</button><button class="btn ghost" data-act="lib-cancel">Cancel</button></div>`
    : `<div class="row" style="justify-content:space-between"><div><div class="eyebrow">Skill</div><h2 class="h">${esc(x.name)}</h2></div><label class="sw" title="Enabled"><input type="checkbox" data-act="skill-tog" data-id="${id}" ${x.enabled ? 'checked' : ''} aria-label="Skill enabled"><span></span></label></div>
    <p class="mut">${esc(x.description || '')}${x.description ? '. ' : ''}${x.enabled ? 'Reflections read this skill and reuse it.' : 'Off: reflections ignore it.'}</p>
    <div class="row" style="margin:12px 0"><button class="btn sm" data-act="lib-edit">Edit</button><button class="btn sm ghost" data-act="share-file" data-id="${id}">Share file</button><button class="btn sm ghost" data-act="share-link" data-id="${id}">Share link</button><button class="btn sm ghost" data-act="lib-copy" data-id="${id}">Copy</button><button class="btn sm ghost dan" data-act="lib-del" data-id="${id}">Delete</button></div>
    <pre class="code">${esc(x.md)}</pre>
    <div style="margin-top:22px;border-top:1px solid var(--line);padding-top:16px">
      <div class="eyebrow">Agent forge</div><h3 class="h" style="font-size:26px">Make it runnable</h3>
      <p class="mut sm">Writes a script or Claude Code subagent from this skill: read-only unless you pass --apply, no secrets in code, logs every action. Then a safety lint and a dry-run plan you read before running anything.</p>
      <div class="row"><select id="forgeT" style="width:auto">${Object.entries(FORGE_TARGETS).map(([k, t]) => `<option value="${k}" ${ui.forgeTarget === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select><button class="btn pri sm" data-act="forge" data-id="${id}" ${ui.busy.forge ? 'disabled' : ''}>${ui.busy.forge ? 'Forging…' : 'Forge'}</button></div>
      ${f ? forgeHTML(x, f) : ''}
      ${fg.length > 1 ? `<details style="margin-top:10px"><summary class="mut sm">Earlier forges (${fg.length - 1})</summary>${fg.slice(0, -1).reverse().map(o => `<div class="row" style="padding:4px 0"><span class="mono">${esc(o.filename)}</span><span class="mut sm">${esc(fmt(o.at))}</span><button class="btn sm ghost" data-act="forge-dl" data-id="${id}" data-f="${esc(o.id)}">Download</button></div>`).join('')}</details>` : ''}
    </div>`;
}
function forgeHTML(x, f) {
  const lint = lintCode(f.code), sevC = { high: 'c', medium: 'a', low: 's', ok: '' };
  return `<div style="margin-top:16px"><div class="row"><b class="mono">${esc(f.filename)}</b><span class="chip s">${esc(FORGE_TARGETS[f.target]?.label || f.target)}</span><span class="mut sm">${esc(fmt(f.at))}</span></div>
  <div class="lint">${lint.map(l => `<div><span class="chip ${sevC[l.sev]}">${l.sev === 'ok' ? 'pass' : l.sev}</span> ${esc(l.msg)}</div>`).join('') || '<div><span class="chip">pass</span> No risky patterns found</div>'}</div>
  ${arr(f.dryRun).length ? `<div class="eyebrow" style="margin-top:12px">Dry run</div><ol class="dry">${f.dryRun.map(d => `<li><span class="chip ${d.changes ? (d.reversible ? 'a' : 'c') : ''}">${d.changes ? (d.reversible ? 'changes' : 'one-way') : 'read'}</span><span><b>${esc(d.step)}</b><br><span class="mut sm">${esc(d.wouldDo)}</span></span></li>`).join('')}</ol>` : ''}
  ${arr(f.inputs).length ? `<div class="eyebrow" style="margin-top:12px">Inputs</div><ul class="list">${f.inputs.map(i => `<li><span class="mono">${esc(i.name)}</span> ${i.secret ? '<span class="chip c">secret: env var</span>' : ''} <span class="mut">${esc(i.description)}</span></li>`).join('')}</ul>` : ''}
  ${arr(f.risks).length ? `<div class="eyebrow" style="margin-top:12px">Risks</div><ul class="list">${f.risks.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
  <details style="margin-top:12px" open><summary class="mut sm">Code</summary><pre class="code" style="margin-top:8px;max-height:420px">${esc(f.code)}</pre></details>
  ${f.runbook ? `<details style="margin-top:8px"><summary class="mut sm">Runbook</summary><div class="md">${md2html(f.runbook)}</div></details>` : ''}
  <div class="row" style="margin-top:12px"><button class="btn sm" data-act="forge-dl" data-id="${esc(x.id)}" data-f="${esc(f.id)}">Download</button><button class="btn sm ghost" data-act="forge-copy" data-id="${esc(x.id)}" data-f="${esc(f.id)}">Copy code</button><button class="btn sm ghost" data-act="forge-share" data-id="${esc(x.id)}" data-f="${esc(f.id)}">Share</button></div>
  <p class="mut sm">Generated by ${esc(f.model || 'AI')}. Read it, run the dry run first, and test on a lab machine before a client system.</p></div>`;
}

// ---------- insights ----------
function bars(obj, cls = '') {
  const e = Object.entries(obj).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 6), mx = Math.max(1, ...e.map(x => x[1]));
  return e.length ? `<div class="bars">${e.map(([k, v]) => `<div class="br"><span>${esc(k)}</span><i class="${typeof cls === 'function' ? cls(k) : cls}" style="width:${Math.max(3, v / mx * 100)}%"></i><em>${v}</em></div>`).join('')}</div>` : '<p class="mut">Nothing this week yet.</p>';
}
export function renderInsights() {
  const w = weekStats(), tot = w.own.human + w.own.agent + w.own.hybrid, auto = tot ? Math.round((w.own.agent + w.own.hybrid * 0.5) / tot * 100) : 0;
  const lv = level(), sw = savedByWeek(), mx = Math.max(1, ...sw.map(x => x.min)), allSaved = refls().reduce((a, r) => a + banked(r), 0), potential = refls().reduce((a, r) => a + (r.savedNext || 0), 0);
  $('#insTitle').textContent = w.R.length ? `${auto}% of this week could go to agents` : 'Insights';
  $('#stats').innerHTML = [[w.R.length, 'reflections this week'], [streak() + (streak() === 1 ? ' day' : ' days'), 'streak'], [hrs(allSaved), 'time saved, banked'], [hrs(potential - allSaved), 'more if you act'], [w.cands.length, 'agent candidates waiting'], [w.sev.high, 'open high-risk flags']]
    .map(([b, s]) => `<div class="card stat"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
  $('#insGrid').innerHTML = `
  <div class="card pane"><div class="eyebrow">Level ${lv.lv}</div><h3 class="h" style="font-size:28px">${xpTotal()} XP</h3><div class="lvl"><i style="width:${Math.round(lv.into / lv.need * 100)}%"></i></div><p class="mut sm" style="margin:0">${lv.need - lv.into} XP to level ${lv.lv + 1}. Reflect +10, answer +5, fix a flag +15, approve an SOP +25, forge +30, create a skill +40.</p></div>
  <div class="card pane"><div class="eyebrow">Time saved per week</div><div class="cols">${sw.map(x => `<div><em>${x.min ? hrs(x.min) : ''}</em><i style="height:${Math.max(2, x.min / mx * 100)}%"></i><span>${esc(x.label)}</span></div>`).join('')}</div></div>
  <div class="card pane"><div class="eyebrow">Who should do the work</div>${bars({ agent: w.own.agent, hybrid: w.own.hybrid, human: w.own.human }, k => k === 'agent' ? '' : k === 'hybrid' ? 'a' : 's')}<p class="mut sm">Minutes per step this week, by who should own it next time.</p></div>
  <div class="card pane"><div class="eyebrow">What keeps coming up</div>${bars(w.tags, 's')}</div>
  <div class="card pane"><div class="eyebrow">Open risk</div>${bars(w.sev, k => k === 'high' ? 'c' : k === 'medium' ? 'a' : 's')}</div>
  <div class="card pane"><div class="eyebrow">Automate first</div>${w.cands.length ? `<ul class="list">${w.cands.slice(0, 6).map(a => `<li><b>${esc(a.name)}</b>: ${esc(a.does)} <span class="mut">(${esc(a.from)})</span></li>`).join('')}</ul>` : '<p class="mut">No waiting candidates.</p>'}</div>`;
  const rv = items('review').sort((a, b) => b.created - a.created);
  $('#reviews').innerHTML = rv.map(v => `<article class="card rc"><div class="row"><span class="chip ${v.type === 'weekly' ? '' : 's'}">${v.type === 'weekly' ? 'Weekly report' : 'Nightly review'}</span><span class="mut sm">${esc(fmt(v.created))}</span><span style="margin-left:auto" class="row"><button class="btn sm ghost" data-act="rv-copy" data-id="${esc(v.id)}">Copy</button><button class="btn sm ghost dan" data-act="rv-del" data-id="${esc(v.id)}">Delete</button></span></div><div class="md">${md2html(v.md)}</div>
  ${arr(v.missing).length ? `<div class="sec"><h4>Answer what's missing</h4>${v.missing.map(m => `<div class="q"><label>${esc(m.question)}</label><input data-rq="${esc(m.reflectionId)}" data-q="${esc(m.question)}"></div>`).join('')}<button class="btn sm" data-act="rv-ans" data-id="${esc(v.id)}">Save answers</button></div>` : ''}</article>`).join('');
}

// ---------- setup ----------
const SECTIONS = [['ai', 'AI (OpenRouter)'], ['vault', 'Vault and lock'], ['memory', 'Memory'], ['skills', 'Skills'], ['templates', 'Templates'], ['mcp', 'MCP servers'], ['voice', 'Voice'], ['privacy', 'Privacy'], ['shortcuts', 'Siri and Shortcuts'], ['look', 'Look and 3D'], ['data', 'Data and export']];
const sw = (id, on, label, help) => `<div class="opt"><div><b>${label}</b>${help ? `<p>${help}</p>` : ''}</div><label class="sw"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} aria-label="${esc(label)}"><span></span></label></div>`;
export function renderSetup() {
  $('#snav').innerHTML = SECTIONS.map(([k, t]) => `<button data-st="${k}" aria-current="${k === ui.sTab}">${t}</button>`).join('');
  const S = st.settings; let h = '';
  if (ui.sTab === 'ai') {
    const q = st.meta.quota, left = quotaLeft(), key = st.secret.orKey;
    const H = modelHealth();
    h = `<h3>AI with free models</h3>
    <p class="mut">InHindsight calls <b>OpenRouter</b> directly from this device with your own key. Only models priced at $0 are used, and every request carries <span class="mono">data_collection: deny</span>, so it only reaches providers that don't train on or collect your data. Text is scrubbed before it leaves.</p>
    ${key ? `<div class="opt"><div><b>Key saved</b><p class="mono">${esc(key.slice(0, 9))}…${esc(key.slice(-4))}, encrypted in your vault</p></div><div class="row"><button class="btn sm ghost" data-act="key-replace">Replace</button><button class="btn sm ghost dan" data-act="key-remove">Remove</button></div></div>`
      : `<div><label for="orKey">OpenRouter key</label><div class="mem"><input id="orKey" type="password" placeholder="sk-or-v1-…" autocomplete="off"><button class="btn sm pri" data-act="key-save">Save</button></div><p class="mut sm">Free at <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">openrouter.ai/keys</a>. Your friend makes their own; keys are never shared.</p></div>`}
    <div class="card pane" style="background:rgb(0 0 0/.25)"><div class="row" style="justify-content:space-between"><div><div class="eyebrow">Today</div><b style="font:34px Anton,sans-serif">${left == null ? '?' : left}</b> <span class="mut">of ${q ? q.limit : '50'} free requests left</span></div><button class="btn sm ghost" data-act="quota" ${key ? '' : 'disabled'}>Check now</button></div>
      <div class="lvl"><i style="width:${q && left != null ? Math.round(left / (q.limit || 50) * 100) : 0}%"></i></div>
      <p class="mut sm" style="margin:0">A reflection is 1 request (2 if the model replies in the wrong format). ${!q || q.freeTier ? `A one-time $10 credit purchase on OpenRouter raises the cap to 1,000 a day, still on free models. <a href="https://openrouter.ai/settings/credits" target="_blank" rel="noopener noreferrer">Top up</a>` : 'Your account has the 1,000 a day cap.'}</p></div>
    <div><div class="eyebrow" style="margin-top:6px">Lock down your OpenRouter account</div><ol class="steps-ol mut sm"><li>Open <a href="https://openrouter.ai/settings/privacy" target="_blank" rel="noopener noreferrer">openrouter.ai/settings/privacy</a>.</li><li>Turn off "free endpoints that may train on inputs" and "may publish prompts".</li><li>Leave "OpenRouter use of inputs/outputs" and prompt logging off.</li></ol></div>
    <div class="fields"><div><label for="sEng">Default engine</label><select id="sEng"><option value="openrouter" ${S.engine === 'openrouter' ? 'selected' : ''}>Free AI, after scrubbing</option><option value="local" ${S.engine === 'local' ? 'selected' : ''}>On-device only</option></select></div>
    <div><label for="sMax">Answer length</label><select id="sMax">${[[1600, 'Short'], [2600, 'Normal'], [4000, 'Long']].map(([v, t]) => `<option value="${v}" ${S.maxTokens == v ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
    ${sw('sFall', S.fallbackLocal, 'Fall back to on-device', 'If every free model is busy or today\'s requests are used up, reflect on the device instead of failing.')}
    <div class="row" style="justify-content:space-between;margin-top:8px"><div class="eyebrow" style="margin:0">Free models (${H.length})</div><button class="btn sm ghost" data-act="models">Refresh list</button></div>
    <p class="mut sm">Ranked by how they've actually done for you. Models that never pass the no-training filter sink to the bottom. Pin one to try it first.</p>
    <div class="scroll"><table class="mtab"><thead><tr><th>Model</th><th>OK</th><th>Fail</th><th>Privacy blocked</th><th>Speed</th><th></th></tr></thead><tbody>${H.slice(0, 40).map(m => `<tr><td>${esc(m.name)}${m.vision ? ' <span class="chip s">vision</span>' : ''}</td><td>${m.ok}</td><td>${m.fail + m.rate}</td><td>${m.policy ? `<span class="chip ${m.ok ? 'a' : 'c'}">${m.policy}</span>` : '0'}</td><td class="mono">${m.ms ? (m.ms / 1000).toFixed(1) + 's' : ''}</td><td><button class="btn sm ghost" data-act="pin" data-id="${esc(m.id)}">${S.pinned === m.id ? 'Unpin' : 'Pin'}</button></td></tr>`).join('') || '<tr><td colspan="6" class="mut">Tap Refresh list.</td></tr>'}</tbody></table></div>`;
  }
  if (ui.sTab === 'vault') h = `<h3>Vault and lock</h3><p class="mut">Everything is encrypted on this device with AES-256-GCM. The key comes from your passcode (PBKDF2, 600,000 rounds) and is never stored. Lose the passcode and the data can't be recovered.</p>
    <div><label for="sLock">Lock after being idle</label><select id="sLock" style="max-width:240px">${[[5, '5 minutes'], [15, '15 minutes'], [60, '1 hour'], [240, '4 hours'], [0, 'Never']].map(([v, t]) => `<option value="${v}" ${S.lockMin == v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="fields"><div><label for="pOld">Current passcode</label><input id="pOld" type="password" autocomplete="current-password"></div><div><label for="pNew">New passcode</label><input id="pNew" type="password" autocomplete="new-password"></div></div>
    <div class="row"><button class="btn sm" data-act="pass-change">Change passcode</button><button class="btn sm ghost" data-act="lock">Lock now</button></div>`;
  if (ui.sTab === 'memory') h = `<h3>Memory</h3><p class="mut">Standing facts every reflection reads: your role, tools, client environments, standards you follow. No secrets.</p>
    ${st.memory.map(m => `<div class="mem"><input data-mem="${esc(m.id)}" value="${esc(m.text)}" aria-label="Memory fact"><button class="btn sm ghost dan" data-act="mem-del" data-id="${esc(m.id)}">Remove</button></div>`).join('') || '<p class="mut">No facts yet.</p>'}
    <div class="mem" style="margin-top:8px"><input id="memNew" placeholder="M2SP clients mostly run Microsoft 365 Business Premium"><button class="btn sm pri" data-act="mem-add">Add</button></div>`;
  if (ui.sTab === 'skills') { const K = items('skill'); h = `<h3>Skills</h3><p class="mut">Enabled skills are sent with each reflection so the AI reuses them instead of inventing duplicates.</p>${K.map(k => `<div class="opt"><div><b>${esc(k.name)}</b><p>${esc(k.description || '')}</p></div><label class="sw"><input type="checkbox" data-act="skill-tog" data-id="${esc(k.id)}" ${k.enabled ? 'checked' : ''} aria-label="${esc(k.name)} enabled"><span></span></label></div>`).join('') || '<p class="mut">No skills yet.</p>'}<button class="btn sm" data-act="to-skills">Open the skills library</button>`; }
  if (ui.sTab === 'templates') h = `<h3>Templates</h3><p class="mut">One-tap starters on the Capture screen. Built-in ones cover resets, onboarding, offboarding, phishing, outages, devices, Microsoft 365, backups and printers. Add your own:</p>
    ${S.templates.map(t => `<div class="opt"><div><b>${esc(t.t)}</b><p class="mono">${esc(t.body.slice(0, 90))}</p></div><button class="btn sm ghost dan" data-act="tpl-del" data-id="${esc(t.id)}">Remove</button></div>`).join('')}
    <label for="tT">Name</label><input id="tT" placeholder="Firewall change"><label for="tB" style="margin-top:10px">Prompts</label><textarea id="tB" rows="5" placeholder="Ticket: firewall change&#10;What rule and why: &#10;Approval: &#10;Rollback: &#10;Time: "></textarea><button class="btn sm pri" data-act="tpl-add" style="margin-top:10px">Add template</button>`;
  if (ui.sTab === 'mcp') h = `<h3>MCP servers</h3><p class="mut">A registry for your agents and forged Claude Code subagents. Export as .mcp.json; tokens go in env vars, never here.</p>
    ${st.mcp.map(s => `<div class="cand"><div class="row"><b>${esc(s.name)}</b><span class="chip s">${esc(s.transport)}</span><button class="btn sm ghost dan" data-act="mcp-del" data-id="${esc(s.id)}" style="margin-left:auto">Remove</button></div><code class="mono">${esc(s.transport === 'http' ? s.url : s.command)}</code>${s.env ? `<p class="mut sm" style="margin:4px 0 0">Env: ${esc(s.env)}</p>` : ''}</div>`).join('')}
    <div class="fields"><div><label for="mN">Name</label><input id="mN" placeholder="zoho-desk"></div><div><label for="mTr">Transport</label><select id="mTr"><option value="http">HTTP</option><option value="stdio">stdio</option></select></div><div><label for="mU">URL or command</label><input id="mU" placeholder="https://… or npx some-mcp"></div><div><label for="mE">Env var names</label><input id="mE" placeholder="ZOHO_TOKEN"></div></div>
    <div class="row"><button class="btn sm pri" data-act="mcp-add">Add server</button><button class="btn sm ghost" data-act="mcp-export">Export .mcp.json</button></div>`;
  if (ui.sTab === 'voice') { const V = voiceList(); h = `<h3>Voice</h3><p class="mut">Dictation: ${sttSupported ? 'available. Safari sends audio to Apple to transcribe it; your keyboard mic does the same.' : 'not in this browser. Use the keyboard mic.'} Read-aloud uses your device's voices, offline.</p>
    <div class="fields"><div><label for="sVoice">Voice</label><select id="sVoice"><option value="">Default</option>${V.map(v => `<option ${S.voice === v.name ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div><div><label for="sRate">Pace ${S.rate}x</label><input type="range" id="sRate" min="0.7" max="1.5" step="0.1" value="${S.rate}"></div></div>
    ${sw('sDrive', S.driveRead, 'Drive mode reads results aloud', 'Summary, top fixes, flags, then the questions one by one.')}
    <button class="btn sm ghost" data-act="tts-test" ${ttsSupported ? '' : 'disabled'}>Test the voice</button>`; }
  if (ui.sTab === 'privacy') h = `<h3>Privacy</h3><p class="mut">The scrubber runs on this device before anything goes to OpenRouter. Turn a rule off to let that kind of value through.</p>
    ${[['secrets', 'Passwords, PINs and tokens after a label'], ['keys', 'Private keys, JWTs, cloud and API keys'], ['email', 'Email addresses'], ['ip', 'IP addresses'], ['mac', 'MAC addresses'], ['phone', 'Phone numbers'], ['url', 'URLs'], ['guid', 'GUIDs and SIDs'], ['host', 'Hostnames and UNC paths'], ['card', 'Card-like numbers']].map(([k, t]) => sw('sc-' + k, S.scrub[k], t)).join('')}
    <label for="sTerms" style="margin-top:12px">Always hide these words: client names, people, domains. One per line.</label><textarea id="sTerms" rows="4">${esc(S.terms.join('\n'))}</textarea>
    ${sw('sRaw', S.keepRaw, 'Keep the unscrubbed text', 'Off by default. When on, the original is stored in your encrypted vault only.')}
    <div style="margin-top:10px"><label for="sNight">Nightly review reminder after</label><select id="sNight" style="max-width:200px">${[16, 17, 18, 19, 20, 21, 22].map(n => `<option value="${n}" ${S.nightlyHour == n ? 'selected' : ''}>${n - 12} pm</option>`).join('')}</select></div>`;
  if (ui.sTab === 'shortcuts') { const base = location.origin + location.pathname; h = `<h3>Siri and Shortcuts</h3><p class="mut">Say "Hey Siri, debrief" and talk. The Shortcut types what you said into InHindsight and opens it ready to reflect.</p>
    <ol class="steps-ol"><li>On iPhone, add InHindsight to your home screen (Share, Add to Home Screen).</li><li>Open Shortcuts, tap +, name it <b>Debrief</b>.</li><li>Add <b>Dictate Text</b>.</li><li>Add <b>URL Encode</b> (it encodes the Dictated Text).</li><li>Add <b>Text</b> with <span class="mono">${esc(base)}#capture?text=</span> then the URL Encoded Text.</li><li>Add <b>Open URLs</b>.</li><li>Say "Hey Siri, debrief".</li></ol>
    <div class="row"><button class="btn sm" data-act="copy-url" data-u="${esc(base + '#capture?text=')}">Copy debrief URL</button><button class="btn sm ghost" data-act="copy-url" data-u="${esc(base + '#drive')}">Copy drive mode URL</button></div>
    <p class="mut sm">Add <span class="mono">&amp;go=1</span> to reflect as soon as the app unlocks. The text waits until you enter your passcode; it is never stored outside the vault.</p>`; }
  if (ui.sTab === 'look') h = `<h3>Look and 3D</h3><div><label for="sName">Your name</label><input id="sName" value="${esc(S.name)}" placeholder="Given to the AI as context"></div>
    <div style="margin-top:12px"><label for="sHue">Signal colour (olive by default)</label><input type="range" id="sHue" min="0" max="359" value="${S.hue}"></div>
    <div><label for="sBlur">Glass blur ${S.blur}px</label><input type="range" id="sBlur" min="0" max="32" value="${S.blur}"></div>
    ${sw('s3d', S.show3d, 'Wireframe globe', 'Turn off to save battery.')}${sw('sMotion', S.motion, 'Slow spin', 'The globe drifts when idle.')}
    <div class="eyebrow" style="margin-top:12px">Take the globe into a 3D tool</div><p class="mut sm">Each kit rebuilds the globe with one node per reflection from your data.</p>
    <div class="row"><button class="btn sm ghost" data-act="kit" data-k="blender">Blender (.py)</button><button class="btn sm ghost" data-act="kit" data-k="godot">Godot 4 (.gd)</button><button class="btn sm ghost" data-act="kit" data-k="unity">Unity 6 (.cs)</button><button class="btn sm ghost" data-act="kit" data-k="json">Scene data (.json)</button></div>`;
  if (ui.sTab === 'data') h = `<h3>Data and export</h3><p class="mut">${refls().length} reflections, ${items('sop').length} SOPs, ${items('skill').length} skills, ${items('review').length} reviews. All encrypted on this device only.</p>
    <div class="row"><button class="btn pri" data-act="zip">Export repo (.zip)</button><button class="btn" data-act="sealed">Encrypted backup (.ihx)</button><button class="btn ghost" data-act="backup">Plain backup (.json)</button><label class="btn ghost">Restore<input type="file" id="restore" accept=".json,.ihx,application/json" hidden></label></div>
    <p class="mut sm">The repo zip holds SOPs with history, SKILL.md files, forged scripts, reflections, reviews, memory, .mcp.json and the 3D kits. Plain backups leave your OpenRouter key out; encrypted backups keep it, sealed with a passcode you pick. Restore also accepts v1 backups from the Claude artifact.</p>
    <div class="row" style="margin-top:18px"><button class="btn dan ghost" data-act="wipe">Delete everything on this device</button></div>`;
  $('#sbody').innerHTML = `<div class="set">${h}</div>`;
}

// ---------- search ----------
export function searchAll(q) {
  q = q.trim().toLowerCase(); if (q.length < 2) return [];
  const terms = q.split(/\s+/), hit = s => terms.every(t => s.includes(t));
  const out = [];
  for (const x of st.items.values()) {
    let text = '', title = '', kind = x.kind;
    if (kind === 'refl') { title = x.title; text = [x.summary, x.tags.join(' '), x.steps.map(s => s.text).join(' '), x.improvements.map(i => i.text).join(' '), x.securityFlags.map(f => f.issue).join(' '), x.meta.ticket || ''].join(' '); }
    else if (kind === 'sop') { title = x.title; text = x.versions.at(-1)?.md || ''; }
    else if (kind === 'skill') { title = x.name; text = x.description + ' ' + x.md; }
    else if (kind === 'review') { title = (x.type === 'weekly' ? 'Weekly report ' : 'Nightly review ') + fmt(x.created); text = x.md; }
    const hay = (title + ' ' + text).toLowerCase(); if (!hit(hay)) continue;
    const i = text.toLowerCase().indexOf(terms[0]); const snip = text.slice(Math.max(0, i - 50), i + 110).replace(/\s+/g, ' ');
    out.push({ id: x.id, kind, title, snip, score: (title.toLowerCase().includes(terms[0]) ? 2 : 0) + (x.updated || x.created || 0) / 1e13 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 30);
}
export function renderSearch(q) {
  const R = searchAll(q), K = { refl: 'Reflection', sop: 'SOP', skill: 'Skill', review: 'Review' };
  const mark = s => { let h = esc(s); q.trim().split(/\s+/).filter(t => t.length > 1).forEach(t => { h = h.replace(new RegExp('(' + esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi'), '<mark>$1</mark>'); }); return h; };
  $('#sres').innerHTML = q.trim().length < 2 ? '<p class="mut sm" style="padding:8px">Type to search everything on this device. Works offline.</p>' : R.length ? R.map(r => `<button data-act="open-hit" data-id="${esc(r.id)}" data-k="${r.kind}"><span><span class="chip ${r.kind === 'refl' ? 's' : r.kind === 'review' ? 'a' : ''}">${K[r.kind]}</span> <b>${mark(r.title)}</b></span><span class="mut sm">${mark(r.snip)}</span></button>`).join('') : '<p class="mut sm" style="padding:8px">No matches.</p>';
}
