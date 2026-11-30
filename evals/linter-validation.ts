import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reviewFiles, type LinterFinding } from "../lib/review/index";
import type { GeminiClient } from "../lib/review/gemini";
import type { Review } from "../lib/review/schema";
import { EVAL_CASES } from "./linter-case-list";

export const CASE_09_SEED: LinterFinding = {
  file: "src/utils/parseError.ts",
  line: 1,
  rule: "@typescript-eslint/no-explicit-any",
  message: "Unexpected any. Specify a different type.",
};

const EMPTY_REVIEW: Review = {
  summary: "Local linter verification.",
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

export type LinterCaseReport = {
  case: string;
  linterFindings: LinterFinding[];
  diagnostics: Awaited<ReturnType<typeof reviewFiles>>["linter"]["diagnostics"];
  mockModelCalls: number;
};

export async function runCase(
  caseId: string,
  linter: LinterFinding[] = [],
): Promise<LinterCaseReport> {
  const spec = EVAL_CASES.find(({ id }) => id === caseId);
  if (!spec) throw new RangeError(`Unknown eval case: ${caseId}`);

  const content = readFileSync(join(process.cwd(), "evals", "cases", `${caseId}.txt`), "utf8");
  const result = await reviewFiles(
    [{ path: spec.path, content }],
    { linter, gemini: { client: fakeClient } },
  );

  return {
    case: caseId,
    linterFindings: result.linter.findings,
    diagnostics: result.linter.diagnostics,
    mockModelCalls: result.meta.calls,
  };
}

export async function runAllCases(): Promise<LinterCaseReport[]> {
  const reports: LinterCaseReport[] = [];
  const unavailable: string[] = [];

  for (const { id } of EVAL_CASES) {
    const report = await runCase(id);
    reports.push(report);
    console.log(JSON.stringify(report));
    if (report.diagnostics.some(({ reason }) => reason === "parser-unavailable")) {
      unavailable.push(id);
    }
  }

  if (unavailable.length) {
    throw new Error(`TypeScript parser unavailable for cases: ${unavailable.join(", ")}`);
  }
  return reports;
}
