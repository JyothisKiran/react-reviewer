// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MAX_TOTAL_CHARS } from "@/lib/files";
import { FilePicker } from "./FilePicker";

describe("FilePicker", () => {
  it("shows a per-file read error and adds files that were read successfully", async () => {
    const unreadable = new File(["ignored"], "unreadable.ts");
    const readable = new File(["const value = 1;"], "readable.ts");
    vi.spyOn(unreadable, "text").mockRejectedValue(new Error("permission denied"));
    vi.spyOn(readable, "text").mockResolvedValue("const value = 1;");
    const onAdd = vi.fn();
    const { container } = render(
      <FilePicker files={[]} onAdd={onAdd} onRemove={vi.fn()} onClear={vi.fn()} disabled={false} />,
    );

    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("File input not found");
    Object.defineProperty(input, "files", { configurable: true, value: [unreadable, readable] });
    fireEvent.change(input);

    expect(await screen.findByText(
      "Could not read unreadable.ts. Try selecting this file again.",
    )).toBeInTheDocument();
    await waitFor(() => {
      expect(onAdd).toHaveBeenCalledWith([{ path: "readable.ts", content: "const value = 1;" }]);
    });
  });

  it("reports the character limit and skipped files without reading an oversized folder", async () => {
    const oversized = new File(["x".repeat(MAX_TOTAL_CHARS + 1)], "oversized.ts");
    const next = new File(["x"], "next.ts");
    const oversizedRead = vi.spyOn(oversized, "text").mockResolvedValue("");
    const nextRead = vi.spyOn(next, "text").mockResolvedValue("x");
    const onAdd = vi.fn();
    const { container } = render(
      <FilePicker files={[]} onAdd={onAdd} onRemove={vi.fn()} onClear={vi.fn()} disabled={false} />,
    );

    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error("File input not found");
    Object.defineProperty(input, "files", { configurable: true, value: [oversized, next] });
    fireEvent.change(input);

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Stopped reading at the 200,000-character limit. Kept 0 selected files and skipped 2 selected files. Existing files were kept.",
    );
    expect(oversizedRead).not.toHaveBeenCalled();
    expect(nextRead).not.toHaveBeenCalled();
    expect(onAdd).toHaveBeenCalledWith([]);
  });
});
