// Pembuka dan dunia 3D yang dipakai bersama oleh cerita: pulau bisa dipilih, dan halaman tetap utuh tanpa 3D.
import { expect, test, type Page } from "@playwright/test";

import { at, noOverflow, open, pin, ready, stage, story, storyTo } from "./landing.helper";

const hero = (page: Page) => page.locator("section[aria-labelledby=judul]");
const info = (page: Page) => stage(page).getByRole("status");

test.describe("V01 pembuka terbaca tanpa login", () => {
  for (const [width, height] of [[1440, 900], [1366, 768], [768, 1024], [390, 844], [320, 640]] as const)
    test(`${width}x${height}: judul dan ajakan di layar pertama, gambar termuat`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const errors = await open(page);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tukar jadwal kirim sebelum rak kosong.");
      await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
      const start = hero(page).getByRole("link", { name: "Coba aplikasinya" });
      await expect(start).toHaveAttribute("href", "/login");
      // ponsel terkecil: tombolnya boleh terpotong sedikit, tetapi sudah terlihat
      await expect(start).toBeInViewport({ ratio: height > 700 ? 1 : 0.1 });
      await expect(hero(page).getByRole("link", { name: "Lihat cara kerjanya" })).toHaveAttribute("href", "#cara-kerja");
      const picture = stage(page).getByRole("img");
      await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      for (const id of ["gudang", "A", "B", "C"]) await expect(pin(page, id).getByRole("button")).toBeInViewport();
      expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);
      await noOverflow(page);
      expect(errors).toEqual([]);
    });
});

test.describe("V02 dunia 3D", () => {
  test.beforeEach(async ({ page }) => page.setViewportSize({ width: 1440, height: 900 }));

  test("pulau dipilih lewat label atau langsung di gambar, lalu keterangannya ditutup", async ({ page }) => {
    const errors = await open(page);
    await ready(page);
    await expect(info(page)).toHaveCount(0);
    for (const [id, text] of [
      ["gudang", "Mengirim 20 unit barang yang sama"],
      ["B", "Stok 30 unit, terjual 2 unit per hari."],
      ["C", "Stok 28 unit"],
      ["A", "Stok 12 unit, terjual 4 unit per hari."],
    ]) {
      await pin(page, id).getByRole("button").dispatchEvent("click");
      await expect(info(page)).toContainText(text);
    }
    await info(page).getByRole("button", { name: "Tutup keterangan" }).click();
    await expect(info(page)).toHaveCount(0);
    await page.waitForTimeout(2000); // kamera kembali ke pandangan awal
    const label = (await pin(page, "gudang").getByRole("button").boundingBox())!;
    await page.mouse.click(label.x + label.width / 2, label.y + label.height + 60);
    await expect(info(page)).toContainText("Gudang distributor");
    expect(await page.locator("canvas").count()).toBe(1);
    await noOverflow(page);
    expect(errors).toEqual([]);
  });

  test("diseret memutar pulau tanpa menggulir atau memilih apa pun", async ({ page }) => {
    await open(page);
    await ready(page);
    const place = () => pin(page, "gudang").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).e);
    const before = await place();
    await page.mouse.move(1000, 700);
    await page.mouse.down();
    await page.mouse.move(1180, 700, { steps: 6 });
    await page.waitForTimeout(700);
    expect(Math.abs((await place()) - before)).toBeGreaterThan(20);
    await page.mouse.up();
    await expect(info(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("V03 stok dan kapal mengikuti jadwal: rak A kosong, lalu terisi setelah disetujui", async ({ page }) => {
    await open(page);
    await ready(page);
    const world = page.locator("[data-kardus]");
    await storyTo(page, 0);
    await expect(world).toHaveAttribute("data-kardus", "A:3 B:8"); // 12 dan 30 unit, empat unit per kardus
    await storyTo(page, 1);
    await expect(world).toHaveAttribute("data-kardus", "A:0 B:10"); // hari ke-5
    await storyTo(page, 5, 0.25); // hari ke-2 pada jadwal baru: kiriman A sudah tiba
    await expect.poll(() => at(page)).toBe("5.2");
    await expect(world).toHaveAttribute("data-kardus", "A:5 B:6");
  });

  test("tombol Tampilan ringan mematikan 3D dan labelnya tetap di tempat", async ({ page }) => {
    await open(page);
    await ready(page);
    await page.getByRole("button", { name: "Tampilan ringan" }).click();
    await expect(page.locator("canvas")).toHaveCount(0);
    for (const id of ["gudang", "A", "B", "C"]) await expect(pin(page, id).getByRole("button")).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Aktifkan 3D" }).click();
    await ready(page);
  });
});

test.describe("ponsel 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("tampilan ringan dulu, 3D bisa dinyalakan, menu membawa ke tiap bagian", async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator("canvas")).toHaveCount(0);
    await pin(page, "B").getByRole("button").tap();
    await expect(info(page)).toContainText("Stok 30 unit");
    await page.getByRole("button", { name: "Aktifkan 3D" }).tap();
    await ready(page);
    expect(await page.locator("canvas").count()).toBe(1);
    await noOverflow(page);

    await page.locator("header summary").tap();
    const menu = page.getByRole("navigation", { name: "Navigasi ponsel" });
    await expect(menu.getByRole("link", { name: "Masuk" })).toHaveAttribute("href", "/login");
    await menu.getByRole("link", { name: "Cara kerja" }).tap();
    await expect(page.locator("header details")).not.toHaveAttribute("open", "");
    await expect.poll(() => at(page)).toMatch(/^0/);
    expect(errors).toEqual([]);
  });
});

test("mode hemat data dan memori kecil memulai dari tampilan ringan", async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true } }));
  await open(page);
  await expect(page.getByRole("button", { name: "Aktifkan 3D" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  const small = await context.newPage();
  await small.addInitScript(() => Object.defineProperty(navigator, "deviceMemory", { value: 2 }));
  await open(small);
  await expect(small.getByRole("button", { name: "Aktifkan 3D" })).toBeVisible();
  await expect(small.locator("canvas")).toHaveCount(0);
});

test.describe("V12 tanpa 3D halaman tetap utuh", () => {
  async function stillWorks(page: Page) {
    await storyTo(page, 1);
    await expect(pin(page, "A")).toContainText("Rak kosong");
    const picture = stage(page).getByRole("img");
    await expect(picture).toHaveAttribute("src", "/landing/dunia/masalah.webp");
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(picture).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(0);
  }

  test("model gagal diunduh, lalu dicoba lagi", async ({ page }) => {
    await page.route("**/kepulauan.glb", (route) => route.fulfill({ status: 500, body: "" }));
    await open(page);
    await expect(page.getByRole("button", { name: "Coba 3D lagi" })).toBeVisible({ timeout: 20_000 });
    await stillWorks(page);
    await page.unroute("**/kepulauan.glb");
    await page.getByRole("button", { name: "Coba 3D lagi" }).click();
    await ready(page);
  });

  test.describe("tanpa JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("tulisan, tautan, gambar, dan angka tetap ada; tidak ada tombol mati", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(hero(page).getByRole("link", { name: "Coba aplikasinya" })).toBeVisible();
      await expect(stage(page).getByRole("img")).toBeVisible();
      await expect(story(page).getByRole("group", { name: "Stok akhir hari Toko A" }).first()).toContainText("Rak kosong");
      await expect(story(page).getByRole("heading", { level: 3 })).toHaveCount(6);
      await expect(page.locator("main").getByRole("button")).toHaveCount(0);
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
    await expect(page.getByRole("button", { name: "Coba 3D lagi" })).toBeVisible({ timeout: 20_000 });
    await stillWorks(page);
    expect(errors.filter((message) => !message.includes("WebGL"))).toEqual([]);
  });
});
