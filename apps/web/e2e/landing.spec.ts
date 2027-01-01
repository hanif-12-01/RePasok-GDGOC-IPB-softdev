// Cerita enam langkah, manfaat, layar aplikasi, dan jalan ke halaman masuk.
// Halaman ini hanya menjelaskan. Alur persetujuan dijalankan di aplikasi dan diuji di operasional.spec.ts.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

import { active, at, noOverflow, open, pin, stage, story, storyTo } from "./landing.helper";

const LAST = ["0.1", "1.4", "2.4", "3.1", "4.0", "5.6"]; // langkah.adegan terakhir
const TITLES = [
  "Satu gudang, dua toko, dua tanggal kirim.",
  "Toko A kehabisan. Toko B kebanyakan.",
  "Agen memeriksa semua kemungkinan.",
  "Agen mengusulkan tukar tanggal.",
  "Keputusannya tetap di tangan manusia.",
  "Kedua toko aman selama seminggu.",
];

for (const [width, height] of [[1024, 768], [1280, 640], [1366, 768], [1440, 900], [1920, 950]] as const)
  test(`${width}x${height}: selama ditahan, tiap langkah terlihat utuh di bawah header`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const [i, title] of TITLES.entries()) {
      await storyTo(page, i);
      await expect.poll(() => at(page), { message: title }).toBe(LAST[i]);
      await expect(active(page).getByRole("heading")).toHaveText(title);
      const [top, bottom] = await active(page).evaluate((li) => {
        const parts = [...li.firstElementChild!.children].map((el) => el.getBoundingClientRect());
        return [Math.min(...parts.map((box) => box.top)), Math.max(...parts.map((box) => box.bottom))];
      });
      expect(top, `${title} di bawah header`).toBeGreaterThanOrEqual(72);
      expect(bottom, `${title} muat`).toBeLessThanOrEqual(height);
      expect(Math.round((await stage(page).boundingBox())!.y), "panggung tetap di tempat").toBe(73);
    }
  });

for (const [width, height] of [[320, 640], [360, 740], [390, 664], [412, 915], [768, 1024], [900, 700], [1024, 768], [1280, 640]] as const)
  test(`${width}x${height}: tidak ada isi cerita yang keluar dari kotaknya atau bertumpuk`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const [i, title] of TITLES.entries()) {
      await storyTo(page, i, 0.9);
      await expect(active(page).getByRole("heading")).toHaveText(title);
      const found = await story(page).evaluate((root) => {
        const spill = [...root.querySelectorAll<HTMLElement>("h3, p, li, th, td, table, strong, button, dd, dt")]
          .filter((el) => el.clientWidth > 1 && el.checkVisibility() && el.scrollWidth > el.clientWidth + 1)
          .map((el) => `melebar: ${el.textContent?.trim().slice(0, 30)}`);
        const items = [...root.querySelectorAll("li[data-active]")].map((li) => [li, li.firstElementChild!].map((el) => el.getBoundingClientRect()));
        const loose = items.filter(([item, block]) => block.top < item.top - 1 || block.bottom > item.bottom + 1).map(() => "keluar dari tempatnya");
        return [...spill, ...loose];
      });
      expect(found, title).toEqual([]);
    }
    await noOverflow(page);
  });

test.describe("V04 cerita mengikuti guliran", () => {
  test.beforeEach(async ({ page }) => page.setViewportSize({ width: 1440, height: 900 }));

  test("maju tanpa meloncat, angkanya dari simulator, dan bisa kembali", async ({ page }) => {
    await open(page);
    const seen: string[] = [];
    for (const step of TITLES.keys())
      for (const far of [0, 0.25, 0.5, 0.75, 1]) {
        await storyTo(page, step, far);
        await page.waitForTimeout(60);
        seen.push(await at(page));
      }
    expect(seen).toEqual([...seen].sort());
    for (const last of LAST) expect(seen).toContain(last);

    await storyTo(page, 1);
    const days = (shop: string) => active(page).getByRole("group", { name: `Stok akhir hari Toko ${shop}` });
    await expect(days("A").locator("b")).toHaveText(["8", "4", "0", "0", "0", "20", "16"]);
    await expect(days("B").locator("b")).toHaveText(["28", "46", "44", "42", "40", "38", "36"]);
    await expect(days("A")).toContainText("Rak kosong");
    await storyTo(page, 1, 0.35);
    await expect(days("B")).toContainText(/Lebih [246] unit dari isi rak/);
    await expect(pin(page, "B")).toContainText(/Lebih [246] unit/);
    await storyTo(page, 2);
    await expect(active(page).locator("li[data-state=next]")).toHaveCount(0);
    await expect(pin(page, "B")).toContainText("Dipilih");
    await storyTo(page, 3);
    await expect(active(page)).toContainText("Toko AHari ke-6Hari ke-2");
    await expect(active(page)).toContainText("Toko BHari ke-2Hari ke-6");
  });

  test("pengunjung memutuskan sendiri: satu penolakan menghentikan, semua setuju memberlakukan", async ({ page }) => {
    await open(page);
    await storyTo(page, 4);
    const choose = active(page);
    await expect(choose).toContainText("Anda sebagai Toko A.");
    await choose.getByRole("button", { name: "Setujui" }).click();
    await expect(choose).toContainText("Anda sebagai Toko B.");
    await choose.getByRole("button", { name: "Tolak" }).click();
    await expect(choose).toContainText("Toko B menolak. Usulan berhenti dan jadwal awal tetap dipakai.");
    await expect(choose.locator("li").nth(2)).toContainText("Tidak dimintai");
    await storyTo(page, 5);
    await expect(active(page).getByRole("heading")).toHaveText("Ditolak, jadi jadwal awal tetap.");
    await expect(active(page).locator("dd")).toHaveText(["12 unit", "6 unit"]);

    await storyTo(page, 4);
    await choose.getByRole("button", { name: "Ulangi" }).click();
    await choose.getByRole("button", { name: "Setujui" }).click();
    await choose.getByRole("button", { name: "Setujui" }).click();
    await expect(choose).toContainText("Anda sebagai Distributor.");
    await choose.getByRole("button", { name: "Sahkan" }).click();
    await expect(choose).toContainText("Jadwal baru berlaku.");
    await storyTo(page, 5);
    await expect(active(page).getByRole("heading")).toHaveText(TITLES[5]);
    await expect(active(page).locator("dd")).toHaveText(["0 unit", "0 unit"]);
    await active(page).getByRole("button", { name: "Ditolak" }).click();
    await expect(active(page).locator("dd")).toHaveText(["12 unit", "6 unit"]);
  });
});

test("layar aplikasi: tiap tab memuat gambar komputer dan ponsel, tombol panah berpindah tab", async ({ page }) => {
  await open(page);
  const part = page.locator("#aplikasi");
  await part.scrollIntoViewIfNeeded();
  const tabs = part.getByRole("tab");
  await expect(tabs).toHaveText(["Papan jadwal", "Agen", "Usulan", "Persetujuan toko", "Riwayat"]);
  await tabs.first().focus();
  for (const name of ["Papan jadwal", "Agen", "Usulan", "Persetujuan toko", "Riwayat"]) {
    await expect(part.getByRole("tab", { selected: true })).toHaveText(name);
    await expect(part.getByRole("tab", { selected: true })).toBeFocused();
    const pictures = part.getByRole("tabpanel").getByRole("img");
    await expect(pictures).toHaveCount(2);
    for (const picture of await pictures.all())
      await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await page.keyboard.press("ArrowRight");
  }
});

test.describe("V13 gerak dikurangi dan layar kecil", () => {
  test("gerak dikurangi: tiap langkah langsung tampil dengan hasilnya", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    for (const i of TITLES.keys()) {
      await storyTo(page, i, 0);
      await expect.poll(() => at(page)).toBe(LAST[i]);
    }
  });

  for (const [width, height] of [[1440, 900], [1366, 768], [768, 1024], [390, 844], [320, 640]] as const)
    test(`${width}x${height}: tanpa gulir mendatar, target sentuh cukup besar`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      await noOverflow(page);
      for (const i of [-1, 4, 5]) {
        if (i >= 0) await storyTo(page, i);
        const small = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("main button, header a, main a, summary")]
            .filter((el) => el.checkVisibility({ visibilityProperty: true }) && !el.closest("nextjs-portal"))
            .map((el) => ({ name: el.textContent, box: el.getBoundingClientRect() }))
            .filter(({ box }) => box.width > 1 && (box.height < 43.5 || box.width < 32))
            .map(({ name, box }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`),
        );
        expect(small).toEqual([]);
      }
    });
});

test("semua ajakan menuju halaman masuk atau simulasi", async ({ page }) => {
  await open(page);
  const header = page.getByRole("banner");
  await expect(page.locator("section[aria-labelledby=judul]").getByRole("link", { name: "Coba aplikasinya" })).toHaveAttribute("href", "/login");
  await expect(page.locator("#penutup").getByRole("link", { name: "Masuk ke aplikasi" })).toHaveAttribute("href", "/login");
  await header.getByRole("link", { name: "Coba simulasi" }).click();
  await expect(active(page).getByRole("button", { name: "Setujui" })).toBeInViewport();
  await header.getByRole("link", { name: "Masuk", exact: true }).click();
  await expect(page.getByLabel("Nama pengguna")).toBeVisible();
});

test("header menandai bagian aktif", async ({ page }) => {
  await open(page);
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  for (const name of ["Aplikasi", "Fitur", "Cara kerja", "Fitur", "Aplikasi", "Fitur"]) {
    await nav.getByRole("link", { name }).click();
    await expect(nav.locator("[aria-current]")).toHaveText(name);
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
  for (const id of ["#cara-kerja", "#fitur", "#aplikasi", "#penutup"]) {
    await page.locator(id).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    expect(await page.locator("canvas").count()).toBeLessThanOrEqual(1);
  }
  const dead = await page.evaluate(() =>
    [...document.querySelectorAll("a")]
      .map((a) => a.getAttribute("href") ?? "")
      .filter((href) => (href.startsWith("#") ? !document.getElementById(href.slice(1)) : href !== "https://github.com/hanif-12-01/RePasok-GDGOC-IPB-softdev")),
  );
  expect([...new Set(dead)]).toEqual(["/login"]); // satu-satunya tautan ke dalam aplikasi
  expect((await page.request.get("/login")).status()).toBe(200);
  // pembuat model 3D lama dan lisensinya tetap wajib disebut di README (CC BY 4.0) selama berkasnya ikut dibagikan
  const readme = readFileSync("../../README.md", "utf8");
  expect(readme.match(/https:\/\/sketchfab\.com\/3d-models\//g)).toHaveLength(7);
  expect(readme).toContain("https://creativecommons.org/licenses/by/4.0/");
  expect(foreign).toEqual([]);
  expect(errors).toEqual([]);
});

test("V16 halaman menyebut data contoh dan tidak menjanjikan hal yang belum ada", async ({ page }) => {
  await open(page);
  await storyTo(page, 1);
  await expect(page.getByText("Simulasi dengan data contoh")).toBeVisible();
  const text = await page.locator("body").innerText();
  expect(text).toContain("Prototipe GDGoC IPB Tech League 2026 dengan data sintetis.");
  expect(text).not.toMatch(/\d+\s?%|real[- ]?time|terbukti|pelanggan kami|dipercaya|testimoni|dijamin|TukarGiliran/i);
});
