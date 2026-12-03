const OWNER_PATTERN = /^(?!.*--)[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPOSITORY_PATTERN = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
const SHA_PATTERN = /^[a-f0-9]{40}$/i;
const UNSAFE_PATH_CHARACTERS = /[\u0000-\u001f\u007f\\]/;
const GITHUB_ORIGIN = "https://github.com";

export type PullRequestLinkInfo = {
  owner: string;
  repo: string;
  number: number;
  headSha: string;
};

export function buildGitHubLineUrl(
  pullRequest: PullRequestLinkInfo,
  filePath: string,
  line: number,
): string | null {
  if (
    !OWNER_PATTERN.test(pullRequest.owner) ||
    !REPOSITORY_PATTERN.test(pullRequest.repo) ||
    !Number.isSafeInteger(pullRequest.number) ||
    pullRequest.number < 1 ||
    !SHA_PATTERN.test(pullRequest.headSha) ||
    !Number.isSafeInteger(line) ||
    line < 1 ||
    filePath.length === 0 ||
    filePath.startsWith("/") ||
    filePath.endsWith("/") ||
    UNSAFE_PATH_CHARACTERS.test(filePath)
  ) {
    return null;
  }

  const segments = filePath.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return null;

  try {
    const encodedPath = segments.map((segment) => encodeURIComponent(segment)).join("/");
    const url = new URL(
      `/${encodeURIComponent(pullRequest.owner)}/${encodeURIComponent(pullRequest.repo)}` +
        `/blob/${pullRequest.headSha}/${encodedPath}#L${line}`,
      GITHUB_ORIGIN,
    );
    if (url.protocol !== "https:" || url.origin !== GITHUB_ORIGIN) return null;
    return url.href;
  } catch {
    return null;
  }
}
