"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AddOrderForms } from "@/components/AddOrderForms";
import { AgentChat } from "@/components/AgentChat";
import { GoogleAccounts } from "@/components/GoogleAccounts";
import { ErrorNotice } from "@/components/Notice";
import { OrderPanel, orderState } from "@/components/OrderPanel";
import { ProtectedPage } from "@/components/ProtectedPage";
import { StatusBadge } from "@/components/StatusBadge";
import { StoreMark } from "@/components/StoreMark";
import { WeekHead, WeekLane } from "@/components/WeekLane";
import { apiMutate } from "@/lib/api-client";
import { riskBadge } from "@/lib/batch";
import { APP_CONFIG } from "@/lib/config";
import { formatDateTime, formatDayMonth, formatStore } from "@/lib/format";
import { useAction, useResource } from "@/lib/hooks";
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

type Tab = "action" | "all";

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
function Todo({ items }: { items: ProposalListItem[] }) {
  if (items.length === 0) return null;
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
      </ul>
    </section>
  );
}

function Queue() {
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

  const reloadProposals = proposals.reload;
  const reloadRisks = risks.reload;
  const afterAgent = useCallback(() => {
    void reloadProposals();
    void reloadRisks();
  }, [reloadProposals, reloadRisks]);

  // Fokus pindah ke rincian saat dibuka dan kembali ke barisnya saat ditutup.
  useEffect(() => {
    if (selected) panelHeading.current?.focus();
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
  const visible = (tab === "action" ? needsAction : items)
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

  return (
    <>
      <AgentChat
        risks={risks.data?.items ?? null}
        proposals={proposals.data?.items ?? []}
        onSettled={afterAgent}
      />
      <ErrorNotice error={risks.error} onRetry={() => void risks.reload()} />
      <Todo items={turn} />
      <GoogleAccounts
        accounts={accounts.data?.items ?? []}
        storeIds={stores.data?.items.map((s) => s.store_id) ?? []}
        reload={accounts.reload}
      />
      <ErrorNotice error={accounts.error} onRetry={() => void accounts.reload()} />

      <section aria-labelledby="judul-papan">
        <div className="toolbar">
          <h2 id="judul-papan">Kiriman tujuh hari ke depan</h2>
          <div className="actions">
            <button type="button" className="quiet" onClick={() => void reloadAll()} disabled={loading}>
              {loading ? "Memuat…" : "Muat ulang"}
            </button>
            <button
              type="button"
              aria-expanded={adding}
              aria-controls="tambah-pesanan"
              onClick={() => setAdding((on) => !on)}
            >
              Tambah pesanan
            </button>
          </div>
          <div className="toolbar-filters">
            <div className="segmented" role="group" aria-label="Tampilan daftar">
              <button type="button" aria-pressed={tab === "all"} onClick={() => setTab("all")}>
                Semua pesanan ({items.length})
              </button>
              <button type="button" aria-pressed={tab === "action"} onClick={() => setTab("action")}>
                Perlu tindakan ({needsAction.length})
              </button>
            </div>
            <input
              type="search"
              className="search"
              aria-label="Cari ID pesanan, toko, atau produk"
              placeholder="Cari toko atau pesanan"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <label>
              <span className="sr-only">Saring status</span>
              <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
                {FILTERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <section id="tambah-pesanan" className="card two-forms" hidden={!adding} aria-label="Tambah slot dan pesanan">
          <AddOrderForms slots={slots} stores={stores} orders={items} reloadAll={reloadAll} />
        </section>

        <ErrorNotice error={orders.error} onRetry={() => void orders.reload()} />
        <ErrorNotice error={proposals.error} onRetry={() => void proposals.reload()} />
        {!current && <ErrorNotice error={rowAction.error} mutation />}

        {!ready && !orders.error && <p role="status">Memuat pesanan…</p>}
        {ready && (
          <div className="split" data-open={current !== null}>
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
                  const main = state.key !== "open" ? state : (flag ?? { label: "Aman", tone: "ok" as const });
                  return (
                    <li key={order.id}>
                      <button
                        type="button"
                        className="lane"
                        aria-current={selected === order.id ? "true" : undefined}
                        onClick={() => setSelected(order.id)}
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
                            <small className="lane-out">Habis {formatDayMonth(scanned.runs_out_on)}</small>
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
                    </li>
                  );
                })}
              </ul>
              {visible.length === 0 && (
                <p className="empty">
                  {items.length === 0
                    ? "Belum ada pesanan. Tekan Tambah pesanan untuk membuat slot dan pesanan."
                    : tab === "action" && needsAction.length === 0
                      ? "Tidak ada usulan yang menunggu tindakan Anda."
                      : "Tidak ada pesanan yang cocok dengan pencarian atau saringan."}
                </p>
              )}
            </section>
            {current && (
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
                onClose={() => setSelected(null)}
                action={rowAction}
                headingRef={panelHeading}
              />
            )}
          </div>
        )}
      </section>
    </>
  );
}

export function QueueScreen() {
  return (
    <ProtectedPage title="Antrean pasokan" role="DISTRIBUTOR">
      {() => <Queue />}
    </ProtectedPage>
  );
}
