"use client";

import { useRef, useState } from "react";
import { FilePicker } from "@/components/FilePicker";
import { ReviewOutput, type ReviewStatus } from "@/components/ReviewOutput";
import { MAX_CHANGE_CHARS, MAX_FILES, MAX_TOTAL_CHARS, mergeFiles, totalChars, type SourceFile } from "@/lib/files";
import type { PullRequestReviewResult, ReviewResult, SkippedPullRequestFile } from "@/lib/review";

const field =
  "w-full rounded-md border border-rule bg-sheet px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-pencil";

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

  const reviewing = status === "reviewing";
  const withinLimits = files.length <= MAX_FILES && totalChars(files) <= MAX_TOTAL_CHARS;
  const canReview = !reviewing && (
    mode === "files"
      ? files.length > 0 && withinLimits
      : pullRequestUrl.trim().length > 0
  );

  async function handleReview() {
    if (activeController.current) return;
    const controller = new AbortController();
    activeController.current = controller;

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

      <main className="mx-auto grid max-w-app gap-section px-page py-8 sm:py-10 lg:grid-cols-[minmax(18rem,0.78fr)_minmax(0,1.22fr)] lg:gap-12">
        <div className="flex flex-col gap-6">
          <fieldset disabled={reviewing} className="flex flex-wrap gap-x-5 gap-y-2">
            <legend className="mb-2 font-bold">Review input</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="review-mode"
                value="files"
                checked={mode === "files"}
                onChange={() => switchMode("files")}
                className="h-4 w-4 accent-pencil focus-visible:outline-2 focus-visible:outline-pencil"
              />
              Files or paste
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="review-mode"
                value="pull-request"
                checked={mode === "pull-request"}
                onChange={() => switchMode("pull-request")}
                className="h-4 w-4 accent-pencil focus-visible:outline-2 focus-visible:outline-pencil"
              />
              GitHub pull request
            </label>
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

              <div className="flex flex-col gap-1.5">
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
            <div className="flex flex-col gap-1.5">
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
            type="button"
            onClick={handleReview}
            disabled={!canReview}
            className="rounded-md bg-pencil px-4 py-3 font-bold text-white hover:bg-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil disabled:cursor-not-allowed disabled:opacity-50"
          >
            {buttonLabel}
          </button>
          {reviewing && (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-md border border-rule bg-sheet px-4 py-3 font-bold hover:border-pencil focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil"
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
        />
      </main>
    </div>
  );
}
