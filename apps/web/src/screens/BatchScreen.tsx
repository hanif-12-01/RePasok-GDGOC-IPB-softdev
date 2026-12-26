"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ErrorNotice, SuccessNotice } from "@/components/Notice";
import { ProtectedPage } from "@/components/ProtectedPage";
import { StatusBadge } from "@/components/StatusBadge";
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
import type { BatchOrderFlag, BatchStatusPayload, BatchTask } from "@/lib/types";

const WORKING = ["QUEUED", "RUNNING"];

function headline(data: BatchStatusPayload): string {
  if (WORKING.includes(data.status)) return "Agen sedang membaca perintah dan memeriksa semua toko.";
  if (data.status === "CANCELLED") return "Perintah dihentikan.";
  if (data.status === "CLOSED") {
    return data.reason_code === "NO_ORDER_AT_RISK"
      ? "Tidak ada toko yang terancam kehabisan, jadi tidak ada tugas."
      : "Ada toko yang terancam, tetapi jadwalnya tidak bisa diubah. Alasannya ada di bawah.";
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

function TaskItem({ task }: { task: BatchTask }) {
  const badge = taskBadge(task);
  const usable = task.proposal_id && task.proposal_state !== "STALE";
  return (
    <li>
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
      {!usable && task.reason_code && <p>Alasan: {reasonText(task.reason_code)}</p>}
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

  return (
    <>
      <p>
        <Link href="/antrean">← Kembali ke Antrean pasokan</Link>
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

          <section className="card" aria-labelledby="judul-perintah">
            <h2 id="judul-perintah">Perintah Anda</h2>
            <p>“{data.instruction}”</p>
            <div role="status">
              <p>
                <strong>{headline(data)}</strong> Jadwal belum berubah oleh perintah ini.
              </p>
              {data.reason_code && !["SUBTASKS_QUEUED", "NO_ORDER_AT_RISK"].includes(data.reason_code) && (
                <p>Alasan: {reasonText(data.reason_code)}</p>
              )}
            </div>
            {limits && <p>{limits}</p>}
            {data.plan?.not_allowed.map((code) => (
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
            <section className="card" aria-labelledby="judul-tugas">
              <h2 id="judul-tugas">Tugas ({data.tasks.length})</h2>
              <p className="muted">
                Dikerjakan satu per satu. Toko pasangan yang sudah dipakai satu tugas tidak dipakai
                lagi oleh tugas lain.
              </p>
              <ol className="stack">
                {data.tasks.map((task) => (
                  <TaskItem key={task.seq} task={task} />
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

          <details className="card" open>
            <summary>
              <h2>Jejak agen penyusun tugas</h2>
            </summary>
            <ToolTrail tools={data.tools} />
          </details>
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
