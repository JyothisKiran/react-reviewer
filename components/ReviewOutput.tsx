"use client";

import { useState, type RefObject } from "react";
import type { SourceFile } from "@/lib/files";
import type { PullRequestReviewResult, ReviewResult, SkippedPullRequestFile } from "@/lib/review";
import { reviewToMarkdown } from "@/lib/review/format";
import { PullRequestNotices } from "./PullRequestNotices";
import { ReviewResults } from "./ReviewResults";
import { StatusBanner } from "./StatusBanner";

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
  summaryHeadingRef?: RefObject<HTMLHeadingElement | null>;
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
  summaryHeadingRef,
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
          <div className="max-w-prose rounded-panel border border-rule bg-paper p-4 sm:p-5">
            <p className="font-bold">Ready when you are</p>
            <p className="mt-1 text-ink/70">
              {mode === "pull-request"
                ? "Enter the URL of a public GitHub pull request to review its changed lines."
                : "Upload files, paste a snippet, or review a public GitHub pull request."}
            </p>
          </div>
        )}
        {status === "reviewing" && (
          <div className="rounded-panel border border-rule bg-paper p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="mt-0.5 size-5 shrink-0 motion-safe:animate-spin text-pencil">
                <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="3" />
              </svg>
              <p className="font-bold text-ink">
                {mode === "pull-request"
                  ? "Reviewing this pull request. This can take up to a minute."
                  : `Reviewing ${files.length} ${files.length === 1 ? "file" : "files"}. This can take up to a minute.`}
              </p>
            </div>
            {files.length > 0 && (
              <ul className="mt-3 max-h-48 overflow-y-auto rounded-control border border-rule bg-sheet px-3 py-2 font-mono text-sm text-ink">
                {files.map((f) => <li key={f.path} className="truncate" title={f.path}>{f.path}</li>)}
              </ul>
            )}
            <div aria-hidden="true" className="mt-5 grid gap-3 motion-safe:animate-pulse">
              <span className="h-3 w-2/3 rounded-full bg-disabled" />
              <span className="h-3 w-full rounded-full bg-disabled" />
              <span className="h-3 w-4/5 rounded-full bg-disabled" />
              <span className="h-16 rounded-control border border-rule bg-sheet" />
            </div>
          </div>
        )}
        {status === "error" && (
          <StatusBanner role="alert" label="Error" variant="error" className="max-w-prose">
            <p className="font-bold">The review didn&apos;t finish.</p>
            <p className="mt-1">{error}</p>
            {pullRequestFailure && (
              <div className="mt-4">
                <PullRequestNotices {...pullRequestFailure} />
              </div>
            )}
          </StatusBanner>
        )}
        {status === "done" && result && (
          <ReviewResults
            key={runId}
            result={result}
            files={files}
            summaryHeadingRef={summaryHeadingRef}
          />
        )}
      </div>
    </section>
  );
}
