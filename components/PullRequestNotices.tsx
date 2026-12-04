"use client";

import type { SkippedPullRequestFile } from "@/lib/review";
import { StatusBanner } from "./StatusBanner";

type Props = {
  skippedFiles: SkippedPullRequestFile[];
  notices: string[];
  truncated: boolean;
};

export function PullRequestNotices({ skippedFiles, notices, truncated }: Props) {
  return (
    <section aria-labelledby="pull-request-notices-heading" className="min-w-0 rounded-panel border border-rule bg-paper p-4 shadow-panel sm:p-5">
      <h3 id="pull-request-notices-heading" className="font-bold">Pull request review details</h3>
      <StatusBanner label="Linter status" variant="info" className="mt-3">
        <p>ESLint is off in PR mode because the GitHub patch does not include full file contents.</p>
      </StatusBanner>
      {notices.length > 0 && (
        <ul aria-label="Pull request notices" className="mt-3 flex flex-col gap-2 text-sm">
          {notices.map((notice, index) => (
            <li key={`${index}-${notice}`}>
              <StatusBanner label="Pull request notice" variant="notice">
                <p>{notice}</p>
              </StatusBanner>
            </li>
          ))}
        </ul>
      )}
      {truncated && notices.length === 0 && (
        <StatusBanner label="Truncated content" variant="notice" className="mt-3">
          <p>Some pull request content was truncated.</p>
        </StatusBanner>
      )}
      {skippedFiles.length > 0 && (
        <ul aria-label="Skipped pull request files" className="mt-3 flex flex-col gap-2 text-sm">
          {skippedFiles.map(({ path, reason }, index) => (
            <li key={`${index}-${path}`}>
              <StatusBanner label="Skipped file" variant="notice">
                <p><span className="break-all font-mono">{path}</span>: {reason}</p>
              </StatusBanner>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
