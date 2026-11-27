import { describe, expect, it } from "vitest";
import { lintFiles } from "./lib/review/linter";

describe("linter JSX imported component", () => {
  it("does not report an import used as a JSX element", async () => {
    const result = await lintFiles([
      {
        path: "src/X.tsx",
        content: 'import A from "./A"; export const X = () => <A />;',
      },
    ]);

    expect(result.findings).toEqual([]);
    expect(result.diagnostics).toEqual([]);
  });
});
