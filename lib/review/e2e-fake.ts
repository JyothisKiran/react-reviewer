import type { GeminiClient } from "./gemini";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFileSync } from "node:fs";

const FAKE_BACKEND_MARKER = "REACT_REVIEWER_E2E_FAKE_BACKEND_6DF3981A";
const ERROR_FIXTURE = "__e2e_error__.tsx";
const HOLD_FIXTURES = {
  "__e2e_hold__.tsx": "hold",
  "__e2e_hold_cancel__.tsx": "cancel",
  "__e2e_hold_resubmit__.tsx": "resubmit",
  "__e2e_hold_keyboard__.tsx": "keyboard",
} as const;

export function createFakeGeminiClient(): GeminiClient {
  return {
    models: {
      async generateContent(params) {
        const prompt = typeof params.contents === "string" ? params.contents : "";
        if (prompt.includes(`### ${ERROR_FIXTURE}`)) {
          const error = new Error("The E2E fake Gemini backend generated an error.");
          Object.assign(error, { status: 400 });
          throw error;
        }

        const holdFixture = Object.keys(HOLD_FIXTURES).find((fixture) => prompt.includes(`### ${fixture}`));
        if (holdFixture) {
          await waitForAbort(params.config?.abortSignal, HOLD_FIXTURES[holdFixture as keyof typeof HOLD_FIXTURES]);
        }

        const prDiff = prompt.match(/<untrusted_diff_json>\s*([\s\S]*?)\s*<\/untrusted_diff_json>/);
        const reviewText = prDiff ? parsePromptDiff(prDiff[1]) : prompt;
        const { file, line, evidence } = firstAddedLine(reviewText);
        return {
          text: JSON.stringify({
            summary: "Deterministic fake review for browser tests.",
            rating: "good",
            readiness: "ready",
            strengths: [],
            assumptions: [],
            findings: [
              {
                file,
                line,
                evidence,
                title: "Deterministic test finding",
                why: "This finding verifies the review result rendering flow.",
                fix: "Review and update this line.",
                category: "correctness",
                kind: "bug",
                severity: "high",
                confidence: 0.99,
              },
            ],
          }),
          modelVersion: FAKE_BACKEND_MARKER,
        };
      },
    },
  };
}

function parsePromptDiff(json: string): string {
  const diff: unknown = JSON.parse(json);
  if (typeof diff === "string") return diff;
  throw new Error("The E2E fake Gemini backend could not read the PR diff.");
}

function firstAddedLine(prompt: string) {
  let file = "";
  for (const text of prompt.split(/\r?\n/)) {
    const heading = text.match(/^### (.+)$/);
    if (heading) file = heading[1];

    const addedLine = text.match(/^\+ (\d+) \| (.+)$/);
    if (file && addedLine) {
      return { file, line: Number(addedLine[1]), evidence: addedLine[2] };
    }
  }
  throw new Error("The E2E fake Gemini backend could not find a non-empty source line.");
}

function waitForAbort(signal: AbortSignal | undefined, fixture: string): Promise<never> {
  return new Promise((_, reject) => {
    if (!signal) {
      reject(new Error("The E2E fake Gemini backend requires an abort signal."));
      return;
    }

    writeFileSync(join(tmpdir(), `react-reviewer-e2e-${fixture}.started`), "started");
    const rejectOnAbort = () => {
      writeFileSync(join(tmpdir(), `react-reviewer-e2e-${fixture}.abort`), "aborted");
      reject(signal.reason ?? new DOMException("The review was cancelled.", "AbortError"));
    };
    if (signal.aborted) {
      rejectOnAbort();
      return;
    }
    signal.addEventListener("abort", rejectOnAbort, { once: true });
  });
}
