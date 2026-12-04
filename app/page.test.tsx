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

  it("moves focus from submit to cancel and back when a review is cancelled", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Home />);

    await user.click(screen.getByRole("button", { name: "Add a test file" }));
    const submit = screen.getByRole("button", { name: "Review 1 file" });
    submit.focus();
    await user.keyboard("{Enter}");

    const cancel = await screen.findByRole("button", { name: "Cancel review" });
    await waitFor(() => expect(cancel).toHaveFocus());
    await user.click(cancel);
    await waitFor(() => expect(screen.getByRole("button", { name: "Review 1 file" })).toBeEnabled());
    expect(submit).toHaveFocus();
  });

  it("focuses the results summary when a review started from submit succeeds", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({
        review: {
          summary: "A successful review.",
          rating: "good",
          readiness: "ready",
          strengths: [],
          assumptions: [],
          findings: [],
        },
        dropped: [],
        meta: { model: "test", promptVersion: "review.v2", latencyMs: 1, calls: 1, validationRetries: 0, lintLatencyMs: 0 },
        linter: { findings: [], diagnostics: [], latencyMs: 0 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Home />);

    await user.click(screen.getByRole("button", { name: "Add a test file" }));
    const submit = screen.getByRole("button", { name: "Review 1 file" });
    submit.focus();
    await user.keyboard("{Enter}");

    const summary = await screen.findByRole("heading", { name: "Summary" });
    await waitFor(() => expect(summary).toHaveFocus());
  });

  it("returns focus to submit when a review started from submit fails", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ error: "Review failed." }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    render(<Home />);

    await user.click(screen.getByRole("button", { name: "Add a test file" }));
    const submit = screen.getByRole("button", { name: "Review 1 file" });
    submit.focus();
    await user.keyboard("{Enter}");

    await screen.findByText("Review failed.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Review 1 file" })).toHaveFocus());
  });

  it("does not move focus to cancel when review starts without submit focused", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    render(<Home />);

    fireEvent.click(screen.getByRole("button", { name: "Add a test file" }));
    const submit = screen.getByRole("button", { name: "Review 1 file" });
    const priorFocus = document.activeElement;
    fireEvent.click(submit);

    const cancel = await screen.findByRole("button", { name: "Cancel review" });
    expect(cancel).not.toHaveFocus();
    expect(document.activeElement).toBe(priorFocus);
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

describe("Home pull request review flow", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function enterPullRequest(user: ReturnType<typeof userEvent.setup>, url: string) {
    await user.click(screen.getByRole("radio", { name: "GitHub pull request" }));
    await user.type(screen.getByRole("textbox", { name: "GitHub pull request URL" }), url);
  }

  function response(status: number, body: unknown, headers?: HeadersInit) {
    return new Response(JSON.stringify(body), { status, headers });
  }

  it("sends the raw URL and prevents a second submit while the request is active", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockReturnValue(new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    render(<Home />);
    const rawUrl = " https://github.com/acme/parser/pull/42?from=raw ";
    await enterPullRequest(user, rawUrl);

    const submit = screen.getByRole("button", { name: "Review pull request" });
    await user.click(submit);
    expect(await screen.findByRole("button", { name: "Cancel review" })).toBeInTheDocument();
    await user.click(submit);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1]?.body as string)).toEqual({ pullRequestUrl: rawUrl });
  });

  it("aborts an active PR request when Cancel review is selected", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Home />);
    await enterPullRequest(user, "https://github.com/acme/parser/pull/42");
    await user.click(screen.getByRole("button", { name: "Review pull request" }));
    await user.click(await screen.findByRole("button", { name: "Cancel review" }));

    expect((fetchMock.mock.calls[0][1]?.signal as AbortSignal).aborted).toBe(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "Review pull request" })).toBeEnabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a generic invalid-URL message without exposing response text", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(response(400, { error: "raw GitHub response token" })));
    render(<Home />);
    await enterPullRequest(user, "not a URL");
    await user.click(screen.getByRole("button", { name: "Review pull request" }));

    expect(await screen.findByText("Enter a public GitHub pull request URL in the supported format.")).toBeInTheDocument();
    expect(screen.queryByText("raw GitHub response token")).not.toBeInTheDocument();
  });

  it("uses the same generic message for missing and private pull requests", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(response(404, { error: "private repo response" })));
    render(<Home />);
    await enterPullRequest(user, "https://github.com/acme/parser/pull/42");
    await user.click(screen.getByRole("button", { name: "Review pull request" }));

    expect(await screen.findByText("That public GitHub pull request could not be found.")).toBeInTheDocument();
    expect(screen.queryByText("private repo response")).not.toBeInTheDocument();
  });

  it("explains the unauthenticated hourly limit and displays Retry-After", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        response(429, { error: "GitHub returned private details" }, { "Retry-After": "45" }),
      ),
    );
    render(<Home />);
    await enterPullRequest(user, "https://github.com/acme/parser/pull/42");
    await user.click(screen.getByRole("button", { name: "Review pull request" }));

    expect(await screen.findByText(/Unauthenticated GitHub access is limited per hour/)).toBeInTheDocument();
    expect(screen.getByText(/Retry-After: 45/)).toBeInTheDocument();
    expect(screen.queryByText("GitHub returned private details")).not.toBeInTheDocument();
  });

  it("shows a generic network failure", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue(new TypeError("raw network detail")));
    render(<Home />);
    await enterPullRequest(user, "https://github.com/acme/parser/pull/42");
    await user.click(screen.getByRole("button", { name: "Review pull request" }));

    expect(await screen.findByText("Could not reach GitHub or the review service. Check your connection and try again.")).toBeInTheDocument();
    expect(screen.queryByText("raw network detail")).not.toBeInTheDocument();
  });

  it("shows returned skip and truncation details without exposing the raw error", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        response(422, {
          error: "do not show this raw error",
          skippedFiles: [{ path: "assets/logo.png", reason: "Only source files are reviewed." }],
          notices: ["GitHub's file-list limit was reached; some changed files were not fetched."],
          truncated: true,
        }),
      ),
    );
    render(<Home />);
    await enterPullRequest(user, "https://github.com/acme/parser/pull/42");
    await user.click(screen.getByRole("button", { name: "Review pull request" }));

    expect(await screen.findByText("ESLint is off in PR mode because the GitHub patch does not include full file contents.")).toBeInTheDocument();
    expect(screen.getByText("GitHub's file-list limit was reached; some changed files were not fetched.")).toBeInTheDocument();
    expect(screen.getByText(/assets\/logo\.png/)).toBeInTheDocument();
    expect(screen.queryByText("do not show this raw error")).not.toBeInTheDocument();
  });
});
