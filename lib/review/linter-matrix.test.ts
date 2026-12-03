import { describe, expect, it } from "vitest";
import { runAllCases } from "../../evals/linter-validation";

describe("linter eval matrix", () => {
  it("runs all 30 cases with a fake model and reports each linter result", async () => {
    const results = await runAllCases();

    expect(results).toHaveLength(30);
    expect(results.every(({ mockModelCalls }) => mockModelCalls === 1)).toBe(true);
    expect(
      results.some(({ diagnostics }) =>
        diagnostics.some(({ reason }) => reason === "parser-unavailable"),
      ),
    ).toBe(false);
  });
});
