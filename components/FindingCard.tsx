"use client";

import { useId, useState } from "react";
import type { Finding } from "@/lib/review";
import { splitLines } from "@/lib/review/annotate";
import { humanize, lineLabel } from "@/lib/review/format";
import { ModelText } from "./ModelText";
import { SEVERITY_BORDER, SeverityBadge } from "./SeverityBadge";

const CONTEXT_LINES = 3;

type Row = { number: number; text: string; flagged: boolean };

/** The flagged lines plus 3 lines either side, or null if the line isn't in the file. */
export function excerptFor(finding: Pick<Finding, "line" | "endLine">, content: string): Row[] | null {
  const lines = splitLines(content);
  const first = finding.line;
  const last = Math.max(first, finding.endLine ?? first);
  if (first < 1 || first > lines.length) return null;
  const start = Math.max(1, first - CONTEXT_LINES);
  const end = Math.min(lines.length, last + CONTEXT_LINES);
  return lines.slice(start - 1, end).map((text, i) => {
    const number = start + i;
    return { number, text, flagged: number >= first && number <= last };
  });
}

type Props = { finding: Finding; fileContent?: string; githubLineUrl?: string };

export function FindingCard({ finding, fileContent, githubLineUrl }: Props) {
  const [showCode, setShowCode] = useState(false);
  const id = useId();
  const rows = fileContent === undefined ? null : excerptFor(finding, fileContent);

  return (
    <article
      aria-labelledby={`${id}-title`}
      className={`min-w-0 rounded-panel border border-l-4 border-rule bg-sheet p-4 shadow-panel sm:p-5 ${SEVERITY_BORDER[finding.severity]}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-ink/70">
        <SeverityBadge severity={finding.severity} />
        <span className="rounded-control border border-rule bg-paper px-2 py-1">{humanize(finding.category)}</span>
        <span aria-hidden="true">·</span>
        <span>{humanize(finding.kind)}</span>
      </div>
      <p className="mt-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-control border border-rule bg-paper px-3 py-2 text-sm">
        <span className="min-w-0 break-all font-mono text-xs text-ink sm:text-sm">{finding.file}</span>
        <span aria-hidden="true">·</span>
        {githubLineUrl ? (
          <a
            href={githubLineUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`View ${finding.file} ${lineLabel(finding)} on GitHub`}
            className="shrink-0 rounded text-pencil underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil"
          >
            {lineLabel(finding)}
          </a>
        ) : (
          <span className="shrink-0 font-bold">{lineLabel(finding)}</span>
        )}
      </p>
      <h5 id={`${id}-title`} className="mt-4 break-words text-lg font-bold tracking-tight">{finding.title}</h5>

      <dl className="mt-4 grid min-w-0 gap-4 md:grid-cols-2">
        <div className="min-w-0">
          <dt className="text-sm font-bold text-ink/70">Why</dt>
          <dd><ModelText className="break-words">{finding.why}</ModelText></dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm font-bold text-ink/70">Fix</dt>
          <dd><ModelText className="break-words">{finding.fix}</ModelText></dd>
        </div>
        {finding.suggestedCode && (
          <div className="min-w-0 md:col-span-2">
            <dt className="text-sm font-bold text-ink/70">Suggested code</dt>
            <dd>
              <pre className="mt-2 max-w-full overflow-x-auto rounded-control border border-rule bg-paper p-3 font-mono text-sm">
                <code className="block min-w-max">{finding.suggestedCode}</code>
              </pre>
            </dd>
          </div>
        )}
      </dl>

      {rows && (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={showCode}
            aria-controls={`${id}-code`}
            onClick={() => setShowCode((shown) => !shown)}
            className="min-h-10 rounded-control border border-rule bg-paper px-3 py-1.5 text-sm font-bold transition-colors duration-150 hover:border-pencil focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil"
          >
            {showCode ? "Hide code" : "Show code"}{" "}
            <span className="sr-only">for {finding.title}</span>
          </button>
          <div id={`${id}-code`} hidden={!showCode} className="mt-2">
            <CodeExcerpt file={finding.file} rows={rows} />
          </div>
        </div>
      )}
    </article>
  );
}

function CodeExcerpt({ file, rows }: { file: string; rows: Row[] }) {
  const first = rows[0].number;
  const last = rows[rows.length - 1].number;
  return (
    <figure>
      <figcaption className="break-words text-sm text-ink/70">
        <span className="break-all font-mono">{file}</span>, lines {first}–{last}. Flagged lines are marked ▶.
      </figcaption>
      <pre className="mt-2 max-w-full overflow-x-auto rounded-control border border-rule bg-paper py-2 font-mono text-sm">
        <code className="block min-w-fit">
          {rows.map((row) => (
            <span key={row.number} data-flagged={row.flagged || undefined} className={`flex ${row.flagged ? "bg-highlight" : ""}`}>
              <span aria-hidden="true" className="w-6 shrink-0 text-center">{row.flagged ? "▶" : ""}</span>
              <span className="w-10 shrink-0 select-none pr-3 text-right text-ink/70">{row.number}</span>
              {row.flagged && <span className="sr-only">Flagged: </span>}
              <span className="whitespace-pre pr-4">{row.text || " "}</span>
            </span>
          ))}
        </code>
      </pre>
    </figure>
  );
}
