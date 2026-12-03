import { afterEach, describe, expect, it, vi } from "vitest";
import { REVIEW_TIMEOUT_MS } from "@/lib/review/config";
import {
  GitHubApiClient,
  GitHubApiError,
  parsePullRequestUrl,
  PullRequestReviewError,
  ReviewError,
  reviewFiles,
  reviewPullRequest,
  type PullRequestReviewResult,
  type ReviewResult,
} from "@/lib/review";
import { maxDuration, MAX_REQUEST_BODY_BYTES, POST } from "./route";

vi.mock("@/lib/review", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/review")>()),
  reviewFiles: vi.fn(),
  reviewPullRequest: vi.fn(),
}));

const mockedReview = vi.mocked(reviewFiles);
const mockedPullRequestReview = vi.mocked(reviewPullRequest);
let ipSequence = 0;
const infoLog = vi.spyOn(console, "info").mockImplementation(() => {});
const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

function post(body: unknown, clientIp?: string) {
  const ip = clientIp ?? `198.51.100.${++ipSequence}`;
  return POST(new Request("http://localhost/api/review", {
    method: "POST",
    headers: { "x-forwarded-for": ip },
    body: JSON.stringify(body),
  }));
}

function postPullRequest(pullRequestUrl: string, clientIp?: string) {
  return post({ pullRequestUrl }, clientIp);
}

function postRaw(body: string, clientIp?: string) {
  const headers = clientIp ? { "x-forwarded-for": clientIp } : undefined;
  return POST(new Request("http://localhost/api/review", { method: "POST", headers, body }));
}

const file = { path: "src/a.ts", content: "const a = 1;" };

const result: ReviewResult = {
  review: { summary: "s", rating: "good", readiness: "ready", strengths: [], assumptions: [], findings: [] },
  dropped: [],
  meta: { model: "m", promptVersion: "review.v1", latencyMs: 1, calls: 1, validationRetries: 0, lintLatencyMs: 0 },
  linter: { findings: [], diagnostics: [], latencyMs: 0 },
};

const pullRequestResult: PullRequestReviewResult = {
  ...result,
  linter: { enabled: false, findings: [], diagnostics: [], latencyMs: 0 },
  mode: "pull-request",
  pullRequest: {
    owner: "acme",
    repo: "parser",
    number: 17,
    headSha: "0123456789abcdef0123456789abcdef01234567",
  },
  skippedFiles: [],
  notices: [],
  truncated: false,
};

describe("POST /api/review", () => {
  afterEach(() => {
    mockedReview.mockReset();
    mockedPullRequestReview.mockReset();
    vi.unstubAllEnvs();
  });
  it("leaves time for the response after the review's own deadline", () => {
    expect(maxDuration * 1000).toBeGreaterThan(REVIEW_TIMEOUT_MS);
  });

  it("returns the review as JSON", async () => {
    mockedReview.mockResolvedValue(result);
    const res = await post({ files: [file], change: "Add a" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);
    expect(mockedReview).toHaveBeenCalledWith([file], { change: "Add a", signal: expect.any(AbortSignal) });
  });

  it("accepts a strict PR URL and returns the linter-disabled result", async () => {
    mockedPullRequestReview.mockResolvedValue(pullRequestResult);
    const url = "https://github.com/acme/parser/pull/17";
    const response = await postPullRequest(url);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      mode: "pull-request",
      linter: { enabled: false },
      pullRequest: pullRequestResult.pullRequest,
    });
    expect(mockedPullRequestReview).toHaveBeenCalledWith(
      parsePullRequestUrl(url),
      { github: expect.any(GitHubApiClient), signal: expect.any(AbortSignal) },
    );
  });

  it("rejects malformed or mixed PR input before starting a review", async () => {
    const invalid = await postPullRequest("https://github.com.evil.com/acme/parser/pull/17");
    const mixed = await post({ pullRequestUrl: "https://github.com/acme/parser/pull/17", files: [file] });

    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error).toBe("Enter a public GitHub pull request URL in the supported format.");
    expect(mixed.status).toBe(400);
    expect((await mixed.json()).error).toBe("Submit either files or a GitHub pull request URL, not both.");
    expect(mockedPullRequestReview).not.toHaveBeenCalled();
  });

  it("applies the request body byte cap to PR requests", async () => {
    const body = JSON.stringify({ pullRequestUrl: `https://github.com/${"a".repeat(MAX_REQUEST_BODY_BYTES)}` });
    const response = await POST(new Request("http://localhost/api/review", { method: "POST", body }));

    expect(response.status).toBe(413);
    expect((await response.json()).error).toContain("request body is too large");
    expect(mockedPullRequestReview).not.toHaveBeenCalled();
  });

  it("counts PR requests against the existing per-IP limit", async () => {
    mockedPullRequestReview.mockResolvedValue(pullRequestResult);
    const ip = "198.51.100.221";

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await postPullRequest("https://github.com/acme/parser/pull/17", ip)).status).toBe(200);
    }
    const response = await postPullRequest("https://github.com/acme/parser/pull/17", ip);

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("600");
    expect(mockedPullRequestReview).toHaveBeenCalledTimes(10);
  });

  it.each([
    [new GitHubApiError("not-found"), 404, "could not be found"],
    [new GitHubApiError("rate-limited", { status: 403, retryAfter: "30" }), 429, "rate limiting"],
    [new GitHubApiError("rate-limited", { status: 429 }), 429, "rate limiting"],
    [new GitHubApiError("network"), 503, "Could not reach GitHub"],
    [new GitHubApiError("timeout"), 504, "too long to respond"],
  ])("maps GitHub failures to allowlisted responses %#", async (error, status, message) => {
    mockedPullRequestReview.mockRejectedValue(error);

    const response = await postPullRequest("https://github.com/acme/parser/pull/17");

    expect(response.status).toBe(status);
    expect((await response.json()).error).toContain(message);
    if (error instanceof GitHubApiError && error.retryAfter) {
      expect(response.headers.get("Retry-After")).toBe(error.retryAfter);
    }
  });

  it("does not return or log raw GitHub errors or the configured token", async () => {
    const markers = ["FAKE_RAW_GITHUB_RESPONSE_DO_NOT_LEAK", "FAKE_GITHUB_TOKEN_DO_NOT_LEAK"];
    vi.stubEnv("GITHUB_TOKEN", markers[1]);
    infoLog.mockClear();
    errorLog.mockClear();
    mockedPullRequestReview.mockRejectedValue(new Error(markers.join("\n")));

    const response = await postPullRequest("https://github.com/acme/parser/pull/17");
    const body = await response.text();
    const logs = JSON.stringify([...infoLog.mock.calls, ...errorLog.mock.calls]);

    expect(response.status).toBe(500);
    for (const marker of markers) {
      expect(body).not.toContain(marker);
      expect(logs).not.toContain(marker);
    }
  });

  it("returns skipped-file details when a public PR has no reviewable lines", async () => {
    mockedPullRequestReview.mockRejectedValue(
      new PullRequestReviewError([{ path: "package-lock.json", reason: "Lock files are skipped." }], [], false),
    );

    const response = await postPullRequest("https://github.com/acme/parser/pull/17");

    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: "No reviewable added lines were found in this pull request.",
      skippedFiles: [{ path: "package-lock.json", reason: "Lock files are skipped." }],
    });
  });

  it("passes only path and content to the pipeline", async () => {
    mockedReview.mockResolvedValue(result);
    await post({ files: [{ ...file, extra: "x" }] });
    expect(mockedReview).toHaveBeenCalledWith([file], { change: undefined, signal: expect.any(AbortSignal) });
  });

  it("passes request cancellation through and returns quietly when the client aborts", async () => {
    const controller = new AbortController();
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    mockedReview.mockImplementation((_files, options) => new Promise<ReviewResult>((_resolve, reject) => {
      markStarted();
      options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true });
    }));
    const request = new Request("http://localhost/api/review", {
      method: "POST",
      body: JSON.stringify({ files: [file] }),
      signal: controller.signal,
    });

    const responsePromise = POST(request);
    await started;
    controller.abort();
    const response = await responsePromise;

    expect(response.status).toBe(204);
    expect(mockedReview).toHaveBeenCalledWith([file], { change: undefined, signal: request.signal });
  });

  it.each([
    [{}, "Add at least one file"],
    [{ files: [{ path: "a.ts" }] }, "couldn't be read"],
    [{ files: [file], change: 42 }, "change description couldn't be read"],
    [{ files: [file], change: "x".repeat(2_001) }, "2,000 characters"],
  ])("rejects bad input %#", async (body, message) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain(message);
    expect(mockedReview).not.toHaveBeenCalled();
  });

  it("rejects a request exceeding the streaming byte cap without Content-Length", async () => {
    const body = JSON.stringify({ files: [{ path: "a.ts", content: "x".repeat(MAX_REQUEST_BODY_BYTES) }] });
    const request = new Request("http://localhost/api/review", { method: "POST", body });
    expect(request.headers.has("content-length")).toBe(false);

    const res = await POST(request);
    expect(res.status).toBe(413);
    expect((await res.json()).error).toContain("request body is too large");
    expect(mockedReview).not.toHaveBeenCalled();
  });

  it("rejects file content above the 200,000-character limit", async () => {
    const res = await post({ files: [{ path: "a.ts", content: "x".repeat(200_001) }] });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toContain("too large to review together");
    expect(mockedReview).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON with a generic client error", async () => {
    const res = await postRaw("{ malformed: SECRET_MODEL_OUTPUT }");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("The request body must be valid JSON.");
    expect(mockedReview).not.toHaveBeenCalled();
  });

  it("shares a safe fallback rate-limit bucket when the trusted IP header is missing", async () => {
    mockedReview.mockResolvedValue(result);
    const res = await postRaw(JSON.stringify({ files: [file] }));
    expect(res.status).toBe(200);
    expect(mockedReview).toHaveBeenCalledOnce();
  });

  it("returns a generic 429 with Retry-After after the per-IP limit", async () => {
    mockedReview.mockResolvedValue(result);
    const clientIp = "198.51.100.220";
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await post({ files: [file] }, clientIp)).status).toBe(200);
    }

    const res = await post({ files: [file] }, clientIp);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("600");
    expect((await res.json()).error).toBe("Too many review requests. Please wait before trying again.");
    expect(mockedReview).toHaveBeenCalledTimes(10);
  });

  it.each([
    [new ReviewError("quota-exhausted", "x", { status: 429 }), 429, "used up its quota"],
    [new ReviewError("rate-limited", "x", { status: 429, retryAfterSeconds: 30 }), 429, "about 30 seconds"],
    [new ReviewError("rejected", "x", { status: 403 }), 502, "rejected the API key"],
    [new ReviewError("missing-api-key", "x"), 500, "Set GEMINI_API_KEY"],
    [new ReviewError("timeout", "x"), 504, "took too long"],
    [new Error("bug"), 500, "Something went wrong"],
  ])("explains failures and what to do next %#", async (error, status, message) => {
    mockedReview.mockRejectedValue(error);
    const res = await post({ files: [file] });
    expect(res.status).toBe(status);
    expect((await res.json()).error).toContain(message);
  });

  it("never returns credentials, stacks, or raw model output in error bodies", async () => {
    const markers = ["FAKE_API_KEY_DO_NOT_LEAK", "FAKE_STACK_TRACE_DO_NOT_LEAK", "FAKE_RAW_MODEL_OUTPUT_DO_NOT_LEAK"];
    mockedReview.mockRejectedValue(new Error(markers.join("\n")));
    const response = await post({ files: [file] });
    const errorBody = await response.text();

    expect(response.status).toBe(500);
    for (const marker of markers) expect(errorBody).not.toContain(marker);
  });

  it("does not return provider error details in error bodies", async () => {
    const markers = ["FAKE_API_KEY_DO_NOT_LEAK", "FAKE_STACK_TRACE_DO_NOT_LEAK", "FAKE_RAW_MODEL_OUTPUT_DO_NOT_LEAK"];
    mockedReview.mockRejectedValue(new ReviewError("rejected", markers.join("\n"), { status: 500 }));
    const response = await post({ files: [file] });
    const errorBody = await response.text();

    expect(response.status).toBe(502);
    for (const marker of markers) expect(errorBody).not.toContain(marker);
  });
});
