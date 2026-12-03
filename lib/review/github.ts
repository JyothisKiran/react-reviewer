const MAX_PULL_REQUEST_URL_LENGTH = 2_048;
const MAX_OWNER_LENGTH = 39;
const MAX_REPOSITORY_LENGTH = 100;
const FILES_PER_PAGE = 100;
const MAX_FILE_PAGES = 3;
const REQUEST_TIMEOUT_MS = 10_000;
const GITHUB_API_VERSION = "2026-03-10";
const GITHUB_API_ORIGIN = "https://api.github.com";
const FILE_STATUSES = ["added", "removed", "modified", "renamed", "copied", "changed", "unchanged"] as const;

const OWNER_PATTERN = /^(?!.*--)[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPOSITORY_PATTERN = /^[A-Za-z0-9._-]+$/;
const PULL_REQUEST_PATH_PATTERN = /^\/([^/]+)\/([^/]+)\/pull\/([1-9]\d*)\/?$/;

const pullRequestReferenceBrand: unique symbol = Symbol("PullRequestReference");

export type PullRequestReference = {
  owner: string;
  repo: string;
  number: number;
  readonly [pullRequestReferenceBrand]: true;
};

export function parsePullRequestUrl(input: unknown): PullRequestReference | null {
  if (
    typeof input !== "string" ||
    input.length === 0 ||
    input.length > MAX_PULL_REQUEST_URL_LENGTH ||
    !/^https:\/\/github\.com\//i.test(input) ||
    /[\u0000-\u0020\u007f]/.test(input)
  ) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (
    url.origin !== "https://github.com" ||
    url.hostname !== "github.com" ||
    url.username !== "" ||
    url.password !== "" ||
    url.port !== "" ||
    url.pathname.includes("%")
  ) {
    return null;
  }

  const match = PULL_REQUEST_PATH_PATTERN.exec(url.pathname);
  if (!match) return null;

  const [, owner, repo, numberText] = match;
  const number = Number(numberText);
  if (
    owner.length > MAX_OWNER_LENGTH ||
    !OWNER_PATTERN.test(owner) ||
    repo.length > MAX_REPOSITORY_LENGTH ||
    !REPOSITORY_PATTERN.test(repo) ||
    !Number.isSafeInteger(number) ||
    number <= 0
  ) {
    return null;
  }

  return { owner, repo, number, [pullRequestReferenceBrand]: true };
}

export type GitHubPullRequestFile = {
  filename: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  patch?: string;
  previous_filename?: string;
};

export type GitHubPullRequest = {
  title: string;
  body: string | null;
  headSha: string;
  files: GitHubPullRequestFile[];
  truncated: boolean;
};

export type GitHubClient = {
  getPullRequest(reference: PullRequestReference, signal?: AbortSignal): Promise<GitHubPullRequest>;
};

export type GitHubApiErrorCode =
  | "not-found"
  | "rate-limited"
  | "unavailable"
  | "network"
  | "timeout"
  | "invalid-response"
  | "rejected";

export class GitHubApiError extends Error {
  readonly code: GitHubApiErrorCode;
  readonly status?: number;
  readonly retryAfter?: string;

  constructor(
    code: GitHubApiErrorCode,
    details: { status?: number; retryAfter?: string } = {},
  ) {
    super("Unable to load this public GitHub pull request.");
    this.name = "GitHubApiError";
    this.code = code;
    this.status = details.status;
    this.retryAfter = details.retryAfter;
  }
}

export type GitHubApiClientOptions = {
  fetch?: typeof fetch;
  token?: string;
  timeoutMs?: number;
};

type GitHubApiResponse<T> = {
  data: T;
  link: string | null;
};

export class GitHubApiClient implements GitHubClient {
  private readonly fetcher: typeof fetch;
  private readonly token: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: GitHubApiClientOptions = {}) {
    this.fetcher = options.fetch ?? fetch;
    this.token = ("token" in options ? options.token : process.env.GITHUB_TOKEN)?.trim() || undefined;
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) {
      throw new RangeError("GitHub request timeout must be a positive number.");
    }
  }

  async getPullRequest(reference: PullRequestReference, signal?: AbortSignal): Promise<GitHubPullRequest> {
    const pullRequestUrl =
      `${GITHUB_API_ORIGIN}/repos/${encodeURIComponent(reference.owner)}` +
      `/${encodeURIComponent(reference.repo)}/pulls/${reference.number}`;
    const pullRequestResponse = await this.request<unknown>(pullRequestUrl, signal);
    const pullRequest = parsePullRequestResponse(pullRequestResponse.data);
    if (!pullRequest) throw new GitHubApiError("invalid-response");
    if (pullRequest.isPrivate) {
      throw new GitHubApiError("not-found", { status: 404 });
    }

    const files: GitHubPullRequestFile[] = [];
    let truncated = false;
    for (let page = 1; page <= MAX_FILE_PAGES; page++) {
      const filesUrl =
        `${GITHUB_API_ORIGIN}/repos/${encodeURIComponent(reference.owner)}` +
        `/${encodeURIComponent(reference.repo)}/pulls/${reference.number}/files` +
        `?per_page=${FILES_PER_PAGE}&page=${page}`;
      const response = await this.request<unknown>(filesUrl, signal);
      if (!Array.isArray(response.data)) throw new GitHubApiError("invalid-response");

      const parsedFiles: GitHubPullRequestFile[] = [];
      for (const value of response.data) {
        const file = parsePullRequestFile(value);
        if (!file) throw new GitHubApiError("invalid-response");
        parsedFiles.push(file);
      }
      files.push(...parsedFiles.slice(0, FILES_PER_PAGE));
      if (parsedFiles.length > FILES_PER_PAGE) {
        truncated = true;
        break;
      }

      const hasNextPage = linkHeaderHasNext(response.link);
      if (!hasNextPage) break;
      if (page === MAX_FILE_PAGES) truncated = true;
    }

    return { title: pullRequest.title, body: pullRequest.body, headSha: pullRequest.headSha, files, truncated };
  }

  private async request<T>(url: string, signal?: AbortSignal): Promise<GitHubApiResponse<T>> {
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    const headers = new Headers({
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": GITHUB_API_VERSION,
    });
    if (this.token) headers.set("Authorization", `Bearer ${this.token}`);

    let response: Response;
    try {
      response = await this.fetcher(url, {
        method: "GET",
        headers,
        signal: requestSignal,
        cache: "no-store",
        redirect: "error",
      });
    } catch {
      throwAbortOrNetworkError(signal, timeoutSignal);
    }

    if (signal?.aborted) throw signal.reason ?? new Error("The request was cancelled.");
    if (timeoutSignal.aborted) throw new GitHubApiError("timeout");

    if (!response.ok) {
      const retryAfter = normalizeRetryAfter(response.headers.get("Retry-After"));
      if (response.status === 403 || response.status === 429) {
        throw new GitHubApiError("rate-limited", { status: response.status, retryAfter });
      }
      if (response.status === 404) throw new GitHubApiError("not-found", { status: 404 });
      if (response.status >= 500) {
        throw new GitHubApiError("unavailable", { status: response.status });
      }
      throw new GitHubApiError("rejected", { status: response.status });
    }

    try {
      const data = (await response.json()) as T;
      if (signal?.aborted) throw signal.reason ?? new Error("The request was cancelled.");
      if (timeoutSignal.aborted) throw new GitHubApiError("timeout");
      return { data, link: response.headers.get("Link") };
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error;
      if (timeoutSignal.aborted) throw new GitHubApiError("timeout");
      if (error instanceof GitHubApiError) throw error;
      throw new GitHubApiError("invalid-response");
    }
  }
}

function throwAbortOrNetworkError(signal: AbortSignal | undefined, timeoutSignal: AbortSignal): never {
  if (signal?.aborted) throw signal.reason ?? new Error("The request was cancelled.");
  if (timeoutSignal.aborted) throw new GitHubApiError("timeout");
  throw new GitHubApiError("network");
}

function parsePullRequestResponse(
  value: unknown,
): { title: string; body: string | null; isPrivate: boolean; headSha: string } | null {
  if (!value || typeof value !== "object") return null;
  const pullRequest = value as {
    title?: unknown;
    body?: unknown;
    base?: { repo?: { private?: unknown } };
    head?: { sha?: unknown };
  };
  if (
    typeof pullRequest.title !== "string" ||
    (pullRequest.body !== null && typeof pullRequest.body !== "string") ||
    typeof pullRequest.base?.repo?.private !== "boolean" ||
    typeof pullRequest.head?.sha !== "string"
  ) {
    return null;
  }
  return {
    title: pullRequest.title,
    body: pullRequest.body,
    isPrivate: pullRequest.base.repo.private,
    headSha: pullRequest.head.sha,
  };
}

function parsePullRequestFile(value: unknown): GitHubPullRequestFile | null {
  if (!value || typeof value !== "object") return null;
  const file = value as {
    filename?: unknown;
    status?: unknown;
    patch?: unknown;
    previous_filename?: unknown;
  };
  if (typeof file.filename !== "string" || !isFileStatus(file.status)) return null;
  if (file.patch !== undefined && file.patch !== null && typeof file.patch !== "string") return null;
  if (file.previous_filename !== undefined && typeof file.previous_filename !== "string") return null;

  return {
    filename: file.filename,
    status: file.status,
    ...(typeof file.patch === "string" ? { patch: file.patch } : {}),
    ...(typeof file.previous_filename === "string" ? { previous_filename: file.previous_filename } : {}),
  };
}

function isFileStatus(value: unknown): value is GitHubPullRequestFile["status"] {
  return typeof value === "string" && FILE_STATUSES.some((status) => status === value);
}

function linkHeaderHasNext(link: string | null): boolean {
  if (!link) return false;
  return /(?:^|,)\s*<[^>]+>\s*;[^,]*\brel\s*=\s*"?next"?(?:\s*;|,|$)/i.test(link);
}

function normalizeRetryAfter(value: string | null): string | undefined {
  const retryAfter = value?.trim();
  if (!retryAfter) return undefined;
  if (/^\d{1,10}$/.test(retryAfter)) return retryAfter;
  const timestamp = Date.parse(retryAfter);
  return Number.isNaN(timestamp) ? undefined : new Date(timestamp).toUTCString();
}
