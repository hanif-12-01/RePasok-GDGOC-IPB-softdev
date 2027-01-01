// Potret layar aplikasi untuk landing dari aplikasi yang berjalan dengan data contoh yang baru diisi.
//   SANDI=... PLAYWRIGHT_CHANNEL=msedge node assets-src/potret-aplikasi.mjs [alamat] <folder-hasil>
// Urutannya satu alur sungguhan: perintah ke agen, kirim usulan, dua toko setuju, distributor mengesahkan.
// Hasil PNG diubah ke WebP di public/landing/app.
import { chromium } from "@playwright/test";

const [url = "http://localhost:3000", out = "."] = process.argv.slice(2);
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });

async function open(user, wide) {
  const context = await browser.newContext(
    wide ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  await page.goto(`${url}/login`);
  await page.getByLabel("Nama pengguna").fill(user);
  await page.getByLabel("Kata sandi").fill(process.env.SANDI);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL((at) => !at.pathname.startsWith("/login"));
  return page;
}
const snap = async (page, name) => {
  await page.waitForTimeout(900);
  await page.evaluate(() => document.activeElement?.blur());
  await page.screenshot({ path: `${out}/${name}.png` });
};
const both = (name, run) => Promise.all([[desk, name], [phone, `${name}-hp`]].map(async ([page, file]) => { await run(page); await snap(page, file); }));

const [desk, phone, tokoA, tokoAHp, tokoB] = await Promise.all([
  open("distributor", true), open("distributor", false), open("toko_a", true), open("toko_a", false), open("toko_b", true),
]);

await both("jadwal", (page) => page.getByText("PO-A · Toko A").waitFor());

await desk.getByLabel("Pesan untuk agen").fill("Amankan Toko A saja");
await desk.getByRole("button", { name: "Kirim", exact: true }).click();
await desk.getByText(/Saya menyiapkan \d draf/).waitFor();
await desk.evaluate(() => scrollTo(0, 0));
await snap(desk, "agen");
await phone.goto(`${url}/agen`);
await phone.getByRole("button", { name: "Riwayat percakapan" }).click();
await phone.getByRole("button", { name: /^Amankan Toko A saja/ }).first().click();
await phone.getByText(/Saya menyiapkan \d draf/).waitFor();
await snap(phone, "agen-hp");

await both("usulan", async (page) => {
  await page.goto(`${url}/usulan`);
  await page.getByRole("link", { name: /Periksa dan kirim ke toko/ }).first().click();
  await page.getByRole("button", { name: "Kirim ke kedua toko" }).waitFor();
});

await desk.getByRole("button", { name: "Kirim ke kedua toko" }).click();
await desk.getByText("Menunggu keputusan toko").first().waitFor();
await Promise.all([[tokoA, "toko"], [tokoAHp, "toko-hp"]].map(async ([page, file]) => {
  await page.goto(`${url}/usulan`);
  await page.getByRole("link", { name: /Jawab usulan/ }).click();
  await page.getByRole("button", { name: "Setujui jadwal ini" }).waitFor();
  await snap(page, file);
}));
await tokoB.goto(`${url}/usulan`);
await tokoB.getByRole("link", { name: /Jawab usulan/ }).click();
for (const page of [tokoA, tokoB]) {
  await page.getByRole("button", { name: "Setujui jadwal ini" }).click();
  const sure = page.getByRole("button", { name: /^Ya/ });
  if (await sure.waitFor({ timeout: 2000 }).then(() => true, () => false)) await sure.click();
  await page.waitForTimeout(1200);
}
await desk.getByRole("link", { name: "Lanjut ke pengesahan" }).click();
await desk.getByRole("button", { name: /^Sahkan/ }).first().click();
await desk.waitForTimeout(1500);
await both("riwayat", async (page) => {
  await page.goto(`${url}/riwayat`);
  await page.getByText("Usulan dikirim ke kedua toko").first().waitFor();
});
await browser.close();
