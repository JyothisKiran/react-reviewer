# React Reviewer

React Reviewer combines ESLint checks with a Gemini-powered review of React and TypeScript code. Add source files, a folder, or a pasted snippet, optionally describe the change, and get structured findings with severity, evidence, an explanation, and a suggested fix. Linter findings, strengths, assumptions, and an overall readiness assessment are shown with the review.

## Setup

You need Node.js, npm, and a Gemini API key.

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create `.env.local` in the project root:

   ```dotenv
   GEMINI_API_KEY=your_gemini_api_key
   ```

   Keep this key private. `.env.local` is gitignored; the key is read by the server and is not sent to the browser.

## Run locally

```sh
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The app accepts up to 30 files and 200,000 characters per review. It skips unsupported files, dependency/build directories, and `package-lock.json`.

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

The test runner sets the server-only `E2E_FAKE_GEMINI` flag for its development server and does not
provide a Gemini API key. The route also requires `NODE_ENV` to be `development`; Next.js replaces
that condition with `false` in production builds, so setting the flag cannot enable the fake backend
in a production build. Fake backend code and the E2E directory are excluded from coverage thresholds.

The parser-loader check exercises the linter through Promptfoo without calling Gemini:

```sh
npm run test:linter-loader
```

The full evaluation set contains 30 cases and uses the real Gemini API. It can consume API quota. From the project root, run:

```sh
npx promptfoo@latest eval -o evals/results/v2-prompt.json
node evals/summarize.js evals/results/v2-prompt.json
```

The eval provider reads `GEMINI_API_KEY` from `.env.local`. Use a different output filename for each run to keep earlier results. See [evals/README.md](evals/README.md) for scoring rules, rate-limit guidance, and combining partial runs; results are tracked in [evals/RESULTS.md](evals/RESULTS.md).

## Security / known advisories

`package.json` overrides `postcss-selector-parser` to 6.1.5 for `@tailwindcss/typography`, which is used by the app's `prose` styles and currently pins the 6.0.10 parser release. Remove the override once `@tailwindcss/typography` updates its parser dependency to 6.1.5 or later.

As of 2026-12-02, `npm audit` reports 2 vulnerabilities (1 critical, 1 high) and `npm audit --omit=dev` reports the same 2 vulnerabilities (1 critical, 1 high). There are no dev-only entries: both audits report the critical `cross-spawn` advisory (7.0.0-7.0.6, GHSA-ghv9-86vm-4v8m) and the high `ws` advisory (8.0.0-8.22.2, GHSA-37g9-w4hg-h9qr). Both have fixes available via `npm audit fix`.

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

Reviewing sends the selected file paths and contents, plus the optional change description, from your browser to this app's server. The server runs the linter locally, then sends the annotated source and relevant project context and linter findings to Gemini to generate the review. The API key stays server-side, but reviewed code is transmitted to Gemini; do not submit confidential client or company code unless you are authorized to do so.
