// On-device privacy: scrubber, rules-based reflection engine and a safety linter for forged scripts.
import { slug } from './util.js';

const RX = [
  ['keys', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, 'KEY'],
  ['keys', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, 'TOKEN'],
  ['keys', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, 'KEY'],
  ['keys', /\b(?:sk|pk|rk|ghp|gho|ghs|xox[abp]|glpat|sk-or-v1)[-_][A-Za-z0-9_-]{12,}\b/g, 'KEY'],
  ['secrets', /\b(pass(?:word|wd|code|phrase)?|pwd|secret|token|api[ _-]?key|pin|otp|mfa code|recovery code|wifi key)\b(\s*(?:is|was|:|=)\s*)("[^"]+"|'[^']+'|\S+)/gi, 'SECRET'],
  ['url', /\bhttps?:\/\/[^\s<>"')]+/gi, 'URL'],
  ['email', /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, 'EMAIL'],
  ['ip', /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\/\d{1,2})?\b/g, 'IP'],
  ['ip', /\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi, 'IP'],
  ['mac', /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, 'MAC'],
  ['guid', /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, 'ID'],
  ['guid', /\bS-1-5-21(?:-\d+){3,4}\b/g, 'SID'],
  ['card', /\b(?:\d[ -]?){13,16}\b/g, 'CARD'],
  ['phone', /(?:\+?1[ .-]?)?\(?\b\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}\b/g, 'PHONE'],
  ['host', /\\\\[A-Za-z0-9._$-]+(?:\\[^\s\\]+)*/g, 'PATH'],
  ['host', /\b(?:DESKTOP|LAPTOP|WIN|SRV|DC|PC|WS|NAS|FW)-[A-Z0-9]{3,}\b/g, 'HOST'],
];
export function scrub(text, settings) {
  const S = settings.scrub, map = new Map(), counts = {}; let out = String(text || '');
  const tok = (type, orig) => { const k = type + '|' + orig.toLowerCase(); if (!map.has(k)) { counts[type] = (counts[type] || 0) + 1; map.set(k, `[${type}-${counts[type]}]`); } return map.get(k); };
  for (const [k, re, type] of RX) {
    if (!S[k]) continue;
    out = out.replace(re, (m, ...g) => { if (type === 'SECRET') { const tail = (g[2].match(/[.,;:)]+$/) || [''])[0], val = tail ? g[2].slice(0, -tail.length) : g[2]; return g[0] + g[1] + tok('SECRET', val || g[2]) + (val ? tail : ''); } if (/^\[[A-Z]+-\d+\]$/.test(m)) return m; return tok(type, m); });
  }
  (settings.terms || []).filter(Boolean).forEach(t => {
    const re = new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'); out = out.replace(re, m => tok('NAME', m));
  });
  return { clean: out, counts };
}

const RISK = [
  [/\b(shared|same|reused?) (password|login|account|creds?)/i, 'high', 'Shared or reused credentials', 'CIS 5.2 / NIST PR.AA', 'Give each person their own account and keep secrets in a vault.'],
  [/\b(disabled?|turned off|bypass(ed)?|skipped|paused) (the )?(mfa|2fa|antivirus|av|defender|edr|firewall|bitlocker)/i, 'high', 'A security control was turned off', 'CIS 10.1 / NIST PR.PS', 'Turn it back on, log the exception with an expiry, alert if it stays off.'],
  [/\blocal admin|domain admin|global admin|full admin/i, 'medium', 'Elevated rights used or granted', 'CIS 5.4 / SOC 2 CC6.3', 'Use just-in-time admin and remove the rights when the task ends.'],
  [/\b(plain ?text|sticky note|texted|emailed|slacked) (the )?(password|creds|credentials|key)/i, 'high', 'Secret sent or stored in clear text', 'CIS 3.10 / SOC 2 CC6.7', 'Rotate the secret; share through a one-time secret link or vault.'],
  [/\bno ticket|without a ticket|off the books/i, 'medium', 'Work done without a ticket', 'SOC 2 CC8.1', 'Log the change in the ticket with approval and outcome.'],
  [/\bany ?any|opened (all|every) port|port forward(ed|ing)?/i, 'high', 'Broad network rule', 'CIS 4.4 / NIST PR.IR', 'Narrow the rule to source, port and time; document it.'],
  [/\bbackups? (failed|didn.?t run|missing)|no backups?/i, 'high', 'Backups not verified', 'CIS 11.2 / NIST RC.RP', 'Run and verify a restore test, then alert on failures.'],
  [/\b(patch|update)s? (were |was )?(skipped|deferred|pending|postponed)/i, 'medium', 'Patching deferred', 'CIS 7.3 / NIST ID.RA', 'Schedule the patch window and track the exception.'],
  [/\b(clicked|opened) (the |a )?(link|attachment)|phish/i, 'medium', 'Possible phishing exposure', 'CIS 14.2 / NIST DE.CM', 'Reset the account, check sign-ins and mailbox rules, report the sender.'],
];
export function localReflect(text, meta) {
  const sents = String(text).replace(/\[\d\d:\d\d\]\s*/g, '').split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(s => s.length > 3);
  const minOf = s => { const m = s.match(/(\d+(?:\.\d+)?)\s*(min|minute|minutes|mins|hr|hrs|hour|hours)\b/i); if (m) return Math.round(parseFloat(m[1]) * (/^h/i.test(m[2]) ? 60 : 1)); if (/\bhalf an hour\b/i.test(s)) return 30; if (/\b(an|one) hour\b/i.test(s)) return 60; return null; };
  const rep = /\b(again|every time|always|manually|copy(?:ied)?[ -]?paste|each (?:time|month|week)|repeat|same as last|by hand)\b/i;
  const steps = sents.slice(0, 12).map(s => ({ text: s, owner: rep.test(s) ? 'agent' : /\b(called|talked|explained|walked|met|approved|decided|verified)\b/i.test(s) ? 'human' : 'hybrid', minutes: minOf(s), note: rep.test(s) ? 'Repeat signal: a script or agent could take this.' : '' }));
  const flags = []; RISK.forEach(([re, severity, issue, framework, fix]) => { if (re.test(text)) flags.push({ severity, issue, framework, fix }); });
  const friction = sents.filter(s => /\b(slow|stuck|couldn.?t|confus|dig|hunt|search(ed)?|waited|took forever|annoying|again|portals?)\b/i.test(s)).slice(0, 5);
  const total = steps.reduce((a, s) => a + (s.minutes || 0), 0) || null;
  const words = String(text).toLowerCase().match(/\b[a-z]{4,}\b/g) || [];
  const stop = new Set('this that with then they them have just from into were what when your there about after before which would could should their also because while user users took minutes again'.split(' '));
  const freq = {}; words.forEach(w => { if (!stop.has(w)) freq[w] = (freq[w] || 0) + 1; });
  const tags = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]);
  const agentMin = steps.filter(s => s.owner === 'agent').reduce((a, s) => a + (s.minutes || 5), 0);
  return {
    title: ((meta.ticket ? meta.ticket + ' ' : '') + (sents[0] || 'Untitled task')).slice(0, 90), summary: sents.slice(0, 2).join(' '), category: tags[0] || 'general', tags, minutesSpent: total, steps,
    wentWell: sents.filter(s => /\b(worked|fixed|resolved|quick|smooth|good)\b/i.test(s)).slice(0, 3), friction,
    improvements: friction.map(f => ({ text: 'Write down the fastest path for: ' + f.slice(0, 90), impact: 'medium', effort: 'low' })),
    agentCandidates: steps.filter(s => s.owner === 'agent').slice(0, 2).map((s, i) => ({ name: slug(tags[0] || 'task') + '-helper-' + (i + 1), trigger: 'When this kind of ticket comes in', does: s.text, humanCheckpoint: 'Review before anything changes on a client system', confidence: 'low', skillMd: '' })),
    securityFlags: flags, sopUpdate: { action: 'none', sopTitle: '', matchedSopId: '', reason: 'The on-device engine does not draft SOPs. Re-run with free AI for a draft.', markdown: '' },
    followUps: [], questions: total ? [] : ['Roughly how long did this take?'], repeatSignal: rep.test(text) ? 'You described repeated manual work.' : '',
    minutesSavedNextTime: Math.round(agentMin * 0.7),
  };
}

// Safety lint for forged scripts. Flags destructive commands, hard-coded secrets, weak TLS and missing dry-run switches.
const LINT = [
  [/\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r/i, 'high', 'Recursive force delete (rm -rf)'],
  [/Remove-Item[^\n]*-Recurse[^\n]*-Force|Remove-Item[^\n]*-Force[^\n]*-Recurse/i, 'high', 'Recursive force delete (Remove-Item)'],
  [/\b(Format-Volume|Clear-Disk|diskpart|mkfs\.|dd\s+if=)/i, 'high', 'Disk format or raw write'],
  [/\b(Remove-ADUser|Remove-Mailbox|Remove-MgUser|Remove-AzureADUser|Disable-ADAccount|Remove-MsolUser)\b/i, 'high', 'Deletes or disables accounts'],
  [/\b(DROP\s+(TABLE|DATABASE)|TRUNCATE\s+TABLE|DELETE\s+FROM\s+\w+\s*;)/i, 'high', 'Destructive SQL'],
  [/\b(Stop-Computer|Restart-Computer|shutdown\s+(\/[rs]|-[rh]))/i, 'medium', 'Restarts or shuts down machines'],
  [/\breg\s+delete|Remove-ItemProperty/i, 'medium', 'Deletes registry values'],
  [/\b(Invoke-Expression|\biex\b|eval\s*\(|curl[^\n|]*\|\s*(ba)?sh|wget[^\n|]*\|\s*(ba)?sh)/i, 'high', 'Runs downloaded or dynamic code'],
  [/Set-ExecutionPolicy\s+(Bypass|Unrestricted)/i, 'medium', 'Loosens execution policy'],
  [/(-SkipCertificateCheck|verify\s*=\s*False|--insecure|\bcurl\s+-k\b|rejectUnauthorized\s*:\s*false)/i, 'high', 'Turns off TLS certificate checks'],
  [/\bchmod\s+(-R\s+)?777\b/i, 'medium', 'World-writable permissions'],
  [/\bhttp:\/\/(?!localhost|127\.0\.0\.1)/i, 'low', 'Plain HTTP URL'],
  [/(password|passwd|secret|api[_-]?key|token)\s*[:=]\s*["'][^"'$\s{]{4,}["']/i, 'high', 'Hard-coded secret'],
  [/\b(sk-or-v1-|ghp_|xox[abp]-|AKIA)[A-Za-z0-9]/, 'high', 'Looks like a real key in the code'],
];
export function lintCode(code) {
  const out = [];
  LINT.forEach(([re, sev, msg]) => { if (re.test(code)) out.push({ sev, msg }); });
  const changes = /\b(Set-|New-|Remove-|Add-|Disable-|Enable-|Update-|rm\s|mv\s|cp\s|DELETE|UPDATE|INSERT|requests\.(post|put|delete)|fetch\([^)]*method)/i.test(code);
  const dry = /(-WhatIf|SupportsShouldProcess|--dry-run|DRY_RUN|dry_run|--apply|\$Apply|-Apply\b)/i.test(code);
  if (changes && !dry) out.push({ sev: 'medium', msg: 'Makes changes but has no dry-run or --apply switch' });
  if (dry) out.push({ sev: 'ok', msg: 'Has a dry-run / apply switch' });
  if (!/(log|Write-Host|Write-Output|print\(|echo |console\.log|Start-Transcript|logger)/i.test(code)) out.push({ sev: 'low', msg: 'No logging of what it did' });
  return out;
}

export const TEMPLATES = [
  { id: 'pw', t: 'Password / MFA reset', body: 'Ticket: password / MFA reset\nWho asked and how I verified them: \nWhat I reset: \nWhere I had to look: \nWhat slowed me down: \nTime: ' },
  { id: 'on', t: 'New user onboarding', body: 'Ticket: onboarding\nRole and start date: \nAccounts, licenses and groups set up: \nDevice: \nWhat I forgot or redid: \nTime: ' },
  { id: 'off', t: 'Offboarding', body: 'Ticket: offboarding\nAccounts disabled and when: \nMailbox / files handed to: \nDevices collected: \nAccess I almost missed: \nTime: ' },
  { id: 'ph', t: 'Phishing report', body: 'Ticket: phishing report\nWhat they received and whether they clicked: \nWhat I checked (sign-ins, rules, MFA): \nWhat I blocked or reset: \nTime: ' },
  { id: 'out', t: 'Outage / incident', body: 'Ticket: outage\nWhat broke and who was affected: \nHow I found the cause: \nFix and rollback plan: \nWho I updated and when: \nTime: ' },
  { id: 'dev', t: 'New device setup', body: 'Ticket: device setup\nDevice and OS: \nWhat I installed and configured: \nSecurity baseline (BitLocker, Defender, updates): \nManual steps I repeated: \nTime: ' },
  { id: 'lic', t: 'M365 license / mailbox', body: 'Ticket: Microsoft 365\nWhat was asked: \nTenant / admin center steps: \nWhat was confusing: \nTime: ' },
  { id: 'bk', t: 'Backup check', body: 'Ticket: backup check\nSystems checked: \nLast good backup and restore test: \nFailures found: \nTime: ' },
  { id: 'net', t: 'Network / printer', body: 'Ticket: network or printer\nSymptom: \nWhat I tried in order: \nWhat fixed it: \nTime: ' },
];
