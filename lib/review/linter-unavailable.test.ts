import { describe, expect, it, vi } from "vitest";

vi.mock("@typescript-eslint/parser", () => ({ default: {} }));

describe("lintFiles when the TypeScript parser is unavailable", () => {
  it("returns an explicit diagnostic for every file without linting with a fallback parser", async () => {
    const { lintFiles } = await import("./linter");
    const result = await lintFiles([
      { path: "src/Example.tsx", content: "const value: any = 1;" },
      { path: "README.md", content: "# Project" },
    ]);

    expect(result.findings).toEqual([]);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        file: "src/Example.tsx",
        reason: "parser-unavailable",
        message: "Could not lint this file: linter unavailable: parser not loaded",
      }),
      expect.objectContaining({
        file: "README.md",
        reason: "parser-unavailable",
        message: "Could not lint this file: linter unavailable: parser not loaded",
      }),
    ]);
  });
});
