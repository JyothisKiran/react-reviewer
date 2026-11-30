import type { GeminiClient } from "./gemini";

const FAKE_BACKEND_MARKER = "REACT_REVIEWER_E2E_FAKE_BACKEND_6DF3981A";
const ERROR_FIXTURE = "__e2e_error__.tsx";
const HOLD_FIXTURE = "__e2e_hold__.tsx";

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

        if (prompt.includes(`### ${HOLD_FIXTURE}`)) {
          await waitForAbort(params.config?.abortSignal);
        }

        const { file, line, evidence } = firstAddedLine(prompt);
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

function waitForAbort(signal?: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (!signal) {
      reject(new Error("The E2E fake Gemini backend requires an abort signal."));
      return;
    }

    const rejectOnAbort = () => {
      reject(signal.reason ?? new DOMException("The review was cancelled.", "AbortError"));
    };
    if (signal.aborted) {
      rejectOnAbort();
      return;
    }
    signal.addEventListener("abort", rejectOnAbort, { once: true });
  });
}
