# Roadmap

## Done
- v0: paste one snippet, get a markdown review using the original Gem instructions.
- v1: multi-file review (files, folder or pasted snippet), streaming markdown output, polished UI.

## v2: Structured review
Goal: replace the markdown review with validated JSON findings shown as cards.
- lib/review/annotate.ts: turn uploaded files into the annotated format the user template expects. Uploaded files count as new files, so every line is an added line ("+ N | code"). Also return addedLines (path -> line number -> text) for postprocess.
- lib/review/prompt.ts: load prompts/review.v1.md as the system instruction and fill prompts/review.user.v1.md. Project context comes from lib/review/config.ts defaults (React 19, React Compiler off, TypeScript strict, Redux Toolkit + RTK Query, Vite, Vitest + React Testing Library). An optional "Describe the change" field fills the PR title/description. linter_findings is empty for now.
- Prompt files must be available in the deployed Vercel function. If they are read with fs, include them in the route's output file tracing, and confirm with a production build.
- lib/review/gemini.ts: call Gemini with structured output generated from ReviewSchema (Zod v4 to JSON Schema). Check the installed @google/genai types and docs for the exact config fields; don't guess. Validate the response with ReviewSchema.safeParse and retry once if it's invalid. Retry 429 and 5xx errors with exponential backoff (at most 3 attempts).
- lib/review/index.ts: export reviewFiles(files, options) returning { review, dropped, meta: { model, promptVersion, latencyMs } }, using postprocess.ts.
- Route: returns JSON (no streaming) and keeps the current input validation.
- UI:
  - Optional "Describe the change" field.
  - Results header: rating, readiness, summary, and a count per severity.
  - Finding cards grouped by file and sorted by severity. Each card shows a severity label (text plus colour), category, kind, title, why, fix, and suggested code if present. "Show code" reveals the flagged lines with 3 lines of context, taken from the uploaded file, with the flagged line highlighted.
  - Severity filter. Strengths and assumptions sections.
  - A clear "No issues found" state for zero findings.
  - The loading state names the files being reviewed. Errors say what to do next.
  - "Copy as markdown" button.
- Tests: set up Vitest + React Testing Library (jsdom) and add an npm test script.
  - Unit tests for annotate, prompt building, and postprocess (confidence filter, grounding, cap, sorting).
  - Component tests for a finding card and for the zero-findings state.
  - Gemini is mocked; no network calls in tests.
- Evals:
  - evals/provider.ts calls reviewFiles.
  - Make promptfoo load GEMINI_API_KEY from .env.local, and run with low concurrency for free-tier limits.
  - Run all 30 cases. Save raw output to evals/results/, and add a "v1-prompt" row to evals/RESULTS.md: recall (caught/20), false-positive rate (noisy/9, excluding case 09), and dropped counts.
Done when: build, lint and tests pass; the app shows cards for a real review; RESULTS.md compares gem-original against v1-prompt.

## v2.x: Prompt tuning
- Read the failed eval cases and their outputs. Group failures into missed, under-rated and noisy.
- Create prompts/review.v2.md with targeted changes (keep v1), run the evals, and add a row to RESULTS.md. Repeat at most 3 times.
- Don't overfit: never quote or describe specific eval cases in the prompt.
- The app uses the best-scoring version.
- Done when: RESULTS.md has a row per prompt version and the app uses the best one.
- Complete: review.v2 is active and the v1/v2 results are recorded in [evals/RESULTS.md](../evals/RESULTS.md).

## v3: Linter layer (complete)
- Run ESLint in the review pipeline through the ESLint Node API with an in-memory config: typescript-eslint parser, plus the recommended rules from react-hooks and jsx-a11y.
- Pass the results into <linter_findings>. Show them in the UI as cards labelled "Linter".
- Case 09 now counts in scoring: the false-positive rate becomes noisy/10.
- Confirm it works in a production build on Vercel.
Done when:
- Linter cards appear — evidence: [LinterResults.tsx](../components/LinterResults.tsx), the linter-card tests in [ReviewResults.test.tsx](../components/ReviewResults.test.tsx), and the manual keyboard check.
- Case 09 passes — evidence: the live check in plain Node and 3/3 in [v2-linter-repeat3-2026-11-27.json](../evals/results/v2-linter-repeat3-2026-11-27.json). The eval finding came from the seeded config value, not the real linter.
- RESULTS.md is updated — evidence: [evals/RESULTS.md](../evals/RESULTS.md).

The Promptfoo loader issue discovered during v3 was addressed in v3.1 below.

## v3.1: Make parser loading robust (complete)
- [lib/review/linter.ts](../lib/review/linter.ts) handles both the parser namespace and its default export, and checks for `parseForESLint` before linting so a missing parser cannot silently fall back to Espree.
- [evals/linter-loader-check.provider.ts](../evals/linter-loader-check.provider.ts) verifies parser loading under Promptfoo, including JSX-only imports and TypeScript parsing.
- [promptfoo.linter-loader.yaml](../promptfoo.linter-loader.yaml) and the `test:linter-loader` script in [package.json](../package.json) run that check.
- [evals/linter-node-check.mjs](../evals/linter-node-check.mjs) checks parser loading in plain Node; [lib/review/linter-unavailable.test.ts](../lib/review/linter-unavailable.test.ts) verifies that an unavailable parser produces explicit diagnostics rather than fallback lint results.

## v4: Review a GitHub pull request by link (complete)
- Strict public PR URL parsing and an injectable GitHub REST client; only `api.github.com` is called. Public visibility is checked, and redirects are rejected.
- Fetch PR metadata and up to three changed-file pages (at most four API calls); optional server-side `GITHUB_TOKEN` is limited to public read requests.
- Parse unified-diff hunks into real new-file line numbers. Review only added lines; skip removed, unsupported, binary/missing-patch, lock, and generated files. Report skipped files and truncation while enforcing the 30-file and 200,000-character caps.
- Use a separate PR prompt that treats title, description, and diff as untrusted data. ESLint is off in PR mode; findings link to the PR head commit's new-file line.
- UI supports PR URL review, cancellation, generic errors, notices, Markdown copy, and mode switching.
- Unit/component suite: 24 files, 163 tests passed. E2E: 23 tests passed in each of three CI-mode runs (one worker, no retries); axe checks passed for empty and results states in both modes; keyboard flow passed.
- E2E GitHub and Gemini clients use saved fixtures. Their unique markers were both absent from the production `.next` build. E2E tests make no live GitHub or Gemini calls.
Done when: a public PR URL produces a grounded review with correct new-file line links; all listed checks pass.

## v5: GitHub App (not started)
- Webhook route:
  - Verify X-Hub-Signature-256 with a constant-time comparison.
  - Handle pull_request opened and synchronize events.
  - Respond quickly and do the review after responding.
- Idempotency: skip the review if this app already posted a review for the same head commit SHA. Check the PR's existing reviews; no database needed.
- Post one PR review: the summary as the body, findings as inline comments on added lines.
- docs/GITHUB_APP.md: how I register the app (permissions, events, env vars GITHUB_APP_ID, GITHUB_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET) and test it locally with smee.
- Tests for signature verification and idempotency.
Done when: opening a PR on a test repo with the app installed posts inline review comments.

## v6: Accounts, history and team rules (not started)
- GitHub sign-in (Auth.js) and hosted Postgres (Drizzle or Prisma).
- Save reviews and findings. History page.
- Thumbs up/down on each finding. Downvoted findings can be exported as candidate eval cases.
- Rule packs: per-project rules text and project context (React version, compiler, state libraries, test stack), editable in the UI, with owner and member roles. These feed <team_rules> and <project_context>.
- Authorization is checked on the server for every route.
Done when: a signed-in user sees their history, edits rules, and the rules change reviews.

## v7: Quality pass
- [x] Playwright E2E flows, axe checks in empty/results states, and a keyboard-only run-through. Verified 2026-12-02: 9 consecutive green CI workflow runs overall; the E2E job first ran and passed in run #9 (both attempts). Evidence: [e2e/](../e2e/) and [.github/workflows/ci.yml](../.github/workflows/ci.yml).
- [x] GitHub Actions checks (lint, build/typecheck, unit tests, coverage gate, and separate Chromium E2E job). Coverage thresholds are enforced in [vitest.config.mts](../vitest.config.mts).
- Lighthouse: not applicable: the deployment is not public (Vercel login on the free tier); see [STATUS.md](../STATUS.md) for the historical measurement and caveats.
- [ ] Bundle size check — deferred: optional.
- [ ] Run Promptfoo evals when prompts/ or lib/review/ change — deferred: it calls real Gemini and costs quota. The existing file-review prompt and eval results were unchanged for v4; no PR-mode evals were added.
Done when: CI is green on main.

## v8: Ship
- README with the problem, architecture diagram, eval results table, trade-offs, privacy note, next steps, and "started as a Gemini Gem": done.
- Install the GitHub App on this repo so the reviewer reviews its own PRs: skipped; depends on v5 (GitHub App), which is not started, and the hosted deployment is not public.
- Project retrospective ("What I learned measuring an AI code reviewer"): done in [README.md](../README.md#what-i-learned).
- Demo GIF and live deployment evidence, including screenshot capture: skipped by choice; this is a portfolio project, the hosted Vercel free-tier deployment is behind login and not publicly accessible, and users can run locally with their own Gemini API key.
Done when: all non-skipped v8 items above are complete.
