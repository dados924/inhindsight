// Small helpers shared by every module.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = p => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const pad = n => String(n).padStart(2, '0');
export const dayKey = (t = Date.now()) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
export const fmt = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const slug = s => String(s || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'untitled';
export const arr = v => Array.isArray(v) ? v : [];
export const clone = o => JSON.parse(JSON.stringify(o));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

let tT;
export function toast(m, ms = 4200) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tT); tT = setTimeout(() => t.hidden = true, ms); }

export function modal(title, html, acts = [{ k: 'ok', t: 'Close', pri: true }]) {
  return new Promise(res => {
    $('#mT').textContent = title; $('#mB').innerHTML = html;
    $('#mA').innerHTML = acts.map(a => `<button class="btn ${a.pri ? 'pri' : ''} ${a.dan ? 'dan' : ''} ${a.ghost ? 'ghost' : ''}" data-mk="${esc(a.k)}">${esc(a.t)}</button>`).join('');
    const m = $('#modal'); m.hidden = false;
    const close = k => { m.hidden = true; m.onclick = null; document.removeEventListener('keydown', kd); res(k); };
    const kd = e => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', kd);
    m.onclick = e => { const b = e.target.closest('[data-mk]'); if (b) close(b.dataset.mk); else if (e.target === m) close(null); };
    const f = $('#mB input, #mB textarea'); if (f) setTimeout(() => f.focus(), 40);
  });
}
export const confirmBox = (t, msg, yes = 'Delete') => modal(t, `<p>${esc(msg)}</p>`, [{ k: 'no', t: 'Cancel', ghost: true }, { k: 'yes', t: yes, dan: true }]).then(k => k === 'yes');
export function showCopy(title, txt) { modal(title, `<textarea class="mono" rows="14" readonly>${esc(txt)}</textarea>`); }
export function copyText(txt, label = 'Copied') {
  try { navigator.clipboard.writeText(txt).then(() => toast(label), () => showCopy('Copy this', txt)); } catch (e) { showCopy('Copy this', txt); }
}
export function download(name, data, mime = 'text/plain') {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
// Share a file through the phone's share sheet when it can, else download it.
export async function shareFile(name, text, mime = 'text/markdown') {
  try {
    const f = new File([text], name, { type: mime });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return true; }
  } catch (e) { if (e && e.name === 'AbortError') return false; }
  download(name, text, mime); return true;
}

export function md2html(md) {
  const L = String(md || '').split('\n'); let h = '', inC = false, list = '';
  const inl = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[ \]/g, '&#9744;').replace(/\[x\]/gi, '&#9745;');
  const endL = () => { if (list) { h += `</${list}>`; list = ''; } };
  for (const l of L) {
    if (/^```/.test(l)) { endL(); h += inC ? '</code></pre>' : '<pre><code>'; inC = !inC; continue; }
    if (inC) { h += esc(l) + '\n'; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { endL(); const n = Math.min(3, m[1].length); h += `<h${n}>${inl(m[2])}</h${n}>`; }
    else if ((m = l.match(/^\s*[-*]\s+(.*)/))) { if (list !== 'ul') { endL(); h += '<ul>'; list = 'ul'; } h += `<li>${inl(m[1])}</li>`; }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (list !== 'ol') { endL(); h += '<ol>'; list = 'ol'; } h += `<li>${inl(m[1])}</li>`; }
    else if (/^---+$/.test(l.trim())) { endL(); h += '<hr>'; }
    else if (!l.trim()) endL();
    else { endL(); h += `<p>${inl(l)}</p>`; }
  }
  endL(); if (inC) h += '</code></pre>'; return h;
}

export function lineDiff(a, b) {
  const A = String(a || '').split('\n').slice(0, 600), B = String(b || '').split('\n').slice(0, 600);
  const n = A.length, m = B.length, T = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = A[i] === B[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { out.push(['=', A[i]]); i++; j++; } else if (T[i + 1][j] >= T[i][j + 1]) out.push(['-', A[i++]]); else out.push(['+', B[j++]]); }
  while (i < n) out.push(['-', A[i++]]); while (j < m) out.push(['+', B[j++]]);
  return `<div class="diff">${out.map(([k, t]) => `<div class="${k === '+' ? 'a' : k === '-' ? 'd' : ''}">${k === '=' ? '  ' : k + ' '}${esc(t) || '&nbsp;'}</div>`).join('')}</div>`;
}

export function parseFront(md) {
  const m = String(md).match(/^---\s*\n([\s\S]*?)\n---/); const o = {};
  if (m) m[1].split('\n').forEach(l => { const i = l.indexOf(':'); if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  return o;
}

// Compress text into a URL-safe string for share links (deflate + base64url).
export async function packLink(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let out = bytes;
  if (window.CompressionStream) {
    const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    out = new Uint8Array(await new Response(cs).arrayBuffer());
  }
  let s = ''; out.forEach(b => s += String.fromCharCode(b));
  return (window.CompressionStream ? 'z' : 'p') + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function unpackLink(str) {
  const kind = str[0], b64 = str.slice(1).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4)); const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  let out = bytes;
  if (kind === 'z') { const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')); out = new Uint8Array(await new Response(ds).arrayBuffer()); }
  return JSON.parse(new TextDecoder().decode(out));
}
