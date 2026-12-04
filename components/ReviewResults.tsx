"use client";

import { useState, type RefObject } from "react";
import type { SourceFile } from "@/lib/files";
import type { PullRequestReviewResult, ReviewResult } from "@/lib/review";
import { SEVERITIES, type Severity } from "@/lib/review/constants";
import { countBySeverity, groupByFile, humanize, SEVERITY_LABEL } from "@/lib/review/format";
import { buildGitHubLineUrl } from "@/lib/review/pull-request-link";
import { FindingCard } from "./FindingCard";
import { LinterResults } from "./LinterResults";
import { ModelText } from "./ModelText";
import { PullRequestNotices } from "./PullRequestNotices";
import { SeverityBadge } from "./SeverityBadge";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil";

type Props = {
  result: ReviewResult | PullRequestReviewResult;
  files: SourceFile[];
  summaryHeadingRef?: RefObject<HTMLHeadingElement | null>;
};

export function ReviewResults({ result, files, summaryHeadingRef }: Props) {
  const { review, dropped } = result;
  const pullRequest = "mode" in result ? result : undefined;
  const hasLinterOutput = result.linter.findings.length > 0 || result.linter.diagnostics.length > 0;
  const [hidden, setHidden] = useState<ReadonlySet<Severity>>(new Set());

  const counts = countBySeverity(review.findings);
  const present = SEVERITIES.filter((s) => counts[s] > 0);
  const visible = review.findings.filter((f) => !hidden.has(f.severity));
  const contents = new Map(files.map((f) => [f.path, f.content]));

  function toggle(severity: Severity) {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(severity)) next.delete(severity);
      else next.add(severity);
      return next;
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {pullRequest && (
        <PullRequestNotices
          skippedFiles={pullRequest.skippedFiles}
          notices={pullRequest.notices}
          truncated={pullRequest.truncated}
        />
      )}
      <section aria-labelledby="summary-heading" className="rounded-panel border border-rule bg-paper p-4 shadow-panel sm:p-5">
        <h3
          ref={summaryHeadingRef}
          id="summary-heading"
          tabIndex={-1}
          className="mb-3 rounded-sm text-sm font-bold uppercase tracking-wide text-ink/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil"
        >
          Summary
        </h3>
        <dl className="flex flex-wrap gap-2">
          <div className="flex min-w-32 flex-col rounded-control border border-rule bg-sheet px-3 py-2">
            <dt className="text-xs font-bold uppercase tracking-wide text-ink/70">Rating</dt>
            <dd className="font-bold">{humanize(review.rating)}</dd>
          </div>
          <div className="flex min-w-32 flex-col rounded-control border border-rule bg-sheet px-3 py-2">
            <dt className="text-xs font-bold uppercase tracking-wide text-ink/70">Readiness</dt>
            <dd className="font-bold">{humanize(review.readiness)}</dd>
          </div>
        </dl>
        <ModelText className="mt-4 max-w-prose text-lg">{review.summary}</ModelText>
        <ul aria-label="Findings by severity" className="mt-4 flex flex-wrap gap-2">
          {SEVERITIES.map((s) => (
            <li key={s} className="flex items-center gap-2 rounded-control border border-rule bg-sheet px-2.5 py-1.5 text-sm text-ink">
              <SeverityBadge severity={s} />
              <span className="font-mono font-bold">{counts[s]}</span>
            </li>
          ))}
        </ul>
      </section>

      {review.findings.length === 0 ? (
        <section aria-labelledby="no-issues-heading" className="rounded-panel border border-rule bg-paper p-5 shadow-panel">
          <h3 id="no-issues-heading" className="text-lg font-bold">
            {hasLinterOutput ? "No model findings" : "No issues found"}
          </h3>
          <p className="mt-1 text-ink/70">The reviewer found nothing in these files that needs changing.</p>
        </section>
      ) : (
        <section aria-labelledby="findings-heading" className="flex min-w-0 flex-col gap-4">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <h3 id="findings-heading" className="text-lg font-bold">Findings</h3>
            <fieldset className="flex min-w-0 flex-wrap items-center gap-2 rounded-panel border border-rule bg-paper px-3 pb-3 pt-1.5">
              <legend className="px-1 text-sm font-bold text-ink">Show</legend>
              {present.map((s) => (
                <label
                  key={s}
                  className="flex min-h-10 items-center gap-2 rounded-control border border-rule bg-sheet px-3 py-1.5 text-sm transition-colors duration-150 hover:border-pencil has-[:checked]:border-pencil has-[:checked]:bg-paper"
                >
                  <input
                    type="checkbox"
                    checked={!hidden.has(s)}
                    onChange={() => toggle(s)}
                    className={`h-4 w-4 accent-pencil ${focusRing}`}
                  />
                  <span>{SEVERITY_LABEL[s]} ({counts[s]})</span>
                </label>
              ))}
            </fieldset>
          </div>

          {visible.length === 0 ? (
            <p className="text-ink/70">
              No findings match the selected severities.{" "}
              <button type="button" onClick={() => setHidden(new Set())} className={`font-bold text-pencil underline ${focusRing}`}>
                Show all
              </button>
            </p>
          ) : (
            groupByFile(visible).map((group) => (
              <section key={group.file} aria-label={group.file} className="flex min-w-0 flex-col gap-3">
                <h4 className="sr-only">{group.file}</h4>
                <ul className="flex min-w-0 flex-col gap-3">
                  {group.findings.map((finding, i) => (
                    <li key={`${finding.line}-${i}`} className="min-w-0">
                      <FindingCard
                        finding={finding}
                        fileContent={contents.get(finding.file)}
                        githubLineUrl={
                          pullRequest
                            ? buildGitHubLineUrl(pullRequest.pullRequest, finding.file, finding.line) ?? undefined
                            : undefined
                        }
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </section>
      )}

      <LinterResults findings={result.linter.findings} diagnostics={result.linter.diagnostics} />

      {dropped.length > 0 && (
        <p className="text-sm text-ink/70">
          {dropped.length} more {dropped.length === 1 ? "finding was" : "findings were"} left out: the reviewer wasn&apos;t
          confident enough, couldn&apos;t quote the exact code, or went past the limit of 10.
        </p>
      )}

      {review.strengths.length > 0 && <TextList id="strengths-heading" title="Strengths" items={review.strengths} />}
      {review.assumptions.length > 0 && <TextList id="assumptions-heading" title="Assumptions" items={review.assumptions} />}
    </div>
  );
}

function TextList({ id, title, items }: { id: string; title: string; items: string[] }) {
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="text-lg font-bold">{title}</h3>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
        {items.map((item, i) => (
          <li key={i}><ModelText>{item}</ModelText></li>
        ))}
      </ul>
    </section>
  );
}
