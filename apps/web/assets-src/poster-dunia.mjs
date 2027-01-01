// Potret gambar diam dunia 3D dari halaman yang sama, berikut letak labelnya.
//   PLAYWRIGHT_CHANNEL=msedge node assets-src/poster-dunia.mjs [alamat] <folder-hasil>
// Jalankan setelah model, kamera (POSES), atau isi cerita berubah. titik.json langsung ditulis ke
// public/landing/dunia; PNG-nya dipudarkan tepinya dan diubah ke WebP oleh poster-dunia.py <folder-hasil>.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const [url = "http://localhost:3000", out = "."] = process.argv.slice(2);
// [nama, langkah, tombol yang ditekan lebih dulu]
const SHOTS = [["pembuka", -1], ["penutup", -1], ["awal", 0], ["masalah", 1], ["agen", 2], ["tukar", 3], ["putusan", 4], ["setuju", 5], ["tolak", 5, "Ditolak"]];
const W = 800, H = 600;

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"] });
// di bawah 901 piksel gambar berada di tengah bingkai, tanpa kolom tulisan
const page = await browser.newPage({ viewport: { width: 880, height: 900 }, deviceScaleFactor: 1.5, reducedMotion: "reduce" });
await page.goto(url);
const on = page.getByRole("button", { name: "Aktifkan 3D" });
await page.waitForTimeout(1200);
if (await on.count()) await on.click();
await page.locator('[data-stage-3d="true"]').waitFor();
await page.addStyleTag({
  content: `[data-stage-3d]{position:fixed!important;inset:0 auto auto 0!important;width:${W}px!important;height:${H}px!important;z-index:99999;background:transparent!important}
  html,body,body *{background:transparent!important;box-shadow:none!important;border-color:transparent!important}
  body *{visibility:hidden!important}canvas{visibility:visible!important}[data-ready]{mask:none!important}`,
});
page.setDefaultTimeout(8000);
const places = {};
for (const [name, step, press] of SHOTS) {
  await page.evaluate((i) => {
    const item = document.querySelectorAll("#cara-kerja ol")[0].children[i];
    const top = item ? parseFloat(getComputedStyle(item.firstElementChild).scrollMarginTop) : 0;
    scrollTo({ top: item ? item.getBoundingClientRect().top + scrollY - top : 0, behavior: "instant" });
  }, step);
  if (press) await page.getByRole("button", { name: press, includeHidden: true }).evaluate((button) => button.click());
  // penutup halaman: kamera mendekat ke gudang
  if (name === "penutup") await page.locator('[data-id="gudang"] button').evaluate((button) => button.click());
  await page.waitForTimeout(2600);
  const spots = await page.locator("[data-stage-3d]").evaluate((stage, [w, h]) =>
    Object.fromEntries([...stage.querySelectorAll("[data-shown]")].map((pin, i) => {
      const [x, y] = pin.style.transform.match(/-?[\d.]+px/g).map(parseFloat);
      return [pin.dataset.id ?? ["kartuA", "kartuB"][i - 4], { x: Number((x / w).toFixed(4)), y: Number((y / h).toFixed(4)) }];
    })), [W, H]);
  console.log(name, await page.evaluate(() => document.querySelector("[data-step]").dataset.step), JSON.stringify(spots.A));
  if (name !== "penutup") places[name] = spots;
  await page.screenshot({ path: `${out}/${name}.png`, clip: { x: 0, y: 0, width: W, height: H }, omitBackground: true });
}
await browser.close();
writeFileSync(fileURLToPath(new URL("../public/landing/dunia/titik.json", import.meta.url)), JSON.stringify(places, null, 2) + "\n");
