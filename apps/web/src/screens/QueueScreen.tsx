"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AddOrderForms } from "@/components/AddOrderForms";
import { AgentChat } from "@/components/AgentChat";
import { Empty, Skeleton } from "@/components/Empty";
import { ErrorNotice } from "@/components/Notice";
import { Icon } from "@/components/Icon";
import { OrderPanel, orderState } from "@/components/OrderPanel";
import { ProtectedPage } from "@/components/ProtectedPage";
import { StatusBadge } from "@/components/StatusBadge";
import { StoreMark } from "@/components/StoreMark";
import { WeekHead, WeekLane } from "@/components/WeekLane";
import { apiMutate } from "@/lib/api-client";
import { riskBadge } from "@/lib/batch";
import { APP_CONFIG } from "@/lib/config";
import { formatDate, formatDateTime, formatDayMonth, formatStore } from "@/lib/format";
import { activeThread, writeDraft } from "@/lib/chat";
import { useAction, usePolling, useResource } from "@/lib/hooks";
import { ORDER_STATUS_LABELS } from "@/lib/labels";
import type {
  BatchOrderFlag,
  DistributorImpact,
  GoogleAccount,
  ItemList,
  Order,
  OrderRisks,
  OrderStatus,
  ProposalListItem,
  SlotListItem,
  StoreItem,
} from "@/lib/types";
import { addDays, today } from "@/lib/week";

type Tab = "action" | "all" | "risk" | "full";

/** Toko yang terancam tampil lebih dulu; sisanya tetap menurut urutan server. */
const RISK_ORDER: Partial<Record<BatchOrderFlag["risk"], number>> = { AT_RISK: 0, AT_RISK_IF_LATE: 1 };

const FILTERS = [
  { value: "all", label: "Semua status" },
  { value: "open", label: "Belum ada usulan" },
  { value: "proposal", label: "Dalam usulan" },
  { value: "blocked", label: "Belum bisa diubah" },
  { value: "locked", label: "Terkunci" },
] as const;

type Filter = (typeof FILTERS)[number]["value"];

/** Usulan yang giliran distributor untuk bertindak: mengirim draf atau mengesahkan. */
function Todo({ items, pending }: { items: ProposalListItem[]; pending: number }) {
  if (items.length === 0 && pending === 0) return null;
  return (
    <section className="todo" aria-labelledby="judul-giliran">
      <h2 id="judul-giliran">Giliran Anda</h2>
      <ul>
        {items.map((item) => {
          const [one, two] = (item.my_impact as DistributorImpact).orders;
          const ready = item.state === "READY";
          return (
            <li key={item.proposal_id}>
              <Link href={`/${ready ? "pengesahan" : "usulan"}/${encodeURIComponent(item.proposal_id)}`}>
                <span className="todo-pair" aria-hidden="true">
                  <StoreMark storeId={one.store_id} />
                  <StoreMark storeId={two.store_id} />
                </span>
                <span>
                  <strong>
                    {formatStore(one.store_id)} tukar dengan {formatStore(two.store_id)}
                  </strong>
                  <small>{ready ? "Kedua toko setuju, tinggal disahkan" : "Draf siap diperiksa"}</small>
                </span>
              </Link>
            </li>
          );
        })}
        {pending > 0 && (
          <li>
            <Link href="/akun">
              <span className="todo-pair" aria-hidden="true">
                <span className="mark"><Icon name="user" /></span>
              </span>
              <span>
                <strong>{pending} pendaftar menunggu persetujuan</strong>
                <small>Tentukan tokonya di halaman Akun</small>
              </span>
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}

function Queue({ userId }: { userId: string }) {
  const router = useRouter();
  const orders = useResource<ItemList<Order>>("/orders");
  const slots = useResource<ItemList<SlotListItem>>("/slots");
  const stores = useResource<ItemList<StoreItem>>("/stores");
  const proposals = useResource<ItemList<ProposalListItem>>("/proposals");
  const risks = useResource<OrderRisks>("/orders/risks");
  const accounts = useResource<ItemList<GoogleAccount>>("/google-accounts");
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  const [instructions, setInstructions] = useState<Record<string, string>>({});
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const lastSelected = useRef<string | null>(null);

  async function reloadAll() {
    const results = await Promise.all([
      orders.reload(),
      slots.reload(),
      stores.reload(),
      proposals.reload(),
      risks.reload(),
      accounts.reload(),
    ]);
    return results.every(Boolean);
  }
  const rowAction = useAction(reloadAll);

  const [ask, setAsk] = useState<{ text: string; id: number } | null>(null);

  // Jawaban toko masuk tanpa perlu memuat ulang halaman.
  usePolling(
    proposals.data?.items.some(({ state }) => state === "PENDING") ?? false,
    proposals,
    APP_CONFIG.proposalPollIntervalMs
  );

  const reloadProposals = proposals.reload;
  const reloadRisks = risks.reload;
  const reloadOrders = orders.reload;
  const afterAgent = useCallback(
    () => Promise.all([reloadProposals(), reloadRisks(), reloadOrders()]),
    [reloadProposals, reloadRisks, reloadOrders]
  );

  /** Di layar lebar agen ada di sebelah papan; di ponsel percakapannya punya layar sendiri. */
  function askAgent(text: string) {
    if (window.matchMedia("(min-width: 1120px)").matches) {
      setAsk((previous) => ({ text, id: (previous?.id ?? 0) + 1 }));
      return;
    }
    writeDraft(activeThread(userId), text);
    router.push("/agen");
  }

  // Fokus pindah ke rincian saat dibuka dan kembali ke barisnya saat ditutup.
  useEffect(() => {
    if (selected) {
      panelHeading.current?.focus({ preventScroll: true });
      // Di ponsel rincian lebih tinggi dari sisa layar: barisnya dibawa ke atas.
      const narrow = window.matchMedia("(max-width: 760px)").matches;
      rows.current.get(selected)?.scrollIntoView({ block: narrow ? "start" : "nearest" });
    }
    else if (lastSelected.current) rows.current.get(lastSelected.current)?.focus();
    lastSelected.current = selected;
  }, [selected]);

  const start = today();
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const items = orders.data?.items ?? [];
  const storeIds = stores.data?.items.map((s) => s.store_id) ?? [];
  const openItems =
    proposals.data?.items.filter(({ state }) => state === "DRAFT" || state === "PENDING" || state === "READY") ?? [];
  const openProposal = (orderId: string) =>
    openItems.find(
      ({ my_impact }) => "orders" in my_impact && my_impact.orders.some((row) => row.order_id === orderId)
    );
  const proposedDate = (orderId: string) => {
    const impact = openProposal(orderId)?.my_impact;
    return impact && "orders" in impact
      ? impact.orders.find((row) => row.order_id === orderId)?.proposed_eta_date
      : undefined;
  };
  const flagOf = (orderId: string) => risks.data?.items.find((flag) => flag.order_id === orderId);
  const riskOf = (orderId: string): BatchOrderFlag["risk"] | undefined => flagOf(orderId)?.risk;

  const turn = openItems.filter(({ state }) => state === "DRAFT" || state === "READY");
  const needsAction = items.filter((order) => {
    const state = openProposal(order.id)?.state;
    return state === "DRAFT" || state === "READY";
  });
  const search = query.trim().toLowerCase();
  const rank = (order: Order) => RISK_ORDER[riskOf(order.id) ?? "SAFE"] ?? 2;
  const groups = {
    all: items,
    risk: items.filter((order) => rank(order) < 2),
    full: items.filter((order) => flagOf(order.id)?.overfull_from),
    action: needsAction,
  };
  const summaries = [
    { id: "all", label: "Semua pesanan", icon: "box", loaded: orders.data },
    { id: "risk", label: "Risiko kehabisan", icon: "alert", loaded: risks.data },
    { id: "full", label: "Gudang kepenuhan", icon: "warehouse", loaded: risks.data },
    { id: "action", label: "Perlu tindakan", icon: "todo", loaded: proposals.data },
  ] as const;
  const visible = groups[tab]
    .filter(
      (order) =>
        (filter === "all" || orderState(order, openProposal(order.id)).key === filter) &&
        (!search ||
          [order.id, order.sku, order.store_id, formatStore(order.store_id)].some((value) =>
            value.toLowerCase().includes(search)
          ))
    )
    .sort((a, b) => rank(a) - rank(b));
  const current = items.find((order) => order.id === selected) ?? null;
  const loading = orders.loading || slots.loading || stores.loading;
  const ready = orders.data !== null && (proposals.data !== null || proposals.error !== null);

  function saveStatus(order: Order, status: OrderStatus) {
    void rowAction.run(
      `status:${order.id}`,
      async () => {
        await apiMutate("PATCH", `/orders/${encodeURIComponent(order.id)}`, {
          label_status: status,
          expected_revision: order.revision,
        });
        await reloadAll();
      },
      `Status pesanan ${order.id} diubah menjadi ${ORDER_STATUS_LABELS[status]}.`
    );
  }

  function startAnalysis(order: Order) {
    void rowAction.run(`analysis:${order.id}`, async () => {
      const job = await apiMutate<{ job_id: string }>("POST", "/analyses", {
        order_id: order.id,
        goal: instructions[order.id]?.trim() || APP_CONFIG.analysisGoal,
      });
      router.push(`/analisis/${encodeURIComponent(job.job_id)}`);
    });
  }

  const pending = accounts.data?.items.filter(({ status }) => status === "PENDING").length ?? 0;
  const next = [...items].filter((order) => order.slot.eta_date >= start).sort((a, b) => a.slot.eta_date.localeCompare(b.slot.eta_date))[0];

  return (
    <div className="workspace">
      <div className="desk">
      <p className="lede" role="status">
        {orders.data && risks.data ? (
          <>
            {groups.risk.length > 0
              ? `${new Set(groups.risk.map((order) => order.store_id)).size} toko terancam kehabisan stok.`
              : "Tidak ada toko yang terancam kehabisan dari pesanan yang bisa diperiksa."}
            {next && ` Kiriman berikutnya ke ${formatStore(next.store_id)}, ${formatDate(next.slot.eta_date)}.`}
          </>
        ) : orders.error || risks.error ? (
          "Sebagian data belum bisa dimuat."
        ) : (
          "Memeriksa jadwal dan stok semua toko…"
        )}
      </p>
      <ErrorNotice error={risks.error} onRetry={() => void risks.reload()} />
      <Todo items={turn} pending={pending} />
      <div className="overview" role="group" aria-label="Saring pesanan berdasarkan kondisi">
        {summaries.map(({ id, label, icon, loaded }) => {
          const count = loaded && orders.data ? groups[id].length : "—";
          return (
            <button key={id} type="button" data-group={id}
              aria-label={`${label} (${count})`} aria-pressed={tab === id}
              disabled={count === "—"}
              onClick={() => {
                setTab(id);
                setQuery("");
                setFilter("all");
                setSelected(null);
              }}
            >
              <span><Icon name={icon} size={23} /></span>
              <b>{count}</b>
              {label}
            </button>
          );
        })}
      </div>
        <section className="schedule" aria-labelledby="judul-papan">
          <div className="toolbar">
            <div>
              <h2 id="judul-papan">Tujuh hari ke depan</h2>
              <small className="muted">{formatDayMonth(start)} – {formatDayMonth(days[6])}</small>
            </div>
            <div className="actions">
              <button type="button" className="quiet" aria-label="Muat ulang" onClick={() => void reloadAll()} disabled={loading}>
                <Icon name="refresh" size={17} />
                <span className="refresh-label">{loading ? "Memuat…" : "Muat ulang"}</span>
              </button>
              <button
                type="button"
                className="primary"
                aria-expanded={adding}
                aria-controls="tambah-pesanan"
                onClick={() => setAdding((on) => !on)}
              >
                <Icon name="plus" size={17} /> Tambah pesanan
              </button>
            </div>
            <div className="toolbar-filters">
              <input
                type="search"
                className="search"
                aria-label="Cari ID pesanan, toko, atau produk"
                placeholder="Cari toko atau pesanan"
                value={query}
                onChange={(e) => { setSelected(null); setQuery(e.target.value); }}
              />
              <label>
                <span className="sr-only">Saring status</span>
                <select value={filter} onChange={(e) => { setSelected(null); setFilter(e.target.value as Filter); }}>
                  {FILTERS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <small className="muted" role="status">{visible.length} pesanan</small>
            </div>
          </div>

          <section id="tambah-pesanan" className="card two-forms" hidden={!adding} aria-label="Tambah slot dan pesanan">
            <AddOrderForms slots={slots} stores={stores} orders={items} reloadAll={reloadAll} />
          </section>

          <ErrorNotice error={orders.error} onRetry={() => void orders.reload()} />
          <ErrorNotice error={proposals.error} onRetry={() => void proposals.reload()} />
          {!current && <ErrorNotice error={rowAction.error} mutation />}

          {!ready && !orders.error && <Skeleton label="Memuat pesanan…" rows={6} />}
          {ready && (
            <>
              <section className="board" aria-label="Daftar pesanan">
                <div className="lane lane-head" aria-hidden="true">
                  <span>Toko</span>
                  <WeekHead days={days} today={start} />
                  <span>Keadaan</span>
                </div>
                <ul>
                  {visible.map((order) => {
                    const state = orderState(order, openProposal(order.id));
                    const scanned = flagOf(order.id);
                    const badge = scanned && riskBadge(scanned);
                    const flag = badge && badge.tone !== "ok" ? badge : null;
                    // Yang ditonjolkan: usulan atau kunci lebih dulu, lalu risiko.
                    const main = state.key !== "open" ? state : (badge ?? {
                      label: risks.loading ? "Memeriksa…" : "Belum diperiksa", tone: "neutral" as const
                    });
                    return (
                      <li key={order.id}>
                        <button
                          type="button"
                          className="lane"
                          aria-expanded={selected === order.id}
                          onClick={() => setSelected(selected === order.id ? null : order.id)}
                          ref={(element) => {
                            if (element) rows.current.set(order.id, element);
                            else rows.current.delete(order.id);
                          }}
                        >
                          <span className="lane-who">
                            <StoreMark storeId={order.store_id} tone={flag?.tone} />
                            <span>
                              <strong>
                                {order.id} · {formatStore(order.store_id)}
                              </strong>
                              <small>
                                {order.qty} {order.unit} · {order.sku}
                              </small>
                            </span>
                          </span>
                          <WeekLane days={days} from={order.slot.eta_date} to={proposedDate(order.id)} />
                          <span className="lane-state">
                            <StatusBadge label={main.label} tone={main.tone} />
                            {scanned?.runs_out_on && (
                              <small className="lane-out">Habis {formatDayMonth(scanned.runs_out_on)}{scanned.risk === "AT_RISK_IF_LATE" && " jika telat"}</small>
                            )}
                            {scanned?.overfull_from && (
                              <small className="lane-out">
                                {scanned.risk === "SAFE" && main !== state ? "Mulai" : "Gudang kepenuhan"}{" "}
                                {formatDayMonth(scanned.overfull_from)}
                              </small>
                            )}
                            <small>
                              {main === state && flag && scanned?.risk !== "SAFE" ? flag.label : `Batas ubah ${formatDateTime(order.slot.cutoff_at)}`}
                            </small>
                          </span>
                        </button>
                        {current?.id === order.id && (
                          <OrderPanel
                            key={current.id}
                            order={current}
                            proposal={openProposal(current.id)}
                            otherStoreId={storeIds.find((id) => id !== current.store_id)}
                            instruction={instructions[current.id]}
                            onInstruction={(value) =>
                              setInstructions((all) => {
                                const next = { ...all };
                                if (value === undefined) delete next[current.id];
                                else next[current.id] = value;
                                return next;
                              })
                            }
                            onAnalyze={() => startAnalysis(current)}
                            onSaveStatus={(status) => saveStatus(current, status)}
                            onAsk={askAgent}
                            flag={flagOf(current.id)}
                            onClose={() => setSelected(null)}
                            action={rowAction}
                            headingRef={panelHeading}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
                {visible.length === 0 &&
                  (items.length === 0 ? (
                    <Empty
                      icon="box"
                      title="Belum ada pesanan"
                      action={
                        <button type="button" className="primary" onClick={() => setAdding(true)}>
                          <Icon name="plus" size={17} /> Tambah pesanan pertama
                        </button>
                      }
                    >
                      Jadwal kiriman tiap toko tampil di sini setelah slot dan pesanannya dibuat.
                    </Empty>
                  ) : (
                    <Empty
                      icon={tab === "all" ? "search" : "check"}
                      title={
                        tab === "action"
                          ? "Tidak ada usulan yang menunggu tindakan Anda"
                          : tab === "risk"
                            ? "Tidak ada toko yang terancam kehabisan"
                            : tab === "full"
                              ? "Tidak ada gudang yang akan kepenuhan"
                              : "Tidak ada pesanan yang cocok"
                      }
                      action={
                        <button
                          type="button"
                          onClick={() => {
                            setTab("all");
                            setQuery("");
                            setFilter("all");
                          }}
                        >
                          Tampilkan semua pesanan
                        </button>
                      }
                    >
                      {query || filter !== "all"
                        ? "Hapus kata pencarian atau saringannya untuk melihat pesanan lain."
                        : "Jadwal yang lain tetap bisa Anda lihat."}
                    </Empty>
                  ))}
              </section>
            </>
          )}
        </section>
      </div>
      <AgentChat
        userId={userId}
        risks={risks.data?.items ?? null}
        proposals={proposals.data?.items ?? []}
        onSettled={afterAgent}
        focus={current ? flagOf(current.id) : undefined}
        ask={ask}
      />
    </div>
  );
}

export function QueueScreen() {
  return (
    <ProtectedPage title="Jadwal kiriman" role="DISTRIBUTOR">
      {(me) => <Queue userId={me.user_id} />}
    </ProtectedPage>
  );
}
