# InHindsight

**Live app:** https://inhindsight.mohre-apps.workers.dev

![Reflect on a ticket](docs/media/a_reflect_L.gif)

| | |
|---|---|
| ![Drive mode](docs/media/b_drive_L.gif) | ![Replay my week](docs/media/c_replay_L.gif) |
| ![Agent forge](docs/media/d_forge_L.gif) | ![Approve an SOP](docs/media/e_sop_L.gif) |
| ![What leaves your device](docs/media/g_scrubber_L.gif) | ![Insights](docs/media/f_insights_L.gif) |

All media uses fictional demo data and a placeholder passcode.

**Look back. Get faster.** InHindsight is an after-action review app for IT and security work. Finish a ticket, talk it out for a minute, and get back:

- the steps, and who should own each one next time: you, a script, or an agent
- what slowed you down and the concrete fix
- agent candidates you can turn into a `SKILL.md`, then forge into a runnable script
- security and compliance flags mapped to CIS v8, NIST CSF 2.0 and SOC 2
- an SOP draft or update, shown as a diff you approve

It is a recursive loop: each reflection reads your memory, enabled skills, related SOPs and similar past tickets, so it notices repeat work and builds on what you already approved.

The idea comes from a habit Vercel's Guillermo Rauch describes: after every task, ask what you could do better next time, then let a nightly job ask the same question.

## Features

| | |
|---|---|
| **Capture** | Debrief, live narration with timestamps, or messy notes. Voice or typing. Screenshots for vision models. |
| **Ticket templates** | One tap starters: password/MFA reset, onboarding, offboarding, phishing, outage, device setup, Microsoft 365, backups, printers. Add your own. |
| **Free AI, private routing** | OpenRouter free models only, ranked by how they actually perform for you, rotated on rate limits. Every request is sent with `provider.data_collection: "deny"`. |
| **Scrubber** | Runs on device before anything leaves: secrets, keys, tokens, emails, IPs, MACs, phones, URLs, GUIDs, SIDs, hostnames, client names you list. |
| **On-device engine** | Rules-based reflection when you pick "On-device only", or as a fallback when free models are busy or the daily cap is hit. |
| **Drive mode** | Hands-free: talk, it reflects, reads the result aloud and asks its follow-up questions. |
| **Agent forge** | Turns a skill into a PowerShell, Bash or Python script or a Claude Code subagent. Read-only unless `--apply`, no secrets in code. Comes with a safety lint and a dry-run plan. |
| **Library** | Versioned SOPs with diffs and restore, plus SKILL.md skills you can turn on and off. |
| **Insights** | Streaks, XP and levels, time saved per week, agent vs human split, repeat topics, open risk, what to automate first. Nightly review and weekly report. |
| **3D week replay** | A wireframe globe where every reflection is a node; replay flies through your week. |
| **Search** | Instant, offline, across reflections, SOPs, skills and reviews (Ctrl/Cmd K). |
| **Sharing** | Send an SOP or skill to a teammate as a file or a link. Imported skills start switched off. |
| **Siri** | "Hey Siri, debrief" with an Apple Shortcut (Setup, Siri and Shortcuts). |
| **Exports** | Repo-style zip, plain JSON backup, encrypted `.ihx` backup, `.mcp.json`, Blender/Godot 4/Unity 6 globe kits. |

## Run it

No build step. It is static HTML, CSS and JavaScript modules.

**Cloudflare Pages (recommended):** push this folder to a GitHub repo, then in Cloudflare create a Pages project from the repo with no build command and `/` as the output directory. The `_headers` file applies the security headers.

**GitHub Pages:** Settings, Pages, deploy from the branch root. The CSP is also set in `index.html`, but `_headers` is ignored there.

**Local:** `python3 -m http.server 8080`, then open http://localhost:8080.

On iPhone, open the site in Safari, then Share, Add to Home Screen. It runs full screen and works offline (AI calls need a connection).

## Set up the free AI

1. Make a free key at [openrouter.ai/keys](https://openrouter.ai/keys). Each person uses their own key.
2. In [privacy settings](https://openrouter.ai/settings/privacy), turn off free endpoints that may train on inputs or publish prompts, and leave input/output logging off.
3. Paste the key in InHindsight, Setup, AI. It is stored only inside your encrypted vault.

Free models have no token cost but have request limits: 20 a minute and 50 a day, or 1,000 a day after a one-time $10 credit purchase. A reflection is one request, two if the model answers in the wrong format. Free models come and go, so the app refreshes the list every six hours and ranks models by how they have actually done for you. Models that never pass the no-training filter sink to the bottom.

## Security model

- **Vault:** all data is AES-256-GCM encrypted in IndexedDB. The key is derived from your passcode with PBKDF2-SHA256 (600,000 rounds) and lives only in memory. Auto-locks when idle. No passcode reset.
- **Network:** the CSP allows connections only to this site and `https://openrouter.ai`. No analytics, no CDNs: fonts and libraries are vendored.
- **What leaves the device:** scrubbed debrief text, your memory facts, enabled skills and related SOPs, sent to OpenRouter and then to a free model provider that does not collect data. Screenshots are sent as they are; crop secrets first.
- **Dictation:** Safari's speech recognition sends audio to Apple. Type, or use "On-device only", for anything you would not say out loud.
- **Model output is untrusted:** it is escaped before display. Forged scripts default to read-only; read them and run the dry run on a lab machine first.
- **Shared skills are untrusted:** they import switched off, because enabled skills are sent with every reflection.

See [SECURITY.md](SECURITY.md) to report a problem.

## Project layout

```
index.html        app shell and CSP
app.css           Olive Ops theme
js/main.js        boot, vault gate, capture, drive mode, forge, sharing, search, setup
js/vault.js       encryption and IndexedDB
js/state.js       state, XP, streaks
js/ai.js          OpenRouter client, model ranking, prompts
js/scrub.js       scrubber, on-device engine, script lint, templates
js/views.js       rendering
js/scene.js       three.js wireframe globe and replay
js/voice.js       speech in and out
js/exports.js     zip export and 3D kits
sw.js             offline cache
lib/, fonts/      vendored three.js r128, JSZip, Anton, Inter, JetBrains Mono
```

## Roadmap

- Zoho Desk, Slack and Teams intake
- Face ID unlock (WebAuthn PRF)
- Local model option (Ollama) for fully offline reflections
- Team library sync with end-to-end encryption

## License

MIT. three.js (MIT) and JSZip (MIT) licenses are in `lib/`. Fonts are under the SIL Open Font License.
