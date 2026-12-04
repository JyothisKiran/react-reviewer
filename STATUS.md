# Project Status

## Done
- v0-v3.1 core pipeline, README, ROADMAP synced
- Upload hardening (per-file read errors, early limits), review cancellation
- Evals rerun under production loader (evals/RESULTS.md)
- CI (ci.yml), coverage thresholds (85/77/79/88)
- typescript-eslint bumped to 8.74.0
- Playwright setup + gated fake backend (E2E_FAKE_GEMINI, dev-only, server-only; marker grep on .next = absent)
- v4 public GitHub PR review: URL parsing, GitHub REST client, diff-grounded review, separate untrusted-data prompt, PR UI, notices, generic errors, and head-commit line links. No GitHub login/OAuth/App; optional server-only GITHUB_TOKEN is for read-only public data.
- v4 verification (2026-12-03): 24 Vitest files / 163 tests passed; all 23 E2E tests passed in each of 3 CI-mode runs (one worker, no retries); PR empty/results axe checks and keyboard flow passed; both fake-backend markers absent from `.next`.
- UI polish (items 1–5): polished input, results, and states; fixed desktop input-card stretching; checked 360/768/1280 layouts, keyboard/focus, reduced motion, contrast, and long filenames; axe had 0 violations across file/paste/PR empty and results states; 24 Vitest files / 167 tests and 23 E2E tests passed in each of 3 CI-mode runs. Screenshots are in `docs/screenshots/`; README links await approval.
- v7 E2E flows, axe/keyboard checks, Chromium CI job, and coverage gate verified 2026-12-02; 9 consecutive green CI workflow runs overall (E2E job passed in run #9). Evidence: [e2e/](e2e/), [.github/workflows/ci.yml](.github/workflows/ci.yml), [vitest.config.mts](vitest.config.mts)
- postcss-selector-parser override (Change 2) + README dependency-audit section + evals/RESULTS.md note

## Next (in order, stop after each)
- [x] E2E UI flows: snippet, upload, severity filter, copy Markdown, API error, cancel (prove abort), oversized folder, cancel+resubmit
- [x] axe checks (empty + results states) + keyboard-only flow
- [x] E2E job in ci.yml (chromium only, no secrets, permissions: contents: read, report artifact on failure)
- Lighthouse: not applicable: the deployment is not public (Vercel login on the free tier).
  - Historical Lighthouse (Desktop, 2026-12-03): Performance 100, Accessibility 100, Best Practices 100, SEO 60. Single run, main page only (not results state), on a unique Vercel deployment URL behind Deployment Protection; it redirected to Vercel SSO and sent `X-Robots-Tag: noindex`. It is unconfirmed whether Lighthouse measured the app or the login page. The “Page is blocked from indexing” SEO audit failed because Vercel adds noindex to deployment URLs. No robots or noindex rule exists in the repo (`app/`, `public/`, `next.config.ts`, `vercel.json`). No code fix was made; SEO on the public site is not applicable because the deployment is not public.
- Hosted deployment: The hosted deployment on Vercel's free tier is behind Vercel login, so it isn't publicly accessible. To try the app, run it locally with your own Gemini API key.
- v5-v6: not started.
- [ ] Bundle size check — deferred: optional.
- [ ] Promptfoo eval automation on prompt/review changes — deferred: it calls real Gemini and costs quota.

## v8: Ship
- README with the problem, architecture diagram, eval results, trade-offs, privacy note, next steps, and "started as a Gemini Gem": done.
- Install the GitHub App on this repo: skipped; depends on v5 (GitHub App), which is not started, and the hosted deployment is not public.
- Project retrospective: done in [README.md](README.md#what-i-learned).
- Demo GIF and live deployment evidence, including screenshot capture: skipped by choice; this is a portfolio project, the hosted Vercel free-tier deployment is behind login and not publicly accessible, and users can run locally with their own Gemini API key.

## Rules
- No timer sleeps in E2E; use getByRole/getByLabel
- No real Gemini calls without asking me first
- Don't commit; give me commit messages
- Only mark the E2E part of v7 done in ROADMAP.md

## Dependency audit

As of 2026-12-03, `npm audit` and `npm audit --omit=dev` both report 0 vulnerabilities. The earlier `cross-spawn` (critical) and `ws` (high) advisories were transitive and fixed by updating the lockfile to `cross-spawn` 7.1.2 and `ws` 8.23.1.