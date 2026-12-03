import { describe, expect, it } from "vitest";
import { annotatePullRequestDiff, parseUnifiedDiff } from "./github-diff";

describe("parseUnifiedDiff", () => {
  it("maps additions from multiple hunks to new-file line numbers", () => {
    const patch = [
      "@@ -2,3 +2,4 @@",
      " keep",
      "-old",
      "+first addition",
      " keep too",
      "@@ -20,2 +21,3 @@",
      " context",
      "+second hunk line 22",
      "+second hunk line 23",
    ].join("\n");

    expect([...parseUnifiedDiff(patch)]).toEqual([
      [3, "first addition"],
      [22, "second hunk line 22"],
      [23, "second hunk line 23"],
    ]);
  });

  it("handles added-only and deleted-only hunks", () => {
    expect([...parseUnifiedDiff("@@ -0,0 +1,2 @@\n+one\n+two")]).toEqual([
      [1, "one"],
      [2, "two"],
    ]);
    expect([...parseUnifiedDiff("@@ -4,2 +0,0 @@\n-gone one\n-gone two")]).toEqual([]);
  });

  it("handles single-line hunk ranges without explicit counts", () => {
    expect([...parseUnifiedDiff("@@ -7 +12 @@\n-before\n+after")]).toEqual([[12, "after"]]);
  });

  it("does not count the no-newline marker as a source line", () => {
    const patch = [
      "@@ -1 +1,2 @@",
      "-before",
      "+after",
      "\\ No newline at end of file",
      "+last",
    ].join("\n");

    expect([...parseUnifiedDiff(patch)]).toEqual([
      [1, "after"],
      [2, "last"],
    ]);
  });

  it("uses the renamed file's new path for added-line grounding", () => {
    const result = annotatePullRequestDiff([
      {
        filename: "src/new-name.ts",
        patch: "@@ -1 +1,2 @@\n unchanged\n+export const next = true;",
      },
    ]);

    expect(result.annotatedDiff).toBe(
      "### src/new-name.ts\n+ 2 | export const next = true;",
    );
    expect(result.addedLines.get("src/new-name.ts")).toEqual(
      new Map([[2, "export const next = true;"]]),
    );
    expect(result.addedLines.has("src/old-name.ts")).toBe(false);
  });

  it("keeps a file block when its patch is absent or has no additions", () => {
    const result = annotatePullRequestDiff([
      { filename: "src/no-patch.ts" },
      { filename: "src/deleted.ts", patch: "@@ -1 +0,0 @@\n-removed" },
    ]);

    expect(result.annotatedDiff).toBe("### src/no-patch.ts\n\n### src/deleted.ts");
    expect(result.addedLines.get("src/no-patch.ts")).toEqual(new Map());
    expect(result.addedLines.get("src/deleted.ts")).toEqual(new Map());
  });
});
