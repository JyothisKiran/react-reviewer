// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReviewResult } from "@/lib/review";
import { ReviewOutput } from "./ReviewOutput";

const result: ReviewResult = {
  review: {
    summary: "A small change.",
    rating: "excellent",
    readiness: "ready",
    strengths: [],
    assumptions: [],
    findings: [],
  },
  dropped: [],
  meta: {
    model: "test",
    promptVersion: "review.v1",
    latencyMs: 1,
    calls: 1,
    validationRetries: 0,
    lintLatencyMs: 0,
  },
  linter: { findings: [], diagnostics: [], latencyMs: 0 },
};

describe("ReviewOutput", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows a failure message when clipboard access rejects", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new Error("Clipboard denied"));
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(
      <ReviewOutput
        status="done"
        error=""
        result={result}
        files={[{ path: "src/a.tsx", content: "export const a = 1;" }]}
        runId={1}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Copy as markdown" }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Couldn't copy" })).toBeInTheDocument(),
    );
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Copied" })).not.toBeInTheDocument();
  });
});
