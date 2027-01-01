"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Empty, Skeleton } from "@/components/Empty";
import { ErrorNotice, SuccessNotice, Warning } from "@/components/Notice";
import { ProtectedPage } from "@/components/ProtectedPage";
import { StatusBadge } from "@/components/StatusBadge";
import { apiMutate } from "@/lib/api-client";
import { APP_CONFIG } from "@/lib/config";
import { formatDate, formatDateTime, formatRupiah, toLocalInputValue } from "@/lib/format";
import { useAction, useResource } from "@/lib/hooks";
import { lockReason, ORDER_STATUS_LABELS } from "@/lib/labels";
import type { ItemList, Order, StockItem } from "@/lib/types";

const EMPTY_FORM = {
  sku: "",
  available: "",
  capacity: "",
  daily_demand: "",
  unit: "",
  measured_at: "",
};

function isStale(stock: StockItem): boolean {
  const age = Date.now() - new Date(stock.measured_at).getTime();
  return !stock.is_fresh || age > APP_CONFIG.staleStockAfterMs;
}

function StoreCondition() {
  const stocks = useResource<ItemList<StockItem>>("/stocks");
  const orders = useResource<ItemList<Order>>("/orders");
  const [form, setForm] = useState(EMPTY_FORM);
  const [formProblem, setFormProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const available = useRef<HTMLInputElement>(null);

  async function reloadAll() {
    const results = await Promise.all([stocks.reload(), orders.reload()]);
    return results.every(Boolean);
  }
  const save = useAction(reloadAll);
  const optIn = useAction(reloadAll);

  const stockItems = stocks.data?.items ?? [];
  const orderItems = orders.data?.items ?? [];
  const knownSkus = [...new Set([...stockItems, ...orderItems].map((x) => x.sku))];
  const knownUnits = [...new Set([...stockItems, ...orderItems].map((x) => x.unit))];

  // Data yang kosong atau satuannya berbeda dibanding pesanan.
  const missingSkus =
    stocks.data && orders.data
      ? [...new Set(orderItems.map((o) => o.sku))].filter(
          (sku) => !stockItems.some((s) => s.sku === sku)
        )
      : [];
  const unitMismatches = orderItems.flatMap((order) => {
    const stock = stockItems.find((s) => s.sku === order.sku);
    return stock && stock.unit !== order.unit
      ? [{ orderId: order.id, sku: order.sku, orderUnit: order.unit, stockUnit: stock.unit }]
      : [];
  });

  // Formulir terbuka sendiri selama belum ada stok yang tercatat.
  const showForm = editing || (stocks.data !== null && (stockItems.length === 0 || missingSkus.length > 0));

  useEffect(() => {
    if (editing) available.current?.focus();
  }, [editing]);

  function setField(name: keyof typeof EMPTY_FORM, value: string) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const measuredAt = new Date(form.measured_at);
    if (measuredAt.getTime() > Date.now() + 60_000) {
      setFormProblem("Waktu pencatatan tidak boleh di masa depan.");
      return;
    }
    if (!form.sku.trim() || !form.unit.trim()) {
      setFormProblem("SKU dan satuan wajib diisi.");
      return;
    }
    setFormProblem(null);
    const sku = form.sku.trim();
    void save
      .run(
        "stock",
        async () => {
          await apiMutate<StockItem>("POST", "/stocks", {
            sku,
            available: Number(form.available),
            capacity: Number(form.capacity),
            daily_demand: Number(form.daily_demand),
            unit: form.unit.trim(),
            measured_at: measuredAt.toISOString(),
          });
          await stocks.reload();
        },
        `stok ${sku} tersimpan. Usulan yang memakai data lama tidak berlaku lagi.`
      )
      .then((ok) => {
        if (!ok) return;
        setForm(EMPTY_FORM);
        setEditing(false);
      });
  }

  function toggleOptIn(order: Order, value: boolean) {
    void optIn.run(
      order.id,
      async () => {
        await apiMutate("PATCH", `/orders/${encodeURIComponent(order.id)}`, {
          opt_in: value,
          expected_revision: order.revision,
        });
        await orders.reload();
      },
      value ? "Kesediaan tukar jadwal disimpan." : "Kesediaan tukar jadwal dicabut."
    );
  }

  return (
    <div className="store-grid">
      <section className="card" aria-labelledby="judul-stok">
        <h2 id="judul-stok">Stok saat ini</h2>
        <SuccessNotice message={save.notice} />
        <ErrorNotice error={stocks.error} onRetry={() => void stocks.reload()} />
        {stocks.loading && !stocks.data && <Skeleton label="Memuat stok…" rows={3} />}
        {stocks.data && stockItems.length === 0 && (
          <Warning>Data stok masih kosong. Isi formulir di bawah.</Warning>
        )}
        {missingSkus.map((sku) => (
          <Warning key={sku}>Stok untuk SKU {sku} (ada di pesanan) belum diisi.</Warning>
        ))}
        {unitMismatches.map((m) => (
          <Warning key={m.orderId}>
            Satuan SKU {m.sku} berbeda: stok memakai “{m.stockUnit}”, pesanan memakai “
            {m.orderUnit}”.
          </Warning>
        ))}
        <ul className="stack">
          {stockItems.map((stock) => (
            <li key={stock.id}>
              <div className="card-head">
                <h3>{stock.sku}</h3>
                <StatusBadge
                label={isStale(stock) ? "Perlu diperbarui" : "Data terkini"}
                tone={isStale(stock) ? "wait" : "ok"}
              />
              </div>
              <p className="stock-now">
                <b>{stock.available}</b> {stock.unit}
                <span>
                  {stock.daily_demand > 0
                    ? `Cukup untuk ${Math.floor(stock.available / stock.daily_demand)} hari tanpa kiriman`
                    : "Belum ada pemakaian harian"}
                </span>
              </p>
              <div className="shelf" aria-hidden="true">
                <i style={{ width: `${Math.min(100, Math.round((stock.available / stock.capacity) * 100))}%` }} />
              </div>
              <dl className="facts">
                <div>
                  <dt>Batas rak</dt>
                  <dd>
                    {stock.capacity} {stock.unit}
                  </dd>
                </div>
                <div>
                  <dt>Terpakai per hari</dt>
                  <dd>
                    {stock.daily_demand} {stock.unit}
                  </dd>
                </div>
                <div>
                  <dt>Dicatat</dt>
                  <dd>{formatDateTime(stock.measured_at)}</dd>
                </div>
              </dl>
              {isStale(stock) && (
                <Warning>
                  Data berumur lebih dari 24 jam atau waktu pencatatannya tidak valid. Perbarui
                  sebelum analisis.
                </Warning>
              )}
              {stock.available > stock.capacity && (
                <Warning>Stok tersedia melebihi batas rak.</Warning>
              )}
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setForm({
                    sku: stock.sku,
                    unit: stock.unit,
                    capacity: String(stock.capacity),
                    daily_demand: String(stock.daily_demand),
                    available: "",
                    measured_at: "",
                  });
                  setEditing(true);
                  available.current?.focus();
                }}
              >
                Perbarui {stock.sku}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <form className="card stock-form" onSubmit={handleSubmit} aria-labelledby="judul-form-stok" hidden={!showForm}>
        <h2 id="judul-form-stok">Catat stok</h2>
        <p className="muted">Jadwal tidak langsung berubah. Usulan yang memakai data lama menjadi tidak berlaku.</p>
        <ErrorNotice error={save.error} mutation />
        {formProblem && (
          <p className="notice" data-tone="bad" role="alert">
            {formProblem}
          </p>
        )}
        <label className="field">
          <span>Kode produk (SKU)</span>
          <input
            list="daftar-sku"
            required
            maxLength={64}
            value={form.sku}
            onChange={(e) => setField("sku", e.target.value)}
          />
        </label>
        <label className="field">
          <span>Satuan</span>
          <input
            list="daftar-satuan"
            required
            maxLength={32}
            value={form.unit}
            onChange={(e) => setField("unit", e.target.value)}
          />
        </label>
        <label className="field">
          <span>Stok tersedia</span>
          <input
            ref={available}
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            required
            value={form.available}
            onChange={(e) => setField("available", e.target.value)}
          />
        </label>
        <label className="field">
          <span>Batas rak (kapasitas)</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            required
            value={form.capacity}
            onChange={(e) => setField("capacity", e.target.value)}
          />
        </label>
        <label className="field">
          <span>Kebutuhan per hari</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            step={1}
            required
            value={form.daily_demand}
            onChange={(e) => setField("daily_demand", e.target.value)}
          />
        </label>
        <label className="field">
          <span>Waktu pencatatan (waktu perangkat)</span>
          <input
            type="datetime-local"
            required
            value={form.measured_at}
            onChange={(e) => setField("measured_at", e.target.value)}
          />
        </label>
        <div className="actions">
          <button
            type="button"
            onClick={() => setField("measured_at", toLocalInputValue(new Date()))}
          >
            Isi waktu sekarang
          </button>
          <button type="submit" className="primary" disabled={save.busy !== null}>
            {save.busy ? "Menyimpan…" : "Simpan stok"}
          </button>
          {editing && (
            <button type="button" className="link-button" onClick={() => setEditing(false)}>
              Batal
            </button>
          )}
        </div>
        <datalist id="daftar-sku">
          {knownSkus.map((sku) => (
            <option key={sku} value={sku} />
          ))}
        </datalist>
        <datalist id="daftar-satuan">
          {knownUnits.map((unit) => (
            <option key={unit} value={unit} />
          ))}
        </datalist>
      </form>

      <section className="card store-orders" aria-labelledby="judul-pesanan">
        <h2 id="judul-pesanan">Kiriman yang akan datang</h2>
        <ErrorNotice error={orders.error} onRetry={() => void orders.reload()} />
        <ErrorNotice error={optIn.error} mutation />
        <SuccessNotice message={optIn.notice} />
        {orders.loading && !orders.data && <Skeleton label="Memuat pesanan…" rows={3} />}
        {orders.data && orderItems.length === 0 && (
          <Empty icon="box" title="Belum ada kiriman">
            Kiriman yang dijadwalkan gudang untuk toko Anda tampil di sini.
          </Empty>
        )}
        <ul className="stack">
          {orderItems.map((order) => {
            const locked = lockReason(order.status);
            return (
              <li key={order.id}>
                <div className="card-head">
                  <h3>
                  {order.sku} · {order.qty} {order.unit}
                </h3>
                  <StatusBadge label={ORDER_STATUS_LABELS[order.status] ?? order.status} />
                </div>
                <p className="muted">Pesanan {order.id}</p>
                <dl className="facts">
                  <div>
                  <dt>Jadwal tiba</dt>
                  <dd>{formatDate(order.slot.eta_date)}</dd>
                  </div>
                  <div>
                  <dt>Rentang penerimaan</dt>
                  <dd>
                    {formatDate(order.earliest)} – {formatDate(order.latest)}
                  </dd>
                  </div>
                  <div>
                  <dt>Batas perubahan</dt>
                  <dd>{formatDateTime(order.slot.cutoff_at)}</dd>
                  </div>
                  <div>
                  <dt>Biaya kirim</dt>
                  <dd>{formatRupiah(order.slot.cost_idr)}</dd>
                  </div>
                </dl>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={order.opt_in}
                    disabled={locked !== null || optIn.busy !== null}
                    onChange={(e) => toggleOptIn(order, e.target.checked)}
                  />
                  <span>Saya bersedia jadwal pesanan ini ditukar</span>
                </label>
                <p className="muted">
                  Status kesediaan: <strong>{order.opt_in ? "Bersedia" : "Belum bersedia"}</strong>
                  {optIn.busy === order.id ? " (menyimpan…)" : ""}
                </p>
                {locked && <p className="muted">{locked}</p>}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

export function StoreScreen() {
  return (
    <ProtectedPage title="Kondisi toko" role="STORE">
      {() => <StoreCondition />}
    </ProtectedPage>
  );
}
