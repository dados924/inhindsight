// Speech in and out using the browser's own engines (Safari uses Apple's speech services).
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const sttSupported = !!SR;
let rec = null, want = false, h = {};

export function startSTT(handlers) {
  if (!SR) return false;
  h = handlers || {}; want = true; spin(); return true;
}
function spin() {
  try {
    rec = new SR(); rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language || 'en-US';
    rec.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) h.onFinal && h.onFinal(r[0].transcript); else interim += r[0].transcript; }
      h.onPartial && h.onPartial(interim);
    };
    rec.onerror = e => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { want = false; h.onState && h.onState('denied'); } };
    rec.onend = () => { if (want) setTimeout(() => { if (want) spin(); }, 150); else h.onState && h.onState('idle'); };
    rec.start(); h.onState && h.onState('listening');
  } catch (e) { want = false; h.onState && h.onState('idle'); }
}
export function stopSTT() { want = false; try { rec && rec.stop(); } catch (e) {} }
export const listening = () => want;

export const ttsSupported = 'speechSynthesis' in window;
export function voiceList() { return ttsSupported ? speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)) : []; }
export function speak(text, { voice = '', rate = 1 } = {}) {
  return new Promise(res => {
    if (!ttsSupported || !text) return res(false);
    speechSynthesis.cancel();
    const chunks = String(text).match(/[^.!?\n]+[.!?]?/g) || [text];
    let i = 0;
    const v = speechSynthesis.getVoices().find(x => x.name === voice);
    const next = () => {
      if (i >= chunks.length) return res(true);
      const u = new SpeechSynthesisUtterance(chunks[i++].trim());
      if (v) u.voice = v; u.rate = rate; u.onend = next; u.onerror = () => res(false);
      speechSynthesis.speak(u);
    };
    next();
  });
}
export function stopSpeak() { try { speechSynthesis.cancel(); } catch (e) {} }
