# Changelog

## v2.0.3

- Free model pool fixes found in live testing: cloaked and tool-only models are skipped, a model that answers empty or is privacy-blocked cools down before the next try, retries re-rank the pool, and requests ask reasoning models for low effort so they do not spend the whole token budget thinking.

## v2.0.0

- Encrypted vault (AES-256-GCM, PBKDF2-SHA256 600k rounds) with auto-lock.
- Reflect on a finished ticket by voice or text. The on-device scrubber runs before any network call.
- Free OpenRouter models only, every request sent with `provider.data_collection: "deny"`. Models rotate on rate limits and privacy blocks; an on-device engine takes over when quota runs out.
- Owner chips per step (human, agent, hybrid), fixes, agent candidates, security flags mapped to CIS v8, NIST CSF 2.0 and SOC 2.
- SOP drafts with diff approval and version history. SKILL.md skills you can switch on and off.
- Agent forge: PowerShell, Bash, Python and Claude Code subagent output with a safety lint and a dry-run plan.
- Drive mode, nightly review, weekly report, insights, 3D week replay, search, share links, exports and encrypted backups.
- PWA with offline shell.

Fixes since the first v2 build:

- The scrubber now hides the whole value after "password is", including trailing characters such as `!`.
- Opening a share link on a new device no longer loses the import prompt behind the welcome dialog.
- Added Open Graph tags and an OG image.
