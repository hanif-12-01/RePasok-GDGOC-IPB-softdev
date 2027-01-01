"use client";

import Link from "next/link";
import { Empty, Skeleton } from "@/components/Empty";
import { Icon } from "@/components/Icon";
import { ErrorNotice } from "@/components/Notice";
import { ProtectedPage } from "@/components/ProtectedPage";
import { ScheduleChange } from "@/components/ScheduleChange";
import { StatusBadge } from "@/components/StatusBadge";
import { StoreMark } from "@/components/StoreMark";
import { APP_CONFIG } from "@/lib/config";
import { formatDate, formatDateTime, formatStore } from "@/lib/format";
import { usePolling, useResource } from "@/lib/hooks";
import { PROPOSAL_STATE_TEXT } from "@/lib/labels";
import type { ItemList, Order, ProposalListItem, ProposalState, Role, StockItem } from "@/lib/types";
import { today } from "@/lib/week";

const OPEN: ReadonlySet<ProposalState> = new Set(["DRAFT", "PENDING", "READY"]);

/** Ajakan pada kartu: hanya bila giliran akun ini untuk bertindak. */
function nextAction(item: ProposalListItem): string | null {
  if ("orders" in item.my_impact) {
    if (item.state === "DRAFT") return "Periksa dan kirim ke toko";
    if (item.state === "READY") return "Periksa dan sahkan";
    return null;
  }
  return item.state === "PENDING" && !item.my_impact.my_choice ? "Jawab usulan" : null;
}

/** Pihak yang ditunggu. Hanya distributor yang menerima keputusan kedua toko dari server. */
function waitingFor(item: ProposalListItem): string | null {
  if (item.state !== "PENDING" || !("orders" in item.my_impact)) return null;
  const stores = item.my_impact.orders.filter((order) => !order.decision).map((order) => formatStore(order.store_id));
  return stores.length ? `Menunggu jawaban ${stores.join(" dan ")}. ` : null;
}

function ProposalCard({ item }: { item: ProposalListItem }) {
  const impact = item.my_impact;
  const text = PROPOSAL_STATE_TEXT[item.state];
  const action = nextAction(item);
  const rows = "orders" in impact ? impact.orders : [impact];
  const title =
    "orders" in impact
      ? impact.orders.map((order) => formatStore(order.store_id)).join(" dan ")
      : `${impact.sku} · ${impact.qty} ${impact.unit}`;
  return (
    <li className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <StatusBadge label={text.label} tone={text.tone} />
      </div>
      <ul className="changes">
        {rows.map((row) => (
          <li key={row.order_id}>
            {"store_id" in row ? (
              <span className="change-who">
                <StoreMark storeId={row.store_id} />
                <span>
                  {formatStore(row.store_id)} <small className="muted">{row.order_id}</small>
                </span>
              </span>
            ) : (
              <span className="muted">Pesanan {row.order_id}</span>
            )}
            <ScheduleChange from={row.current_eta_date} to={row.proposed_eta_date} />
          </li>
        ))}
      </ul>
      <p className="muted">
        {waitingFor(item)}
        {item.expires_at && OPEN.has(item.state) && `Batas jawab ${formatDateTime(item.expires_at)}. `}
        Nomor usulan {item.proposal_id.replace(/^prop-/, "").slice(0, 6).toUpperCase()}
      </p>
      <Link
        href={`/usulan/${encodeURIComponent(item.proposal_id)}`}
        className={action ? "button primary" : "button"}
      >
        {action ?? "Lihat rincian"}
        <span className="sr-only"> untuk {title}</span>
      </Link>
    </li>
  );
}

const EMPTY: Record<Role, { title: string; text: string; href: string; link: string }> = {
  DISTRIBUTOR: {
    title: "Belum ada usulan terbuka",
    text: "Minta agen mencari pertukaran, atau mulai dari satu pesanan di Jadwal.",
    href: "/agen",
    link: "Tanya agen",
  },
  STORE: {
    title: "Belum ada usulan yang perlu Anda jawab",
    text: "Usulan baru muncul sendiri di sini. Pastikan catatan stok toko Anda tetap baru.",
    href: "/kondisi-toko",
    link: "Periksa kondisi toko",
  },
};

const SECTIONS: Record<Role, { action: string; waiting: string }> = {
  DISTRIBUTOR: { action: "Perlu tindakan Anda", waiting: "Menunggu toko" },
  STORE: { action: "Perlu jawaban Anda", waiting: "Menunggu pihak lain" },
};

function Group({ id, title, items }: { id: string; title: string; items: ProposalListItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <ul className="cards">
        {items.map((item) => (
          <ProposalCard key={item.proposal_id} item={item} />
        ))}
      </ul>
    </section>
  );
}

/** Keadaan toko sendiri dalam sekali lihat: cukup sampai kapan dan kapan kiriman datang. */
function StoreGlance() {
  const stocks = useResource<ItemList<StockItem>>("/stocks");
  const orders = useResource<ItemList<Order>>("/orders");
  const stock = stocks.data?.items[0];
  const from = today();
  const next = orders.data?.items
    .filter((order) => order.slot.eta_date >= from)
    .sort((a, b) => a.slot.eta_date.localeCompare(b.slot.eta_date))[0];
  // Gangguan di sini tidak menghalangi menjawab usulan; rinciannya ada di Kondisi toko.
  if (!stocks.data || !orders.data) return null;
  const days = stock && stock.daily_demand > 0 ? Math.floor(stock.available / stock.daily_demand) : null;
  const fresh = stock?.is_fresh;
  return (
    <section className="glance" aria-label="Keadaan toko Anda">
      <Link href="/kondisi-toko" data-tone={fresh ? "ok" : "wait"}>
        <Icon name="shop" size={24} />
        <span>
          <small>Stok tercatat{stock && !fresh ? ", perlu diperbarui" : ""}</small>
          <strong>{stock ? `${stock.available} ${stock.unit}` : "Belum diisi"}</strong>
          {days !== null && <span>Cukup {days} hari tanpa kiriman</span>}
        </span>
      </Link>
      <Link href="/kondisi-toko">
        <Icon name="calendar" size={24} />
        <span>
          <small>Kiriman berikutnya</small>
          <strong>{next ? formatDate(next.slot.eta_date) : "Belum dijadwalkan"}</strong>
          {next && (
            <span>
              {next.qty} {next.unit} · {next.sku}
            </span>
          )}
        </span>
      </Link>
    </section>
  );
}

function ProposalInbox({ role }: { role: Role }) {
  const list = useResource<ItemList<ProposalListItem>>("/proposals");
  usePolling(true, list, APP_CONFIG.proposalPollIntervalMs);
  const items = list.data?.items ?? [];
  const open = items.filter((item) => OPEN.has(item.state));
  return (
    <>
      {role === "STORE" && <StoreGlance />}
      <ErrorNotice error={list.error} onRetry={() => void list.reload()} />
      {!list.data && list.loading && <Skeleton label="Memuat usulan…" rows={3} />}
      {list.data && open.length === 0 && (
        <div className="card">
          <Empty
            icon="swap"
            title={EMPTY[role].title}
            action={
              <Link className="button primary" href={EMPTY[role].href}>
                {EMPTY[role].link}
              </Link>
            }
          >
            {EMPTY[role].text}
          </Empty>
        </div>
      )}
      <Group
        id="judul-perlu"
        title={SECTIONS[role].action}
        items={open.filter((item) => nextAction(item) !== null)}
      />
      <Group
        id="judul-menunggu"
        title={SECTIONS[role].waiting}
        items={open.filter((item) => nextAction(item) === null)}
      />
      <Group id="judul-selesai" title="Sudah selesai" items={items.filter((item) => !OPEN.has(item.state))} />
    </>
  );
}

export function ProposalListScreen() {
  return <ProtectedPage title="Usulan">{(me) => <ProposalInbox role={me.role} />}</ProtectedPage>;
}
