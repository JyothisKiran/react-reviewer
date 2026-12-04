"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  MAX_FILES, MAX_TOTAL_CHARS, readFiles, toKB, totalChars, type FileLimit, type SourceFile,
} from "@/lib/files";
import { StatusBanner } from "./StatusBanner";

const secondaryButton =
  "inline-flex min-h-11 items-center justify-center rounded-control border border-rule bg-sheet px-3 py-2 text-sm font-bold text-ink transition-colors duration-200 hover:border-pencil hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil disabled:cursor-not-allowed disabled:border-rule disabled:bg-disabled disabled:text-disabled-ink";
const field =
  "min-h-11 w-full rounded-control border border-rule bg-sheet px-3 py-2.5 font-mono text-sm transition-colors duration-200 hover:border-ink/40 focus-visible:border-pencil focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil disabled:cursor-not-allowed disabled:bg-paper disabled:text-ink/70";

type Props = {
  files: SourceFile[];
  onAdd: (files: SourceFile[]) => void;
  onRemove: (path: string) => void;
  onClear: () => void;
  disabled: boolean;
};

export function FilePicker({ files, onAdd, onRemove, onClear, disabled }: Props) {
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const [readErrors, setReadErrors] = useState<string[]>([]);
  const [limitNotice, setLimitNotice] = useState<{ limit: FileLimit; kept: number; skipped: number } | null>(null);

  // React doesn't type the folder-picker attribute, so set it directly
  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, []);

  async function add(picked: File[]) {
    const result = await readFiles(picked, files);
    setSkipped(picked.length - result.files.length - result.errors.length - result.skippedByLimit);
    setReadErrors(result.errors.map(({ path }) => path));
    setLimitNotice(result.limit
      ? { limit: result.limit, kept: result.files.length, skipped: result.skippedByLimit }
      : null);
    onAdd(result.files);
  }

  function handlePick(input: HTMLInputElement) {
    const picked = Array.from(input.files ?? []);
    input.value = ""; // lets you pick the same file again later
    void add(picked);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (!disabled) void add(Array.from(e.dataTransfer.files));
  }

  const used = totalChars(files);
  const overLimit = used > MAX_TOTAL_CHARS || files.length > MAX_FILES;

  return (
    <section aria-labelledby="files-heading" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="files-heading" className="text-lg font-bold">Files to review</h2>
        {files.length > 0 && (
          <button type="button" onClick={onClear} disabled={disabled}
            className="inline-flex min-h-10 items-center rounded-control px-3 text-sm font-bold text-pencil underline-offset-4 transition-colors duration-200 hover:bg-paper hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil disabled:cursor-not-allowed disabled:text-disabled-ink">
            Clear all
          </button>
        )}
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-panel border-2 border-dashed px-4 py-7 text-center transition-[border-color,background-color,box-shadow] duration-200 ${
          dragging ? "border-pencil bg-highlight shadow-panel" : "border-rule bg-paper hover:border-pencil hover:bg-sheet"
        }`}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="mx-auto size-8 text-pencil">
          <path d="M12 16V4m0 0L7 9m5-5 5 5M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" />
        </svg>
        <p aria-live="polite" className="mt-3 font-bold">
          {dragging ? "Release to add files" : "Drop files here"}
        </p>
        <p className="mt-1 text-sm text-ink/70">or choose files from your computer</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => filesInput.current?.click()} disabled={disabled} className={secondaryButton}>
            Choose files
          </button>
          <button type="button" onClick={() => folderInput.current?.click()} disabled={disabled} className={secondaryButton}>
            Choose a folder
          </button>
        </div>
        <input ref={filesInput} type="file" multiple hidden onChange={(e) => handlePick(e.target)} />
        <input ref={folderInput} type="file" hidden onChange={(e) => handlePick(e.target)} />
      </div>

      {files.length > 0 && (
        <ul aria-label="Selected files" className="max-h-72 divide-y divide-rule overflow-y-auto rounded-panel border border-rule bg-sheet shadow-sm">
          {files.map((f) => (
            <li key={f.path} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2 transition-colors duration-200 hover:bg-paper">
              <span className="truncate font-mono text-sm text-ink" title={f.path}>{f.path}</span>
              <button type="button" onClick={() => onRemove(f.path)} disabled={disabled}
                aria-label={`Remove ${f.path}`}
                className="inline-flex min-h-10 shrink-0 items-center rounded-control border border-rule bg-sheet px-3 text-sm font-bold text-ink transition-colors duration-200 hover:border-pencil hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil disabled:cursor-not-allowed disabled:border-rule disabled:bg-disabled disabled:text-disabled-ink">
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className={`text-sm ${overLimit ? "text-red-700" : "text-ink/70"}`}>
        {files.length} of {MAX_FILES} files, {toKB(used)} of {toKB(MAX_TOTAL_CHARS)} KB
        {overLimit && ". Remove some files to review the rest together."}
      </p>
      {skipped > 0 && (
        <StatusBanner label="Skipped files" variant="notice">
          <p>
            Skipped {skipped} {skipped === 1 ? "file" : "files"} that are not source code, such as images,
            lockfiles and node_modules.
          </p>
        </StatusBanner>
      )}
      {readErrors.length > 0 && (
        <ul aria-live="polite" className="flex flex-col gap-2">
          {readErrors.map((path) => (
            <li key={path}>
              <StatusBanner label="File read error" variant="error">
                <p>Could not read {path}. Try selecting this file again.</p>
              </StatusBanner>
            </li>
          ))}
        </ul>
      )}
      {limitNotice && (
        <StatusBanner role="status" label="File limit reached" variant="notice">
          <p>
            Stopped reading at the {limitNotice.limit === "file-count"
              ? `${MAX_FILES}-file`
              : `${MAX_TOTAL_CHARS.toLocaleString("en-US")}-character`} limit.
            {" "}Kept {limitNotice.kept} selected {limitNotice.kept === 1 ? "file" : "files"} and skipped{" "}
            {limitNotice.skipped} selected {limitNotice.skipped === 1 ? "file" : "files"}. Existing files were kept.
          </p>
        </StatusBanner>
      )}

      <details className="rounded-panel border border-rule bg-sheet p-4">
        <summary className="min-h-10 cursor-pointer rounded-sm text-sm font-bold text-pencil underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pencil">
          Paste a snippet instead
        </summary>
        <SnippetForm onAdd={(file) => onAdd([file])} disabled={disabled} />
      </details>
    </section>
  );
}

function SnippetForm({ onAdd, disabled }: { onAdd: (file: SourceFile) => void; disabled: boolean }) {
  const [path, setPath] = useState("Component.tsx");
  const [content, setContent] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onAdd({ path: path.trim() || "snippet.tsx", content });
        setContent("");
      }}
      className="mt-3 flex flex-col gap-2"
    >
      <label htmlFor="snippet-name" className="text-sm">File name</label>
      <input id="snippet-name" value={path} onChange={(e) => setPath(e.target.value)} className={field} />
      <label htmlFor="snippet-code" className="text-sm">Code</label>
      <textarea id="snippet-code" value={content} onChange={(e) => setContent(e.target.value)} rows={8} className={field} />
      <button type="submit" disabled={disabled || !content.trim()} className={secondaryButton}>
        Add snippet
      </button>
    </form>
  );
}