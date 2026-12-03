import { ESLint } from "eslint";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GeminiClient } from "./gemini";
import {
  PullRequestReviewError,
  parsePullRequestUrl,
  reviewPullRequest,
  type GitHubClient,
} from "./index";
import type { Finding, Review } from "./schema";

const reference = parsePullRequestUrl("https://github.com/acme/parser/pull/17");
if (!reference) throw new Error("Test pull request URL should be valid.");

const headSha = "0123456789abcdef0123456789abcdef01234567";

afterEach(() => {
  vi.restoreAllMocks();
});

function finding(overrides: Partial<Finding> = {}): Finding {
  return {
    file: "src/parse.ts",
    line: 7,
    evidence: "const value = 2;",
    title: "Use a validated value",
    why: "The value can be invalid.",
    fix: "Validate it before use.",
    category: "correctness",
    kind: "bug",
    severity: "high",
    confidence: 0.9,
    ...overrides,
  };
}

function fakeGemini(findings: Finding[]) {
  const prompts: string[] = [];
  const review: Review = {
    summary: "Review summary.",
    rating: "good",
    readiness: "ready",
    strengths: [],
    assumptions: [],
    findings,
  };
  const client: GeminiClient = {
    models: {
      async generateContent(params) {
        prompts.push(params.contents as string);
        return { text: JSON.stringify(review), modelVersion: "fixture-model" };
      },
    },
  };
  return { client, prompts };
}

describe("reviewPullRequest", () => {
  it("uses the fake GitHub and Gemini clients, grounds findings, and marks ESLint off", async () => {
    const github: GitHubClient = {
      async getPullRequest(receivedReference, signal) {
        expect(receivedReference).toEqual(reference);
        expect(signal).toBeInstanceOf(AbortSignal);
        return {
          title: "Fix input validation",
          body: "Reject an invalid value.",
          headSha,
          files: [
            {
              filename: "src/parse.ts",
              status: "modified",
              patch: "@@ -6,1 +7,2 @@\n-const value = 1;\n+const value = 2;\n+export { value };",
            },
            { filename: "src/removed.ts", status: "removed", patch: "@@ -1 +0,0 @@\n-old" },
          ],
          truncated: false,
        };
      },
    };
    const valid = finding();
    const outsideDiff = finding({ line: 6, title: "Unchanged line" });
    const { client, prompts } = fakeGemini([valid, outsideDiff]);
    const lintText = vi.spyOn(ESLint.prototype, "lintText");
    const controller = new AbortController();

    const result = await reviewPullRequest(reference, {
      github,
      signal: controller.signal,
      gemini: { client },
    });

    expect(prompts[0]).toContain("Fix input validation");
    expect(prompts[0]).toContain("const value = 2;");
    expect(result.review.findings).toEqual([valid]);
    expect(result.dropped).toEqual([
      { reason: "ungrounded", detail: expect.stringContaining("line 6"), finding: outsideDiff },
    ]);
    expect(result.linter).toEqual({ enabled: false, findings: [], diagnostics: [], latencyMs: 0 });
    expect(result.meta).toMatchObject({ promptVersion: "review.pr.v1", modelVersion: "fixture-model" });
    expect(result.pullRequest).toEqual({ owner: "acme", repo: "parser", number: 17, headSha });
    expect(result.skippedFiles).toEqual([
      { path: "src/removed.ts", reason: "The file was removed; only added lines can be reviewed." },
    ]);
    expect(lintText).not.toHaveBeenCalled();
  });

  it("does not call Gemini when no added lines can be reviewed", async () => {
    const github: GitHubClient = {
      async getPullRequest() {
        return {
          title: "Remove a file",
          body: null,
          headSha,
          files: [{ filename: "src/removed.ts", status: "removed" }],
          truncated: false,
        };
      },
    };
    const { client, prompts } = fakeGemini([]);

    await expect(reviewPullRequest(reference, { github, gemini: { client } })).rejects.toMatchObject({
      code: "no-reviewable-files",
      skippedFiles: [{ path: "src/removed.ts", reason: expect.any(String) }],
    } satisfies Partial<PullRequestReviewError>);
    expect(prompts).toEqual([]);
  });
});
