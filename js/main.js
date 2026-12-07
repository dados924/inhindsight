// InHindsight v2: boot, vault gate, capture, reflect pipeline, drive mode, forge, sharing, search and setup.
import { $, $$, esc, uid, pad, dayKey, fmt, slug, arr, toast, modal, confirmBox, copyText, download, shareFile, lineDiff, parseFront, packLink, unpackLink, sleep } from './util.js';
import { st, items, refls, putItem, dropItem, save, addXP, setOnChange, load, snapshot } from './state.js';
import * as vault from './vault.js';
import { scrub, localReflect, TEMPLATES } from './scrub.js';
import { askJSON, SYSTEM, reflectPrompt, norm, fetchQuota, refreshModels, quotaLeft, forgePrompt, FORGE_TARGETS } from './ai.js';
import { startSTT, stopSTT, listening, speak, stopSpeak, sttSupported, ttsSupported } from './voice.js';
import { initScene } from './scene.js';
import { ui, renderQuota, renderHud, renderTemplates, renderNightly, renderCards, renderLib, renderInsights, renderSetup, renderSearch, reflMd, weekStats } from './views.js';
import { exportZip, backupJSON, mcpJSON, kit } from './exports.js';

let scene = null, imgs = [], mode = 'debrief', liveStart = 0, pending = {}, fails = 0;

// ---------- incoming links (Siri Shortcut text, drive, share imports) ----------
function readHash() {
  const h = location.hash.slice(1); if (!h) return false;
  const [view, qs] = h.split('?');
  if (view.startsWith('import=')) pending.import = view.slice(7);
  else if (view === 'drive') pending.drive = true;
  if (qs) { const p = new URLSearchParams(qs); if (p.get('text')) pending.text = p.get('text').slice(0, 8000); if (p.get('go') === '1') pending.go = true; }
  if (pending.import || pending.text || pending.drive) { history.replaceState(null, '', location.pathname + '#' + (pending.drive ? 'capture' : view.startsWith('import=') ? 'library' : view || 'capture')); return true; }
  return false;
}
readHash();
// Links opened while the app is already loaded only change the hash, so handle them here too.
addEventListener('hashchange', () => {
  if (!readHash() || !vault.isOpen()) return;
  if (pending.import) { const p = pending.import; pending.import = null; importLink(p); }
  if (pending.text) { $('#txt').value = pending.text; pending.text = null; const g = pending.go; pending.go = false; go('capture'); if (g) reflect(); else toast('Your dictation is ready. Tap Reflect.'); }
  if (pending.drive) { pending.drive = false; go('capture'); openDrive(); }
});

// ---------- gate ----------
async function showGate() {
  const has = await vault.hasVault();
  $('#app').hidden = true; $('#gate').hidden = false; $('#gateErr').textContent = '';
  if (!has) {
    $('#gateTitle').textContent = 'InHindsight';
    $('#gateSub').innerHTML = 'Talk out a finished ticket. Get the faster way, the agent that could do it, and the security fix. Everything stays encrypted on this device.';
    $('#gateFields').innerHTML = `<div><label for="gP1">Choose a passcode</label><input id="gP1" type="password" minlength="6" autocomplete="new-password" required></div>
      <div><label for="gP2">Type it again</label><input id="gP2" type="password" autocomplete="new-password" required></div>
      <div><label for="gKey">Free OpenRouter key (optional, add later)</label><input id="gKey" type="password" placeholder="sk-or-v1-…" autocomplete="off"></div>
      <ul class="steps-mini"><li>There is no passcode reset. Forget it and the data is gone.</li><li>Get a free key at openrouter.ai/keys.</li></ul>`;
    $('#gateGo').textContent = 'Create my vault'; $('#gateForgot').hidden = true; $('#gateForm').dataset.mode = 'create';
  } else {
    $('#gateTitle').textContent = 'Locked';
    $('#gateSub').textContent = pending.text ? 'Unlock to reflect on what you just dictated.' : 'Enter your passcode to open your reflections.';
    $('#gateFields').innerHTML = `<div><label for="gP">Passcode</label><input id="gP" type="password" autocomplete="current-password" required></div>`;
    $('#gateGo').textContent = 'Unlock'; $('#gateForgot').hidden = false; $('#gateForm').dataset.mode = 'unlock';
  }
  setTimeout(() => { const f = $('#gateFields input'); if (f) f.focus(); }, 60);
}
$('#gateForm').addEventListener('submit', async e => {
  e.preventDefault(); const err = $('#gateErr'), btn = $('#gateGo'); err.textContent = '';
  if (e.currentTarget.dataset.mode === 'create') {
    const a = $('#gP1').value, b = $('#gP2').value, k = $('#gKey').value.trim();
    if (a.length < 6) { err.textContent = 'Use at least 6 characters.'; return; }
    if (a !== b) { err.textContent = 'The passcodes don\'t match.'; return; }
    btn.disabled = true; btn.textContent = 'Encrypting…';
    await vault.create(a); if (k) st.secret.orKey = k; save(); btn.disabled = false;
    enterApp(true);
  } else {
    if (fails >= 3) { btn.disabled = true; await sleep(Math.min(30000, 1000 * 2 ** (fails - 2))); btn.disabled = false; }
    btn.disabled = true; btn.textContent = 'Unlocking…';
    const ok = await vault.unlock($('#gP').value); btn.disabled = false; btn.textContent = 'Unlock';
    if (!ok) { fails++; err.textContent = 'Wrong passcode.' + (fails >= 3 ? ' Waiting longer after each try.' : ''); $('#gP').select(); return; }
    fails = 0; enterApp(false);
  }
});
$('#gateForgot').addEventListener('click', async () => { if (await confirmBox('Wipe this device?', 'This deletes the encrypted vault and everything in it. It cannot be undone.', 'Wipe')) { await vault.wipe(); showGate(); } });

async function enterApp(first) {
  $('#gate').hidden = true; $('#app').hidden = false;
  applyLook(); route();
  if (!scene && st.settings.show3d) scene = initScene($('#scene'), { onPick: openRefl, hue: () => st.settings.hue });
  $('#scene').hidden = !st.settings.show3d;
  if (st.meta.draft && !$('#txt').value) { $('#txt').value = st.meta.draft.text || ''; $('#ticket').value = st.meta.draft.ticket || ''; }
  renderAll(); micUI(); renderThumbs(); bumpIdle();
  if (first && !pending.import && !pending.text && !pending.drive) setTimeout(() => modal('You\'re set', `<p>Three ways to use it:</p><ol class="steps-ol"><li><b>After a ticket</b>, tap the mic and talk for a minute, then Reflect.</li><li><b>Drive mode</b> (the target icon) is hands-free: it talks back and asks follow-ups.</li><li><b>Nightly review</b> looks over the day and asks only what's missing.</li></ol><p class="mut sm">${st.secret.orKey ? 'Your key is saved. Lock down your OpenRouter privacy settings in Setup, AI.' : 'Add your free OpenRouter key in Setup, AI. Until then, reflections run on the device.'}</p>`), 300);
  if (st.secret.orKey && navigator.onLine) { refreshModels().catch(() => {}); fetchQuota().then(renderQuota).catch(e => { if (e.code === 'bad_key') toast(e.message); }); }
  if (pending.text) { $('#txt').value = pending.text; go('capture'); const g = pending.go; pending.text = null; pending.go = false; if (g) reflect(); else toast('Your dictation is ready. Tap Reflect.'); }
  if (pending.drive) { pending.drive = false; go('capture'); openDrive(); }
  if (pending.import) { const p = pending.import; pending.import = null; importLink(p); }
}
async function lockNow() {
  stopSTT(); stopSpeak(); closeDrive(); if (scene) { scene.stop(); scene.rebuild([]); }
  await vault.lock();
  ['#cardList', '#latest', '#libItems', '#libBody', '#stats', '#insGrid', '#reviews', '#sbody', '#hud', '#sres'].forEach(s => { const el = $(s); if (el) el.innerHTML = ''; });
  $('#txt').value = ''; $('#ticket').value = ''; imgs = []; $('#search').hidden = true; $('#modal').hidden = true;
  showGate();
}
// idle lock
let lastAct = Date.now();
const bumpIdle = () => { lastAct = Date.now(); };
['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, bumpIdle, { passive: true }));
const idleCheck = () => { if (vault.isOpen() && st.settings.lockMin > 0 && Date.now() - lastAct > st.settings.lockMin * 60e3 && !listening()) lockNow(); };
setInterval(idleCheck, 15000); document.addEventListener('visibilitychange', () => { if (!document.hidden) idleCheck(); else vault.flush().catch(() => {}); });
$('#lockBtn').addEventListener('click', lockNow);

// ---------- routing + render ----------
const VIEWS = ['capture', 'cards', 'library', 'insights', 'setup'];
function go(v) { if (location.hash !== '#' + v) location.hash = v; else route(); }
function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'capture';
  VIEWS.forEach(x => $('#v-' + x).classList.toggle('on', x === v));
  $$('[data-go]').forEach(b => b.setAttribute('aria-current', b.dataset.go === v ? 'page' : 'false'));
  if (v !== 'capture' && scene && scene.playing()) stopReplay();
}
addEventListener('hashchange', route);
$$('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
$('#quota').addEventListener('click', () => { ui.sTab = 'ai'; renderSetup(); go('setup'); });
function renderAll() { if (!vault.isOpen()) return; renderQuota(); renderHud(); renderTemplates(); renderNightly(); renderCards(); renderLib(); renderInsights(); renderSetup(); if (scene) scene.rebuild(refls()); }
setOnChange(() => { renderHud(); });
function applyLook() { const r = document.documentElement.style; r.setProperty('--h', st.settings.hue); r.setProperty('--blur', st.settings.blur + 'px'); if (scene) scene.recolor(); }
function openRefl(id) { go('cards'); setTimeout(() => { const el = document.getElementById('card-' + id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80); }
addEventListener('online', renderQuota); addEventListener('offline', () => { $('#quota').textContent = 'Offline'; });

// ---------- capture ----------
const draftSave = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => { if (!vault.isOpen()) return; st.meta.draft = { text: $('#txt').value, ticket: $('#ticket').value }; save(); }, 600); }; })();
$('#txt').addEventListener('input', () => { draftSave(); if (!$('#pvBox').hidden) renderPreview(); });
$('#ticket').addEventListener('input', draftSave);
const PH = { debrief: 'Fixed the VPN for the dental office. Reset the user\'s MFA, had to dig through three portals to find the license again. Took about 40 minutes.', live: 'Tap the mic and narrate while you work. Each phrase gets a timestamp.', notes: 'Paste scrambled notes, chat snippets or a ticket thread. Add screenshots if they help.' };
$('#txt').placeholder = PH.debrief;
$('#modes').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (!b) return; mode = b.dataset.mode; $$('#modes button').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#txt').placeholder = PH[mode]; });
function micUI() {
  const on = listening() && $('#drive').hidden; $('#mic').classList.toggle('live', on); $('#mic').setAttribute('aria-label', on ? 'Stop' : 'Start talking');
  $('#micState').textContent = on ? (mode === 'live' ? 'Narrating… tap to stop' : 'Listening… tap to stop') : 'Tap to talk';
  $('#micSub').textContent = sttSupported ? 'Speech turns into text below.' : 'Use your keyboard mic to dictate.';
}
function onFinal(text) {
  const t = $('#txt'); let line = String(text || '').trim(); if (!line) return;
  if (mode === 'live') { const s = Math.round((Date.now() - (liveStart || Date.now())) / 1000); t.value += (t.value && !t.value.endsWith('\n') ? '\n' : '') + `[${pad(Math.floor(s / 60))}:${pad(s % 60)}] ${line}\n`; }
  else t.value += (t.value && !/\s$/.test(t.value) ? ' ' : '') + line;
  $('#ghost').textContent = ''; draftSave();
}
$('#mic').addEventListener('click', () => {
  if (!sttSupported) { $('#txt').focus(); toast('Tap the mic on your keyboard to dictate'); return; }
  if (listening()) { stopSTT(); return; }
  if (mode === 'live' && !liveStart) liveStart = Date.now();
  startSTT({ onFinal, onPartial: t => { $('#ghost').textContent = t; }, onState: s => { if (s === 'denied') toast('Microphone blocked. Allow it in Settings, or type.'); if (s !== 'listening') $('#ghost').textContent = ''; micUI(); } });
  micUI();
});
$('#shots').addEventListener('change', e => { [...e.target.files].slice(0, 4).forEach(f => { if (f.size > 8e6) toast('Skipped an image over 8 MB'); else imgs.push(f); }); e.target.value = ''; renderThumbs(); });
function renderThumbs() { $('#thumbs').innerHTML = imgs.map((f, i) => `<button class="btn sm ghost" data-act="rm-img" data-i="${i}">Screenshot ${i + 1} ×</button>`).join('') + (imgs.length ? '<span class="mut sm">Screenshots go as they are, unscrubbed, and only to vision models. Crop secrets out first.</span>' : ''); }
function renderPreview() {
  const s = scrub($('#txt').value, st.settings);
  $('#pvText').innerHTML = esc(s.clean).replace(/\[[A-Z]+-\d+\]/g, '<mark>$&</mark>') || '<span class="mut">Nothing yet.</span>';
  const c = Object.entries(s.counts); $('#pvChips').innerHTML = c.length ? c.map(([k, n]) => `<span class="chip">${esc(k)} × ${n}</span>`).join('') : '<span class="chip s">Nothing to hide found</span>';
}
$('#pv').addEventListener('click', () => { const b = $('#pvBox'); b.hidden = !b.hidden; $('#pv').textContent = b.hidden ? 'Preview what leaves' : 'Hide preview'; if (!b.hidden) renderPreview(); });
$('#go').addEventListener('click', () => reflect());

function aiMsg(e) {
  const c = e && e.code;
  return c === 'no_key' ? 'Add your free OpenRouter key in Setup, AI.' : c === 'daily_cap' ? 'Today\'s free AI requests are used up.' : c === 'offline' ? 'You\'re offline.' : c === 'bad_key' ? 'OpenRouter rejected your key. Check Setup, AI.'
    : c === 'policy' ? 'No free model with a no-training provider answered.' : c === 'rate' ? 'Free models are busy right now.' : c === 'credits' ? e.message : c === 'bad_json' ? 'The model answered in the wrong format.' : (e && e.message) || 'The AI call failed.';
}
async function runEngine(r, images = []) {
  const local = () => ({ out: localReflect(r.input, r.meta), engine: 'on-device' });
  if (r.meta.privacy === 'sensitive' || st.settings.engine === 'local') return local();
  try { const { data, model } = await askJSON(SYSTEM, reflectPrompt(r), { images }); renderQuota(); return { out: data, engine: model }; }
  catch (e) {
    renderQuota(); const msg = aiMsg(e);
    if (st.settings.fallbackLocal && e.code !== 'bad_key') { toast(msg + ' Reflected on the device instead.'); return local(); }
    toast(msg); return null;
  }
}
async function reflectText(raw, meta, images = []) {
  const sc = scrub(raw, st.settings);
  const r = { id: uid('r'), kind: 'refl', created: Date.now(), meta, input: sc.clean, raw: st.settings.keepRaw ? raw : '', redactions: sc.counts, status: 'new', answers: [] };
  const res = await runEngine(r, images); if (!res) return null;
  Object.assign(r, norm(res.out), { engine: res.engine });
  if (r.securityFlags.some(f => f.severity === 'high')) r.status = 'flag';
  putItem(r); addXP('reflect', r.title); renderAll();
  return r;
}
async function reflect() {
  const raw = $('#txt').value.trim(); if (!raw && !imgs.length) return toast('Say or type what you did first');
  const b = $('#go'); b.disabled = true; b.textContent = 'Reflecting…';
  if (listening()) stopSTT();
  const r = await reflectText(raw || 'See screenshots.', { mode, ticket: $('#ticket').value.trim(), ctx: $('#ctx').value, privacy: $('#privacy').value }, imgs.slice());
  b.disabled = false; b.textContent = 'Reflect'; if (!r) return;
  $('#txt').value = ''; $('#ticket').value = ''; imgs = []; liveStart = 0; st.meta.draft = null; save(); renderThumbs(); $('#pvBox').hidden = true; $('#pv').textContent = 'Preview what leaves';
  toast('Reflection saved · +10 XP');
}
async function rerun(id, answers) {
  const r = st.items.get(id); if (!r) return;
  answers.forEach(({ q, a }) => { if (!a) return; r.answers = arr(r.answers).filter(x => x.q !== q); r.answers.push({ q, a: scrub(a, st.settings).clean }); addXP('answer'); });
  toast('Re-thinking with your answers…');
  const res = await runEngine(r); if (!res) return null;
  const keep = r.status === 'applied', made = new Set(r.agentCandidates.filter(a => a.made).map(a => a.name));
  Object.assign(r, norm(res.out), { engine: res.engine });
  r.agentCandidates.forEach(a => { if (made.has(a.name)) a.made = true; });
  r.status = keep ? 'applied' : r.securityFlags.some(f => f.severity === 'high' && !f.resolved) ? 'flag' : 'new';
  putItem(r); renderAll(); toast('Updated'); return r;
}

// ---------- SOP + skills ----------
function upsertSop(title, md, note, matchedId) {
  let s = matchedId && st.items.get(matchedId); if (!s || s.kind !== 'sop') s = items('sop').find(x => x.title.toLowerCase() === String(title).toLowerCase());
  if (!s) s = { id: uid('s'), kind: 'sop', title, versions: [], created: Date.now() };
  s.versions.push({ v: (s.versions.at(-1)?.v || 0) + 1, md, at: Date.now(), note }); if (s.versions.length > 25) s.versions = s.versions.slice(-25);
  putItem(s); return s;
}
function skillFrom(a, r) {
  return a.skillMd && a.skillMd.includes('---') ? a.skillMd : `---\nname: ${a.name}\ndescription: ${a.does}. Use when ${a.trigger}.\n---\n\n# ${a.name}\n\n## When to run\n${a.trigger}\n\n## What it does\n${a.does}\n\n## Human checkpoint\n${a.humanCheckpoint}\n\n## Safety\n- Read-only unless the checkpoint is approved.\n- Never print secrets; refer to them by vault or env var name.\n- Log every action to the ticket.\n\n_Source: InHindsight reflection "${r.title}"_\n`;
}
async function forge(id) {
  const sk = st.items.get(id); if (!sk) return;
  if (st.settings.engine === 'local' || !st.secret.orKey) return toast('The forge needs free AI. Add your key in Setup, AI.');
  const target = $('#forgeT').value; ui.forgeTarget = target; ui.busy.forge = true; renderLib();
  try {
    const { data, model } = await askJSON('You write safe, minimal IT automation for a small IT services business. Reply with ONE JSON object only.', forgePrompt(sk, target), { maxTokens: 4500 });
    const ext = FORGE_TARGETS[target].ext;
    let fn = String(data.filename || '').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 60); if (!fn.endsWith('.' + ext)) fn = slug(sk.name) + '.' + ext;
    const f = { id: uid('f'), target, filename: fn, code: String(data.code || ''), inputs: arr(data.inputs).map(i => ({ name: String(i.name || ''), description: String(i.description || ''), secret: !!i.secret })),
      dryRun: arr(data.dryRun).map(d => ({ step: String(d.step || ''), wouldDo: String(d.wouldDo || ''), changes: !!d.changes, reversible: d.reversible !== false })), risks: arr(data.risks).map(String), runbook: String(data.runbook || ''), at: Date.now(), model };
    if (!f.code.trim()) throw new Error('No code came back. Try again.');
    sk.forged = [...arr(sk.forged), f].slice(-10); putItem(sk); addXP('forge', sk.name); toast('Forged · +30 XP');
  } catch (e) { toast(aiMsg(e)); }
  finally { ui.busy.forge = false; renderLib(); renderQuota(); }
}
const forgeOf = (sk, fid) => arr(sk && sk.forged).find(f => f.id === fid);

// ---------- sharing ----------
async function shareLink(x) {
  const payload = x.kind === 'sop' ? { t: 'sop', title: x.title, md: x.versions.at(-1).md } : { t: 'skill', name: x.name, description: x.description, md: x.md };
  const url = location.origin + location.pathname + '#import=' + await packLink(payload);
  if (url.length > 60000) return toast('Too long for a link. Share the file instead.');
  try { if (navigator.share) { await navigator.share({ title: 'InHindsight ' + payload.t.toUpperCase(), url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  copyText(url, 'Link copied');
}
async function importLink(p) {
  let o; try { o = await unpackLink(p); } catch (e) { return toast('That share link is broken or incomplete.'); }
  if (!o || !['sop', 'skill'].includes(o.t) || typeof o.md !== 'string') return toast('That share link is not an InHindsight SOP or skill.');
  const name = o.t === 'sop' ? String(o.title || 'Shared SOP') : String(o.name || 'shared-skill');
  const k = await modal(`Import ${o.t === 'sop' ? 'SOP' : 'skill'}: ${name}`, `<p class="mut">Someone shared this with you. Read it first. ${o.t === 'skill' ? 'Imported skills start switched off, because enabled skills are sent to the AI with every reflection.' : ''}</p><pre class="code" style="max-height:50vh;white-space:pre-wrap">${esc(o.md.slice(0, 20000))}</pre>`, [{ k: 'no', t: 'Cancel', ghost: true }, { k: 'ok', t: 'Import', pri: true }]);
  if (k !== 'ok') return;
  if (o.t === 'sop') { const s = upsertSop(name + (items('sop').some(x => x.title === name) ? ' (shared)' : ''), o.md.slice(0, 100000), 'Imported from a share link'); ui.libTab = 'sops'; ui.libOpen = s.id; }
  else { const x = { id: uid('k'), kind: 'skill', name: slug(name), description: String(o.description || ''), md: o.md.slice(0, 100000), enabled: false, shared: true, created: Date.now() }; putItem(x); ui.libTab = 'skills'; ui.libOpen = x.id; }
  renderAll(); go('library'); toast('Imported');
}

// ---------- reviews ----------
async function runReview(type) {
  if (st.settings.engine === 'local' || !st.secret.orKey) return toast('Reviews need free AI. Add your key in Setup, AI.');
  const w = weekStats(), R = type === 'nightly' ? refls().filter(r => dayKey(r.created) === dayKey()) : w.R;
  if (!R.length) return toast(type === 'nightly' ? 'No reflections today yet' : 'No reflections this week yet');
  const data = R.map(r => ({ id: r.id, title: r.title, summary: r.summary, minutes: r.minutesSpent, steps: r.steps.map(s => s.owner + ': ' + s.text), friction: r.friction, flags: r.securityFlags.filter(f => !f.resolved).map(f => f.severity + ': ' + f.issue), agents: r.agentCandidates.map(a => a.name), openQuestions: r.questions }));
  const b = type === 'nightly' ? $('#runNightly') : $('#runWeekly'); b.disabled = true; toast(type === 'nightly' ? 'Reviewing today…' : 'Writing your weekly report…');
  const prompt = type === 'nightly'
    ? `Tonight's review of today's reflections (already scrubbed; keep tokens like [IP-1]). Ask ONLY what is truly missing, at most 4 questions. Return JSON {"headline":"one line","missing":[{"reflectionId":"id","question":"..."}],"fixTomorrow":["..."],"patterns":["..."]}.\nTODAY:\n${JSON.stringify(data)}`
    : `Weekly pattern report from these reflections (already scrubbed). Return JSON {"headline":"the finding in one line","wins":["..."],"timeSinks":["..."],"automateNext":[{"what":"...","why":"...","how":"skill or script idea"}],"sopGaps":["..."],"securityTrends":["..."],"experiment":"one thing to try next week"}.\nSTATS: ${JSON.stringify({ minutes: w.min, owners: w.own, tags: w.tags, openFlags: w.sev })}\nREFLECTIONS:\n${JSON.stringify(data)}`;
  try {
    const { data: o } = await askJSON(SYSTEM.replace('Reply with ONE JSON object and nothing else.', '') + ' Reply with ONE JSON object and nothing else.', prompt);
    const L = (a, f = x => '- ' + x) => arr(a).map(f).join('\n');
    const md = type === 'nightly'
      ? `# ${o.headline || 'Tonight'}\n\n## Fix tomorrow\n${L(o.fixTomorrow) || '- Nothing urgent'}\n\n## Patterns\n${L(o.patterns) || '- None yet'}`
      : `# ${o.headline || 'This week'}\n\n## Wins\n${L(o.wins)}\n\n## Time sinks\n${L(o.timeSinks)}\n\n## Automate next\n${L(o.automateNext, x => `- **${x.what}**: ${x.why}. ${x.how || ''}`)}\n\n## SOP gaps\n${L(o.sopGaps)}\n\n## Security trends\n${L(o.securityTrends)}\n\n## Try next week\n${o.experiment || ''}`;
    if (type === 'nightly') st.meta.lastNightly = dayKey();
    putItem({ id: uid('v'), kind: 'review', type, created: Date.now(), md, missing: type === 'nightly' ? arr(o.missing).filter(m => st.items.get(m.reflectionId)).slice(0, 4).map(m => ({ reflectionId: String(m.reflectionId), question: String(m.question) })) : [] });
    addXP('review'); renderAll(); go('insights'); toast(type === 'nightly' ? 'Nightly review ready' : 'Weekly report ready');
  } catch (e) { toast(aiMsg(e)); } finally { b.disabled = false; renderQuota(); }
}
$('#runNightly').addEventListener('click', () => runReview('nightly'));
$('#runWeekly').addEventListener('click', () => runReview('weekly'));

// ---------- drive mode ----------
const dv = { phase: 'idle', text: '', r: null, qi: 0, ans: [] };
function setDrive(phase, title, text) { dv.phase = phase; const o = $('#orb'); o.className = 'orb ' + (phase === 'listen' || phase === 'answer' ? 'listen' : phase === 'think' ? 'think' : phase === 'speak' ? 'speak' : ''); $('#driveState').textContent = title; $('#driveText').textContent = text || ''; $('#driveDone').hidden = !(phase === 'listen' || phase === 'answer'); $('#driveSkip').hidden = !(phase === 'speak' || phase === 'ask'); }
function openDrive() { $('#drive').hidden = false; dv.text = ''; dv.r = null; setDrive('idle', 'Tap and talk', sttSupported ? 'Say what you just did. Tap Done talking, or say "that\'s it".' : 'This browser can\'t listen. Type in Capture instead.'); }
function closeDrive() { stopSTT(); stopSpeak(); $('#drive').hidden = true; dv.phase = 'idle'; micUI(); }
$('#driveBtn').addEventListener('click', openDrive);
$('#driveClose').addEventListener('click', closeDrive);
function driveListen(phase, title) {
  dv.buf = '';
  startSTT({ onFinal: t => { dv.buf += ' ' + t; $('#driveText').textContent = dv.buf.trim(); if (/\b(that'?s it|that is it|end debrief|i'?m done)[.!]?$/i.test(dv.buf.trim())) driveDoneTalking(); }, onPartial: t => { $('#driveText').textContent = (dv.buf + ' ' + t).trim(); }, onState: s => { if (s === 'denied') setDrive('idle', 'Mic blocked', 'Allow the microphone for this site, then try again.'); } });
  setDrive(phase, title, 'Listening…');
}
$('#orb').addEventListener('click', () => {
  if (dv.phase === 'idle' || dv.phase === 'done') { if (!sttSupported) return; dv.text = ''; driveListen('listen', 'Listening'); }
  else if (dv.phase === 'listen' || dv.phase === 'answer') driveDoneTalking();
  else if (dv.phase === 'speak') { stopSpeak(); }
  else if (dv.phase === 'ask') driveListen('answer', 'Your answer');
});
$('#driveDone').addEventListener('click', driveDoneTalking);
$('#driveSkip').addEventListener('click', () => { stopSpeak(); if (dv.phase === 'ask') { dv.qi++; askNext(); } });
const say = async t => { if (!st.settings.driveRead || !ttsSupported) return; setDrive('speak', 'Reading', t); await speak(t, { voice: st.settings.voice, rate: st.settings.rate }); };
async function driveDoneTalking() {
  stopSTT(); const text = (dv.buf || '').replace(/\b(that'?s it|that is it|end debrief|i'?m done)[.!]?\s*$/i, '').trim();
  if (dv.phase === 'answer') { if (text) dv.ans.push({ q: dv.r.questions[dv.qi], a: text }); dv.qi++; return askNext(); }
  if (!text) return setDrive('idle', 'Didn\'t catch that', 'Tap the orb and try again.');
  setDrive('think', 'Thinking', 'Scrubbing, then reflecting…');
  const r = await reflectText(text, { mode: 'drive', ticket: '', ctx: $('#ctx').value, privacy: $('#privacy').value });
  if (!r) return setDrive('idle', 'That didn\'t work', 'Check Setup, AI, then try again.');
  dv.r = r; dv.qi = 0; dv.ans = [];
  const top = r.improvements[0], hi = r.securityFlags.filter(f => f.severity === 'high').length;
  await say(`${r.title}. ${r.summary} ${top ? 'Next time: ' + top.text + '.' : ''} ${hi ? hi + ' high-risk flag' + (hi > 1 ? 's' : '') + '.' : ''} ${r.agentCandidates.length ? r.agentCandidates.length + ' step' + (r.agentCandidates.length > 1 ? 's' : '') + ' an agent could take over.' : ''} ${r.savedNext ? 'About ' + r.savedNext + ' minutes saved next time.' : ''}`);
  askNext();
}
async function askNext() {
  const r = dv.r; if (!r) return;
  if (dv.qi < r.questions.length) { const q = r.questions[dv.qi]; await say(q); setDrive('ask', `Question ${dv.qi + 1} of ${r.questions.length}`, q + '  (Tap the orb to answer, or Skip.)'); return; }
  if (dv.ans.length) { setDrive('think', 'Updating', 'Using your answers…'); const r2 = await rerun(r.id, dv.ans); dv.ans = []; if (r2) { dv.r = r2; await say('Updated. ' + (r2.improvements[0] ? 'Top fix: ' + r2.improvements[0].text : '')); } }
  setDrive('done', 'Saved', `${dv.r.title}. Tap the orb for another debrief.`);
}

// ---------- replay ----------
function stopReplay() { if (scene) scene.stop(); $('#replayCard').hidden = true; $('#replayBtn').textContent = 'Replay my week'; }
$('#replayBtn').addEventListener('click', () => {
  if (!scene) return toast('Turn on the globe in Setup, Look.');
  if (scene.playing()) return stopReplay();
  let L = refls().filter(r => r.created > Date.now() - 7 * 864e5); if (!L.length) L = refls().slice(0, 12);
  if (!L.length) return toast('Reflect on a ticket first, then replay your week.');
  $('#replayBtn').textContent = 'Stop replay';
  scene.replay(L, (r, i, n) => {
    const c = $('#replayCard'); if (!r) { stopReplay(); return; }
    c.hidden = false;
    c.innerHTML = `<div class="eyebrow">${new Date(r.created).toLocaleDateString([], { weekday: 'long' })} · ${i + 1} of ${n}</div><h3 class="h" style="font-size:24px;margin-bottom:6px">${esc(r.title)}</h3><p class="mut sm" style="margin:0 0 8px">${esc(r.summary.slice(0, 160))}</p><div class="row">${r.savedNext ? `<span class="chip">${r.savedNext} min to save</span>` : ''}${r.securityFlags.length ? `<span class="chip c">${r.securityFlags.length} flag${r.securityFlags.length > 1 ? 's' : ''}</span>` : ''}<button class="btn sm ghost" data-act="open-hit" data-id="${esc(r.id)}" data-k="refl">Open</button></div>`;
  });
});

// ---------- search ----------
function openSearch() { $('#search').hidden = false; $('#sq').value = ''; renderSearch(''); setTimeout(() => $('#sq').focus(), 30); }
$('#searchBtn').addEventListener('click', openSearch);
$('#sq').addEventListener('input', e => renderSearch(e.target.value));
$('#search').addEventListener('click', e => { if (e.target.id === 'search') $('#search').hidden = true; });
addEventListener('keydown', e => {
  if (!vault.isOpen()) return;
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { e.preventDefault(); openSearch(); }
  if (e.key === 'Escape') { $('#search').hidden = true; }
});

// ---------- library inputs ----------
$$('[data-lib]').forEach(b => b.addEventListener('click', () => { ui.libTab = b.dataset.lib; ui.libOpen = null; ui.libEdit = false; renderLib(); }));
$('#libNew').addEventListener('click', async () => {
  if (ui.libTab === 'sops') {
    const k = await modal('New SOP', '<label for="nT">Title</label><input id="nT" placeholder="Onboarding a new M2SP client"><label for="nM" style="margin-top:12px">Markdown</label><textarea id="nM" class="mono" rows="10"># Purpose\n\n# Steps\n1. \n\n# Checks\n- [ ] </textarea>', [{ k: 'no', t: 'Cancel', ghost: true }, { k: 'ok', t: 'Create', pri: true }]);
    if (k === 'ok') { const s = upsertSop($('#nT').value.trim() || 'Untitled SOP', $('#nM').value, 'Created by hand'); ui.libOpen = s.id; renderAll(); }
  } else { const x = { id: uid('k'), kind: 'skill', name: 'new-skill', description: 'Say when to use it', md: '---\nname: new-skill\ndescription: Say when to use it\n---\n\n# Steps\n1. \n', enabled: true, created: Date.now() }; putItem(x); ui.libOpen = x.id; ui.libEdit = true; renderAll(); }
});
$('#libImp').addEventListener('change', async e => {
  for (const f of [...e.target.files]) {
    const text = (await f.text()).slice(0, 200000), fm = parseFront(text);
    if (ui.libTab === 'skills' || fm.name) { const x = { id: uid('k'), kind: 'skill', name: slug(fm.name || f.name.replace(/\.\w+$/, '')), description: fm.description || '', md: text, enabled: false, shared: true, created: Date.now() }; putItem(x); ui.libTab = 'skills'; ui.libOpen = x.id; }
    else { const s = upsertSop(f.name.replace(/\.\w+$/, ''), text, 'Imported file'); ui.libOpen = s.id; }
  }
  e.target.value = ''; renderAll(); toast('Imported. Imported skills start switched off.');
});

// ---------- reflections filters ----------
$('#q').addEventListener('input', e => { ui.cardQ = e.target.value.toLowerCase(); renderCards(); });
$('#fs').addEventListener('change', e => { ui.cardFilter = e.target.value; renderCards(); });

// ---------- setup inputs ----------
$('#snav').addEventListener('click', e => { const b = e.target.closest('[data-st]'); if (b) { ui.sTab = b.dataset.st; renderSetup(); } });
$('#sbody').addEventListener('change', async e => {
  const t = e.target, S = st.settings;
  if (t.dataset.mem) { const m = st.memory.find(x => x.id === t.dataset.mem); if (m) { m.text = scrub(t.value.trim(), S).clean; save(); } return; }
  if (t.id === 'restore') { const f = t.files[0]; t.value = ''; if (f) restore(await f.text()); return; }
  if (!t.id) return;
  if (t.id.startsWith('sc-')) S.scrub[t.id.slice(3)] = t.checked;
  const map = { sEng: ['engine', 'v'], sMax: ['maxTokens', 'n'], sFall: ['fallbackLocal', 'c'], sLock: ['lockMin', 'n'], sVoice: ['voice', 'v'], sRate: ['rate', 'n'], sDrive: ['driveRead', 'c'], sRaw: ['keepRaw', 'c'], sNight: ['nightlyHour', 'n'], sName: ['name', 'v'], sHue: ['hue', 'n'], sBlur: ['blur', 'n'], s3d: ['show3d', 'c'], sMotion: ['motion', 'c'] };
  if (map[t.id]) { const [k, ty] = map[t.id]; S[k] = ty === 'c' ? t.checked : ty === 'n' ? Number(t.value) : t.value.trim(); }
  if (t.id === 'sTerms') S.terms = t.value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 300);
  save(); applyLook(); renderQuota(); renderNightly();
  if (['sRate', 'sBlur', 'sEng'].includes(t.id)) renderSetup();
  if (t.id === 's3d') { if (S.show3d && !scene) scene = initScene($('#scene'), { onPick: openRefl, hue: () => st.settings.hue }); $('#scene').hidden = !S.show3d; if (scene) scene.rebuild(refls()); }
});
$('#sbody').addEventListener('input', e => { if (e.target.id === 'sHue') { st.settings.hue = Number(e.target.value); applyLook(); } });

async function restore(text) {
  let j; try { j = JSON.parse(text); } catch (e) { return toast('That file isn\'t a backup.'); }
  if (j && j.kind === 'sealed') {
    const k = await modal('Encrypted backup', '<label for="bp">Backup passcode</label><input id="bp" type="password">', [{ k: 'no', t: 'Cancel', ghost: true }, { k: 'ok', t: 'Decrypt', pri: true }]);
    if (k !== 'ok') return; try { j = await vault.importSealed($('#bp').value, text); } catch (e) { return toast('Wrong passcode for that backup.'); }
  }
  if (!j || j.app !== 'InHindsight') return toast('That isn\'t an InHindsight backup.');
  const key = st.secret.orKey; load(j, { merge: true }); if (!st.secret.orKey) st.secret.orKey = key;
  save(); applyLook(); renderAll(); toast(`Restored. ${refls().length} reflections now.`);
}

// ---------- actions ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'INPUT') return;
  const a = b.dataset.act, id = b.dataset.id, x = id && st.items.get(id), i = Number(b.dataset.i);
  switch (a) {
    case 'tpl': { const t = [...TEMPLATES, ...st.settings.templates].find(t => t.id === id); if (!t) return; const ta = $('#txt'); ta.value = ta.value.trim() ? ta.value.trimEnd() + '\n\n' + t.body : t.body; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); draftSave(); break; }
    case 'rm-img': imgs.splice(i, 1); renderThumbs(); break;
    case 'nightly': runReview('nightly'); break;
    case 'make-skill': { const c = x && x.agentCandidates[i]; if (!c || c.made) return; const md = skillFrom(c, x), fm = parseFront(md); putItem({ id: uid('k'), kind: 'skill', name: slug(fm.name || c.name), description: fm.description || c.does, md, enabled: true, from: x.id, created: Date.now() }); c.made = true; putItem(x); addXP('skill', c.name); renderAll(); toast('Skill added · +40 XP'); break; }
    case 'flag': { const f = x && x.securityFlags[i]; if (!f) return; f.resolved = !f.resolved; if (f.resolved) addXP('fix', f.issue); if (x.status !== 'applied') x.status = x.securityFlags.some(y => y.severity === 'high' && !y.resolved) ? 'flag' : 'new'; putItem(x); renderAll(); break; }
    case 'sop': {
      if (!x) return; const u = x.sopUpdate, ex = (u.matchedSopId && st.items.get(u.matchedSopId)) || items('sop').find(s => s.title.toLowerCase() === u.sopTitle.toLowerCase());
      const old = ex && ex.kind === 'sop' ? ex.versions.at(-1).md : '';
      const k = await modal(`${ex ? 'Update' : 'Create'} SOP: ${u.sopTitle}`, `<p class="mut">${esc(u.reason)}</p><label for="sopEd">Proposed SOP. Edit before approving.</label><textarea id="sopEd" class="mono" rows="12">${esc(u.markdown)}</textarea>${ex ? '<div class="eyebrow" style="margin-top:14px">What changes</div>' + lineDiff(old, u.markdown) : ''}`, [{ k: 'no', t: 'Not now', ghost: true }, { k: 'ok', t: 'Approve', pri: true }]);
      if (k === 'ok') { const s = upsertSop(u.sopTitle || x.title, $('#sopEd').value, 'From reflection: ' + x.title, ex && ex.id); x.sopApplied = true; if (!x.securityFlags.some(f => f.severity === 'high' && !f.resolved)) x.status = 'applied'; putItem(x); addXP('sop', s.title); ui.libTab = 'sops'; ui.libOpen = s.id; renderAll(); toast(`SOP v${s.versions.at(-1).v} saved · +25 XP`); }
      break;
    }
    case 'rerun': rerun(id, $$(`[data-qa="${id}"]`).map(el => ({ q: el.dataset.q, a: el.value.trim() })).filter(z => z.a)); break;
    case 'speak': if (x) { const t = `${x.title}. ${x.summary} ${x.improvements.slice(0, 2).map(m => 'Next time: ' + m.text + '.').join(' ')}`; speak(t, { voice: st.settings.voice, rate: st.settings.rate }); } break;
    case 'copy': if (x) copyText(reflMd(x)); break;
    case 'share-refl': if (x) shareFile(`${dayKey(x.created)}-${slug(x.title)}.md`, reflMd(x)); break;
    case 'del': if (x && await confirmBox('Delete reflection?', x.title)) { dropItem(id); renderAll(); } break;
    case 'lib-open': ui.libOpen = id; ui.libEdit = false; renderLib(); break;
    case 'lib-edit': ui.libEdit = true; renderLib(); break;
    case 'lib-cancel': ui.libEdit = false; renderLib(); break;
    case 'sop-save': if (x) { x.title = $('#eT').value.trim() || x.title; upsertSop(x.title, $('#eM').value, 'Edited by hand', x.id); ui.libEdit = false; renderAll(); toast('Saved'); } break;
    case 'skill-save': if (x) { x.name = slug($('#eN').value); x.description = $('#eD').value.trim(); x.md = $('#eM').value; putItem(x); ui.libEdit = false; renderAll(); toast('Saved'); } break;
    case 'lib-copy': if (x) copyText(x.kind === 'sop' ? x.versions.at(-1).md : x.md); break;
    case 'share-file': if (x) shareFile(x.kind === 'sop' ? slug(x.title) + '.md' : slug(x.name) + '-SKILL.md', x.kind === 'sop' ? x.versions.at(-1).md : x.md); break;
    case 'share-link': if (x) shareLink(x); break;
    case 'lib-del': if (x && await confirmBox('Delete ' + (x.kind === 'sop' ? 'SOP' : 'skill') + '?', x.title || x.name)) { dropItem(id); ui.libOpen = null; renderAll(); } break;
    case 'ver-diff': if (x) { const v = Number(b.dataset.v), B = x.versions.find(z => z.v === v), A = x.versions.filter(z => z.v < v).at(-1); modal(`v${A ? A.v : '?'} to v${v}`, lineDiff(A ? A.md : '', B.md)); } break;
    case 'ver-restore': if (x) { const v = x.versions.find(z => z.v === Number(b.dataset.v)); if (v) { upsertSop(x.title, v.md, 'Restored v' + v.v, x.id); renderAll(); toast('Restored as a new version'); } } break;
    case 'forge': forge(id); break;
    case 'forge-dl': { const f = forgeOf(x, b.dataset.f); if (f) download(f.filename, f.code); break; }
    case 'forge-copy': { const f = forgeOf(x, b.dataset.f); if (f) copyText(f.code); break; }
    case 'forge-share': { const f = forgeOf(x, b.dataset.f); if (f) shareFile(f.filename, f.code, 'text/plain'); break; }
    case 'rv-copy': if (x) copyText(x.md); break;
    case 'rv-del': if (x && await confirmBox('Delete review?', fmt(x.created))) { dropItem(id); renderAll(); } break;
    case 'rv-ans': { let n = 0; $$('#reviews [data-rq]').forEach(inp => { const t = st.items.get(inp.dataset.rq); if (t && inp.value.trim()) { t.answers = arr(t.answers).filter(z => z.q !== inp.dataset.q); t.answers.push({ q: inp.dataset.q, a: scrub(inp.value.trim(), st.settings).clean }); if (!t.questions.includes(inp.dataset.q)) t.questions.push(inp.dataset.q); putItem(t); addXP('answer'); n++; } }); toast(n ? `Saved ${n} answer${n > 1 ? 's' : ''}. Re-reflect those cards to use them.` : 'Type an answer first'); renderAll(); break; }
    case 'open-hit': { $('#search').hidden = true; const k = b.dataset.k; if (k === 'refl') openRefl(id); else if (k === 'review') go('insights'); else { ui.libTab = k === 'sop' ? 'sops' : 'skills'; ui.libOpen = id; ui.libEdit = false; renderLib(); go('library'); } break; }
    case 'key-save': { const v = $('#orKey').value.trim(); if (!v) return; if (!/^sk-or-/.test(v) && !await confirmBox('That doesn\'t look like an OpenRouter key', 'OpenRouter keys start with sk-or-. Save it anyway?', 'Save')) return; st.secret.orKey = v; save(); renderSetup(); renderQuota(); try { await fetchQuota(); await refreshModels(true); toast('Key works. Free models loaded.'); } catch (er) { toast(aiMsg(er)); } renderSetup(); renderQuota(); break; }
    case 'key-replace': st.secret.orKey = ''; save(); renderSetup(); renderQuota(); setTimeout(() => { const k = $('#orKey'); if (k) k.focus(); }, 30); break;
    case 'key-remove': if (await confirmBox('Remove the key?', 'Reflections will run on the device until you add one again.', 'Remove')) { st.secret.orKey = ''; st.meta.quota = null; save(); renderSetup(); renderQuota(); } break;
    case 'quota': try { await fetchQuota(); toast('Quota updated'); } catch (er) { toast(aiMsg(er)); } renderSetup(); renderQuota(); break;
    case 'models': try { const m = await refreshModels(true); toast(m.length + ' free models found'); } catch (er) { toast(er.message); } renderSetup(); break;
    case 'pin': st.settings.pinned = st.settings.pinned === id ? '' : id; save(); renderSetup(); break;
    case 'pass-change': { const o = $('#pOld').value, n = $('#pNew').value; if (n.length < 6) return toast('Use at least 6 characters.'); toast('Re-encrypting…'); const ok = await vault.changePass(o, n); toast(ok ? 'Passcode changed' : 'Current passcode is wrong'); if (ok) renderSetup(); break; }
    case 'lock': lockNow(); break;
    case 'mem-add': { const v = $('#memNew').value.trim(); if (v) { st.memory.push({ id: uid('m'), text: scrub(v, st.settings).clean }); save(); renderSetup(); } break; }
    case 'mem-del': st.memory = st.memory.filter(m => m.id !== id); save(); renderSetup(); break;
    case 'to-skills': ui.libTab = 'skills'; ui.libOpen = null; renderLib(); go('library'); break;
    case 'tpl-add': { const t = $('#tT').value.trim(), body = $('#tB').value; if (!t || !body.trim()) return toast('Give it a name and prompts'); st.settings.templates.push({ id: uid('t'), t: t.slice(0, 40), body: body.slice(0, 2000) }); save(); renderSetup(); renderTemplates(); break; }
    case 'tpl-del': st.settings.templates = st.settings.templates.filter(t => t.id !== id); save(); renderSetup(); renderTemplates(); break;
    case 'mcp-add': { const n = $('#mN').value.trim(), u = $('#mU').value.trim(), tr = $('#mTr').value; if (!n || !u) return toast('Name and URL or command are needed'); if (tr === 'http' && !/^https:\/\//.test(u)) return toast('Use an https:// URL'); st.mcp.push({ id: uid('x'), name: slug(n), transport: tr, url: tr === 'http' ? u : '', command: tr === 'stdio' ? u : '', env: $('#mE').value.trim() }); save(); renderSetup(); break; }
    case 'mcp-del': st.mcp = st.mcp.filter(s => s.id !== id); save(); renderSetup(); break;
    case 'mcp-export': download('.mcp.json', mcpJSON(), 'application/json'); break;
    case 'tts-test': speak('This is how InHindsight reads your reflections.', { voice: st.settings.voice, rate: st.settings.rate }); break;
    case 'copy-url': copyText(b.dataset.u, 'Copied'); break;
    case 'kit': { const [n, c] = kit(b.dataset.k); download(n, c); break; }
    case 'zip': try { toast('Building zip…'); download(`inhindsight-${dayKey()}.zip`, await exportZip(), 'application/zip'); } catch (er) { toast('Export failed: ' + er.message); } break;
    case 'backup': download(`inhindsight-backup-${dayKey()}.json`, backupJSON(), 'application/json'); break;
    case 'sealed': { const k = await modal('Encrypted backup', '<p class="mut">Pick a passcode for this file. You need it to restore. It includes your OpenRouter key.</p><label for="bp1">Backup passcode</label><input id="bp1" type="password" minlength="6">', [{ k: 'no', t: 'Cancel', ghost: true }, { k: 'ok', t: 'Encrypt and save', pri: true }]); if (k !== 'ok') return; const p = $('#bp1').value; if (p.length < 6) return toast('Use at least 6 characters.'); download(`inhindsight-${dayKey()}.ihx`, await vault.exportSealed(p, snapshot({ secret: true })), 'application/json'); break; }
    case 'wipe': if (await confirmBox('Delete everything?', 'This deletes the encrypted vault on this device: reflections, SOPs, skills, settings and your key.', 'Delete everything')) { await vault.wipe(); location.hash = ''; showGate(); } break;
  }
});
document.addEventListener('change', e => { const t = e.target; if (t.dataset && t.dataset.act === 'skill-tog') { const k = st.items.get(t.dataset.id); if (k) { k.enabled = t.checked; putItem(k); renderLib(); if (ui.sTab === 'skills') renderSetup(); } } });

// ---------- boot ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
showGate();
