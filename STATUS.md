# Project Status

## Done
- v0-v3.1 core pipeline, README, ROADMAP synced
- Upload hardening (per-file read errors, early limits), review cancellation
- Evals rerun under production loader (evals/RESULTS.md)
- CI (ci.yml), coverage thresholds (85/77/79/88)
- typescript-eslint bumped to 8.74.0
- Playwright setup + gated fake backend (E2E_FAKE_GEMINI, dev-only, server-only; marker grep on .next = absent)
- v7 E2E flows, axe/keyboard checks, Chromium CI job, and coverage gate verified 2026-12-02; 9 consecutive green CI workflow runs overall (E2E job passed in run #9). Evidence: [e2e/](e2e/), [.github/workflows/ci.yml](.github/workflows/ci.yml), [vitest.config.mts](vitest.config.mts)
- postcss-selector-parser override (Change 2) + README "Security" section + evals/RESULTS.md note

## Next (in order, stop after each)
- [x] E2E UI flows: snippet, upload, severity filter, copy Markdown, API error, cancel (prove abort), oversized folder, cancel+resubmit
- [x] axe checks (empty + results states) + keyboard-only flow
- [x] E2E job in ci.yml (chromium only, no secrets, permissions: contents: read, report artifact on failure)
- [ ] Lighthouse score of 90 or more (not started)
- [ ] Bundle size check (not started)
- [ ] Promptfoo eval automation on prompt/review changes (not started)

## Rules
- No timer sleeps in E2E; use getByRole/getByLabel
- No real Gemini calls without asking me first
- Don't commit; give me commit messages
- Only mark the E2E part of v7 done in ROADMAP.md

## Dependency audit

As of 2026-12-02, `npm audit` reports 2 vulnerabilities (1 critical, 1 high) and `npm audit --omit=dev` reports the same 2 vulnerabilities (1 critical, 1 high). There are no dev-only entries: both audits report the critical `cross-spawn` advisory (7.0.0-7.0.6, GHSA-ghv9-86vm-4v8m) and the high `ws` advisory (8.0.0-8.22.2, GHSA-37g9-w4hg-h9qr). Both have fixes available via `npm audit fix`.