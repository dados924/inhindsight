// Encrypted vault: AES-GCM 256 with a key derived from your passcode (PBKDF2-SHA256, 600k rounds).
// The passcode and the derived key never leave memory; IndexedDB only ever holds ciphertext.
import { st, load, snapshot, setSaver, reset } from './state.js';

const DB = 'inhindsight', STORE = 'kv', REC = 'vault', ITER = 600000;
let key = null, salt = null, timer = null, pendingSave = null;
const enc = new TextEncoder(), dec = new TextDecoder();

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function idbOp(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => { const tx = db.transaction(STORE, mode); const q = fn(tx.objectStore(STORE)); tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error); });
}
const get = k => idbOp('readonly', s => s.get(k));
const put = (k, v) => idbOp('readwrite', s => s.put(v, k));
const del = k => idbOp('readwrite', s => s.delete(k));

const b64 = u8 => { let s = ''; u8.forEach(b => s += String.fromCharCode(b)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function derive(pass, saltBytes, iter = ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: saltBytes, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(k, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(obj))));
  return { iv: b64(iv), ct: b64(ct) };
}
async function open(k, rec) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, k, unb64(rec.ct));
  return JSON.parse(dec.decode(pt));
}

export const hasVault = async () => !!(await get(REC));
export const isOpen = () => !!key;

async function writeNow() {
  if (!key) return;
  const sealed = await seal(key, snapshot());
  await put(REC, { v: 2, iter: ITER, salt: b64(salt), ...sealed, at: Date.now() });
}
function scheduleSave() {
  clearTimeout(timer);
  timer = setTimeout(() => { pendingSave = writeNow().catch(e => console.error('save failed', e)); }, 350);
}
export async function flush() { clearTimeout(timer); if (key) await writeNow(); }

export async function create(pass) {
  salt = crypto.getRandomValues(new Uint8Array(16));
  key = await derive(pass, salt);
  setSaver(scheduleSave); await writeNow();
}
export async function unlock(pass) {
  const rec = await get(REC); if (!rec) return false;
  const s = unb64(rec.salt);
  try {
    const k = await derive(pass, s, rec.iter || ITER);
    const data = await open(k, rec);
    key = k; salt = s; load(data); setSaver(scheduleSave);
    return true;
  } catch (e) { return false; }
}
export async function lock() {
  await flush().catch(() => {});
  key = null; salt = null; setSaver(null); reset();
}
export async function changePass(oldPass, newPass) {
  const rec = await get(REC);
  try { const k = await derive(oldPass, unb64(rec.salt), rec.iter || ITER); await open(k, rec); } catch (e) { return false; }
  salt = crypto.getRandomValues(new Uint8Array(16)); key = await derive(newPass, salt); await writeNow(); return true;
}
export async function wipe() { clearTimeout(timer); key = null; salt = null; setSaver(null); reset(); await del(REC); }

// Portable encrypted backup (.ihx) with its own passcode.
export async function exportSealed(pass, obj) {
  const s = crypto.getRandomValues(new Uint8Array(16)); const k = await derive(pass, s);
  return JSON.stringify({ app: 'InHindsight', kind: 'sealed', v: 2, iter: ITER, salt: b64(s), ...(await seal(k, obj)) });
}
export async function importSealed(pass, text) {
  const rec = JSON.parse(text); if (rec.kind !== 'sealed') throw new Error('not sealed');
  const k = await derive(pass, unb64(rec.salt), rec.iter || ITER); return open(k, rec);
}
export { st };
