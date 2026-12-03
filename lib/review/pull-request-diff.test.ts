import { describe, expect, it } from "vitest";
import { MAX_FILES, MAX_TOTAL_CHARS } from "../files";
import type { GitHubPullRequestFile } from "./github";
import { preparePullRequestDiff } from "./pull-request-diff";

const oneAddedLine = "@@ -0,0 +1,1 @@\n+const value = 1;";

function file(
  filename: string,
  options: Partial<GitHubPullRequestFile> = {},
): GitHubPullRequestFile {
  return { filename, status: "modified", patch: oneAddedLine, ...options };
}

describe("preparePullRequestDiff", () => {
  it("reports why removed, unsupported, lock, generated, missing-patch, and deletion-only files were skipped", () => {
    const result = preparePullRequestDiff([
      file("src/removed.ts", { status: "removed" }),
      file("src/styles.css"),
      file("package-lock.json"),
      file("src/api.generated.ts"),
      file("src/binary.ts", { patch: undefined }),
      file("src/deleted.ts", { patch: "@@ -1 +0,0 @@\n-removed" }),
      file("src/reviewed.ts"),
    ]);

    expect(result.files.map(({ filename }) => filename)).toEqual(["src/reviewed.ts"]);
    expect(result.skippedFiles).toEqual([
      { path: "src/removed.ts", reason: "The file was removed; only added lines can be reviewed." },
      { path: "src/styles.css", reason: "Only .ts, .tsx, .js, and .jsx files are reviewed." },
      { path: "package-lock.json", reason: "Lock files are skipped." },
      { path: "src/api.generated.ts", reason: "Generated, dependency, and build-output files are skipped." },
      {
        path: "src/binary.ts",
        reason: "GitHub did not provide a patch, which can happen for binary or oversized files.",
      },
      { path: "src/deleted.ts", reason: "The patch contains no added lines to review." },
    ]);
  });

  it("caps reviewable files and reports the skipped paths", () => {
    const files = Array.from({ length: MAX_FILES + 1 }, (_, index) =>
      file(`src/file-${index}.ts`),
    );

    const result = preparePullRequestDiff(files);

    expect(result.files).toHaveLength(MAX_FILES);
    expect(result.skippedFiles).toEqual([
      { path: `src/file-${MAX_FILES}.ts`, reason: `The ${MAX_FILES}-file review limit was reached.` },
    ]);
    expect(result.truncated).toBe(true);
    expect(result.notices).toContain(`The review was limited to the first ${MAX_FILES} reviewable files.`);
  });

  it("truncates only at complete diff-line boundaries within the character cap", () => {
    const firstPrefix = "@@ -0,0 +1,1 @@\n+";
    const firstPatch = firstPrefix + "a".repeat(MAX_TOTAL_CHARS - 23 - firstPrefix.length);
    const secondPatch = "@@ -0,0 +1,2 @@\n+one\n+two\n";
    const result = preparePullRequestDiff([
      file("src/large.ts", { patch: firstPatch }),
      file("src/second.ts", { patch: secondPatch }),
    ]);

    expect(result.files.map(({ filename }) => filename)).toEqual(["src/large.ts", "src/second.ts"]);
    expect(result.files[1].patch).toBe("@@ -0,0 +1,2 @@\n+one");
    expect(result.files.reduce((sum, item) => sum + (item.patch?.length ?? 0), 0)).toBeLessThanOrEqual(MAX_TOTAL_CHARS);
    expect(result.truncated).toBe(true);
    expect(result.notices).toContain(`Diff content was truncated at the ${MAX_TOTAL_CHARS.toLocaleString("en")}-character limit.`);
  });

  it("reports API pagination truncation", () => {
    const result = preparePullRequestDiff([file("src/a.ts")], true);

    expect(result.truncated).toBe(true);
    expect(result.notices).toContain("GitHub's file-list limit was reached; some changed files were not fetched.");
  });
});
