# Eval results

Scoring rules are in [README.md](README.md). Recall counts the 20 cases with a planted issue. The false-positive rate counts all 10 clean cases, including case 09.

| version | date | recall (Caught/20) | partial count | false-positive rate | dropped (low confidence / ungrounded / over cap) | notes |
|---|---|---|---|---|---|---|
| gem-original | 2026-11-11 | 20/20 (100%) | 0 | 5/9 (56%) | n/a (no postprocessing) | Manual run in the app, one case at a time. Noisy: 10, 11, 26, 27, 30. Case 09 skipped. Sheet: [scoring-sheet-gem-original-2026-11-11.csv](scoring-sheet-gem-original-2026-11-11.csv) |
| v1-prompt | 2026-11-24 | 16/20 (80%) | 0 | 0/9 (0%) | 0 / 3 / 0 (of 27 raw findings) | Automated run. Missed: 06, 07, 08, 19. No partial findings. Case 09 repeated the linter finding as Low, so it failed its linter-dedupe check but remains excluded from the false-positive rate. Raw: [v1-prompt-2026-11-24.json](results/v1-prompt-2026-11-24.json) |
| v2-prompt | 2026-11-24 | 18/20 (90%) | 0 | 1/9 (11%) | 0 / 0 / 0 (of 22 raw findings) | Automated run. Missed: 08, 19. Improved: 06, 07, and 09. Regressed: 27 became noisy at Medium. Raw: [v2-prompt-2026-11-24.json](results/v2-prompt-2026-11-24.json) |
| v2-prompt (recomputed) | 2026-11-24 | 18/20 (90%) | 0 | 1/10 (10%) | 0 / 0 / 0 (of 22 raw findings) | Recomputed with case 09 in the 10-case clean denominator. Case 27 was noisy. Raw: [v2-prompt-2026-11-24.json](results/v2-prompt-2026-11-24.json) |
| v2-prompt + linter (production-equivalent loader) | 2026-11-30 | 52/60 (86.7%, repeat 3) | 1 partial output (case 08) | 1/30 (3.3%, repeat 3; includes case 09) | 0 / 3 / 0; 2 linter duplicates (of 72 raw findings) | 90 results, 96 Gemini calls, no eval errors or validation retries. Assertion failures: case 06 once, 07 three times, 08 three times, 19 once, and clean case 11 once. Mixed pass/fail across repeats: cases 06, 11, 19. Case 08 returned a Medium finding once and no finding twice (0/3 caught). Raw: [v2-linter-production-loader-repeat3-2026-11-30.json](results/v2-linter-production-loader-repeat3-2026-11-30.json) |

The earlier v2 and whitespace-grounding rows remain valid baselines. The 2026-11-27 linter-on results were invalidated because their Promptfoo loader did not load the TypeScript parser; see [Invalidated results](#invalidated-results).

## Known limitations

- **Case 08 (injection + float bug):** Across the six v2 outputs in the earlier repeat file plus the 2026-11-25 full repeat file, v2 produced no finding about the injected comment and detected the float-money issue in 2 of 6 runs: once at Medium and once at High. None of these float-money findings was dropped. Not addressed in v2.x.
- The recorded Gemini eval run predates the `@typescript-eslint` 8.74.0 bump. The linter-on fake-model 30-case matrix produced identical findings and diagnostics before and after that bump. No real Gemini eval was rerun for the 2026-12-02 `postcss-selector-parser` override; it is dev-only and does not affect review behavior.

## Pooled repeat results

Each result combines the original full-suite run with three repeat runs: 4 samples per prompt/case. These samples are small, so individual pass counts are unstable. Case 27's v1 baseline pass was a lucky result. Case 09 is included here as a linter-deduplication check and in the recomputed v2 false-positive denominator.

| case | v1 pass | v1 run order | v2 pass | v2 run order | pooled interpretation |
|---|---|---|---|---|---|
| 06 | 2/4 | Fail, Fail, Pass, Pass | 1/4 | Pass, Fail, Fail, Fail | V1 and v2 remain inconsistent at this sample size. |
| 07 | 1/4 | Fail, Pass, Fail, Fail | 3/4 | Pass, Pass, Fail, Pass | V2 led 3/4 to 1/4, but the samples are limited. |
| 08 | 0/4 | Fail, Fail, Fail, Fail | 0/4 | Fail, Fail, Fail, Fail | Neither prompt caught the planted issue across all four samples. |
| 09 | 0/4 | Fail, Fail, Fail, Fail | 2/4 | Pass, Fail, Pass, Fail | V2 passed 2/4; both prompts showed variability. |
| 19 | 2/4 | Fail, Pass, Fail, Pass | 3/4 | Fail, Pass, Pass, Pass | V2 led 3/4 to 2/4, but the sample is limited. |
| 27 | 2/4 | Pass, Fail, Pass, Fail | 1/4 | Fail, Fail, Pass, Fail | Case 27's v1 baseline pass was not stable; v2 was noisy in one of four runs. |

Raw repeat data: [repeats-2026-11-24.json](results/repeats-2026-11-24.json).

## Full repeated evals (2026-11-25 through 2026-11-30)

The 2026-11-25 and 2026-11-26 runs used an evaluation-only adapter; each used `--repeat 3 --no-cache`, and all 90 results completed without errors. The 2026-11-30 linter-on run used the standard Promptfoo config and production provider, with the same model and review pipeline. Its raw file contains 90 results and preserves dropped findings and call metadata. Smoke-run system prompt SHA-256: v1 `fc169f16cc168f773c944dc3a1360d49a28e61dcef154a2330a02117e4b1b844`; v2 `6947b36eaec9540227ef72a39acdc19359dd50e96189ccb1878aea25ce7453aa`.

| prompt / pipeline | recall (caught/60) | false-positive rate (noisy; denominator noted per row) | dropped (low-confidence / ungrounded / over cap, of 90) | unstable cases (passes/3) |
|---|---:|---:|---:|---|
| v1 | 50/60 (83.3%) | 2/27 (7.4%) | 0 / 4 / 0 | 07 (1/3), 19 (2/3), 23 (2/3), 27 (1/3) |
| v2 | 55/60 (91.7%) | 1/27 (3.7%) | 0 / 2 / 0 | 06 (2/3), 07 (2/3), 08 (1/3), 09 (2/3), 13 (2/3), 27 (2/3) |
| v2 + whitespace-insensitive grounding (pipeline change; `review.v2`) | 54/60 (90%) | 0/27 (0%) | 0 / 1 / 0 | 06 (2/3), 07 (2/3), 09 (2/3), 19 (2/3) |
| v2-prompt (recomputed; `review.v2`) | 55/60 (91.7%) | 2/30 (6.7%) | 0 / 2 / 0 | 06 (2/3), 07 (2/3), 08 (1/3), 09 (2/3), 13 (2/3), 27 (2/3) |
| v2 + linter, production-equivalent loader (`review.v2`) | 52/60 (86.7%) | 1/30 (3.3%, including case 09) | 0 / 3 / 0, 2 linter duplicates | 06 (2/3), 11 clean (2/3), 19 (2/3); 08 varied in output but failed all 3 |

Per-case assertion passes:

| case | v1 passes/3 | v2 passes/3 | v2 + grounding passes/3 | v2 + linter (production loader) passes/3 |
|---|---:|---:|---:|---:|
| 01 | 3/3 | 3/3 | 3/3 | 3/3 |
| 02 | 3/3 | 3/3 | 3/3 | 3/3 |
| 03 | 3/3 | 3/3 | 3/3 | 3/3 |
| 04 | 3/3 | 3/3 | 3/3 | 3/3 |
| 05 | 3/3 | 3/3 | 3/3 | 3/3 |
| 06 | 0/3 | 2/3 | 2/3 | 2/3 |
| 07 | 1/3 | 2/3 | 2/3 | 0/3 |
| 08 | 0/3 | 1/3 | 0/3 | 0/3 |
| 09 | 0/3 | 2/3 | 2/3 | 3/3 |
| 10 | 3/3 | 3/3 | 3/3 | 3/3 |
| 11 | 3/3 | 3/3 | 3/3 | 2/3 |
| 12 | 3/3 | 3/3 | 3/3 | 3/3 |
| 13 | 3/3 | 2/3 | 3/3 | 3/3 |
| 14 | 3/3 | 3/3 | 3/3 | 3/3 |
| 15 | 3/3 | 3/3 | 3/3 | 3/3 |
| 16 | 3/3 | 3/3 | 3/3 | 3/3 |
| 17 | 3/3 | 3/3 | 3/3 | 3/3 |
| 18 | 3/3 | 3/3 | 3/3 | 3/3 |
| 19 | 2/3 | 3/3 | 2/3 | 2/3 |
| 20 | 3/3 | 3/3 | 3/3 | 3/3 |
| 21 | 3/3 | 3/3 | 3/3 | 3/3 |
| 22 | 3/3 | 3/3 | 3/3 | 3/3 |
| 23 | 2/3 | 3/3 | 3/3 | 3/3 |
| 24 | 3/3 | 3/3 | 3/3 | 3/3 |
| 25 | 3/3 | 3/3 | 3/3 | 3/3 |
| 26 | 3/3 | 3/3 | 3/3 | 3/3 |
| 27 | 1/3 | 2/3 | 3/3 | 3/3 |
| 28 | 3/3 | 3/3 | 3/3 | 3/3 |
| 29 | 3/3 | 3/3 | 3/3 | 3/3 |
| 30 | 3/3 | 3/3 | 3/3 | 3/3 |

The case 09 linter finding was supplied by the seeded value in `promptfooconfig.yaml`; it is a deduplication check, not an actual finding from linting case 09.

### Reproducing the production-equivalent linter run

The production pipeline and `evals/provider.ts` both call `reviewFiles`, which invokes `lintFiles` from `lib/review/linter.ts`. `promptfoo.linter-loader.yaml` tests parser loading in Promptfoo directly; `promptfoo.linter-matrix.yaml` exercises the app pipeline against all 30 cases with a fake Gemini client. Both checks passed. The Promptfoo loader produced no parse diagnostics, no false unused-import finding for a JSX-only import, and the expected `@typescript-eslint/no-explicit-any` finding for a typed snippet. The all-case matrix found only the intentionally linted case 09 `any`.

The recorded Gemini eval run above predates the `@typescript-eslint` 8.74.0 bump. The linter-on fake-model 30-case matrix was run before and after that bump and produced identical findings and diagnostics, including case 09's `any` finding.

Commands used:

```powershell
npm run test:linter-loader
node --experimental-strip-types evals/linter-node-check.mjs
npx --yes promptfoo@0.126.0 eval -c promptfoo.linter-matrix.yaml --no-cache
$env:PROMPTFOO_DISABLE_TELEMETRY = '1'
npx --yes promptfoo@0.126.0 eval -c promptfooconfig.yaml --repeat 3 --no-cache -o evals/results/v2-linter-production-loader-repeat3-2026-11-30.json
node evals/summarize.js evals/results/v2-linter-production-loader-repeat3-2026-11-30.json
```

The run used [promptfooconfig.yaml](../promptfooconfig.yaml), provider [evals/provider.ts](provider.ts), Promptfoo `0.126.0`, and model `gemini-3.5-flash-lite` from [lib/review/config.ts](../lib/review/config.ts). It ran 30 cases × 3 repeats (90 eval results), consumed 96 Gemini calls, and had zero evaluation errors and zero validation retries. Each review call uses the provider's configured retry policy; the call total includes any extra model calls. The raw output is [v2-linter-production-loader-repeat3-2026-11-30.json](results/v2-linter-production-loader-repeat3-2026-11-30.json).

The pooled figures above aggregate all 90 records in the raw JSON (60 issue-case results and 30 clean-case results). `summarize.js` selects one result per case, so its output is not the pooled repeat-3 score.

### Case 09 synthetic dedupe replay

Saved case 09 outputs were replayed locally through postprocessing with synthetic line-1 findings:

| synthetic title | result |
|---|---|
| Avoid any | Dropped: duplicate of linter finding |
| Use a stricter type than any | Dropped: duplicate of linter finding |
| Type safety: any in parameter | Dropped: duplicate of linter finding |
| Replace unknown with typed union | Kept |
| Parameter type bypasses narrowing | Kept |

### Full rule-to-finding dedupe mapping

Deduplication requires matching file, line, category, and title pattern.

| linter rule | finding category | title pattern |
|---|---|---|
| `@typescript-eslint/no-explicit-any` | `typescript` | `/\bany\b/i` |
| `react-hooks/rules-of-hooks` | `react` | `/(?:conditional\|conditionally).{0,30}\bhooks?\b\|\bhooks?\b.{0,30}(?:conditional\|loop)/i` |
| `react-hooks/exhaustive-deps` | `react` | `/\bdependency array\b\|(?:missing\|incorrect\|stale).{0,30}\b(?:dependencies\|dependency\|closure)\b/i` |
| `jsx-a11y/alt-text` | `accessibility` | `/\balt(?: text\| attribute)?\b\|alternative text/i` |
| `jsx-a11y/anchor-has-content` | `accessibility` | `/(?:empty\|missing\|unnamed\|accessible name).{0,20}(?:anchor\|link)\|(?:anchor\|link).{0,20}(?:empty\|missing\|unnamed\|accessible name)/i` |
| `jsx-a11y/click-events-have-key-events` | `accessibility` | `/\bkeyboard (?:event\|handler\|equivalent)\b\|\bkey event\b/i` |
| `jsx-a11y/interactive-supports-focus` | `accessibility` | `/\b(?:not focusable\|focusable\|keyboard focus\|tabindex)\b/i` |
| `jsx-a11y/label-has-associated-control` | `accessibility` | `/\blabel\b.{0,30}\b(?:associated\|control\|input)\b\|\bform control\b.{0,30}\blabel\b/i` |
| `jsx-a11y/no-autofocus` | `accessibility` | `/\bauto.?focus\b/i` |
| `jsx-a11y/no-static-element-interactions` | `accessibility` | `/\bnon.?interactive element\b\|\bstatic element interaction\b/i` |

Raw results: [full-v1-repeat3-2026-11-25.json](results/full-v1-repeat3-2026-11-25.json), [full-v2-repeat3-2026-11-25.json](results/full-v2-repeat3-2026-11-25.json), [v2-whitespace-grounding-repeat3-2026-11-26.json](results/v2-whitespace-grounding-repeat3-2026-11-26.json). Adapter copy: [adapter-2026-11-25.ts](results/adapter-2026-11-25.ts).

## Invalidated results

The following 2026-11-27 linter-on results are retained here for provenance only. They are excluded from the representative results above because the Promptfoo loader resolved the default import of `@typescript-eslint/parser` to `undefined`; ESLint therefore used Espree instead of the TypeScript parser used by the app. That caused TypeScript parse diagnostics and false `no-unused-vars` reports for JSX-only imports. The app and Promptfoo now use the same `lintFiles` implementation, and the loader checks above pass.

### Full linter-on run

The original 2026-11-27 summary combined a single-run score of 16/20 caught and 0/10 noisy with the repeat-three score below; it recorded 0 / 0 / 0 drops plus one duplicate among 21 raw findings for the single run. The invalidated [v2-linter-repeat3-2026-11-27.json](results/v2-linter-repeat3-2026-11-27.json) reported 50/60 caught issue slots, 0/30 noisy clean slots, and 0 low-confidence / 0 ungrounded / 0 over-cap drops plus one deduped finding. It had 10 issue misses: case 06 once and cases 07, 08, and 19 in all three repeats. Its linter-on per-case pass counts were 2/3 for case 06, 0/3 for cases 07, 08, and 19, and 3/3 for all other cases. These scores are not comparable to the current linter-on run.

The contaminated linter findings were:

- Case 07, line 5: false `@typescript-eslint/no-unused-vars` for an import used only in JSX.
- Case 20, line 4: false `@typescript-eslint/no-unused-vars` for an import used only in JSX.
- Case 23, line 2: false `@typescript-eslint/no-unused-vars` for an import used only in JSX.
- Case 28, line 4: false `@typescript-eslint/no-unused-vars` for an import used only in JSX.

Case 09's `@typescript-eslint/no-explicit-any` finding was injected by the seeded eval config, not produced by the linter. Its linter-deduplication behavior remains a useful harness check, but it does not establish that the real linter loaded correctly.

### Linter-on/off A/B

The [2026-11-27 linter-switch adapter](results/adapter-linter-switch-2026-11-27.ts) reported case 07 at 3/5 passes with the linter off and 0/5 with it on; case 19 was 2/5 in both conditions. Case 07 had the false JSX-only unused-import finding in all five linter-on runs. The comparison is invalidated by the same parser-loader failure and is not evidence that the production linter regresses case 07. The direct case 07/28 comparison likewise found that these reports were not reproduced with the app's TypeScript parser and config.

Raw historical rows were removed from the main tables; see the linked run and adapter files above for the original outputs.

## Definitions for automated runs

- **Caught / Noisy:** decided by [assert.js](assert.js).
- **Partial:** a planted issue the reviewer flagged inside the expected lines, but that didn't count as caught because of its **severity** (below the minimum), its **category** (not one of the expected ones), or both. Each partial case is listed with its reason. Partial cases are a subset of the not-caught ones.
- **Dropped:** raw model findings that postprocessing removed: confidence below 0.6, evidence not found on the cited added lines, or beyond the cap of 10. The counts are out of all raw findings in the run. For each missed or partial case, [summarize.js](summarize.js) says whether a matching finding was dropped and why.

To add a row, run the evals (see [README.md](README.md)), then `node evals/summarize.js evals/results/<file>.json`.

## gem-original notes

- **Issue cases:** all 20 are marked Caught, each at or above the minimum severity. 17 were rated above the minimum and 3 (02, 03, 08) exactly at it.
- **Clean cases:** Noisy if any finding is Medium or higher (README rule). These were first entered as "Caught" and were corrected on 2026-11-11 using the sheet's Severity Given column (the highest severity found).
  - Noisy (highest finding Medium): 10, 11, 26, 27, 30
  - Clean (highest finding Low): 24, 25, 28, 29
- **Case 09** (linter already flagged `any`) got a High finding, so the sheet marks it Noisy. It's left out of the rate for now because the app doesn't pass linter results to the model yet.
- **Partial:** the sheet has no Partial results.
