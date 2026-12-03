import { MAX_FILES, MAX_TOTAL_CHARS, isReviewable } from "../files";
import type { GitHubPullRequestFile } from "./github";
import { parseUnifiedDiff, type PullRequestDiffFile } from "./github-diff";

const CODE_FILE = /\.(?:ts|tsx|js|jsx)$/i;
const LOCK_FILE = /(^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/i;
const GENERATED_FILE =
  /(^|\/)(?:generated|__generated__|gen|dist|build|coverage|\.next|out|vendor)(?:\/|$)|(^|\/)(?:[^/]+\.)?(?:generated|gen)\.(?:ts|tsx|js|jsx)$|(^|\/)[^/]+\.min\.(?:ts|tsx|js|jsx)$/i;
const UNSAFE_PATH_CHARACTERS = /[\u0000-\u001f<>]/;

export type SkippedPullRequestFile = { path: string; reason: string };
export type PreparedPullRequestDiff = {
  files: PullRequestDiffFile[];
  skippedFiles: SkippedPullRequestFile[];
  notices: string[];
  truncated: boolean;
};

export function preparePullRequestDiff(
  files: GitHubPullRequestFile[],
  fileListTruncated = false,
): PreparedPullRequestDiff {
  const reviewable: GitHubPullRequestFile[] = [];
  const skippedFiles: SkippedPullRequestFile[] = [];
  const notices = new Set<string>();
  let truncated = fileListTruncated;

  if (fileListTruncated) {
    notices.add("GitHub's file-list limit was reached; some changed files were not fetched.");
  }

  for (const file of files) {
    const reason = skipReason(file);
    if (reason) {
      skippedFiles.push({ path: file.filename, reason });
    } else {
      reviewable.push(file);
    }
  }

  const preparedFiles: PullRequestDiffFile[] = [];
  let totalChars = 0;
  for (const file of reviewable) {
    if (preparedFiles.length >= MAX_FILES) {
      skippedFiles.push({ path: file.filename, reason: `The ${MAX_FILES}-file review limit was reached.` });
      truncated = true;
      notices.add(`The review was limited to the first ${MAX_FILES} reviewable files.`);
      continue;
    }

    const patch = file.patch;
    if (patch === undefined) continue;
    const remainingChars = MAX_TOTAL_CHARS - totalChars;
    const clippedPatch = patch.length > remainingChars ? truncateAtLineBoundary(patch, remainingChars) : patch;
    if (!clippedPatch || parseUnifiedDiff(clippedPatch).size === 0) {
      skippedFiles.push({
        path: file.filename,
        reason: "The diff character limit left no complete added lines to review.",
      });
      if (patch.length > remainingChars) {
        truncated = true;
        notices.add(`Diff content was truncated at the ${MAX_TOTAL_CHARS.toLocaleString("en")}-character limit.`);
      }
      continue;
    }

    preparedFiles.push({ filename: file.filename, patch: clippedPatch });
    totalChars += clippedPatch.length;
    if (clippedPatch.length < patch.length) {
      truncated = true;
      notices.add(`Diff content was truncated at the ${MAX_TOTAL_CHARS.toLocaleString("en")}-character limit.`);
    }
  }

  return { files: preparedFiles, skippedFiles, notices: [...notices], truncated };
}

function skipReason(file: GitHubPullRequestFile): string | null {
  const path = file.filename.replace(/\\/g, "/");
  if (file.status === "removed") return "The file was removed; only added lines can be reviewed.";
  if (UNSAFE_PATH_CHARACTERS.test(path)) return "The file path contains unsupported control or markup characters.";
  if (LOCK_FILE.test(path)) return "Lock files are skipped.";
  if (GENERATED_FILE.test(path)) return "Generated, dependency, and build-output files are skipped.";
  if (!CODE_FILE.test(path)) return "Only .ts, .tsx, .js, and .jsx files are reviewed.";
  if (!isReviewable(path)) return "Generated, dependency, and build-output files are skipped.";
  if (file.patch === undefined) return "GitHub did not provide a patch, which can happen for binary or oversized files.";
  if (parseUnifiedDiff(file.patch).size === 0) return "The patch contains no added lines to review.";
  return null;
}

function truncateAtLineBoundary(patch: string, maxChars: number): string {
  if (maxChars <= 0) return "";
  const boundary = Math.max(patch.lastIndexOf("\n", maxChars - 1), patch.lastIndexOf("\r", maxChars - 1));
  return boundary <= 0 ? "" : patch.slice(0, boundary);
}
