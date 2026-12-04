# React Reviewer

React Reviewer combines local ESLint checks with a structured Gemini review of React and TypeScript code.
It is for developers and interview/portfolio reviewers who want to inspect findings, evidence, fixes, and review readiness before changing code.
It uses Next.js, React, TypeScript, Tailwind CSS, Zod, Gemini, and Vitest; it also has Playwright and axe coverage.

> This started as a Gemini Gem and grew into a full Next.js review pipeline.

## Live demo

The hosted deployment on Vercel's free tier is behind Vercel login, so it isn't publicly accessible. To try the app, run it locally with your own Gemini API key (see Setup).

## Architecture

```mermaid
flowchart LR
    Browser[Browser] --> API["/api/review"]
    API --> Prompt[Prompt]
    API --> ESLint[ESLint]
    ESLint --> Prompt
    Prompt --> Gemini[Gemini]
    Gemini --> Validate["Schema validation and retries"]
    Validate --> Postprocess["Postprocess: ground, dedupe, filter"]
    Postprocess --> Results[Results]
```

The browser sends file paths, file contents, and an optional change description to the review route. The route runs ESLint locally, builds the prompt, calls Gemini for structured JSON, validates and retries the response, grounds findings against the uploaded added lines, deduplicates model findings against linter findings, and returns sorted review cards.

The alternate PR mode accepts a strict public GitHub pull request URL. The server fetches the PR metadata and changed-file patches through the GitHub REST API; review is diff-only, ESLint is off, and findings link to the new-file line at the PR head commit.

## What it does

- Accepts up to 30 files or 200,000 total characters, plus an optional pasted snippet or change description.
- Reviews public GitHub pull requests by URL using changed-file patches, with the same 30-file and 200,000-character limits.
- Reports skipped or truncated PR files and why; PR reviews are diff-only, so ESLint is off in this mode.
- Runs TypeScript ESLint, React Hooks, and JSX accessibility rules locally.
- Calls Gemini with Zod-backed structured output and a 100-second review budget.
- Shows severity, category, kind, title, evidence, explanation, fix, and optional suggested code.
- Supports severity filters, copy-as-Markdown, request cancellation, and explicit linter diagnostics.

## How it's tested

- **Unit and component tests:** 24 Vitest files and 167 tests passed. Vitest plus React Testing Library cover file limits, the review pipeline, postprocessing, UI cards, and route behavior. Gemini and GitHub are faked in tests.
- **Coverage gate:** `npm run test:coverage` enforces 85% statements, 77% branches, 79% functions, and 88% lines in [vitest.config.mts](vitest.config.mts).
- **Eval matrix:** a fake-model 30-case matrix exercises the production `reviewFiles` and linter path under Promptfoo. The matrix and parser-loader checks are in [promptfoo.linter-matrix.yaml](promptfoo.linter-matrix.yaml), [promptfoo.linter-loader.yaml](promptfoo.linter-loader.yaml), and [evals/linter-matrix.provider.ts](evals/linter-matrix.provider.ts).
- **E2E:** 23 Playwright Chromium tests passed in each of three consecutive CI-mode runs (one worker, no retries). They cover file and public-PR review, saved GitHub/Gemini fixtures, Markdown copy, errors, cancellation, resubmission, and mode switching in [e2e/](e2e/).
- **Accessibility:** axe checks cover empty and results states in both modes; keyboard checks verify visible focus, PR submission/cancel/resubmission, line links, and Markdown copy in [e2e/](e2e/).
- **CI:** GitHub Actions runs lint, build, unit tests, and coverage in a checks job, then installs Chromium and runs the E2E suite in a separate job. The Playwright report is uploaded on failure. See [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Screenshots

![Review results with all five severity levels, the severity filter bar above the findings, and the review input alongside.](docs/screenshots/results-all-severities-1280.jpg)

*1280px results view, captured with the E2E fake backend and fixture data, not a live review.*

![The 360px input area with a selected file, change description, and review action.](docs/screenshots/input-area-360.jpg)

*360px input view, captured with the E2E fake backend and fixture data, not a live review.*

## Lighthouse results

**Lighthouse:** not applicable: the deployment is not public (Vercel login on the free tier). Historical Desktop run (2026-12-03): Performance 100, Accessibility 100, Best Practices 100, SEO 60; the single main-page run redirected to Vercel login (possibly measuring login rather than the app), and SEO 60 reflects Vercel's noindex header on deployment URLs. See [STATUS.md](STATUS.md) for details.

## Eval results

The fake matrix and unit tests are repeatable. Gemini evals are subject to model and quota variance, so the numbers below are baselines rather than guarantees. The existing file-review prompt and its eval results are unchanged; PR mode has no Promptfoo evals.

| version / run | recall | false-positive rate | notes |
|---|---:|---:|---|
| gem-original | 20/20 (100%) | 5/9 (56%) | Manual baseline; case 09 excluded. |
| v1-prompt | 16/20 (80%) | 0/9 (0%) | Missed 06, 07, 08, and 19. |
| v2-prompt | 18/20 (90%) | 1/10 (10%) | Recomputed denominator includes case 09. |
| v2 + linter, production-equivalent loader, repeat 3 | 52/60 (86.7%) | 1/30 (3.3%) | Representative linter-on baseline: 90 results, 96 Gemini calls. |

The latest representative run caught 52 of 60 issue-case slots over three repeats and had 1 false positive across 30 clean-case slots. It was run with `gemini-3.5-flash-lite` and the active `review.v2`; the run predates the `@typescript-eslint` 8.74.0 bump.

Case 08 remains weak: it combines an injected comment and a float-money bug, and the recorded runs did not catch it consistently. Case 07 also regressed or varied under the linter-on run. Cases 06 and 19 were unstable in repeat runs, while 11 varied as a clean case; cases 06, 11, 19 are the unstable count for the production-loader baseline.

An earlier 2026-11-27 linter-on run is invalidated. In that run, Promptfoo resolved `@typescript-eslint/parser`'s default import to `undefined`, so Espree ran where the app used the TypeScript parser. That produced parse diagnostics and false JSX-only unused-import findings. The invalidated score is not comparable to the production loader. The loader is now checked explicitly, and the production-equivalent run uses the same `lintFiles` implementation as the app.

Full scoring rules, pooled repeats, per-case numbers, raw JSON, and the invalidated history are in [evals/RESULTS.md](evals/RESULTS.md).

## What I learned

1. **Read eval results per case, not by headline score.** Prompt tuning moved the overall score, but repeat runs showed some cases were stable misses (07, 08) and others flipped between passes and failures (06, 11, 19). The baseline is 52/60 caught, and I treat it as a number to beat rather than a grade.
2. **A linter eval only counts if it uses the production loader.** Promptfoo resolved the TypeScript parser import to `undefined` and fell back to Espree, which produced parse errors and false unused-import findings. I invalidated that run, re-ran it, and kept the old rows in a labelled section.
3. **Cancellation has to agree at every layer.** The Cancel button, the abort signal reaching the model request, the route exiting quietly, and a Playwright check that the fake backend actually saw the abort all had to line up before cancel-then-resubmit was safe.
4. **Test-only code must be impossible in production.** The fake Gemini backend is gated on development plus a server-only flag, and I verify it by grepping the production build for a unique marker string instead of trusting the gate.
5. **Automated checks find real problems.** Axe flagged severity badges at 2.62:1 to 3.40:1 contrast. I fixed the colors, kept severity readable from the text label, and re-ran axe and the keyboard tests. Those checks catch a class of issues, but they don't prove the UI is fully accessible.
6. **Treat PR titles, descriptions and diffs as untrusted data in the prompt, and build GitHub API URLs only from parsed owner, repo and number, so user input never decides where the server connects.**

## Known limitations

- Gemini output can vary across repeated runs; cases 06, 07, 08, 11, and 19 have unstable evidence in recorded repeat sets.
- The project uses a fixed default project context rather than configurable team rule packs.
- The hosted deployment is behind Vercel login on the free tier, so it isn't publicly accessible; run the app locally with your own Gemini API key.
- Bundle-size checks and Promptfoo automation on prompt/review changes remain deferred.
- GitHub App and account/history features are not implemented.

## Setup

Use Node.js 22 from [.nvmrc](.nvmrc), npm, and a Gemini API key.

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create `.env.local` in the project root:

   ```dotenv
   GEMINI_API_KEY=your_gemini_api_key
   ```

   Keep this key private. `.env.local` is gitignored; the key is read by the server and is not sent to the browser.

## Public deployment

Set this required server-side environment variable in the hosting provider:

| Variable | Required | Notes |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Gemini API key; never expose it to browser code or commit it. |
| `GITHUB_TOKEN` | No | Optional server-side token for read-only access to public GitHub data and a higher API rate limit. Never use a `NEXT_PUBLIC_` prefix. |
| `E2E_FAKE_GEMINI` | No | Local Playwright-only switch. Do not set it in production; the fake backend is additionally gated on `NODE_ENV=development`. |
| `E2E_FAKE_GITHUB` | No | Local Playwright-only fake GitHub client. Server-side and additionally gated on `NODE_ENV=development`; do not set it in production. |

The review route caps request bodies at 1.5 MiB while reading them and independently enforces the 200,000-character total file-content limit. It allows 10 requests per client IP in a fixed 10-minute window and responds with `429` plus `Retry-After` when the limit is reached. On Vercel, the route reads `x-forwarded-for`; [Vercel documents that it overwrites this header to prevent IP spoofing](https://vercel.com/docs/headers/request-headers). Requests without that header share a conservative fallback bucket.

Public PR review uses at most four GitHub REST API calls: one PR metadata request and up to three changed-file pages. Unauthenticated GitHub access is limited to 60 requests per hour per IP. The optional `GITHUB_TOKEN` can raise that limit; the app uses it only server-side for public read requests. No GitHub login, OAuth, or GitHub App is used.

The limiter is in-memory and is only a best-effort speed bump on serverless hosts: instances do not share counters, instances can restart, and traffic can be spread across instances. It is not production-grade abuse or cost protection. For reliable shared limits on Vercel, use a shared store such as Upstash Redis or configure Vercel Firewall rate limiting.

The app does not set a Gemini spending cap. Configure an appropriately low Gemini/API project quota where available and billing budgets/alerts in the Google project that owns the key; billing budget alerts are not a hard spending stop. Do not rely on this app's in-memory IP limiter to cap API charges.

## Run locally

```sh
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). File review accepts up to 30 files and 200,000 characters. For PR review, switch to **GitHub pull request** and paste a public URL in the form `https://github.com/{owner}/{repo}/pull/{number}`. PR mode reviews available patches only, skips removed, unsupported, binary, lock, and generated files, reports truncation, and does not run ESLint. Findings link to the changed file at the PR head commit. Both review modes retain the server's request-body and per-IP limits.

## Tests and evals

Run the production build, ESLint, and unit/component tests:

```sh
npm run build
npm run lint
npm test
```

Playwright E2E tests run against a local development server with a deterministic fake Gemini client:

```sh
npm run test:e2e
```

The test runner sets the server-only `E2E_FAKE_GEMINI` and `E2E_FAKE_GITHUB` flags for its development
server and does not provide a Gemini API key. E2E uses saved fixtures and makes no live GitHub or
Gemini calls. The route also requires `NODE_ENV` to be `development`; Next.js replaces that condition
with `false` in production builds, so the flags cannot enable either fake backend in production.
Both unique fake-backend markers were absent from the production `.next` build. Fake backend code and
the E2E directory are excluded from coverage thresholds.

The parser-loader check exercises the linter through Promptfoo without calling Gemini:

```sh
npm run test:coverage
npm run test:linter-loader
```

The full evaluation set contains 30 cases and uses the real Gemini API. It can consume API quota. From the project root, run:

```sh
npx promptfoo@latest eval -o evals/results/v2-prompt.json
node evals/summarize.js evals/results/v2-prompt.json
```

The eval provider reads `GEMINI_API_KEY` from `.env.local`. Use a different output filename for each run to keep earlier results. See [evals/README.md](evals/README.md) for scoring rules, rate-limit guidance, and combining partial runs; results are tracked in [evals/RESULTS.md](evals/RESULTS.md).

## Roadmap

- **Completed:** v0-v4 review pipeline, including public GitHub PR review; v7 E2E, axe, keyboard, and CI checks.
- **Lighthouse:** not applicable: the deployment is not public (Vercel login on the free tier); historical measurement and caveats are in [STATUS.md](STATUS.md).
- **Deferred:** bundle-size check; Promptfoo automation on prompt or review pipeline changes.
- **Not started:** GitHub App posting (v5), accounts/history/rule packs (v6).
- **v8:** README and retrospective are complete; the GitHub App installation is skipped because v5 is not started and the hosted deployment is not public. The demo GIF and live deployment evidence are skipped by choice: this is a portfolio project, the Vercel free-tier deployment is behind login, and users can run locally with their own Gemini API key. The retrospective is in [What I learned](#what-i-learned).

## Dependency audit

`package.json` overrides `postcss-selector-parser` to 6.1.5 for `@tailwindcss/typography`, which is used by the app's `prose` styles and currently pins the 6.0.10 parser release. Remove the override once `@tailwindcss/typography` updates its parser dependency to 6.1.5 or later.

As of 2026-12-03, `npm audit` and `npm audit --omit=dev` both report 0 vulnerabilities. The earlier `cross-spawn` (critical) and `ws` (high) advisories were transitive and fixed by updating the lockfile to `cross-spawn` 7.1.2 and `ws` 8.23.1.

## Review pipeline

The review pipeline lives in `lib/review/`:

- `index.ts` orchestrates annotation, linting, prompt construction, Gemini generation, and postprocessing.
- `annotate.ts` numbers uploaded source lines and records them for evidence checks.
- `linter.ts` runs ESLint locally with TypeScript, React Hooks, and JSX accessibility rules.
- `prompt.ts` combines the source, optional change description, project context, linter findings, and Markdown prompt templates.
- `gemini.ts` calls Gemini with structured JSON output, validates and retries responses, and enforces the review time budget.
- `schema.ts` defines the Zod review and finding schemas.
- `postprocess.ts` removes low-confidence, ungrounded, and duplicate findings, then sorts and caps the results.
- `config.ts` defines the model, prompt version, time budget, and default project context. `constants.ts` and `format.ts` provide client-safe review labels and formatting helpers.

## Privacy

The server sends annotated file contents and the optional change description to Gemini, along with configured project context and locally generated linter findings. This app does not save submitted content or reviews server-side. The API key stays server-side.

On the free Gemini tier, Google's terms may allow submitted content to be used to improve its products; check Google's current terms for your tier. PR titles, descriptions, and selected diff content are also sent to Gemini for review. Do not submit confidential client or company code unless authorized.

## Verified commands and environment

The commands and variables below are checked against [package.json](package.json), [playwright.config.ts](playwright.config.ts), [app/api/review/route.ts](app/api/review/route.ts), [evals/provider.ts](evals/provider.ts), and [.github/workflows/ci.yml](.github/workflows/ci.yml).

| command | status | purpose |
|---|---|---|
| `npm install` | package script-independent, verified npm workflow | Install dependencies |
| `npm ci` | verified in CI | Clean dependency install |
| `npm run dev` | verified | Start Next.js locally |
| `npm run build` | verified | Production build |
| `npm run lint` | verified | ESLint |
| `npm test` | verified | Vitest unit/component suite |
| `npm run test:coverage` | verified | Vitest coverage gate |
| `npm run test:e2e` | verified | Playwright Chromium suite |
| `npm run test:linter-loader` | verified | Promptfoo parser-loader check |
| `npx promptfoo@latest eval` | verified against eval instructions | Run real Gemini evals |
| `node evals/summarize.js` | verified against eval instructions | Summarize eval JSON |
| `npm audit` | verified in STATUS.md | Full dependency audit |
| `npm audit --omit=dev` | verified in STATUS.md | Production dependency audit |
| `npm audit fix` | not needed; both audits report 0 vulnerabilities | Applies available dependency fixes |

| variable | status | use |
|---|---|---|
| `GEMINI_API_KEY` | verified | Required by the review route and eval provider; server/eval-side only |
| `GITHUB_TOKEN` | optional | Server-only token for read-only public GitHub data |
| `E2E_FAKE_GEMINI=1` | verified | Development-only gated fake Gemini backend in Playwright |
| `E2E_FAKE_GITHUB=1` | verified | Development-only gated fake GitHub client in Playwright |
| `NODE_ENV=development` | Next.js/framework variable; verified in route and config | Guards the fake backend |
| `PROMPTFOO_DISABLE_TELEMETRY=1` | verified in eval documentation | Disables Promptfoo telemetry |

Not verified here: bundle-size threshold, Promptfoo CI automation, any GitHub App environment variables, and hosted review storage.
