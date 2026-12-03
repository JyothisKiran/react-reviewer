import { MAX_CHANGE_CHARS, MAX_FILES, MAX_TOTAL_CHARS, totalChars, type SourceFile } from "@/lib/files";
import {
  GitHubApiClient,
  GitHubApiError,
  parsePullRequestUrl,
  PullRequestReviewError,
  ReviewError,
  reviewFiles,
  reviewPullRequest,
  type GitHubApiErrorCode,
  type PullRequestReviewOptions,
  type ReviewErrorCode,
} from "@/lib/review";
import { getClientIp, reviewRateLimiter } from "@/lib/review/rate-limit";

// Must stay above REVIEW_TIMEOUT_MS in lib/review/config.ts, which bounds every Gemini
// call, retry and wait. route.test.ts checks this.
export const maxDuration = 120;
export const MAX_REQUEST_BODY_BYTES = 1.5 * 1024 * 1024;
const RATE_LIMIT_MESSAGE = "Too many review requests. Please wait before trying again.";
const INVALID_JSON_MESSAGE = "The request body must be valid JSON.";
const OVERSIZED_BODY_MESSAGE = "The request body is too large. Keep the review within the 200,000-character file-content limit.";
const INVALID_PULL_REQUEST_URL_MESSAGE = "Enter a public GitHub pull request URL in the supported format.";
const MIXED_INPUT_MESSAGE = "Submit either files or a GitHub pull request URL, not both.";

type InputProblem = { status: 400 | 413; error: string };

function checkFiles(files: unknown): InputProblem | null {
  if (!Array.isArray(files) || files.length === 0) return { status: 400, error: "Add at least one file to review." };
  if (files.length > MAX_FILES) return { status: 400, error: `You can review up to ${MAX_FILES} files at a time.` };
  const readable = files.every((f) => typeof f?.path === "string" && typeof f?.content === "string");
  if (!readable) return { status: 400, error: "Some files couldn't be read. Remove them and try again." };
  if (totalChars(files) > MAX_TOTAL_CHARS) {
    return { status: 413, error: "These files are too large to review together. Remove a few and try again." };
  }
  return null;
}

function checkChange(change: unknown): InputProblem | null {
  if (change === undefined || change === null) return null;
  if (typeof change !== "string") {
    return { status: 400, error: "The change description couldn't be read. Clear it and try again." };
  }
  if (change.length > MAX_CHANGE_CHARS) {
    return {
      status: 400,
      error: `Shorten the change description to ${MAX_CHANGE_CHARS.toLocaleString("en")} characters or fewer.`,
    };
  }
  return null;
}

type JsonBodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413; error: string };

async function readJsonBody(request: Request): Promise<JsonBodyResult> {
  const contentLength = request.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > MAX_REQUEST_BODY_BYTES) {
    return { ok: false, status: 413, error: OVERSIZED_BODY_MESSAGE };
  }

  if (!request.body) return { ok: false, status: 400, error: INVALID_JSON_MESSAGE };

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > MAX_REQUEST_BODY_BYTES) {
        return { ok: false, status: 413, error: OVERSIZED_BODY_MESSAGE };
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, error: INVALID_JSON_MESSAGE };
  } finally {
    reader.releaseLock();
  }
}

function isE2EDevServer() {
  return process.env.NODE_ENV === "development" && process.env.E2E_FAKE_GEMINI === "1";
}

function isE2EFakeGitHubEnabled() {
  return process.env.NODE_ENV === "development" && process.env.E2E_FAKE_GITHUB === "1";
}

const FAILURES: Record<ReviewErrorCode, { status: number; message: (e: ReviewError) => string }> = {
  "missing-api-key": {
    status: 500,
    message: () => "The server has no Gemini API key configured. Set GEMINI_API_KEY in the host environment, then try again.",
  },
  "quota-exhausted": {
    status: 429,
    message: () => "This Gemini API key has used up its quota for now. Try again after the quota resets, or use a key with a higher limit.",
  },
  "rate-limited": {
    status: 429,
    message: (e) =>
      `Gemini is limiting requests right now. Wait ${e.retryAfterSeconds ? `about ${e.retryAfterSeconds} seconds` : "a minute"}, then try again.`,
  },
  unavailable: { status: 503, message: () => "Gemini isn't responding right now. Try again in a minute." },
  rejected: {
    status: 502,
    message: (e) =>
      e.status === 401 || e.status === 403
        ? "Gemini rejected the API key. Check GEMINI_API_KEY in the host environment, then try again."
        : "Gemini rejected the request. Check the server terminal for details.",
  },
  "invalid-output": {
    status: 502,
    message: () => "Gemini sent back a review that couldn't be read, even after a retry. Try again, or review fewer files at once.",
  },
  timeout: { status: 504, message: () => "The review took too long. Try again, or review fewer files at once." },
};

const GITHUB_FAILURES: Record<GitHubApiErrorCode, { status: number; message: string }> = {
  "not-found": { status: 404, message: "That public GitHub pull request could not be found." },
  "rate-limited": { status: 429, message: "GitHub is rate limiting requests. Please try again later." },
  unavailable: { status: 503, message: "GitHub is temporarily unavailable. Try again in a minute." },
  network: { status: 503, message: "Could not reach GitHub. Check the connection and try again." },
  timeout: { status: 504, message: "GitHub took too long to respond. Try again in a moment." },
  "invalid-response": { status: 502, message: "GitHub returned data that could not be reviewed. Try again later." },
  rejected: { status: 502, message: "GitHub could not provide this pull request. Try again later." },
};

function safeRetryAfter(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d{1,10}$/.test(trimmed)) return trimmed;
  const timestamp = Date.parse(trimmed);
  return Number.isNaN(timestamp) ? undefined : new Date(timestamp).toUTCString();
}

function githubErrorResponse(error: GitHubApiError): Response {
  console.error(`[review] github ${error.code}`);
  const failure = GITHUB_FAILURES[error.code];
  const retryAfter = error.code === "rate-limited" ? safeRetryAfter(error.retryAfter) : undefined;
  return Response.json(
    { error: failure.message },
    {
      status: failure.status,
      ...(retryAfter ? { headers: { "Retry-After": retryAfter } } : {}),
    },
  );
}

export async function POST(request: Request) {
  if (request.signal.aborted) return new Response(null, { status: 204 });

  const e2eDevServer = isE2EDevServer();
  if (!e2eDevServer) {
    const limit = reviewRateLimiter.consume(getClientIp(request));
    if (!limit.allowed) {
      return Response.json(
        { error: RATE_LIMIT_MESSAGE },
        { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil(limit.retryAfterSeconds))) } },
      );
    }
  }

  const bodyResult = await readJsonBody(request);
  if (request.signal.aborted) return new Response(null, { status: 204 });
  if (!bodyResult.ok) return Response.json({ error: bodyResult.error }, { status: bodyResult.status });

  const body = bodyResult.value;
  const bodyRecord =
    body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined;
  const hasPullRequestUrl = bodyRecord !== undefined && Object.hasOwn(bodyRecord, "pullRequestUrl");
  if (hasPullRequestUrl) {
    if (Object.hasOwn(bodyRecord, "files")) {
      return Response.json({ error: MIXED_INPUT_MESSAGE }, { status: 400 });
    }

    const reference = parsePullRequestUrl(bodyRecord.pullRequestUrl);
    if (!reference) {
      return Response.json({ error: INVALID_PULL_REQUEST_URL_MESSAGE }, { status: 400 });
    }

    try {
      const options: PullRequestReviewOptions = {
        github: new GitHubApiClient(),
        signal: request.signal,
      };
      if (isE2EFakeGitHubEnabled()) {
        const { createFakeGitHubClient } = await import("@/lib/review/e2e-github");
        options.github = createFakeGitHubClient();
      }
      if (e2eDevServer) {
        const { createFakeGeminiClient } = await import("@/lib/review/e2e-fake");
        options.gemini = { client: createFakeGeminiClient() };
      }
      const result = await reviewPullRequest(reference, options);
      if (request.signal.aborted) return new Response(null, { status: 204 });

      console.info(
        `[review] GitHub PR ${reference.owner}/${reference.repo}#${reference.number}, ` +
          `${result.review.findings.length} finding(s) kept, ${result.dropped.length} dropped, ` +
          `${result.skippedFiles.length} file(s) skipped, ${result.meta.calls} call(s), ` +
          `${result.meta.latencyMs} ms, ${result.meta.modelVersion ?? result.meta.model}`,
      );
      return Response.json(result);
    } catch (error) {
      if (request.signal.aborted) return new Response(null, { status: 204 });
      if (error instanceof GitHubApiError) return githubErrorResponse(error);
      if (error instanceof PullRequestReviewError) {
        return Response.json(
          {
            error: error.message,
            skippedFiles: error.skippedFiles,
            notices: error.notices,
            truncated: error.truncated,
          },
          { status: 422 },
        );
      }
      if (error instanceof ReviewError) {
        console.error(`[review] ${error.code}`);
        const failure = FAILURES[error.code];
        return Response.json({ error: failure.message(error) }, { status: failure.status });
      }
      console.error("[review] unexpected GitHub PR review error");
      return Response.json({ error: "The pull request review could not be completed. Try again later." }, { status: 500 });
    }
  }

  const files: unknown = bodyRecord?.files;
  const change: unknown = bodyRecord?.change;

  const problem = checkFiles(files) ?? checkChange(change);
  if (problem) return Response.json({ error: problem.error }, { status: problem.status });

  const sources = (files as SourceFile[]).map(({ path, content }) => ({ path, content }));
  try {
    const options: Parameters<typeof reviewFiles>[1] = {
      change: change as string | undefined,
      signal: request.signal,
    };
    if (e2eDevServer) {
      const { createFakeGeminiClient } = await import("@/lib/review/e2e-fake");
      options.gemini = { client: createFakeGeminiClient() };
    }
    const result = await reviewFiles(sources, options);
    if (request.signal.aborted) return new Response(null, { status: 204 });

    const { meta, dropped } = result;
    console.info(
      `[review] ${sources.length} file(s), ${result.review.findings.length} finding(s) kept, ${dropped.length} dropped ` +
        `(${dropped.map((d) => d.reason).join(", ") || "none"}), ${result.linter.findings.length} linter finding(s), ` +
        `${result.linter.diagnostics.length} lint diagnostic(s), ${meta.lintLatencyMs} ms lint, ` +
        `${meta.calls} call(s), ${meta.latencyMs} ms, ${meta.modelVersion ?? meta.model}`,
    );
    return Response.json(result);
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: 204 });

    if (error instanceof ReviewError) {
      console.error(`[review] ${error.code}`);
      const failure = FAILURES[error.code];
      return Response.json({ error: failure.message(error) }, { status: failure.status });
    }
    console.error("[review] unexpected error");
    return Response.json({ error: "Something went wrong on the server. Check the server terminal, then try again." }, { status: 500 });
  }
}
