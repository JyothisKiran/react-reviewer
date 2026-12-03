// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import Home from "./page";

vi.mock("@/components/FilePicker", () => ({
  FilePicker: ({
    onAdd,
    disabled,
  }: {
    onAdd: (files: { path: string; content: string }[]) => void;
    disabled: boolean;
  }) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onAdd([{ path: "src/a.tsx", content: "export const a = 1;" }])}
    >
      Add a test file
    </button>
  ),
}));

describe("Home review flow", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("cancels the active request without showing an error", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Home />);

    await user.click(screen.getByRole("button", { name: "Add a test file" }));
    await user.click(screen.getByRole("button", { name: "Review 1 file" }));
    const submit = screen.getByRole("button", { name: "Reviewing…" });
    expect(submit).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Cancel review" }));

    expect((fetchMock.mock.calls[0][1]?.signal as AbortSignal).aborted).toBe(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "Review 1 file" })).toBeEnabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("starts only one request when submit is triggered twice in flight", () => {
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    render(<Home />);

    fireEvent.click(screen.getByRole("button", { name: "Add a test file" }));
    const submit = screen.getByRole("button", { name: "Review 1 file" });
    fireEvent.click(submit);
    fireEvent.click(submit);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Reviewing…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel review" })).toBeInTheDocument();
  });
});
