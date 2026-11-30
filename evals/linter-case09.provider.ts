import { readFileSync } from "node:fs";
import { lintFiles, type LinterFinding } from "../lib/review/linter";
import { reviewFiles } from "../lib/review/index";
import type { GeminiClient } from "../lib/review/gemini";
import type { Review } from "../lib/review/schema";

type Vars = { path: string; casefile: string; linter: LinterFinding[]; seeded: boolean };

const EMPTY_REVIEW: Review = {
  summary: "Local case 09 seed verification.",
  rating: "good",
  readiness: "ready",
  strengths: [],
  assumptions: [],
  findings: [],
};

const fakeClient: GeminiClient = {
  models: {
    async generateContent() {
      return { text: JSON.stringify(EMPTY_REVIEW), modelVersion: "local-fake" };
    },
  },
};

export default class Case09SeedProvider {
  id() {
    return "case09-seed-fake-model";
  }

  async callApi(_prompt: string, context: { vars: Vars }) {
    const { path, casefile, linter, seeded } = context.vars;
    const content = readFileSync(casefile, "utf8");
    const input = [{ path, content }];
    const actual = await lintFiles(input);
    const result = await reviewFiles(input, { linter, gemini: { client: fakeClient } });
    const output = {
      seeded,
      actualLinterFindings: actual.findings,
      linterFindings: result.linter.findings,
      diagnostics: result.linter.diagnostics,
      mockModelCalls: result.meta.calls,
    };
    console.log(`Case 09 ${seeded ? "with" : "without"} seed: ${JSON.stringify(output)}`);
    return { output: JSON.stringify(output) };
  }
}
