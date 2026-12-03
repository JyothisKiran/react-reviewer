import AxeBuilder from "@axe-core/playwright";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect as playwrightExpect, test, type Locator, type Page } from "@playwright/test";

const expect = playwrightExpect.extend({
  async toHaveFocus(locator: Locator) {
    try {
      await playwrightExpect(locator).toBeFocused();
      return { pass: true, message: () => "Expected locator not to have focus." };
    } catch (error) {
      return {
        pass: false,
        message: () => error instanceof Error ? error.message : String(error),
      };
    }
  },
});

async function openApp(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "React Reviewer" })).toBeVisible();
}

async function addFixture(page: Page, name: string) {
  await page.locator('input[type="file"][multiple]').setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from("export const fixture = true;"),
  });
  await expect(page.getByText(name)).toBeVisible();
}

async function runAxe(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .include("body")
    .analyze();

  const details = violations.map(({ id, impact, nodes }) => ({
    id,
    impact,
    nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
  }));
  expect(details, JSON.stringify(details, null, 2)).toEqual([]);
}

test("axe reports no violations on the empty main page", async ({ page }) => {
  await openApp(page);
  await runAxe(page);
});

test("axe reports no violations with review results shown", async ({ page }) => {
  await openApp(page);
  await addFixture(page, "AxeResults.tsx");
  await page.getByRole("button", { name: "Review 1 file" }).click();
  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();

  await runAxe(page);
});

async function tabUntilFocus(page: Page, locator: Locator, limit = 20) {
  for (let count = 0; count < limit; count += 1) {
    await page.keyboard.press("Tab");
    if (await locator.evaluate((element) => element === document.activeElement)) {
      await expect(locator).toHaveFocus();
      return;
    }
  }
  throw new Error(`Keyboard focus did not reach ${await locator.getAttribute("aria-label") ?? "the requested control"}.`);
}

async function expectVisibleKeyboardFocus(locator: Locator) {
  await expect(locator).toHaveFocus();
  await expect.poll(() => locator.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
  await expect.poll(() => locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return style.outlineStyle !== "none" && style.outlineWidth !== "0px";
  })).toBe(true);
}

test("keyboard users can reach the input, submit, and cancel a review", async ({ page }) => {
  const marker = join(tmpdir(), "react-reviewer-e2e-keyboard.abort");
  const startedMarker = join(tmpdir(), "react-reviewer-e2e-keyboard.started");
  rmSync(marker, { force: true });
  rmSync(startedMarker, { force: true });

  await openApp(page);
  await addFixture(page, "__e2e_hold_keyboard__.tsx");

  const chooseFiles = page.getByRole("button", { name: "Choose files" });
  await tabUntilFocus(page, chooseFiles);
  await expectVisibleKeyboardFocus(chooseFiles);

  await page.keyboard.press("Shift+Tab");
  await expect(chooseFiles).not.toBeFocused();
  await tabUntilFocus(page, chooseFiles);
  await expectVisibleKeyboardFocus(chooseFiles);

  const changeInput = page.getByRole("textbox", { name: "Describe the change (optional)" });
  await tabUntilFocus(page, changeInput);
  await expectVisibleKeyboardFocus(changeInput);

  const submit = page.getByRole("button", { name: "Review 1 file" });
  await tabUntilFocus(page, submit);
  await expectVisibleKeyboardFocus(submit);
  await page.keyboard.press("Enter");
  await expect.poll(() => existsSync(startedMarker)).toBe(true);

  const cancel = page.getByRole("button", { name: "Cancel review" });
  await expect(cancel).toBeVisible();
  await tabUntilFocus(page, cancel);
  await expectVisibleKeyboardFocus(cancel);
  const abortedRequest = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().includes("/api/review"),
  });
  await page.keyboard.press("Space");
  await abortedRequest;

  await expect.poll(() => existsSync(marker)).toBe(true);
  rmSync(marker, { force: true });
  rmSync(startedMarker, { force: true });
  await expect(page.getByText("The review didn't finish.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review 1 file" })).toBeEnabled();
});

test("keyboard users can operate severity filters and copy Markdown", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openApp(page);
  await addFixture(page, "KeyboardResults.tsx");

  const chooseFiles = page.getByRole("button", { name: "Choose files" });
  await tabUntilFocus(page, chooseFiles);
  await expectVisibleKeyboardFocus(chooseFiles);

  const submit = page.getByRole("button", { name: "Review 1 file" });
  await tabUntilFocus(page, submit);
  await expectVisibleKeyboardFocus(submit);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Deterministic test finding" })).toBeVisible();

  const high = page.getByRole("checkbox", { name: "High (1)" });
  await tabUntilFocus(page, high);
  await expectVisibleKeyboardFocus(high);
  await page.keyboard.press("Space");
  await expect(high).not.toBeChecked();
  await page.keyboard.press("Space");
  await expect(high).toBeChecked();

  const copy = page.getByRole("button", { name: "Copy as markdown" });
  await tabUntilFocus(page, copy);
  await expectVisibleKeyboardFocus(copy);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();

  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown).toContain("# Code review");
  expect(markdown).toContain("Deterministic test finding");
  expect(markdown).toContain("KeyboardResults.tsx");

  const copied = page.getByRole("button", { name: "Copied" });
  await page.keyboard.press("Tab");
  await expect(copied).not.toBeFocused();
});
