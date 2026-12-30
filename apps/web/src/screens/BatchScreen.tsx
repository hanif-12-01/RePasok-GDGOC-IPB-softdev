"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ErrorNotice, SuccessNotice } from "@/components/Notice";
import { ProtectedPage } from "@/components/ProtectedPage";
import { StatusBadge } from "@/components/StatusBadge";
import { StoreMark } from "@/components/StoreMark";
import { SwapLanes } from "@/components/SwapLanes";
import { ToolTrail } from "@/components/ToolTrail";
import { apiMutate, wakeAgent } from "@/lib/api-client";
import { APP_CONFIG } from "@/lib/config";
import { formatStore } from "@/lib/format";
import { useAction, usePolling, useResource } from "@/lib/hooks";
import {
  ANALYSIS_STATUS_TEXT,
  describeLimits,
  notAllowedText,
  PROPOSAL_STATE_TEXT,
  reasonText,
  RISK_TEXT,
  statusTone,
  type Tone,
} from "@/lib/labels";
import type {
  BatchOrderFlag,
  BatchStatusPayload,
  BatchTask,
  DistributorImpact,
  ItemList,
  ProposalListItem,
} from "@/lib/types";

const WORKING = ["QUEUED", "RUNNING"];

function headline(data: BatchStatusPayload): string {
  if (WORKING.includes(data.status)) return "Agen sedang membaca perintah dan memeriksa semua toko.";
  if (data.status === "CANCELLED") return "Perintah dihentikan.";
  if (data.status === "CLOSED") {
    if (data.reason_code === "NOT_A_COMMAND") return "Saya belum menangkap perintahnya, jadi tidak ada tugas yang dibuat.";
    if (data.reason_code === "NO_ORDER_AT_RISK") return "Tidak ada toko yang terancam kehabisan, jadi tidak ada tugas.";
    if (data.reason_code === "NO_MATCHING_ORDER") return "Tidak ada tugas untuk toko yang Anda sebut.";
    return "Ada toko yang terancam, tetapi jadwalnya tidak bisa diubah. Alasannya ada di bawah.";
  }
  if (data.status !== "COMPLETED") return "Perintah belum berhasil dipecah menjadi tugas.";

  const total = data.tasks.length;
  if (data.active) {
    const done = data.tasks.filter((task) => !WORKING.includes(task.status)).length;
    return `Agen sedang mengerjakan tugas ${Math.min(done + 1, total)} dari ${total}.`;
  }
  const drafts = data.tasks.filter((task) => task.proposal_state === "DRAFT").length;
  if (drafts > 0) return `${drafts} draf usulan menunggu tinjauan Anda, dari ${total} tugas.`;
  if (data.tasks.some((task) => task.status === "WAITING_INPUT")) {
    return "Agen menunggu stok terbaru dari toko untuk melanjutkan.";
  }
  return `${total} tugas selesai diperiksa. Rinciannya ada di bawah.`;
}

function taskBadge(task: BatchTask): { label: string; tone: Tone } {
  if (task.proposal_state) return PROPOSAL_STATE_TEXT[task.proposal_state];
  if (task.status === "QUEUED") return { label: "Menunggu giliran", tone: "wait" };
  return { label: ANALYSIS_STATUS_TEXT[task.status].label, tone: statusTone(task.status) };
}

const STAGES = ["Memahami perintah", "Memeriksa stok", "Membagi tugas", "Mencari jadwal"];

/** Empat tahap kerja agen, dibaca dari alat yang sudah berhasil dipanggil. */
function Progress({ data }: { data: BatchStatusPayload }) {
  const done = (tool: string) => data.tools.some((entry) => entry.tool === tool && entry.result_code === "OK");
  const passed = [
    done("plan_task"),
    done("scan_orders"),
    data.tasks.length > 0,
    data.tasks.length > 0 && !data.active,
  ];
  const now = data.active ? passed.indexOf(false) : -1;
  return (
    <ol className="steps" aria-label="Tahap kerja agen">
      {STAGES.map((label, index) => {
        const state = passed[index] ? "done" : index === now ? "now" : "next";
        return (
          <li key={label} data-state={state}>
            <strong>{label}</strong>
            {state === "done" ? "Selesai" : state === "now" ? "Sedang dikerjakan" : data.active ? "Belum" : "Tidak perlu"}
          </li>
        );
      })}
    </ol>
  );
}

function TaskItem({ task, impact }: { task: BatchTask; impact?: DistributorImpact }) {
  const badge = taskBadge(task);
  const discarded = task.proposal_state === "DISCARDED";
  const usable = task.proposal_id && task.proposal_state !== "STALE" && !discarded;
  return (
    <li className="card">
      <div className="card-head">
        <h3>
          {task.seq}. {formatStore(task.store_id)} · Pesanan {task.order_id}
        </h3>
        <StatusBadge label={badge.label} tone={badge.tone} />
      </div>
      {usable && task.partner_store_id && (
        <p>
          Usulan: tukar giliran dengan {formatStore(task.partner_store_id)} (pesanan{" "}
          {task.partner_order_id}).
        </p>
      )}
      {usable && impact && <SwapLanes rows={impact.orders} />}
      {discarded && <p>Draf untuk pesanan ini sudah dibuang.</p>}
      {!usable && !discarded && task.reason_code && <p>Alasan: {reasonText(task.reason_code)}</p>}
      {task.pending_store_ids.length > 0 && (
        <p>Menunggu stok terbaru dari {task.pending_store_ids.map(formatStore).join(", ")}.</p>
      )}
      <p className="actions">
        {usable && task.proposal_id && (
          <Link className="button primary" href={`/usulan/${encodeURIComponent(task.proposal_id)}`}>
            {task.proposal_state === "DRAFT" ? "Tinjau draf" : "Buka usulan"}
            <span className="sr-only"> pesanan {task.order_id}</span>
          </Link>
        )}
        <Link className="button" href={`/analisis/${encodeURIComponent(task.job_id)}`}>
          Jejak agen<span className="sr-only"> pesanan {task.order_id}</span>
        </Link>
      </p>
    </li>
  );
}

/** Kenapa sebuah toko dijadikan tugas atau tidak. */
function orderNote(flag: BatchOrderFlag, data: BatchStatusPayload): string {
  const task = data.tasks.find((item) => item.order_id === flag.order_id);
  if (task) return `Tugas nomor ${task.seq}.`;
  if (flag.blocker) return reasonText(flag.blocker);
  if (flag.risk === "SAFE") return "Tidak perlu diubah.";
  return WORKING.includes(data.status) ? "" : "Tidak dijadikan tugas pada perintah ini.";
}

function Batch({ batchId }: { batchId: string }) {
  const path = `/batches/${encodeURIComponent(batchId)}`;
  const batch = useResource<BatchStatusPayload>(path);
  const cancel = useAction(batch.reload);
  const { data, error, loading, reload } = batch;
  // Tanggal lama dan baru tiap draf ada pada usulannya.
  const proposals = useResource<ItemList<ProposalListItem>>("/proposals");
  const reloadProposals = proposals.reload;
  const drafted = data?.tasks.map((task) => `${task.proposal_id}:${task.proposal_state}`).join() ?? "";
  useEffect(() => {
    if (drafted) void reloadProposals();
  }, [drafted, reloadProposals]);
  const impactOf = (proposalId: string | null) => {
    const impact = proposals.data?.items.find((item) => item.proposal_id === proposalId)?.my_impact;
    return impact && "orders" in impact ? impact : undefined;
  };

  const active = data?.active ?? false;
  // Tugas yang menunggu data toko ikut dipantau: jawaban toko melahirkan tugas pengganti.
  const waiting = data?.tasks.some((task) => task.status === "WAITING_INPUT") ?? false;
  usePolling(active || waiting, batch, APP_CONFIG.analysisPollIntervalMs);

  // Di server tanpa pekerja, tugas yang masih menunggu dijalankan dari sini.
  useEffect(() => {
    if (active) wakeAgent({ onlyIfIdle: true });
  }, [active, data]);

  function handleCancel() {
    void cancel.run(
      "cancel",
      async () => {
        await apiMutate("POST", `${path}/cancel`);
        await reload();
      },
      "Perintah dihentikan."
    );
  }

  const limits = data?.plan ? describeLimits(data.plan) : null;
  // Sapaan atau obrolan: tidak ada tahap kerja yang perlu ditampilkan, hanya contoh perintah.
  const notCommand = data?.reason_code === "NOT_A_COMMAND";
  const notices = data?.plan?.not_allowed.filter((code) => !(notCommand && code === "UNSUPPORTED")) ?? [];

  return (
    <>
      <p>
        <Link href="/antrean">Kembali ke papan</Link>
      </p>
      <ErrorNotice error={error} onRetry={() => void reload()} />
      {!data && loading && <p role="status">Memuat perintah…</p>}

      {data && (
        <>
          {data.model_mode === "MOCK" && (
            <p className="notice">
              <StatusBadge label="Model tiruan (MOCK)" tone="wait" /> Hasil uji, bukan keputusan
              Gemini.
            </p>
          )}

          <div className="with-trail">
          <div>
          <section className="card lead" aria-labelledby="judul-perintah">
            <h2 id="judul-perintah">
              <small>Perintah Anda</small>“{data.instruction}”
            </h2>
            {!notCommand && <Progress data={data} />}
            <div role="status">
              <p>
                <strong>{headline(data)}</strong> Jadwal belum berubah oleh perintah ini.
              </p>
              {data.reason_code &&
                !["SUBTASKS_QUEUED", "NO_ORDER_AT_RISK", "NOT_A_COMMAND"].includes(data.reason_code) && (
                  <p>Alasan: {reasonText(data.reason_code)}</p>
                )}
              {notCommand && (
                <p>
                  Tulis apa yang ingin diurus, misalnya “Amankan Toko A” atau “Amankan semua toko yang
                  terancam kehabisan”.
                </p>
              )}
            </div>
            {limits && <p>{limits}</p>}
            {notices.map((code) => (
              <p key={code} className="notice">
                {notAllowedText(code)}
              </p>
            ))}
            {active && <p className="muted">Status diperbarui otomatis setiap 2 detik.</p>}
            <ErrorNotice error={cancel.error} mutation />
            <SuccessNotice message={cancel.notice} />
            <div className="actions">
              <button type="button" onClick={() => void reload()} disabled={loading && !active}>
                Muat ulang status
              </button>
              {(active || waiting) && (
                <button type="button" onClick={handleCancel} disabled={cancel.busy !== null}>
                  {cancel.busy ? "Membatalkan…" : "Hentikan perintah"}
                </button>
              )}
            </div>
          </section>

          {data.tasks.length > 0 && (
            <section aria-labelledby="judul-tugas">
              <h2 id="judul-tugas">Tugas ({data.tasks.length})</h2>
              <ol className="stack">
                {data.tasks.map((task) => (
                  <TaskItem key={task.seq} task={task} impact={impactOf(task.proposal_id)} />
                ))}
              </ol>
            </section>
          )}

          {data.orders.length > 0 && (
            <section className="card" aria-labelledby="judul-periksa">
              <h2 id="judul-periksa">Hasil pemeriksaan toko</h2>
              <p className="muted">Hanya tanda risiko. Angka stok toko tidak ditampilkan.</p>
              <table className="flags">
                <thead>
                  <tr>
                    <th scope="col">Toko</th>
                    <th scope="col">Risiko</th>
                    <th scope="col">Keterangan</th>
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((flag) => (
                    <tr key={flag.order_id}>
                      <th scope="row">
                        <StoreMark storeId={flag.store_id} tone={RISK_TEXT[flag.risk].tone} />
                        {formatStore(flag.store_id)} <span className="muted">{flag.order_id}</span>
                      </th>
                      <td>
                        <StatusBadge {...RISK_TEXT[flag.risk]} />
                      </td>
                      <td>{orderNote(flag, data)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          </div>
          <details className="trail" open>
            <summary>
              <h2>Jejak agen penyusun tugas</h2>
            </summary>
            <ToolTrail tools={data.tools} />
          </details>
          </div>
        </>
      )}
    </>
  );
}

export function BatchScreen({ batchId }: { batchId: string }) {
  return (
    <ProtectedPage title="Rencana perintah" role="DISTRIBUTOR">
      {() => <Batch key={batchId} batchId={batchId} />}
    </ProtectedPage>
  );
}
