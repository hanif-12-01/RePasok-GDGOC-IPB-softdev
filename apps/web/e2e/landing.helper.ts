import { expect, type Page } from "@playwright/test";

/** Buka halaman depan dan catat semua galat di konsol. */
export async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  return errors;
}

export const stage = (page: Page) => page.locator("[data-stage-3d]");
export const story = (page: Page) => page.locator("#cara-kerja");
export const active = (page: Page) => story(page).locator("li[data-active=true]");
export const pin = (page: Page, id: string) => stage(page).locator(`[data-id="${id}"]`);

/** Langkah dan adegan yang sedang tampil, misalnya "1.4". */
export const at = (page: Page) =>
  page.locator("[data-step]").evaluate((el: HTMLElement) => `${el.dataset.step}.${el.dataset.beat}`);

export async function ready(page: Page) {
  await expect(page.locator('[data-stage-3d="true"]')).toBeVisible({ timeout: 25_000 });
}

/** Gulirkan halaman ke satu langkah: `far` 0 baru masuk, 1 selesai. */
export async function storyTo(page: Page, step: number, far = 0.95) {
  await story(page)
    .locator("ol > li[data-active]")
    .nth(step)
    .evaluate((item, far) => {
      const block = item.firstElementChild as HTMLElement;
      const top = parseFloat(getComputedStyle(block).scrollMarginTop) || 73;
      const span = (item as HTMLElement).offsetHeight - block.offsetHeight || 1;
      window.scrollTo({ top: item.getBoundingClientRect().top + window.scrollY - top + span * far, behavior: "instant" });
    }, far);
}

export async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}
