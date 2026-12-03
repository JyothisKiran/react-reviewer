import { annotate } from "./annotate";
import {
  MODEL,
  PROMPT_VERSION,
  PULL_REQUEST_PROMPT_VERSION,
  REVIEW_TIMEOUT_MS,
} from "./config";
import { generateReview, type GenerateOptions } from "./gemini";
import { GitHubApiClient, type GitHubClient, type PullRequestReference } from "./github";
import { annotatePullRequestDiff } from "./github-diff";
import { lintFiles, type LinterRun } from "./linter";
import { postprocess, type DroppedFinding } from "./postprocess";
import { preparePullRequestDiff, type SkippedPullRequestFile } from "./pull-request-diff";
import { buildPrompt, buildPullRequestPrompt, type LinterFinding } from "./prompt";
import type { Review } from "./schema";

export type ReviewInputFile = { path: string; content: string };

export type ReviewOptions = {
  /** "Describe the change" text from the UI. */
  change?: string;
  /** Aborts lint-to-model work when the client disconnects. */
  signal?: AbortSignal;
  /** Findings the linter already reported, so the model doesn't repeat them. */
  linter?: LinterFinding[];
  /** Overrides for tests (fake client, clock). */
  gemini?: GenerateOptions;
};

export type ReviewMeta = {
  /** The model requested. */
  model: string;
  /** The model that answered, as Gemini reports it. */
  modelVersion?: string;
  promptVersion: string;
  latencyMs: number;
  /** Gemini calls made, including retries. */
  calls: number;
  /** 1 if the first response failed validation and was asked for again. */
  validationRetries: number;
  lintLatencyMs: number;
};

export type ReviewResult = { review: Review; dropped: DroppedFinding[]; meta: ReviewMeta; linter: LinterRun };

export type PullRequestReviewResult = ReviewResult & {
  mode: "pull-request";
  pullRequest: { owner: string; repo: string; number: number; headSha: string };
  skippedFiles: SkippedPullRequestFile[];
  notices: string[];
  truncated: boolean;
};

export class PullRequestReviewError extends Error {
  readonly code = "no-reviewable-files";

  constructor(
    readonly skippedFiles: SkippedPullRequestFile[],
    readonly notices: string[],
    readonly truncated: boolean,
  ) {
    super("No reviewable added lines were found in this pull request.");
    this.name = "PullRequestReviewError";
  }
}

export async function reviewFiles(files: ReviewInputFile[], options: ReviewOptions = {}): Promise<ReviewResult> {
  const now = options.gemini?.now ?? Date.now;
  const started = now();
  const deadline = started + (options.gemini?.timeoutMs ?? REVIEW_TIMEOUT_MS);
  const { annotatedDiff, addedLines } = annotate(files);
  const lintRun = await lintFiles(files, { deadline, now });
  const linterFindings = mergeLinterFindings(lintRun.findings, options.linter ?? []);
  const prompt = buildPrompt({ annotatedDiff, change: options.change, linter: linterFindings });
  const { review: raw, calls, validationRetries, modelVersion } = await generateReview(
    prompt,
    { ...options.gemini, signal: options.signal },
    deadline,
  );
  const { review, dropped } = postprocess(raw, addedLines, linterFindings);

  return {
    review,
    dropped,
    linter: { ...lintRun, findings: linterFindings },
    meta: {
      model: MODEL,
      modelVersion,
      promptVersion: PROMPT_VERSION,
      latencyMs: now() - started,
      calls,
      validationRetries,
      lintLatencyMs: lintRun.latencyMs,
    },
  };
}

export type PullRequestReviewOptions = {
  github?: GitHubClient;
  signal?: AbortSignal;
  gemini?: GenerateOptions;
};

export async function reviewPullRequest(
  reference: PullRequestReference,
  options: PullRequestReviewOptions = {},
): Promise<PullRequestReviewResult> {
  const now = options.gemini?.now ?? Date.now;
  const started = now();
  const deadline = started + (options.gemini?.timeoutMs ?? REVIEW_TIMEOUT_MS);
  const github = options.github ?? new GitHubApiClient();
  const pullRequest = await github.getPullRequest(reference, options.signal);
  const prepared = preparePullRequestDiff(pullRequest.files, pullRequest.truncated);
  if (prepared.files.length === 0) {
    throw new PullRequestReviewError(prepared.skippedFiles, prepared.notices, prepared.truncated);
  }

  const { annotatedDiff, addedLines } = annotatePullRequestDiff(prepared.files);
  const prompt = buildPullRequestPrompt({
    title: pullRequest.title,
    description: pullRequest.body,
    annotatedDiff,
  });
  const { review: raw, calls, validationRetries, modelVersion } = await generateReview(
    prompt,
    { ...options.gemini, signal: options.signal },
    deadline,
  );
  const { review, dropped } = postprocess(raw, addedLines);

  return {
    review,
    dropped,
    linter: { enabled: false, findings: [], diagnostics: [], latencyMs: 0 },
    meta: {
      model: MODEL,
      modelVersion,
      promptVersion: PULL_REQUEST_PROMPT_VERSION,
      latencyMs: now() - started,
      calls,
      validationRetries,
      lintLatencyMs: 0,
    },
    mode: "pull-request",
    pullRequest: {
      owner: reference.owner,
      repo: reference.repo,
      number: reference.number,
      headSha: pullRequest.headSha,
    },
    skippedFiles: prepared.skippedFiles,
    notices: prepared.notices,
    truncated: prepared.truncated,
  };
}

function mergeLinterFindings(...groups: LinterFinding[][]) {
  const findings = new Map<string, LinterFinding>();
  for (const finding of groups.flat()) {
    findings.set(JSON.stringify([finding.file, finding.line, finding.rule, finding.message]), finding);
  }
  return [...findings.values()];
}

export { ReviewError, type ReviewErrorCode } from "./gemini";
export type { DroppedFinding, DropReason } from "./postprocess";
export type { SkippedPullRequestFile } from "./pull-request-diff";
export type { LinterFinding } from "./prompt";
export type { LinterDiagnostic, LinterRun } from "./linter";
export { GitHubApiClient, GitHubApiError, parsePullRequestUrl } from "./github";
export type {
  GitHubApiErrorCode,
  GitHubClient,
  GitHubPullRequest,
  GitHubPullRequestFile,
  PullRequestReference,
} from "./github";
export type { Finding, Review } from "./schema";
