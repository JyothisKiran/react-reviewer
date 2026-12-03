import type { AddedLines } from "./annotate";

export type PullRequestDiffFile = {
  filename: string;
  patch?: string;
};

const HUNK_HEADER_PATTERN = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/;

type HunkPosition = {
  oldLine: number;
  newLine: number;
  oldRemaining: number;
  newRemaining: number;
};

export function parseUnifiedDiff(patch: string): Map<number, string> {
  const addedLines = new Map<number, string>();
  let hunk: HunkPosition | undefined;

  for (const line of patch.split(/\r\n|\r|\n/)) {
    const header = HUNK_HEADER_PATTERN.exec(line);
    if (header) {
      const [, oldStartText, oldCountText, newStartText, newCountText] = header;
      const oldLine = Number(oldStartText);
      const newLine = Number(newStartText);
      const oldRemaining = oldCountText === undefined ? 1 : Number(oldCountText);
      const newRemaining = newCountText === undefined ? 1 : Number(newCountText);
      if (
        [oldLine, newLine, oldRemaining, newRemaining].every(Number.isSafeInteger) &&
        oldRemaining >= 0 &&
        newRemaining >= 0
      ) {
        hunk = { oldLine, newLine, oldRemaining, newRemaining };
      } else {
        hunk = undefined;
      }
      continue;
    }

    if (!hunk) continue;
    if (line === "\\ No newline at end of file") continue;
    if (hunk.oldRemaining === 0 && hunk.newRemaining === 0) {
      hunk = undefined;
      continue;
    }

    if (line.startsWith("+")) {
      if (hunk.newRemaining <= 0) continue;
      addedLines.set(hunk.newLine, line.slice(1));
      hunk.newLine++;
      hunk.newRemaining--;
    } else if (line.startsWith("-")) {
      if (hunk.oldRemaining <= 0) continue;
      hunk.oldLine++;
      hunk.oldRemaining--;
    } else if (line.startsWith(" ")) {
      if (hunk.oldRemaining > 0) {
        hunk.oldLine++;
        hunk.oldRemaining--;
      }
      if (hunk.newRemaining > 0) {
        hunk.newLine++;
        hunk.newRemaining--;
      }
    }
  }

  return addedLines;
}

export function annotatePullRequestDiff(files: PullRequestDiffFile[]) {
  const addedLines: AddedLines = new Map();
  const blocks = files.map(({ filename, patch }) => {
    const fileAddedLines = parseUnifiedDiff(patch ?? "");
    addedLines.set(filename, fileAddedLines);
    const body = [...fileAddedLines].map(([lineNumber, text]) =>
      text ? `+ ${lineNumber} | ${text}` : `+ ${lineNumber} |`,
    );
    return [`### ${filename}`, ...body].join("\n");
  });

  return { annotatedDiff: blocks.join("\n\n"), addedLines };
}
