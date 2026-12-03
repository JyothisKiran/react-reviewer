import { afterEach, describe, expect, it, vi } from "vitest";
import pullResponse from "./fixtures/github-pull-response.json";
import pullFilesResponse from "./fixtures/github-pull-files-response.json";
import { GitHubApiClient, GitHubApiError, parsePullRequestUrl } from "./github";

const pullRequest = parsePullRequestUrl("https://github.com/acme/parser/pull/17");

if (!pullRequest) throw new Error("Test pull request URL should be valid.");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("parsePullRequestUrl", () => {
  it("accepts the exact HTTPS GitHub pull request path and optional URL suffixes", () => {
    expect(parsePullRequestUrl("https://github.com/acme/parser/pull/17/")).toMatchObject({
      owner: "acme",
      repo: "parser",
      number: 17,
    });
    expect(parsePullRequestUrl("https://github.com/acme/parser/pull/17?tab=files#diff")).toMatchObject({
      owner: "acme",
      repo: "parser",
      number: 17,
    });
  });

  it.each([
    "https://example.com/acme/parser/pull/17",
    "https://github.com.evil.com/acme/parser/pull/17",
    "https://github.com@evil.com/acme/parser/pull/17",
    "http://github.com/acme/parser/pull/17",
    "https://github.com/acme/parser/pull/17/files",
    "https://github.com/acme%2Fother/parser/pull/17",
    `https://github.com/acme/parser/pull/17?x=${"a".repeat(2_050)}`,
  ])("rejects unsafe or unsupported URL %s", (url) => {
    expect(parsePullRequestUrl(url)).toBeNull();
  });

  it("rejects invalid owners, repositories, and pull request numbers", () => {
    expect(parsePullRequestUrl("https://github.com/-acme/parser/pull/17")).toBeNull();
    expect(parsePullRequestUrl("https://github.com/ac--me/parser/pull/17")).toBeNull();
    expect(parsePullRequestUrl(`https://github.com/${"a".repeat(40)}/parser/pull/17`)).toBeNull();
    expect(parsePullRequestUrl("https://github.com/acme/repo%2Fname/pull/17")).toBeNull();
    expect(parsePullRequestUrl("https://github.com/acme/parser/pull/0")).toBeNull();
    expect(parsePullRequestUrl(`https://github.com/acme/parser/pull/${"9".repeat(40)}`)).toBeNull();
    expect(parsePullRequestUrl("https://github.com/acme/parser/commits/17")).toBeNull();
  });
});

describe("GitHubApiClient", () => {
  it("builds API URLs from parsed path parts and uses saved public PR fixtures", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetcher: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      calls.push({ url, init });
      return url.endsWith("/files?per_page=100&page=1")
        ? new Response(JSON.stringify(pullFilesResponse), {
            headers: { "Content-Type": "application/json" },
          })
        : new Response(JSON.stringify(pullResponse), {
            headers: { "Content-Type": "application/json" },
          });
    });
    const client = new GitHubApiClient({ fetch: fetcher, token: "read-only-token" });

    await expect(client.getPullRequest(pullRequest)).resolves.toMatchObject({
      title: "Handle empty input",
      body: "Reject empty input before parsing.",
      headSha: "0123456789abcdef0123456789abcdef01234567",
      files: pullFilesResponse,
      truncated: false,
    });
    expect(calls.map(({ url }) => url)).toEqual([
      "https://api.github.com/repos/acme/parser/pulls/17",
      "https://api.github.com/repos/acme/parser/pulls/17/files?per_page=100&page=1",
    ]);
    expect(new Headers(calls[0].init?.headers).get("Authorization")).toBe("Bearer read-only-token");
    expect(new Headers(calls[0].init?.headers).get("X-GitHub-Api-Version")).toBe("2026-03-10");
    expect(calls[0].init?.redirect).toBe("error");
    expect(calls.every(({ url }) => new URL(url).origin === "https://api.github.com")).toBe(true);
  });

  it("does not send a token when none is configured", async () => {
    vi.stubEnv("GITHUB_TOKEN", "");
    const fetcher: typeof fetch = vi.fn(async (input) =>
      String(input).endsWith("/files?per_page=100&page=1")
        ? new Response(JSON.stringify(pullFilesResponse))
        : new Response(JSON.stringify(pullResponse)),
    );
    const client = new GitHubApiClient({ fetch: fetcher });

    await client.getPullRequest(pullRequest);

    expect(new Headers(vi.mocked(fetcher).mock.calls[0][1]?.headers).has("Authorization")).toBe(false);
  });

  it("rejects private pull requests even when the token can read them", async () => {
    const fetcher: typeof fetch = vi.fn(async () => new Response(JSON.stringify({
      ...pullResponse,
      base: { repo: { private: true } },
    })));
    const client = new GitHubApiClient({ fetch: fetcher, token: "read-only-token" });

    await expect(client.getPullRequest(pullRequest)).rejects.toMatchObject({
      code: "not-found",
      status: 404,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("follows Link pagination but stops after three 100-file pages and reports truncation", async () => {
    const calls: string[] = [];
    const fetcher: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith("/pulls/17")) {
        return new Response(JSON.stringify(pullResponse));
      }
      return new Response(JSON.stringify(Array.from({ length: 100 }, (_, index) => ({
        filename: `src/file-${calls.length}-${index}.ts`,
        status: "modified",
      }))), {
        headers: {
          Link: '<https://example.com/untrusted?page=next>; rel="next"',
        },
      });
    });
    const client = new GitHubApiClient({ fetch: fetcher });

    const result = await client.getPullRequest(pullRequest);

    expect(calls).toHaveLength(4);
    expect(calls.slice(1).map((url) => new URL(url).searchParams.get("page"))).toEqual(["1", "2", "3"]);
    expect(result.files).toHaveLength(300);
    expect(result.truncated).toBe(true);
  });

  it("rejects non-public PRs, rate limits, and network failures without exposing response bodies", async () => {
    const privateClient = new GitHubApiClient({
      fetch: vi.fn(async () => new Response(JSON.stringify({
        ...pullResponse,
        base: { repo: { private: true } },
      }))),
    });
    await expect(privateClient.getPullRequest(pullRequest)).rejects.toBeInstanceOf(GitHubApiError);

    const rateLimitedClient = new GitHubApiClient({
      fetch: vi.fn(async () => new Response("sensitive raw response", {
        status: 429,
        headers: { "Retry-After": "30" },
      })),
    });
    await expect(rateLimitedClient.getPullRequest(pullRequest)).rejects.toMatchObject({
      code: "rate-limited",
      status: 429,
      retryAfter: "30",
      message: "Unable to load this public GitHub pull request.",
    });

    const forbiddenClient = new GitHubApiClient({
      fetch: vi.fn(async () => new Response("sensitive raw response", { status: 403 })),
    });
    await expect(forbiddenClient.getPullRequest(pullRequest)).rejects.toMatchObject({
      code: "rate-limited",
      status: 403,
      message: "Unable to load this public GitHub pull request.",
    });

    const networkClient = new GitHubApiClient({
      fetch: vi.fn(async () => {
        throw new Error("private network detail");
      }),
    });
    await expect(networkClient.getPullRequest(pullRequest)).rejects.toMatchObject({
      code: "network",
      message: "Unable to load this public GitHub pull request.",
    });
  });

  it("aborts timed-out GitHub requests", async () => {
    const fetcher: typeof fetch = vi.fn(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        }),
    );
    const client = new GitHubApiClient({ fetch: fetcher, timeoutMs: 1 });

    await expect(client.getPullRequest(pullRequest)).rejects.toMatchObject({ code: "timeout" });
  });

  it("passes caller cancellation through to the active GitHub request", async () => {
    const fetcher: typeof fetch = vi.fn(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        }),
    );
    const client = new GitHubApiClient({ fetch: fetcher });
    const controller = new AbortController();
    const request = client.getPullRequest(pullRequest, controller.signal);
    controller.abort(new Error("review cancelled"));

    await expect(request).rejects.toThrow("review cancelled");
  });
});
