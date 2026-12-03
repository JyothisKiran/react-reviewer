import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GitHubApiError, type GitHubClient, type GitHubPullRequest } from "./github";

const FAKE_GITHUB_MARKER = "REACT_REVIEWER_E2E_FAKE_GITHUB_91CB473A6D82";
const CANCEL_PR_NUMBERS = new Set([105, 106]);
const ABORT_STARTED_MARKER = join(tmpdir(), "react-reviewer-e2e-pr-abort.started");
const ABORT_OBSERVED_MARKER = join(tmpdir(), "react-reviewer-e2e-pr-abort.abort");

const abortObserved = new Set<number>();

export function createFakeGitHubClient(): GitHubClient {
  return {
    async getPullRequest(reference, signal) {
      console.info(`[${FAKE_GITHUB_MARKER}] PR fixture ${reference.number}`);

      if (reference.number === 104) {
        const fixture = readFixture<{ status: number; retryAfter: string }>("e2e-github-pr-rate-limit.json");
        throw new GitHubApiError("rate-limited", {
          status: fixture.status,
          retryAfter: fixture.retryAfter,
        });
      }
      if (reference.number === 103) {
        const privateFixture = readFixture<{ private: boolean }>("e2e-github-pr-private.json");
        if (privateFixture.private) throw new GitHubApiError("not-found", { status: 404 });
      }
      if (CANCEL_PR_NUMBERS.has(reference.number) && !abortObserved.has(reference.number)) {
        await waitForAbort(signal, reference.number);
      }

      const fixtureName =
        reference.number === 101
          ? "e2e-github-pr-skipped.json"
          : reference.number === 102
            ? "e2e-github-pr-truncated.json"
            : CANCEL_PR_NUMBERS.has(reference.number)
              ? "e2e-github-pr-normal.json"
              : "e2e-github-pr-normal.json";
      return readFixture<GitHubPullRequest>(fixtureName);
    },
  };
}

function readFixture<T>(filename: string): T {
  const path = join(process.cwd(), "lib", "review", "fixtures", filename);
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function waitForAbort(signal: AbortSignal | undefined, pullRequestNumber: number): Promise<never> {
  return new Promise((_, reject) => {
    if (!signal) {
      reject(new Error("The E2E fake GitHub client requires an abort signal."));
      return;
    }

    writeFileSync(ABORT_STARTED_MARKER, "started");
    const rejectOnAbort = () => {
      abortObserved.add(pullRequestNumber);
      writeFileSync(ABORT_OBSERVED_MARKER, "aborted");
      reject(signal.reason ?? new DOMException("The PR request was cancelled.", "AbortError"));
    };
    if (signal.aborted) {
      rejectOnAbort();
      return;
    }
    signal.addEventListener("abort", rejectOnAbort, { once: true });
  });
}
