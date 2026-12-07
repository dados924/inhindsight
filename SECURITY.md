# Security

## Reporting

Please report vulnerabilities privately through GitHub's "Report a vulnerability" (Security tab) rather than a public issue. Include steps to reproduce and the browser and OS.

## Threat model

InHindsight protects reflections at rest on a lost or shared device, and limits what reaches AI providers.

In scope:
- data at rest (AES-256-GCM, PBKDF2-SHA256 600k)
- cross-site scripting through model output, shared links or imported files (all rendered text is escaped; CSP blocks inline and third-party scripts)
- sensitive values in debriefs (on-device scrubber before any network call)
- provider data collection (`provider.data_collection: "deny"` on every request)

Out of scope:
- a compromised device or browser, or malicious extensions
- Apple's speech recognition, when you use dictation
- values the scrubber does not recognise; check "Preview what leaves" for sensitive tickets
- the safety of scripts produced by the agent forge; review them before running

Never commit real exports, backups or API keys to a public repo.
