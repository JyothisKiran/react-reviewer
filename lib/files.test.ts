import { describe, expect, it, vi } from "vitest";
import { MAX_FILES, MAX_TOTAL_CHARS, readFiles } from "./files";

describe("readFiles", () => {
  it("keeps successfully read files when another file cannot be read", async () => {
    const unreadable = new File(["ignored"], "unreadable.ts");
    const readable = new File(["const value = 1;"], "readable.ts");
    vi.spyOn(unreadable, "text").mockRejectedValue(new Error("permission denied"));

    const result = await readFiles([unreadable, readable]);

    expect(result.files).toEqual([{ path: "readable.ts", content: "const value = 1;" }]);
    expect(result.errors).toEqual([{ path: "unreadable.ts" }]);
    expect(result.limit).toBeNull();
    expect(result.skippedByLimit).toBe(0);
  });

  it("stops before reading files beyond the file-count limit", async () => {
    const files = Array.from({ length: MAX_FILES + 1 }, (_, index) => {
      const file = new File(["x"], `file-${index}.ts`);
      vi.spyOn(file, "text").mockResolvedValue("x");
      return file;
    });
    const lastRead = vi.mocked(files[MAX_FILES].text);

    const result = await readFiles(files);

    expect(result.files).toHaveLength(MAX_FILES);
    expect(result.limit).toBe("file-count");
    expect(result.skippedByLimit).toBe(1);
    expect(lastRead).not.toHaveBeenCalled();
  });

  it("stops before reading an oversized file and the remaining folder entries", async () => {
    const oversized = new File(["x".repeat(MAX_TOTAL_CHARS + 1)], "oversized.ts");
    const next = new File(["x"], "next.ts");
    const oversizedRead = vi.spyOn(oversized, "text").mockResolvedValue("");
    const nextRead = vi.spyOn(next, "text").mockResolvedValue("x");

    const result = await readFiles([oversized, next]);

    expect(result.files).toEqual([]);
    expect(result.limit).toBe("character-count");
    expect(result.skippedByLimit).toBe(2);
    expect(oversizedRead).not.toHaveBeenCalled();
    expect(nextRead).not.toHaveBeenCalled();
  });
});
