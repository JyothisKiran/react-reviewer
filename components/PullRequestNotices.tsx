"use client";

import type { SkippedPullRequestFile } from "@/lib/review";

type Props = {
  skippedFiles: SkippedPullRequestFile[];
  notices: string[];
  truncated: boolean;
};

export function PullRequestNotices({ skippedFiles, notices, truncated }: Props) {
  return (
    <section aria-labelledby="pull-request-notices-heading" className="rounded-lg border border-rule bg-paper p-4">
      <h3 id="pull-request-notices-heading" className="font-bold">Pull request review details</h3>
      <p className="mt-1 text-sm text-ink/70">
        ESLint is off in PR mode because the GitHub patch does not include full file contents.
      </p>
      {notices.length > 0 && (
        <ul aria-label="Pull request notices" className="mt-2 list-disc pl-5 text-sm">
          {notices.map((notice, index) => <li key={`${index}-${notice}`}>{notice}</li>)}
        </ul>
      )}
      {truncated && notices.length === 0 && (
        <p className="mt-2 text-sm">Some pull request content was truncated.</p>
      )}
      {skippedFiles.length > 0 && (
        <ul aria-label="Skipped pull request files" className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm">
          {skippedFiles.map(({ path, reason }, index) => (
            <li key={`${index}-${path}`}>
              <span className="font-mono">{path}</span>: {reason}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
