# Project Status

## Done
- v0-v3.1 core pipeline, README, ROADMAP synced
- Upload hardening (per-file read errors, early limits), review cancellation
- Evals rerun under production loader (evals/RESULTS.md)
- CI (ci.yml), coverage thresholds (85/77/79/88)
- typescript-eslint bumped to 8.74.0 (npm audit --omit=dev = 0)
- Playwright setup + gated fake backend (E2E_FAKE_GEMINI, dev-only, server-only; marker grep on .next = absent)
- postcss-selector-parser override (Change 2) + README "Security" section + evals/RESULTS.md note

## Next (in order, stop after each)
- [x] E2E UI flows: snippet, upload, severity filter, copy Markdown, API error, cancel (prove abort), oversized folder, cancel+resubmit
- [ ] axe checks (empty + results states) + keyboard-only flow
- [x] E2E job in ci.yml (chromium only, no secrets, permissions: contents: read, report artifact on failure)

## Rules
- No timer sleeps in E2E; use getByRole/getByLabel
- No real Gemini calls without asking me first
- Don't commit; give me commit messages
- Only mark the E2E part of v7 done in ROADMAP.md