import { readFileSync } from "node:fs";
// Bagian di bawah hero: demo (masalah dan cara kerja), ruang kerja, dan jalan ke halaman masuk.
// Halaman ini hanya menjelaskan. Alur persetujuan dijalankan di aplikasi dan diuji di operasional.spec.ts.
import { expect, test, type Page } from "@playwright/test";

const tour = (page: Page) => page.locator("#cara-kerja");
const scene = (page: Page, id: string) => page.locator(`${id} div[data-turn]`);

const panel = (page: Page) => page.locator("#cara-kerja [data-step]");
const LAST = ["0.4", "1.8", "2.5", "3.4"]; // langkah.adegan terakhir
const STEPS = ["masalah", "cari pasangan", "uji rencana", "ajukan"];
const at = (page: Page) => panel(page).evaluate((el) => `${el.dataset.step}.${el.dataset.beat}`);

/** Gulirkan halaman ke satu proses: `far` 0 baru masuk, 1 selesai. */
async function storyTo(page: Page, step: number, far = 0.95) {
  await page.locator("#cara-kerja ol > li").nth(step).evaluate((item, far) => {
    const block = item.firstElementChild as HTMLElement;
    const top = parseFloat(getComputedStyle(block).scrollMarginTop) || 73;
    const span = (item as HTMLElement).offsetHeight - block.offsetHeight || (window.innerHeight - top) * 0.3;
    window.scrollTo({ top: item.getBoundingClientRect().top + window.scrollY - top + span * far, behavior: "instant" });
  }, far);
}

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
  await storyTo(page, 0);
  const days = (shop: string) => tour(page).getByRole("group", { name: `Stok akhir hari Toko ${shop}` });
  await expect(days("A")).toContainText("kurang 12 unit");
  await expect(days("A").locator("b")).toHaveText(["8", "4", "0", "0", "0", "20", "16"]);
  await expect(days("B")).toContainText("lebih 6 unit dari isi rak");
  await expect(days("B").locator("b")).toHaveText(["28", "46", "44", "42", "40", "38", "36"]);
  await expect(tour(page).getByText("Kiriman keduanya sama: 20 unit dari satu distributor.")).toBeVisible();
  await expect(page.locator('img[src*="/landing/foto/"], img[srcset*="/landing/foto/"]')).toHaveCount(0);
});

for (const [width, height] of [[390, 664], [390, 844], [768, 700], [920, 700], [1024, 768], [1280, 620], [1366, 650], [1440, 900], [1920, 950]] as const)
  test(`${width}x${height}: panggung memenuhi layar; tiap penjelasan, ruang kerja, dan penutup muat`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const wide = width > 760;
    const pinned = wide ? height >= 600 : height >= 760;
    for (const [i, name] of STEPS.entries()) {
      await storyTo(page, i);
      await expect.poll(() => at(page), { message: name }).toBe(LAST[i]);
      const stage = (await panel(page).locator("[data-stage-3d]").boundingBox())!;
      const full = await page.evaluate(() => document.documentElement.clientWidth);
      expect(Math.round(stage.x + stage.width), "panggung sampai tepi kanan").toBe(full);
      if (wide) {
        expect(Math.round(stage.height), "panggung setinggi layar di bawah header").toBe(height - 73);
        expect(stage.x, "panggung di sebelah kanan penjelasan").toBeGreaterThan(300);
      }
      if (!pinned) continue;
      // selama ditahan, seluruh isi penjelasannya terlihat
      const low = await panel(page)
        .locator("ol > li")
        .nth(i)
        .evaluate((item) => item.firstElementChild!.lastElementChild!.getBoundingClientRect().bottom);
      expect(low, `isi penjelasan ${name}`).toBeLessThanOrEqual(height);
    }
    const tall = (id: string) => page.locator(id).evaluate((el) => Math.round(el.getBoundingClientRect().height));
    // tiap akun punya panelnya sendiri yang muat satu layar; di ponsel panelnya boleh lebih tinggi
    if (width > 600)
      for (const panelHeight of await page.locator("#ruang-kerja li").evaluateAll((items) => items.map((li) => li.getBoundingClientRect().height)))
        expect(panelHeight, "panel ruang kerja").toBeLessThanOrEqual(height - 72);
    if (!wide && height < 720) return; // ponsel pendek: gambar penutup tetap besar, jadi boleh lewat sedikit
    const last = (await tall("section[aria-labelledby=judul-penutup]")) + (await tall("footer"));
    expect(last, "penutup dan kaki halaman").toBeLessThanOrEqual(height - 72);
  });

for (const [width, height] of [[360, 640], [360, 740], [761, 700], [920, 700], [1024, 768], [1200, 700]] as const)
  test(`${width}x${height}: tidak ada isi demo yang keluar dari kotaknya`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const [i, name] of STEPS.entries()) {
      await storyTo(page, i);
      await expect.poll(() => at(page)).toBe(LAST[i]);
      const spill = await page.locator("#cara-kerja").evaluate((root) =>
        [...root.querySelectorAll<HTMLElement>("h3, p, li, th, td, table, strong, [class*=strip]")]
          // label di atas model 3D memang mengambang, bukan isi kotak
          .filter((el) => !el.closest("[class*=frame]"))
          .filter((el) => el.clientWidth > 1 && el.checkVisibility() && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.textContent?.trim().slice(0, 24)),
      );
      expect(spill, name).toEqual([]);
    }
  });

// ukuran ponsel dengan bilah alamat: pendek, jadi penjelasannya tidak menempel
for (const [width, height] of [[360, 640], [390, 664], [395, 700], [412, 915]] as const)
  test(`${width}x${height}: di ponsel tidak ada yang menumpuk`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const clash = () =>
      page.evaluate(() => {
        const box = (el: Element) => el.getBoundingClientRect();
        const found: string[] = [];
        document.querySelectorAll("#cara-kerja ol > li").forEach((li, i) => {
          if (box(li.firstElementChild!).bottom > box(li).bottom + 1) found.push(`penjelasan ${i + 1} keluar dari tempatnya`);
          if (box(li.firstElementChild!).top < box(li).top - 1) found.push(`penjelasan ${i + 1} naik ke atas tempatnya`);
        });
        const [a, b] = [...document.querySelectorAll("#ruang-kerja li")].map(box);
        if (b.top < a.bottom) found.push("kedua ruang kerja tidak tersusun ke bawah");
        if (b.right > document.documentElement.clientWidth) found.push("ruang kerja keluar layar");
        return found;
      });
    for (const i of STEPS.keys()) {
      await storyTo(page, i);
      expect(await clash()).toEqual([]);
    }
    await page.locator("#ruang-kerja").scrollIntoViewIfNeeded();
    expect(await clash()).toEqual([]);
  });

test.describe("V04 cerita demo mengikuti guliran ke bawah", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("dari masalah sampai berhasil diajukan, maju dan mundur, panggung tetap di tempat", async ({ page }) => {
    await open(page);
    const title = tour(page).locator("li[data-active=true] h3");
    await expect(tour(page).locator("ol h3")).toHaveCount(4);
    await expect(tour(page).getByRole("group", { name: "Langkah demo" })).toHaveCount(0);
    await expect(tour(page).getByText(/draf/i)).toHaveCount(0);

    const seen: string[] = [];
    for (let step = 0; step < 4; step++)
      for (const far of [0, 0.25, 0.5, 0.75, 1]) {
        await storyTo(page, step, far);
        await page.waitForTimeout(60);
        seen.push(await at(page));
        expect(Math.round((await panel(page).locator("[data-stage-3d]").boundingBox())!.y)).toBe(73);
      }
    // adegannya tidak pernah meloncat mundur saat digulir ke bawah, dan tiap proses sampai selesai
    expect(seen).toEqual([...seen].sort());
    for (const last of LAST) expect(seen).toContain(last);

    await storyTo(page, 0, 0);
    await expect(title).toHaveText("Rak Toko A kosong sebelum kirimannya tiba.");
    await expect(tour(page).getByText("Hari ke-1", { exact: true })).toBeVisible();
    await storyTo(page, 1);
    await expect(tour(page).locator("li[data-match=true]")).toHaveCount(2);
    await storyTo(page, 3, 0);
    await expect(title).toHaveText("Usulan dikirim ke kedua toko.");
    await storyTo(page, 3);
    await expect(title).toHaveText("Usulan berhasil diajukan.");
    await expect(tour(page).locator("li[data-done=true]")).toHaveText(["Toko ASetuju", "Toko BSetuju", "DistributorDisahkan"]);
    await storyTo(page, 0, 0.5);
    await expect(title).toHaveText("Rak Toko A kosong sebelum kirimannya tiba.");
  });

  test("model 3D: rak A mengosong, lalu truk baru berangkat setelah semua setuju", async ({ page }) => {
    await open(page);
    await storyTo(page, 0, 0);
    const model = scene(page, "#cara-kerja");
    await expect(model).toHaveAttribute("data-cartons", /^A:[1-9]/, { timeout: 20_000 });
    await storyTo(page, 0);
    await expect(model).toHaveAttribute("data-cartons", /^A:0 B:\d+/);
    await storyTo(page, 3, 0.5);
    const parked = await model.getAttribute("data-van");
    await page.waitForTimeout(800);
    expect(await model.getAttribute("data-van")).toBe(parked);
    await storyTo(page, 3);
    await expect.poll(() => model.getAttribute("data-van"), { timeout: 10_000 }).toMatch(/^-4\.60 /);
    await storyTo(page, 3, 0.5);
    await expect.poll(() => model.getAttribute("data-van")).toBe(parked);
  });
});

test("ruang kerja: layar desktop dan HP kedua akun termuat dan peran dijelaskan terpisah", async ({ page }) => {
  await open(page);
  const spaces = page.locator("#ruang-kerja li");
  await expect(spaces.getByRole("heading")).toHaveText(["Akun admin gudang", "Akun toko"]);
  await expect(spaces.getByRole("img")).toHaveCount(4);
  for (const picture of await spaces.getByRole("img").all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }
});

test.describe("V13 papan ketik, gerak dikurangi, dan layar kecil", () => {
  test("gerak dikurangi: tiap proses langsung tampil dengan hasilnya", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    await storyTo(page, 3, 0);
    await expect.poll(() => at(page)).toBe(LAST[3]);
    await expect(tour(page).locator("li[data-active=true] h3")).toHaveText("Usulan berhasil diajukan.");
    await storyTo(page, 0, 0);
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

    test("menu dan cerita demo jalan tanpa 3D", async ({ page }) => {
      await open(page);
      await page.getByText("Menu", { exact: true }).tap();
      await page.getByRole("navigation", { name: "Navigasi ponsel" }).getByRole("link", { name: "Cara kerja" }).tap();
      await expect(page.locator("header details")).not.toHaveAttribute("open", "");
      await storyTo(page, 1);
      await expect(tour(page).locator("li[data-active=true] h3")).toHaveText("Agen mencari toko yang bisa bertukar giliran.");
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
  expect(text).toContain("Prototipe GDGoC IPB Tech League 2026 dengan data sintetis.");
  expect(text).not.toMatch(/\d+\s?%|real[- ]?time|terbukti|pelanggan kami|dipercaya|testimoni|dijamin|TukarGiliran/i);
});
