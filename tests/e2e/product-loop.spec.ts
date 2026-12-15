import { expect, test } from "@playwright/test";

/** The visit loop: plays on screen, can be paused, and stays still with reduced motion. */
test("the visit loop plays in view and obeys its pause button", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto("/product");
  const video = page.locator(".st-loop video");
  const button = page.locator(".st-loop button");
  const paused = () => video.evaluate((node: HTMLVideoElement) => node.paused);
  expect(await paused()).toBe(true);

  await video.scrollIntoViewIfNeeded();
  await expect
    .poll(() => video.evaluate((node: HTMLVideoElement) => node.currentTime))
    .toBeGreaterThan(0);
  await expect(button).toHaveText("Pause");
  await button.click();
  await expect.poll(paused).toBe(true);

  // Paused by the reader: coming back to it does not start it again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await video.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  expect(await paused()).toBe(true);
  expect(errors).toEqual([]);
});

test("with reduced motion the loop waits for the reader", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/product");
  const video = page.locator(".st-loop video");
  await video.scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  expect(await video.evaluate((node: HTMLVideoElement) => node.paused)).toBe(true);
  await page.locator(".st-loop button").click();
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.paused)).toBe(false);
});
