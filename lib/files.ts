export type SourceFile = { path: string; content: string };
export type FileReadError = { path: string };
export type FileLimit = "file-count" | "character-count";
export type ReadFilesResult = {
  files: SourceFile[];
  errors: FileReadError[];
  limit: FileLimit | null;
  skippedByLimit: number;
};

export const MAX_FILES = 30;
export const MAX_TOTAL_CHARS = 200_000;
export const MAX_CHANGE_CHARS = 2_000;

const CODE_FILE = /\.(tsx?|jsx?|mjs|cjs|css|scss|json|md)$/i;
const SKIPPED_PATH = /(^|\/)(node_modules|\.next|dist|build|coverage|\.git)\//;
const LOCKFILE = /package-lock\.json$/;

function pathOf(file: File) {
  return file.webkitRelativePath || file.name;
}

export function isReviewable(path: string) {
  return CODE_FILE.test(path) && !SKIPPED_PATH.test(path) && !LOCKFILE.test(path);
}

export async function readFiles(files: File[], current: SourceFile[] = []): Promise<ReadFilesResult> {
  const reviewable = files.filter((f) => isReviewable(pathOf(f)));
  const currentByPath = new Map(current.map((file) => [file.path, file.content.length]));
  let currentChars = totalChars(current);
  let limit: FileLimit | null = null;
  let skippedByLimit = 0;
  const read: SourceFile[] = [];
  const errors: FileReadError[] = [];

  for (const file of reviewable) {
    const path = pathOf(file);
    if (limit) {
      skippedByLimit += 1;
      continue;
    }

    const previousChars = currentByPath.get(path);
    if (previousChars === undefined && currentByPath.size >= MAX_FILES) {
      limit = "file-count";
      skippedByLimit += 1;
      continue;
    }

    const availableChars = MAX_TOTAL_CHARS - currentChars + (previousChars ?? 0);
    if (file.size > availableChars) {
      limit = "character-count";
      skippedByLimit += 1;
      continue;
    }

    try {
      const content = await file.text();
      if (content.length > availableChars) {
        limit = "character-count";
        skippedByLimit += 1;
        continue;
      }

      read.push({ path, content });
      currentChars = currentChars - (previousChars ?? 0) + content.length;
      currentByPath.set(path, content.length);
    } catch {
      errors.push({ path });
    }
  }

  return { files: read, errors, limit, skippedByLimit };
}

export function mergeFiles(current: SourceFile[], added: SourceFile[]) {
  const byPath = new Map(current.map((f) => [f.path, f]));
  for (const f of added) byPath.set(f.path, f);
  return [...byPath.values()];
}

export function totalChars(files: SourceFile[]) {
  return files.reduce((sum, f) => sum + f.content.length, 0);
}

export const toKB = (chars: number) => Math.ceil(chars / 1000);