"use client";

import { useEffect, useRef, useState } from "react";
import { FilePicker } from "@/components/FilePicker";
import { ReviewOutput, type ReviewStatus } from "@/components/ReviewOutput";
import { MAX_CHANGE_CHARS, MAX_FILES, MAX_TOTAL_CHARS, mergeFiles, totalChars, type SourceFile } from "@/lib/files";
import type { PullRequestReviewResult, ReviewResult, SkippedPullRequestFile } from "@/lib/review";

const field =
  "min-h-11 w-full rounded-control border border-rule bg-sheet px-3 py-2.5 text-sm transition-colors duration-200 hover:border-ink/40 focus-visible:border-pencil focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil disabled:cursor-not-allowed disabled:bg-paper disabled:text-ink/70";

type ReviewMode = "files" | "pull-request";
type PullRequestFailureDetails = {
  skippedFiles: SkippedPullRequestFile[];
  notices: string[];
  truncated: boolean;
};

function readPullRequestFailureDetails(value: unknown): PullRequestFailureDetails | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const skippedFiles = Array.isArray(record.skippedFiles)
    ? record.skippedFiles.filter(
        (file): file is SkippedPullRequestFile =>
          !!file &&
          typeof file === "object" &&
          !Array.isArray(file) &&
          typeof file.path === "string" &&
          typeof file.reason === "string",
      )
    : [];
  const notices = Array.isArray(record.notices)
    ? record.notices.filter((notice): notice is string => typeof notice === "string")
    : [];
  const truncated = record.truncated === true;
  return skippedFiles.length || notices.length || truncated ? { skippedFiles, notices, truncated } : null;
}

function pullRequestErrorMessage(status: number, retryAfter: string | null, value: unknown): string {
  if (status === 400) return "Enter a public GitHub pull request URL in the supported format.";
  if (status === 404) return "That public GitHub pull request could not be found.";
  if (status === 422) return "No reviewable added lines were found in this pull request.";
  if (status === 429) {
    const record = value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
    const isAppLimit = record?.error === "Too many review requests. Please wait before trying again.";
    const retryValue = retryAfter?.trim();
    const safeRetryAfter =
      retryValue && (/^\d{1,10}$/.test(retryValue) || !Number.isNaN(Date.parse(retryValue)))
        ? retryValue
        : undefined;
    const message = isAppLimit
      ? "The review request limit was reached. Please wait before trying again."
      : "Unauthenticated GitHub access is limited per hour. Please try again later.";
    return safeRetryAfter ? `${message} Retry-After: ${safeRetryAfter}` : message;
  }
  if (status === 503 || status === 504) return "GitHub or the review service is temporarily unavailable. Try again later.";
  return "The pull request review could not be completed. Try again later.";
}

export default function Home() {
  const [mode, setMode] = useState<ReviewMode>("files");
  const [files, setFiles] = useState<SourceFile[]>([]);
  const [change, setChange] = useState("");
  const [pullRequestUrl, setPullRequestUrl] = useState("");
  const [status, setStatus] = useState<ReviewStatus>("idle");
  const [result, setResult] = useState<ReviewResult | PullRequestReviewResult | null>(null);
  const [reviewed, setReviewed] = useState<SourceFile[]>([]);
  const [error, setError] = useState("");
  const [pullRequestFailure, setPullRequestFailure] = useState<PullRequestFailureDetails | null>(null);
  const [runId, setRunId] = useState(0);
  const activeController = useRef<AbortController | null>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const restoreReviewFocus = useRef(false);

  const reviewing = status === "reviewing";
  const withinLimits = files.length <= MAX_FILES && totalChars(files) <= MAX_TOTAL_CHARS;
  const canReview = !reviewing && (
    mode === "files"
      ? files.length > 0 && withinLimits
      : pullRequestUrl.trim().length > 0
  );

  useEffect(() => {
    if (!restoreReviewFocus.current) return;
    if (status === "reviewing") {
      cancelButton.current?.focus();
      return;
    }
    if (status === "done") summaryHeading.current?.focus();
    else if (status === "idle" || status === "error") submitButton.current?.focus();
    restoreReviewFocus.current = false;
  }, [status]);

  async function handleReview() {
    if (activeController.current) return;
    const controller = new AbortController();
    activeController.current = controller;
    restoreReviewFocus.current = document.activeElement === submitButton.current;

    // Keep the files as sent, so "Show code" matches what was reviewed even if the list changes.
    const requestMode = mode;
    const snapshot = files;
    setReviewed(requestMode === "files" ? snapshot : []);
    setStatus("reviewing");
    setResult(null);
    setError("");
    setPullRequestFailure(null);
    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          requestMode === "pull-request"
            ? { pullRequestUrl }
            : { files: snapshot, change },
        ),
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        setStatus("idle");
        return;
      }
      const data: unknown = await res.json().catch(() => null);
      if (controller.signal.aborted) {
        setStatus("idle");
        return;
      }
      if (!res.ok) {
        if (requestMode === "pull-request") {
          if (res.status === 422) setPullRequestFailure(readPullRequestFailureDetails(data));
          const record = data && typeof data === "object" ? (data as Record<string, unknown>) : undefined;
          setError(pullRequestErrorMessage(
            res.status,
            res.headers.get("Retry-After"),
            record ? { error: record.error } : data,
          ));
          setStatus("error");
          return;
        }
        const record = data && typeof data === "object" ? (data as Record<string, unknown>) : undefined;
        throw new Error(
          typeof record?.error === "string"
            ? record.error
            : "The server sent back something unexpected. Try again in a moment.",
        );
      }
      if (!data || typeof data !== "object" || !("review" in data)) {
        if (requestMode === "pull-request") {
          setError("The pull request review could not be completed. Try again later.");
          setStatus("error");
          return;
        }
        throw new Error("The server sent back something unexpected. Try again in a moment.");
      }
      if (requestMode === "pull-request" && (!("mode" in data) || data.mode !== "pull-request")) {
        setError("The pull request review could not be completed. Try again later.");
        setStatus("error");
        return;
      }
      setResult(
        requestMode === "pull-request"
          ? data as PullRequestReviewResult
          : data as ReviewResult,
      );
      setRunId((id) => id + 1);
      setStatus("done");
    } catch (e) {
      if (controller.signal.aborted) {
        setStatus("idle");
        return;
      }
      if (requestMode === "pull-request") {
        setError(
          e instanceof TypeError
            ? "Could not reach GitHub or the review service. Check your connection and try again."
            : "The pull request review could not be completed. Try again later.",
        );
      } else {
        const offline = e instanceof TypeError;
        setError(
          offline
            ? "Couldn't reach the server. Check that it's running and you're online, then try again."
            : e instanceof Error ? e.message : "The review couldn't finish. Try again in a moment.",
        );
      }
      setStatus("error");
    } finally {
      if (activeController.current === controller) activeController.current = null;
    }
  }

  function handleCancel() {
    activeController.current?.abort();
  }

  function switchMode(nextMode: ReviewMode) {
    setMode(nextMode);
    setStatus("idle");
    setResult(null);
    setError("");
    setPullRequestFailure(null);
  }

  const buttonLabel = reviewing
    ? "Reviewing…"
    : mode === "pull-request"
      ? canReview ? "Review pull request" : "Enter a pull request URL to start"
      : files.length === 0
        ? "Add files to start"
        : `Review ${files.length} ${files.length === 1 ? "file" : "files"}`;

  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-rule bg-sheet">
        <div className="mx-auto flex max-w-app flex-col gap-1 px-page py-6 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <h1 className="text-display font-bold tracking-tight">React Reviewer</h1>
          <p className="max-w-prose text-sm text-ink/70 sm:text-base">
            Senior-level code review for React and TypeScript files.
          </p>
        </div>
      </header>

      <main className="mx-auto grid grid-cols-1 items-start max-w-app gap-section px-page py-8 sm:py-10 lg:grid-cols-[minmax(18rem,0.78fr)_minmax(0,1.22fr)] lg:gap-12">
        <div className="flex min-w-0 flex-col gap-6 rounded-panel border border-rule bg-sheet p-5 shadow-panel sm:p-6">
          <fieldset disabled={reviewing} className="flex flex-col gap-3">
            <legend className="font-bold">Review input</legend>
            <div className="grid grid-cols-2 rounded-control border border-rule bg-paper p-1">
              <label className={`relative flex min-h-11 cursor-pointer items-center justify-center rounded-control px-3 text-center text-sm font-bold transition-colors duration-200 ${
                mode === "files" ? "bg-sheet text-ink shadow-sm" : "text-ink/70 hover:text-ink"
              }`}>
                <input
                  type="radio"
                  name="review-mode"
                  value="files"
                  checked={mode === "files"}
                  onChange={() => switchMode("files")}
                  className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
                />
                <span className="rounded-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pencil peer-disabled:text-disabled-ink">
                  Files or paste
                </span>
              </label>
              <label className={`relative flex min-h-11 cursor-pointer items-center justify-center rounded-control px-3 text-center text-sm font-bold transition-colors duration-200 ${
                mode === "pull-request" ? "bg-sheet text-ink shadow-sm" : "text-ink/70 hover:text-ink"
              }`}>
                <input
                  type="radio"
                  name="review-mode"
                  value="pull-request"
                  checked={mode === "pull-request"}
                  onChange={() => switchMode("pull-request")}
                  className="peer absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
                />
                <span className="rounded-sm peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pencil peer-disabled:text-disabled-ink">
                  GitHub pull request
                </span>
              </label>
            </div>
          </fieldset>

          {mode === "files" ? (
            <>
              <FilePicker
                files={files}
                onAdd={(added) => setFiles((prev) => mergeFiles(prev, added))}
                onRemove={(path) => setFiles((prev) => prev.filter((f) => f.path !== path))}
                onClear={() => setFiles([])}
                disabled={reviewing}
              />

              <div className="flex flex-col gap-2">
                <label htmlFor="change" className="font-bold">
                  Describe the change <span className="font-normal text-ink/70">(optional)</span>
                </label>
                <p id="change-hint" className="text-sm text-ink/70">
                  What the code is for or what changed. The first line is used as the title.
                </p>
                <textarea
                  id="change"
                  aria-describedby="change-hint"
                  value={change}
                  onChange={(e) => setChange(e.target.value)}
                  maxLength={MAX_CHANGE_CHARS}
                  rows={3}
                  disabled={reviewing}
                  className={field}
                />
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-2">
              <label htmlFor="pull-request-url" className="font-bold">GitHub pull request URL</label>
              <p id="pull-request-url-hint" className="text-sm text-ink/70">
                Enter a public pull request URL in the format https://github.com/owner/repo/pull/123.
              </p>
              <input
                id="pull-request-url"
                type="text"
                inputMode="url"
                autoComplete="url"
                spellCheck={false}
                aria-describedby="pull-request-url-hint"
                value={pullRequestUrl}
                onChange={(e) => setPullRequestUrl(e.target.value)}
                disabled={reviewing}
                className={field}
              />
            </div>
          )}

          <button
            ref={submitButton}
            type="button"
            onClick={handleReview}
            disabled={!canReview}
            className="mt-1 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-control border border-pencil bg-pencil px-4 py-3 font-bold text-white shadow-sm transition-[background-color,border-color,box-shadow,transform] duration-200 ease-out hover:border-ink hover:bg-ink hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil active:translate-y-px disabled:transform-none disabled:cursor-not-allowed disabled:border-rule disabled:bg-disabled disabled:text-disabled-ink disabled:shadow-none motion-reduce:active:translate-y-0"
          >
            {reviewing ? (
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 animate-spin">
                <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="3" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4">
                <path d="M5 12h14m-6-6 6 6-6 6" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
              </svg>
            )}
            <span>{buttonLabel}</span>
          </button>
          {reviewing && (
            <button
              ref={cancelButton}
              type="button"
              onClick={handleCancel}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-control border border-pencil bg-status-notice-surface px-4 py-2.5 font-bold text-pencil transition-colors duration-150 hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil"
            >
              Cancel review
            </button>
          )}
        </div>

        <ReviewOutput
          status={status}
          error={error}
          result={result}
          files={reviewed}
          runId={runId}
          mode={mode}
          pullRequestFailure={pullRequestFailure}
          summaryHeadingRef={summaryHeading}
        />
      </main>
    </div>
  );
}
