// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Finding, PullRequestReviewResult } from "@/lib/review";
import { buildGitHubLineUrl } from "@/lib/review/pull-request-link";
import { ReviewOutput } from "./ReviewOutput";

const finding: Finding = {
  file: "src/with space.ts",
  line: 7,
  evidence: "const value = 1;",
  title: "Handle the value",
  why: "The value can be missing.",
  fix: "Check it before use.",
  category: "correctness",
  kind: "bug",
  severity: "high",
  confidence: 0.9,
};

const result: PullRequestReviewResult = {
  mode: "pull-request",
  pullRequest: {
    owner: "acme",
    repo: "parser",
    number: 42,
    headSha: "0123456789abcdef0123456789abcdef01234567",
  },
  review: {
    summary: "Review of the pull request.",
    rating: "good",
    readiness: "ready",
    strengths: [],
    assumptions: [],
    findings: [finding],
  },
  dropped: [],
  meta: {
    model: "test",
    promptVersion: "review.pr.v1",
    latencyMs: 1,
    calls: 1,
    validationRetries: 0,
    lintLatencyMs: 0,
  },
  linter: { enabled: false, findings: [], diagnostics: [], latencyMs: 0 },
  skippedFiles: [{ path: "src/output.generated.ts", reason: "Generated files are skipped." }],
  notices: ["Diff content was truncated at the 200,000-character limit."],
  truncated: true,
};

describe("PullRequestReview", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows PR notices and links findings to the reviewed new-file line", () => {
    render(<ReviewOutput status="done" error="" result={result} files={[]} runId={1} mode="pull-request" />);

    expect(screen.getByText("ESLint is off in PR mode because the GitHub patch does not include full file contents.")).toBeInTheDocument();
    expect(screen.getByText("Diff content was truncated at the 200,000-character limit.")).toBeInTheDocument();
    expect(screen.getByText(/src\/output\.generated\.ts/)).toBeInTheDocument();

    const link = screen.getByRole("link", { name: "View src/with space.ts Line 7 on GitHub" });
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/acme/parser/blob/0123456789abcdef0123456789abcdef01234567/src/with%20space.ts#L7",
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("keeps Markdown copy working for PR results", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<ReviewOutput status="done" error="" result={result} files={[]} runId={1} mode="pull-request" />);

    await user.click(screen.getByRole("button", { name: "Copy as markdown" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain("Review of the pull request.");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("rejects unsafe metadata and path segments when constructing a GitHub line link", () => {
    expect(buildGitHubLineUrl(result.pullRequest, "../secrets.ts", 7)).toBeNull();
    expect(buildGitHubLineUrl({ ...result.pullRequest, number: 0 }, finding.file, 7)).toBeNull();
    expect(buildGitHubLineUrl({ ...result.pullRequest, owner: "evil.com" }, finding.file, 7)).toBeNull();
  });
});
