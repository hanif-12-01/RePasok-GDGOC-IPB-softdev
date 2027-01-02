import { test, expect, type Page } from "@playwright/test";

// Batas bulan dan hari kabisat harus bisa diuji tanpa bergantung tanggal seed server.
async function fixture(page: Page, role: "STORE" | "DISTRIBUTOR" = "DISTRIBUTOR") {
  await page.clock.setFixedTime(new Date("2028-02-25T10:00:00Z"));
  const calls: string[] = [];
  let committed = false;
  const orders = ["a", "b"].map((id, i) => ({
    id: "PO-" + id.toUpperCase(), store_id: "store-" + id, status: "ALLOCATED",
    sku: "KOPI", unit: "dus", qty: 20, revision: 1, opt_in: true,
    earliest: "2028-02-25", latest: "2028-03-07",
    slot: { id, eta_date: i ? "2028-02-28" : "2028-03-01", route_id: "Bogor", service: "Reguler",
      cutoff_at: "2028-02-27T16:00:00Z", cost_idr: 120000 },
  }));
  const proposal = { proposal_id: "p1", state: "DRAFT", my_impact: {
    orders: orders.map((order, i) => ({ order_id: order.id, store_id: order.store_id,
      current_eta_date: order.slot.eta_date, proposed_eta_date: orders[1 - i].slot.eta_date })),
  }};
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice(7);
    calls.push(path);
    const responses: Record<string, unknown> = {
      "/auth/me": { user_id: "uji", role, store_id: role === "STORE" ? "store-a" : null },
      "/orders": { items: orders },
      "/proposals": { items: committed ? [{ ...proposal, state: "COMMITTED" }] : [proposal] },
      "/orders/risks": { items: committed ? [] : [
        { order_id: "PO-A", store_id: "store-a", risk: "AT_RISK", runs_out_on: "2028-02-29" },
        { order_id: "PO-B", store_id: "store-b", risk: "SAFE", overfull_from: "2028-02-28" },
      ] },
      "/stores": { items: orders.map(({ store_id }) => ({ store_id })) },
      "/google-accounts": { items: [
        { id: "1", full_name: "Ayu Pratiwi", store_id: "store-a", email: "ayu@example.test", status: "APPROVED" },
      ] },
      "/conversation": { items: [] },
      "/slots": { items: [] },
    };
    return route.fulfill({ json: responses[path] ?? { items: [] } });
  });
  return {
    calls,
    commit() {
      committed = true;
      [orders[0].slot, orders[1].slot] = [orders[1].slot, orders[0].slot];
    },
  };
}

async function check(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: process.env.E2E_SHOTS + "/" + name + ".png", fullPage: true });
}

test("hari kabisat, lintas bulan dan tahun, serta perubahan resmi", async ({ page }) => {
  const state = await fixture(page);
  await page.goto("/antrean");
  const calendar = page.getByRole("region", { name: "Kalender distribusi" });
  const board = page.getByRole("region", { name: "Daftar pesanan" });
  await expect(calendar.getByRole("button", { name: /28 Feb.*1 kiriman resmi, 1 usulan agen, 1 gudang penuh/ })).toBeVisible();
  const legend = calendar.locator(".legend");
  await expect(legend).toContainText("Usulan agen1");
  await calendar.getByRole("button", { name: /29 Feb.*risiko habis/ }).click();
  await expect(legend).toContainText("Risiko habis1");
  await expect(legend).not.toContainText("Usulan agen1");
  await expect(board.locator("li")).toHaveCount(1);
  await expect(board).toContainText("PO-A");
  await expect(board).toContainText("1 Mar");
  await calendar.getByRole("button", { name: "Bulan berikutnya" }).click();
  await expect(calendar.getByRole("button", { name: /1 Mar.*kiriman resmi, 1 usulan/ })).toBeVisible();
  await calendar.getByLabel("Tahun").fill("2027");
  await calendar.getByLabel("Bulan", { exact: true }).selectOption("2");
  await expect(calendar.getByRole("button", { name: /29 Feb/ })).toHaveCount(0);
  await calendar.getByLabel("Bulan", { exact: true }).selectOption("12");
  await calendar.getByRole("button", { name: "Bulan berikutnya" }).click();
  await expect(calendar.getByLabel("Tahun")).toHaveValue("2028");
  await expect(board).toContainText("Tidak ada agenda bulan ini");
  await calendar.getByRole("button", { name: "Hari ini" }).click();
  await expect(board).toContainText("25 Feb 2028");
  await board.getByText("Lihat sebulan").click();
  state.commit();
  await page.getByRole("button", { name: "Muat ulang" }).click();
  await expect(board).not.toContainText("Usulan agen");
  await expect(board).toContainText("PO-A");
  await expect(board).not.toContainText("PO-B");
  await page.getByRole("button", { name: "Daftar", exact: true }).click();
  await expect(board).toContainText("PO-B");
});

for (const width of [320, 390, 768, 1120, 1440]) {
  test("jadwal dan akun pada " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { calls } = await fixture(page);
    await page.goto("/antrean");
    await expect(page.getByRole("button", { name: /29 Feb.*risiko habis/ })).toBeVisible();
    if (width >= 1120) await expect(page.getByLabel("Pesan untuk agen")).toBeVisible();
    else expect(calls).not.toContain("/conversation");
    expect(calls).not.toContain("/slots");
    await check(page, "kalender-" + width);
    if (width <= 390) {
      if (process.env.E2E_SHOTS) {
        await page.locator(".schedule").evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
        await page.screenshot({ path: process.env.E2E_SHOTS + "/hp-jadwal-" + width + ".png" });
      }
      await page.getByRole("button", { name: "Cari atau saring pesanan" }).click();
      await page.getByRole("searchbox").fill("PO-A");
      await expect(page.locator(".board li")).toHaveCount(1);
      await page.getByRole("button", { name: /PO-A · Toko A/ }).click();
      await page.getByText("Ubah status label", { exact: false }).click();
      await expect(page.getByRole("button", { name: "Simpan status" })).toBeVisible();
      await check(page, "status-" + width);
      if (process.env.E2E_SHOTS) {
        await page.locator(".panel details").evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        await page.screenshot({ path: process.env.E2E_SHOTS + "/label-" + width + ".png", animations: "disabled" });
      }
    }
    await page.getByRole("navigation").getByRole("link", { name: "Akun" }).click();
    await expect(page.getByText("Ayu Pratiwi")).toBeVisible();
    await check(page, "akun-" + width);
    await page.getByText("Cabut akses", { exact: true }).click();
    await page.getByRole("button", { name: "Batal" }).click();
    expect(calls).not.toContain("/google-accounts/1/reject");
  });
}

test("akun toko tidak memuat data admin", async ({ page }) => {
  const { calls } = await fixture(page, "STORE");
  await page.goto("/akun");
  await expect(page.getByRole("heading", { name: "Toko A" })).toBeVisible();
  await expect(page.getByText("Akun Google")).toHaveCount(0);
  expect(calls).not.toContain("/google-accounts");
  expect(calls).not.toContain("/stores");
});

test("ilustrasi agen konsisten di jadwal, rincian, dan halaman chat", async ({ page }) => {
  await fixture(page);
  const robot = 'img[src="/operasional.svg#agent"]';
  await page.goto("/antrean");
  await expect(page.locator(".chat-head " + robot)).toBeVisible();
  await expect(page.locator(".welcome " + robot)).toBeVisible();
  await page.getByRole("button", { name: /PO-A · Toko A/ }).click();
  await expect(page.getByRole("button", { name: /^Tanya agen/ }).locator(robot)).toBeVisible();
  await page.goto("/agen");
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator(".chat-head " + robot)).toBeVisible();
    await expect(page.locator(".welcome " + robot)).toBeVisible();
    await check(page, "agen-" + width);
  }
});
