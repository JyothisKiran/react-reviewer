"use client";

import { useState } from "react";
import type { SourceFile } from "@/lib/files";
import type { PullRequestReviewResult, ReviewResult, SkippedPullRequestFile } from "@/lib/review";
import { reviewToMarkdown } from "@/lib/review/format";
import { PullRequestNotices } from "./PullRequestNotices";
import { ReviewResults } from "./ReviewResults";

export type ReviewStatus = "idle" | "reviewing" | "done" | "error";

type Props = {
  status: ReviewStatus;
  error: string;
  result: ReviewResult | PullRequestReviewResult | null;
  /** The files being reviewed, or that were reviewed. */
  files: SourceFile[];
  /** Changes on every new review, so filters reset. */
  runId: number;
  mode?: "files" | "pull-request";
  pullRequestFailure?: {
    skippedFiles: SkippedPullRequestFile[];
    notices: string[];
    truncated: boolean;
  } | null;
};

const COPY_LABEL = { idle: "Copy as markdown", copied: "Copied", failed: "Couldn't copy" } as const;

export function ReviewOutput({
  status,
  error,
  result,
  files,
  runId,
  mode = "files",
  pullRequestFailure = null,
}: Props) {
  const [copy, setCopy] = useState<keyof typeof COPY_LABEL>("idle");

  async function copyMarkdown() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(reviewToMarkdown(result.review));
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
    setTimeout(() => setCopy("idle"), 2000);
  }

  const findings = result?.review.findings.length ?? 0;
  const announcement =
    status === "reviewing"
      ? mode === "pull-request"
        ? "Reviewing pull request"
        : `Reviewing ${files.length} ${files.length === 1 ? "file" : "files"}`
      : status === "done"
        ? findings
          ? `Review finished with ${findings} ${findings === 1 ? "finding" : "findings"}`
          : "Review finished. No issues found."
        : "";

  return (
    <section
      aria-labelledby="review-heading"
      className="flex min-h-[60vh] min-w-0 flex-col rounded-panel border border-l-4 border-rule border-l-pencil bg-sheet shadow-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-4 sm:px-6">
        <h2 id="review-heading" className="text-lg font-bold">Review</h2>
        {status === "done" && result && (
          <button
            type="button"
            onClick={copyMarkdown}
            className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-control border border-rule bg-paper px-3 py-1.5 text-sm font-bold transition-colors duration-150 hover:border-pencil focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil"
          >
            <svg aria-hidden="true" focusable="false" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
              <rect x="7" y="6" width="9" height="11" rx="1" stroke="currentColor" strokeWidth="1.5" />
              <path d="M5 14H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v1" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            {COPY_LABEL[copy]}
          </button>
        )}
      </div>

      <div className="min-w-0 flex-1 px-4 py-4 sm:px-6 sm:py-5">
        <p className="sr-only" aria-live="polite">{announcement}</p>

        {status === "idle" && (
          <p className="max-w-prose text-ink/70">
            {mode === "pull-request"
              ? "Enter the URL of a public GitHub pull request to review its changed lines."
              : "Add the files you want reviewed, then start the review. A component reviewed together with its hooks and tests gets the most useful feedback."}
          </p>
        )}
        {status === "reviewing" && (
          <div className="text-ink/70">
            <p className="motion-safe:animate-pulse">
              {mode === "pull-request"
                ? "Reviewing this pull request. This can take up to a minute."
                : `Reviewing ${files.length} ${files.length === 1 ? "file" : "files"}. This can take up to a minute.`}
            </p>
            {files.length > 0 && (
              <ul className="mt-2 max-h-48 overflow-y-auto font-mono text-sm">
                {files.map((f) => <li key={f.path} className="truncate" title={f.path}>{f.path}</li>)}
              </ul>
            )}
          </div>
        )}
        {status === "error" && (
          <div role="alert" className="max-w-prose">
            <p className="font-bold text-red-700">The review didn&apos;t finish.</p>
            <p className="mt-1">{error}</p>
            {pullRequestFailure && (
              <div className="mt-4">
                <PullRequestNotices {...pullRequestFailure} />
              </div>
            )}
          </div>
        )}
        {status === "done" && result && <ReviewResults key={runId} result={result} files={files} />}
      </div>
    </section>
  );
}
