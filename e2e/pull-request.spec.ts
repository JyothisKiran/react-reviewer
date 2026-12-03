import AxeBuilder from "@axe-core/playwright";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

const abortStartedMarker = join(tmpdir(), "react-reviewer-e2e-pr-abort.started");
const abortObservedMarker = join(tmpdir(), "react-reviewer-e2e-pr-abort.abort");
const normalPullRequestUrl = "https://github.com/acme/parser/pull/100";
const pullRequestLineHref =
  "https://github.com/acme/parser/blob/0123456789abcdef0123456789abcdef01234567/src/with%20space.ts#L2";

async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "React Reviewer" })).toBeVisible();
}

async function choosePullRequestMode(page: Page) {
  await page.getByRole("radio", { name: "GitHub pull request" }).check();
  await expect(page.getByRole("textbox", { name: "GitHub pull request URL" })).toBeVisible();
}

async function reviewPullRequest(page: Page, url: string) {
  await choosePullRequestMode(page);
  await page.getByRole("textbox", { name: "GitHub pull request URL" }).fill(url);
  await page.getByRole("button", { name: "Review pull request" }).click();
}

async function expectFindingAndNotices(page: Page) {
  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();
  await expect(
    page.getByText("ESLint is off in PR mode because the GitHub patch does not include full file contents."),
  ).toBeVisible();
}

async function expectNoAxeViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const details = violations.map(({ id, impact, nodes }) => ({
    id,
    impact,
    nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
  }));
  expect(details, JSON.stringify(details, null, 2)).toEqual([]);
}

async function tabUntilFocus(page: Page, locator: Locator, limit = 30) {
  for (let count = 0; count < limit; count += 1) {
    await page.keyboard.press("Tab");
    if (await locator.evaluate((element) => element === document.activeElement)) {
      await expect(locator).toBeFocused();
      return;
    }
  }
  throw new Error("Keyboard focus did not reach the requested control.");
}

async function reverseTabUntilFocus(page: Page, locator: Locator, limit = 30) {
  for (let count = 0; count < limit; count += 1) {
    await page.keyboard.press("Shift+Tab");
    if (await locator.evaluate((element) => element === document.activeElement)) {
      await expect(locator).toBeFocused();
      return;
    }
  }
  throw new Error("Reverse keyboard focus did not reach the requested control.");
}

async function expectVisibleKeyboardFocus(locator: Locator) {
  await expect(locator).toBeFocused();
  await expect.poll(() => locator.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
  await expect.poll(() => locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return style.outlineStyle !== "none" && style.outlineWidth !== "0px";
  })).toBe(true);
}

test("PR review shows new-file line links and the ESLint-off notice", async ({ page }) => {
  await openApp(page);
  await reviewPullRequest(page, normalPullRequestUrl);
  await expectFindingAndNotices(page);

  const findingLink = page.getByRole("link", { name: "View src/with space.ts Line 2 on GitHub" });
  await expect(findingLink).toHaveAttribute("href", pullRequestLineHref);
  await expect(findingLink).toHaveAttribute("rel", "noopener noreferrer");
});

test("PR review reports skipped binary, lock, and removed files", async ({ page }) => {
  await openApp(page);
  await reviewPullRequest(page, "https://github.com/acme/parser/pull/101");
  await expectFindingAndNotices(page);

  const skipped = page.getByRole("list", { name: "Skipped pull request files" });
  await expect(skipped).toContainText("assets/logo.png");
  await expect(skipped).toContainText("Only .ts, .tsx, .js, and .jsx files are reviewed.");
  await expect(skipped).toContainText("package-lock.json");
  await expect(skipped).toContainText("Lock files are skipped.");
  await expect(skipped).toContainText("src/removed.tsx");
  await expect(skipped).toContainText("The file was removed");
});

test("PR review reports a truncated file list", async ({ page }) => {
  await openApp(page);
  await reviewPullRequest(page, "https://github.com/acme/parser/pull/102");
  await expectFindingAndNotices(page);
  await expect(
    page.getByText("GitHub's file-list limit was reached; some changed files were not fetched."),
  ).toBeVisible();
});

test("invalid and private/not-found PR URLs show generic errors", async ({ page }) => {
  await openApp(page);
  await reviewPullRequest(page, "https://github.com.evil.example/acme/parser/pull/100");
  await expect(page.getByText("Enter a public GitHub pull request URL in the supported format.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "GitHub pull request URL" })).toHaveValue(
    "https://github.com.evil.example/acme/parser/pull/100",
  );

  await page.getByRole("textbox", { name: "GitHub pull request URL" }).fill("https://github.com/acme/parser/pull/103");
  await page.getByRole("button", { name: "Review pull request" }).click();
  await expect(page.getByText("That public GitHub pull request could not be found.")).toBeVisible();
});

test("rate-limited PR access shows the hourly limit and Retry-After", async ({ page }) => {
  await openApp(page);
  await reviewPullRequest(page, "https://github.com/acme/parser/pull/104");

  await expect(page.getByText(/Unauthenticated GitHub access is limited per hour/)).toBeVisible();
  await expect(page.getByText(/Retry-After: 37/)).toBeVisible();
});

test("cancel reaches the fake GitHub client, then a resubmission succeeds", async ({ page }) => {
  rmSync(abortStartedMarker, { force: true });
  rmSync(abortObservedMarker, { force: true });
  await openApp(page);
  await reviewPullRequest(page, "https://github.com/acme/parser/pull/105");
  await expect.poll(() => existsSync(abortStartedMarker)).toBe(true);

  const abortedRequest = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().includes("/api/review"),
  });
  await page.getByRole("button", { name: "Cancel review" }).click();
  await abortedRequest;
  await expect.poll(() => existsSync(abortObservedMarker)).toBe(true);
  expect(readFileSync(abortObservedMarker, "utf8")).toBe("aborted");
  await expect(page.getByRole("button", { name: "Review pull request" })).toBeEnabled();

  await page.getByRole("button", { name: "Review pull request" }).click();
  await expectFindingAndNotices(page);
});

test("PR results can be copied as Markdown", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page);
  await reviewPullRequest(page, normalPullRequestUrl);
  await expectFindingAndNotices(page);

  await page.getByRole("button", { name: "Copy as markdown" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown).toContain("# Code review");
  expect(markdown).toContain("Deterministic test finding");
  expect(markdown).toContain("src/with space.ts");
});

test("switching from PR mode back to file review still works", async ({ page }) => {
  await openApp(page);
  await reviewPullRequest(page, normalPullRequestUrl);
  await expectFindingAndNotices(page);

  await page.getByRole("radio", { name: "Files or paste" }).check();
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name: "SwitchedBack.tsx",
    mimeType: "text/plain",
    buffer: Buffer.from("export const switchedBack = true;"),
  });
  await page.getByRole("button", { name: "Review 1 file" }).click();
  await expect(page.getByText("Deterministic fake review for browser tests.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();
});

test("axe reports no violations in empty PR mode", async ({ page }) => {
  await openApp(page);
  await choosePullRequestMode(page);
  await expectNoAxeViolations(page);
});

test("axe reports no violations in PR results", async ({ page }) => {
  await openApp(page);
  await reviewPullRequest(page, "https://github.com/acme/parser/pull/102");
  await expectFindingAndNotices(page);
  await expectNoAxeViolations(page);
});

test("keyboard users can switch, cancel, resubmit, reach a line link, and copy Markdown", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  rmSync(abortStartedMarker, { force: true });
  rmSync(abortObservedMarker, { force: true });
  await openApp(page);

  const fileMode = page.getByRole("radio", { name: "Files or paste" });
  await tabUntilFocus(page, fileMode);
  await expectVisibleKeyboardFocus(fileMode);
  await page.keyboard.press("ArrowRight");
  const prMode = page.getByRole("radio", { name: "GitHub pull request" });
  await expect(prMode).toBeChecked();
  await expectVisibleKeyboardFocus(prMode);

  const urlInput = page.getByRole("textbox", { name: "GitHub pull request URL" });
  await tabUntilFocus(page, urlInput);
  await expectVisibleKeyboardFocus(urlInput);
  await page.keyboard.type("https://github.com/acme/parser/pull/106");

  const submit = page.getByRole("button", { name: "Review pull request" });
  await tabUntilFocus(page, submit);
  await expectVisibleKeyboardFocus(submit);
  await page.keyboard.press("Enter");
  await expect.poll(() => existsSync(abortStartedMarker)).toBe(true);

  const cancel = page.getByRole("button", { name: "Cancel review" });
  await tabUntilFocus(page, cancel);
  await expectVisibleKeyboardFocus(cancel);
  const abortedRequest = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().includes("/api/review"),
  });
  await page.keyboard.press("Space");
  await abortedRequest;
  await expect.poll(() => existsSync(abortObservedMarker)).toBe(true);

  await tabUntilFocus(page, submit);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();

  const findingLink = page.getByRole("link", { name: "View src/with space.ts Line 2 on GitHub" });
  await tabUntilFocus(page, findingLink);
  await expectVisibleKeyboardFocus(findingLink);
  await expect(findingLink).toHaveAttribute("href", pullRequestLineHref);

  const copy = page.getByRole("button", { name: "Copy as markdown" });
  await reverseTabUntilFocus(page, copy);
  await expectVisibleKeyboardFocus(copy);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown).toContain("Deterministic test finding");
  expect(markdown).toContain("src/with space.ts");
});
