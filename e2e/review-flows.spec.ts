import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "React Reviewer" })).toBeVisible();
}

async function addSnippet(page: Page, name = "Component.tsx", code = "export function Component() { return null; }") {
  const summary = page.getByText("Paste a snippet instead");
  const details = summary.locator("xpath=ancestor::details");
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await summary.click();
  }
  await page.getByLabel("File name").fill(name);
  await page.getByLabel("Code").fill(code);
  await page.getByRole("button", { name: "Add snippet" }).click();
}

async function startReview(page: Page) {
  await page.getByRole("button", { name: /^Review \d+ files?$/ }).click();
  await expect(page.getByText("Deterministic fake review for browser tests.")).toBeVisible();
}

test("snippet flow completes a review", async ({ page }) => {
  await openApp(page);
  await addSnippet(page);
  await startReview(page);
  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();
});

test("file upload completes a review", async ({ page }) => {
  await openApp(page);
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name: "Uploaded.tsx",
    mimeType: "text/plain",
    buffer: Buffer.from("export const uploaded = true;"),
  });
  await expect(page.getByText("Uploaded.tsx")).toBeVisible();
  await startReview(page);
  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();
});

test("severity filter hides and restores findings", async ({ page }) => {
  await openApp(page);
  await addSnippet(page);
  await startReview(page);

  const high = page.getByRole("checkbox", { name: "High (1)" });
  await high.uncheck();
  await expect(page.getByText("No findings match the selected severities.")).toBeVisible();
  await expect(page.getByText("Deterministic test finding")).toHaveCount(0);

  await high.check();
  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();
});

test("copy Markdown writes review content to the clipboard", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page);
  await addSnippet(page);
  await startReview(page);

  await page.getByRole("button", { name: "Copy as markdown" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();

  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown).toContain("# Code review");
  expect(markdown).toContain("Deterministic test finding");
  expect(markdown).toContain("Component.tsx");
});

test("API errors are shown and the UI remains usable", async ({ page }) => {
  await openApp(page);
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name: "__e2e_error__.tsx",
    mimeType: "text/plain",
    buffer: Buffer.from("export const errorFixture = true;"),
  });
  await page.getByRole("button", { name: "Review 1 file" }).click();

  await expect(page.getByText("The review didn't finish.", { exact: true })).toBeVisible();
  await expect(page.getByText("Gemini rejected the request.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review 1 file" })).toBeEnabled();
});

test("cancel proves request abort and returns the UI to idle", async ({ page }) => {
  const marker = join(tmpdir(), "react-reviewer-e2e-cancel.abort");
  rmSync(marker, { force: true });

  await openApp(page);
  await addSnippet(page, "__e2e_hold_cancel__.tsx", "export const held = true;");
  await page.getByRole("button", { name: "Review 1 file" }).click();
  await expect(page.getByRole("button", { name: "Cancel review" })).toBeVisible();

  const abortedRequest = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().includes("/api/review"),
  });
  await page.getByRole("button", { name: "Cancel review" }).click();
  await abortedRequest;

  await expect.poll(() => existsSync(marker)).toBe(true);
  expect(readFileSync(marker, "utf8")).toBe("aborted");
  await expect(page.getByText("The review didn't finish.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review 1 file" })).toBeEnabled();
});

test("oversized folder reports the file limit and skipped count", async ({ page }) => {
  await openApp(page);
  const files = Array.from({ length: 31 }, (_, index) => ({
    name: `src/File${index + 1}.tsx`,
    mimeType: "text/plain",
    buffer: Buffer.from(`export const file${index + 1} = ${index + 1};`),
  }));
  await page.locator('input[type="file"][multiple]').setInputFiles(files);

  await expect(page.getByRole("status")).toContainText("Stopped reading at the 30-file limit.");
  await expect(page.getByRole("status")).toContainText("Kept 30 selected files and skipped 1 selected file.");
});

test("cancel and resubmit completes a second review without leftover state", async ({ page }) => {
  const marker = join(tmpdir(), "react-reviewer-e2e-resubmit.abort");
  rmSync(marker, { force: true });

  await openApp(page);
  await addSnippet(page, "__e2e_hold_resubmit__.tsx", "export const held = true;");
  await page.getByRole("button", { name: "Review 1 file" }).click();
  await expect(page.getByRole("button", { name: "Cancel review" })).toBeVisible();

  const abortedRequest = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().includes("/api/review"),
  });
  await page.getByRole("button", { name: "Cancel review" }).click();
  await abortedRequest;
  await expect.poll(() => existsSync(marker)).toBe(true);
  await expect(page.getByText("The review didn't finish.", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Clear all" }).click();
  await addSnippet(page, "Resubmitted.tsx", "export function Resubmitted() { return true; }");
  await startReview(page);

  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel review" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Reviewing/ })).toHaveCount(0);
});
