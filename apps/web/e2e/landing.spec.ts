import { readFileSync } from "node:fs";
// Bagian di bawah hero: demo (masalah dan cara kerja), ruang kerja, dan jalan ke halaman masuk.
// Halaman ini hanya menjelaskan. Alur persetujuan dijalankan di aplikasi dan diuji di operasional.spec.ts.
import { expect, test, type Page } from "@playwright/test";

const tour = (page: Page) => page.locator("#cara-kerja");
const scene = (page: Page, id: string) => page.locator(`${id} div[data-turn]`);

async function open(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  return errors;
}

test("demo langkah 1: stok kedua toko terbaca sekali pandang, tanpa foto stok", async ({ page }) => {
  await open(page);
  const days = (shop: string) => tour(page).getByRole("group", { name: `Stok akhir hari Toko ${shop}` });
  await expect(days("A")).toContainText("kurang 12 unit");
  await expect(days("A").locator("b")).toHaveText(["8", "4", "0", "0", "0", "20", "16"]);
  await expect(days("B")).toContainText("lebih 6 unit dari isi rak");
  await expect(days("B").locator("b")).toHaveText(["28", "46", "44", "42", "40", "38", "36"]);
  await expect(tour(page).getByText("Kiriman keduanya sama: 20 unit dari satu distributor.")).toBeVisible();
  await expect(page.locator('img[src*="/landing/foto/"], img[srcset*="/landing/foto/"]')).toHaveCount(0);
});

for (const [width, height] of [[390, 844], [901, 700], [940, 904], [1024, 768], [1280, 620], [1366, 650], [1440, 900], [1920, 950]] as const)
  test(`${width}x${height}: demo, ruang kerja, dan penutup masing-masing muat dalam satu layar`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const tall = (id: string) => page.locator(id).evaluate((el) => Math.round(el.getBoundingClientRect().height));
    const top = () => tour(page).getByRole("button", { name: /^Bab 1:/ }).evaluate((el) => (el as HTMLElement).offsetTop);
    await page.locator("#cara-kerja").evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
    const before = await top();
    for (const i of [1, 2, 3, 4]) {
      await tour(page).getByRole("button", { name: new RegExp(`^Bab ${i}:`) }).click();
      // header setinggi 73 px
      expect(await tall("#cara-kerja"), `langkah ${i}`).toBeLessThanOrEqual(height - 72);
      expect(await top(), `tombol bergeser di langkah ${i}`).toBe(before);
    }
    expect(await tall("#ruang-kerja")).toBeLessThanOrEqual(height - 72);
    const last = (await tall("section[aria-labelledby=judul-penutup]")) + (await tall("footer"));
    expect(last, "penutup dan kaki halaman").toBeLessThanOrEqual(height - 72);
  });

for (const [width, height] of [[360, 740], [768, 1024], [901, 700], [940, 904], [1024, 768], [1100, 800], [1200, 700]] as const)
  test(`${width}x${height}: tidak ada isi demo yang keluar dari kotaknya`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await page.locator("#cara-kerja").evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
    for (const i of [1, 2, 3, 4]) {
      await tour(page).getByRole("button", { name: new RegExp(`^Bab ${i}:`) }).click();
      const spill = await page.locator("#cara-kerja").evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>("h2, h3, p, button, li, th, td, table, [class*=strip]")]
          // label di atas model 3D memang mengambang, bukan isi kotak
          .filter((el) => !el.closest("[class*=frame]"))
          .filter((el) => el.clientWidth > 1 && el.checkVisibility() && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.textContent?.trim().slice(0, 24)),
      );
      expect(spill, `langkah ${i}`).toEqual([]);
    }
  });

test.describe("V04 tur empat bab", () => {
  test("tombol memindahkan bab; satu bab terlihat dan satu kanvas", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    for (const [i, title] of ["Masalah", "Cari pasangan", "Uji rencana", "Ajukan"].entries()) {
      await tour(page).getByRole("button", { name: `Bab ${i + 1}: ${title}` }).click();
      await expect(tour(page).locator("[data-active='true'] h3")).toHaveText(title, { timeout: 15_000 });
      await expect(tour(page).getByRole("button", { name: `Bab ${i + 1}: ${title}` })).toHaveAttribute("aria-current", "step");
      await expect(tour(page).locator("li:visible h3")).toHaveCount(1);
      expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);
    }
    await expect(tour(page).getByText("Masih draf · belum disetujui")).toBeVisible();
    await tour(page).getByRole("button", { name: "Bab 3: Uji rencana" }).click();
    await expect(tour(page).locator("[data-active='true'] h3")).toHaveText("Uji rencana");
  });

  test("rak 3D menunjukkan hari A kosong dan B kelebihan", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await tour(page).locator("[data-stage-3d]").scrollIntoViewIfNeeded();
    await expect(scene(page, "#cara-kerja")).toHaveAttribute("data-cartons", /^A:0 B:\d+/, { timeout: 20_000 });
  });
});

test("ruang kerja: gambar layar kedua akun termuat dan peran dijelaskan terpisah", async ({ page }) => {
  await open(page);
  const spaces = page.locator("#ruang-kerja li");
  await expect(spaces.getByRole("heading")).toHaveText(["Akun admin gudang", "Akun toko"]);
  for (const picture of await spaces.getByRole("img").all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }
});

test.describe("V13 papan ketik, gerak dikurangi, dan layar kecil", () => {
  test("gerak dikurangi: semua isi tur terjangkau", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    await tour(page).getByRole("button", { name: "Bab 2: Cari pasangan" }).click();
    await expect(tour(page).locator("[data-active='true'] h3")).toHaveText("Cari pasangan");
    await tour(page).getByRole("button", { name: "Bab 1: Masalah" }).click();
    await expect(tour(page).getByRole("group", { name: "Stok akhir hari Toko A" })).toBeVisible();
  });

  for (const [width, height] of [[1440, 900], [1366, 768], [768, 1024], [390, 844], [320, 640]] as const)
    test(`${width}x${height}: tanpa gulir mendatar, target sentuh cukup besar`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("main button, header a, footer a, main a, summary")]
          // tautan di dalam kalimat dikecualikan, sama seperti WCAG 2.5.8 (inline)
          .filter((el) => el.checkVisibility() && !el.closest("nextjs-portal") && !el.matches("footer p a"))
          .map((el) => {
            // label toko memperluas area sentuhnya dengan ::after
            const { width, height } = el.getBoundingClientRect();
            const extra = getComputedStyle(el, "::after");
            const grow = (side: "top" | "left") => (extra.content === "none" ? 0 : Math.max(0, -2 * parseFloat(extra[side]) || 0));
            return { name: el.textContent, box: { width: width + grow("left"), height: height + grow("top") } };
          })
          .filter(({ box }) => box.width > 1 && (box.height < 43.5 || box.width < 32))
          .map(({ name, box }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`),
      );
      expect(small).toEqual([]);
    });

  test.describe("ponsel", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("menu dan bab tur jalan tanpa 3D", async ({ page }) => {
      await open(page);
      await page.getByText("Menu", { exact: true }).tap();
      await page.getByRole("navigation", { name: "Navigasi ponsel" }).getByRole("link", { name: "Cara kerja" }).tap();
      await expect(page.locator("header details")).not.toHaveAttribute("open", "");
      await tour(page).getByRole("button", { name: "Bab 2: Cari pasangan" }).tap();
      await expect(tour(page).locator("[data-active='true'] h3")).toHaveText("Cari pasangan");
      await expect(tour(page).getByText("Rak Toko A kosong pada akhir", { exact: false })).toBeHidden();
      await expect(page.locator("canvas")).toHaveCount(0);
    });
  });
});

test("tombol Masuk di header, hero, dan penutup membuka halaman masuk", async ({ page }) => {
  await open(page);
  for (const place of [
    page.getByRole("banner").getByRole("link", { name: "Masuk", exact: true }),
    page.locator("section[aria-labelledby=judul]").getByRole("link", { name: "Masuk ke aplikasi" }),
    page.locator("section[aria-labelledby=judul-penutup]").getByRole("link", { name: "Masuk ke aplikasi" }),
  ])
    await expect(place).toHaveAttribute("href", "/login");
  await page.getByRole("banner").getByRole("link", { name: "Masuk", exact: true }).click();
  await expect(page.getByLabel("Nama pengguna")).toBeVisible();
});

test("header menandai bagian aktif dan warnanya mengikuti bagian", async ({ page }) => {
  await open(page);
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  const header = page.locator("header[data-tone]");
  await expect(header).toHaveAttribute("data-tone", "dark");
  for (const name of ["Ruang kerja", "Cara kerja"]) {
    await nav.getByRole("link", { name }).click();
    await expect(nav.locator("[aria-current]")).toHaveText(name);
    await expect(header).toHaveAttribute("data-tone", "light");
  }
});

test("V15 semua tautan punya tujuan; tidak ada panggilan API, model, atau pihak lain", async ({ page, baseURL }) => {
  const foreign: string[] = [];
  page.on("request", (request) => {
    if (/^(blob|data):/.test(request.url())) return;
    if (new URL(request.url()).origin !== new URL(baseURL!).origin || request.method() !== "GET")
      foreign.push(`${request.method()} ${request.url()}`);
  });
  const errors = await open(page);
  for (const id of ["#cara-kerja", "#ruang-kerja"]) {
    await page.locator(id).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);
  }
  const dead = await page.evaluate(() =>
    [...document.querySelectorAll("a:not(footer p a)")]
      .map((a) => a.getAttribute("href") ?? "")
      .filter((href) => (href.startsWith("#") ? !document.getElementById(href.slice(1)) : href !== "https://github.com/hanif-12-01/RePasok-GDGOC-IPB-softdev")),
  );
  expect([...new Set(dead)]).toEqual(["/login"]); // satu-satunya tautan ke dalam aplikasi
  expect((await page.request.get("/login")).status()).toBe(200);
  // halaman tidak memuat daftar kredit; tujuh pembuat model 3D dan lisensinya tetap wajib disebut di README (CC BY 4.0)
  await expect(page.getByText("Kredit gambar")).toHaveCount(0);
  const readme = readFileSync("../../README.md", "utf8");
  expect(readme.match(/https:\/\/sketchfab\.com\/3d-models\//g)).toHaveLength(7);
  expect(readme).toContain("https://creativecommons.org/licenses/by/4.0/");
  expect(foreign).toEqual([]);
  expect(errors).toEqual([]);
});

test("V16 halaman menyebut data sintetis dan tidak menjanjikan hal yang belum ada", async ({ page }) => {
  await open(page);
  const text = await page.locator("body").innerText();
  expect(text.match(/sintetis/gi)!.length).toBeGreaterThanOrEqual(2);
  expect(text).toContain("Prototipe GDGoC IPB Tech League 2026 dengan data sintetis.");
  expect(text).not.toMatch(/\d+\s?%|real[- ]?time|terbukti|pelanggan kami|dipercaya|testimoni|dijamin|TukarGiliran/i);
});
