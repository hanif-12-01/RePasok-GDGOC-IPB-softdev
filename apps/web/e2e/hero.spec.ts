// Pembuka (gambar dan tulisan) serta model 3D di bagian demo "Cara kerja".
// Angka yang diperiksa berasal dari fixture simulator, sama dengan yang dipakai halaman.
import { expect, test, type Page } from "@playwright/test";

const hero = (page: Page) => page.locator("section[aria-labelledby=judul]");
const demo = (page: Page) => page.locator("#cara-kerja");
const scene = (page: Page) => demo(page).locator("div[data-turn]");
const pin = (page: Page, name: string) => demo(page).getByRole("button", { name: new RegExp(`^${name}`) });
/** Klik di titiknya langsung: labelnya ikut bergerak bersama kamera, dan click() bawaan menggulir halaman saat mengulang. */
async function press(page: Page, name: string) {
  let box = (await pin(page, name).boundingBox())!;
  // tunggu labelnya berhenti bergerak
  await expect.poll(async () => {
    const before = box;
    box = (await pin(page, name).boundingBox())!;
    return Math.abs(box.x - before.x) + Math.abs(box.y - before.y) < 1;
  }, { intervals: [200] }).toBe(true);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}
const info = (page: Page) => demo(page).locator("[aria-live=polite]");
/** Gulirkan halaman ke satu proses: `far` 0 baru masuk, 1 selesai. */
async function storyTo(page: Page, step: number, far = 0.95) {
  await page.locator("#cara-kerja ol > li").nth(step).evaluate((item, far) => {
    const block = item.firstElementChild as HTMLElement;
    const top = parseFloat(getComputedStyle(block).scrollMarginTop) || 73;
    const span = (item as HTMLElement).offsetHeight - block.offsetHeight || (window.innerHeight - top) * 0.3;
    window.scrollTo({ top: item.getBoundingClientRect().top + window.scrollY - top + span * far, behavior: "instant" });
  }, far);
}
const STEPS = ["Masalah", "Cari pasangan", "Uji rencana", "Ajukan"];
async function chapter(page: Page, name: string) {
  const step = STEPS.indexOf(name);
  await storyTo(page, step);
  await expect(demo(page).locator("[data-step]")).toHaveAttribute("data-step", String(step));
}
const stage = (page: Page) => demo(page).locator("[data-stage]");

/** Buka halaman dan catat semua galat di konsol. */
async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  return errors;
}

async function ready(page: Page) {
  await stage(page).scrollIntoViewIfNeeded();
  await expect(demo(page).locator("[data-stage-3d=true]")).toBeVisible({ timeout: 20_000 });
}

const value = async (page: Page, key: string) => Number(await scene(page).getAttribute(`data-${key}`));

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test.describe("V01 pembuka terbaca tanpa login", () => {
  for (const [width, height] of [[1440, 900], [1366, 768], [390, 844], [320, 640]] as const)
    test(`${width}x${height}: judul dan tombol di layar pertama, gambar termuat, tanpa 3D`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const errors = await open(page);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Atur ulang jadwal pasokan sebelum stok habis");
      await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
      await expect(hero(page).getByRole("link", { name: "Masuk ke aplikasi" })).toHaveAttribute("href", "/login");
      await expect(hero(page).getByRole("link", { name: "Masuk ke aplikasi" })).toBeInViewport({ ratio: 1 });
      await expect(hero(page).getByRole("link", { name: "Lihat cara kerja" })).toHaveAttribute("href", "#cara-kerja");
      const picture = hero(page).getByRole("img");
      await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      expect(await picture.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain(width > 900 ? "desktop" : "hp");
      await expect(hero(page).getByText(/sintetis|Stok menipis|Jelajahi/i)).toHaveCount(0);
      await expect(hero(page).getByRole("button")).toHaveCount(0);
      expect(await page.locator("canvas").count()).toBe(0);
      await noOverflow(page);
      expect(errors).toEqual([]);
    });
});

test.describe("V02 model 3D di demo bisa dijelajahi", () => {
  test("seret memutar, pilih titik menampilkan keterangannya, kartu bisa ditutup", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const errors = await open(page);
    await ready(page);
    await expect(info(page)).toBeEmpty();
    await chapter(page, "Cari pasangan");
    for (const [name, text] of [
      ["Gudang", "Memasok Toko A, B, dan C"],
      ["Toko B", "30 dari 40 unit"],
      ["Toko C", "28 dari 40 unit"],
      ["Toko A", "12 dari 30 unit"],
    ]) {
      await press(page, name);
      await expect(pin(page, name)).toHaveAttribute("aria-pressed", "true");
      await expect(info(page)).toContainText(text);
    }
    await demo(page).getByRole("button", { name: "Tutup keterangan" }).click();
    await expect(info(page)).toBeEmpty();

    const before = await value(page, "heading");
    const box = (await scene(page).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.75);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.75, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => value(page, "heading")).not.toBe(before);
    expect(await page.locator("canvas").count()).toBe(1);
    await noOverflow(page);
    expect(errors).toEqual([]);
  });

  test("V03 jadwal usulan: tanggal A dan B bertukar dan tetap belum disetujui", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await ready(page);
    await chapter(page, "Cari pasangan");
    await expect(pin(page, "Toko A")).toHaveText("Toko AH6");
    await expect(pin(page, "Toko B")).toHaveText("Toko BH2");
    await chapter(page, "Uji rencana");
    await expect(pin(page, "Toko A")).toHaveText("Toko AH6H2");
    await expect(pin(page, "Toko B")).toHaveText("Toko BH2H6");
    await expect(pin(page, "Toko C")).toHaveText("Toko CH2");
    await press(page, "Toko A");
    await expect(info(page)).toContainText("belum disetujui");
    await expect(info(page)).toContainText("Kiriman H6 → H2");
    await press(page, "Toko B");
    await expect(info(page)).toContainText("Kiriman H2 → H6");
    await expect(demo(page).getByText("Alur informasi jadwal, bukan barang")).toBeVisible();
  });
});

test.describe("ponsel 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("tampilan ringan dulu, keterangan di bawah gambar, 3D bisa dinyalakan", async ({ page }) => {
    const errors = await open(page);
    await stage(page).scrollIntoViewIfNeeded();
    expect(await page.locator("canvas").count()).toBe(0);
    await chapter(page, "Cari pasangan");
    await pin(page, "Toko B").tap();
    await expect(info(page)).toContainText("30 dari 40 unit");
    const card = (await info(page).boundingBox())!;
    const picture = (await stage(page).locator("..").boundingBox())!;
    expect(card.y).toBeGreaterThanOrEqual(picture.y + picture.height - 1);
    await noOverflow(page);
    await demo(page).getByRole("button", { name: "Aktifkan 3D" }).tap();
    await ready(page);
    expect(await page.locator("canvas").count()).toBe(1);
    await noOverflow(page);
    expect(errors).toEqual([]);
  });
});

test("mode hemat data dan memori kecil memulai dari tampilan ringan", async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true } }));
  await open(page);
  await expect(demo(page).getByRole("button", { name: "Aktifkan 3D" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  const small = await context.newPage();
  await small.addInitScript(() => Object.defineProperty(navigator, "deviceMemory", { value: 2 }));
  await open(small);
  await expect(demo(small).getByRole("button", { name: "Aktifkan 3D" })).toBeVisible();
  await expect(small.locator("canvas")).toHaveCount(0);
});

test.describe("V12 tanpa 3D halaman tetap utuh", () => {
  async function stillWorks(page: Page) {
    await stage(page).scrollIntoViewIfNeeded();
    await expect(demo(page).getByRole("img")).toBeVisible();
    await chapter(page, "Uji rencana");
    await expect(pin(page, "Toko A")).toHaveText("Toko AH6H2", { timeout: 20_000 });
    await press(page, "Toko B");
    await expect(info(page)).toContainText("Kiriman H2 → H6");
    await expect(page.locator("canvas")).toHaveCount(0);
  }

  test("model gagal diunduh", async ({ page }) => {
    await page.route("**/network.glb", (route) => route.fulfill({ status: 500, body: "" }));
    await open(page);
    await stage(page).scrollIntoViewIfNeeded();
    await expect(demo(page).getByRole("button", { name: "Coba 3D lagi" })).toBeVisible({ timeout: 20_000 });
    await stillWorks(page);
    await page.unroute("**/network.glb");
    await demo(page).getByRole("button", { name: "Coba 3D lagi" }).click();
    await ready(page);
  });

  test.describe("tanpa JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("judul, tautan, gambar, dan angka tetap ada; tidak ada tombol mati", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(hero(page).getByRole("link", { name: "Masuk ke aplikasi" })).toBeVisible();
      await expect(hero(page).getByRole("img")).toBeVisible();
      await expect(demo(page).getByRole("group", { name: "Stok akhir hari Toko A" })).toBeVisible();
      await expect(demo(page).getByRole("button")).toHaveCount(0);
    });
  });

  test("WebGL dimatikan", async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        return type.startsWith("webgl") ? null : original.apply(this, [type, ...rest] as never);
      } as typeof original;
    });
    const errors = await open(page);
    await stillWorks(page);
    expect(errors.filter((message) => !message.includes("WebGL"))).toEqual([]);
  });
});
