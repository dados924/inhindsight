// App state. Everything here lives only in memory while unlocked; vault.js encrypts it at rest.
import { clone, uid, dayKey } from './util.js';

export const DEF = {
  name: '', hue: 72, blur: 18, show3d: true, motion: true,
  engine: 'openrouter', pinned: '', fallbackLocal: true, maxTokens: 2600,
  voice: '', rate: 1, driveRead: true,
  nightlyHour: 18, keepRaw: false, lockMin: 15,
  scrub: { secrets: true, keys: true, email: true, ip: true, mac: true, phone: true, url: true, guid: true, host: true, card: true },
  terms: [], templates: [],
};
const META = { lastNightly: '', xpLog: [], models: [], modelsAt: 0, stats: {}, quota: null, quotaAt: 0, req: { day: '', n: 0 }, firstRun: true };

export const st = { settings: clone(DEF), secret: { orKey: '' }, memory: [], mcp: [], meta: clone(META), items: new Map() };

export const items = k => [...st.items.values()].filter(x => x.kind === k);
export const refls = () => items('refl').sort((a, b) => b.created - a.created);

export function reset() {
  st.settings = clone(DEF); st.secret = { orKey: '' }; st.memory = []; st.mcp = []; st.meta = clone(META); st.items = new Map();
}
// Accepts v2 snapshots and v1 artifact backups ({app:'InHindsight', settings, memory, mcp, meta, items}).
export function load(j, { merge = false } = {}) {
  if (!j || typeof j !== 'object') return;
  if (!merge) reset();
  if (j.settings) { const s = j.settings; st.settings = { ...clone(DEF), ...s, scrub: { ...DEF.scrub, ...(s.scrub || {}) }, terms: Array.isArray(s.terms) ? s.terms : [], templates: Array.isArray(s.templates) ? s.templates : [] }; }
  if (j.secret && typeof j.secret.orKey === 'string') st.secret.orKey = j.secret.orKey;
  if (Array.isArray(j.memory)) st.memory = merge ? dedupe([...st.memory, ...j.memory]) : j.memory;
  if (Array.isArray(j.mcp)) st.mcp = merge ? dedupe([...st.mcp, ...j.mcp]) : j.mcp;
  if (j.meta) st.meta = { ...clone(META), ...st.meta, ...j.meta, xpLog: Array.isArray(j.meta.xpLog) ? j.meta.xpLog : st.meta.xpLog };
  (Array.isArray(j.items) ? j.items : []).forEach(o => { if (o && o.id && o.kind && !['settings', 'memory', 'mcpconf', 'meta'].includes(o.kind)) st.items.set(o.id, upgrade(o)); });
}
const dedupe = a => { const s = new Set(); return a.filter(x => x && x.id && !s.has(x.id) && s.add(x.id)); };
function upgrade(o) {
  if (o.kind === 'refl') { o.meta = o.meta || {}; if (!o.meta.ctx) o.meta.ctx = o.meta.source === 'M2SP client' ? 'M2SP client' : 'Personal'; if (typeof o.savedNext !== 'number') o.savedNext = 0; }
  return o;
}
export function snapshot({ secret = true } = {}) {
  return { app: 'InHindsight', version: 2, exported: Date.now(), settings: st.settings, ...(secret ? { secret: st.secret } : {}), memory: st.memory, mcp: st.mcp, meta: st.meta, items: [...st.items.values()] };
}

let saver = null, onChange = null;
export const setSaver = fn => { saver = fn; };
export const setOnChange = fn => { onChange = fn; };
export function save() { if (saver) saver(); }
export function putItem(o) { o.updated = Date.now(); st.items.set(o.id, o); save(); }
export function dropItem(id) { st.items.delete(id); save(); }

// XP: small rewards for the habits that make the loop work.
export const XP = { reflect: 10, answer: 5, sop: 25, skill: 40, forge: 30, fix: 15, review: 10 };
export function addXP(kind, note = '') {
  st.meta.xpLog.push({ t: Date.now(), k: kind, n: XP[kind] || 0, note: String(note).slice(0, 80) });
  if (st.meta.xpLog.length > 3000) st.meta.xpLog = st.meta.xpLog.slice(-3000);
  save(); if (onChange) onChange('xp');
}
export function xpTotal() { return st.meta.xpLog.reduce((a, x) => a + (x.n || 0), 0); }
export function level(xp = xpTotal()) { let lv = 1, need = 100, left = xp; while (left >= need) { left -= need; lv++; need = Math.round(need * 1.25); } return { lv, into: left, need }; }
export function streak() {
  const days = new Set(refls().map(r => dayKey(r.created))); let n = 0; const d = new Date();
  if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d.getTime()))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export const newId = uid;
