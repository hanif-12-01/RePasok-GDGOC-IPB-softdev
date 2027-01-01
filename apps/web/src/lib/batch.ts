import { ANALYSIS_STATUS_TEXT, PROPOSAL_STATE_TEXT, RISK_TEXT, statusTone, type Tone } from "@/lib/labels";
import { formatDayMonth } from "@/lib/format";
import type { BatchOrderFlag, BatchStatusPayload, BatchTask } from "@/lib/types";

/** Status yang berarti agen masih bekerja. */
export const WORKING = ["QUEUED", "RUNNING"];

/** Kapan barang sebuah toko diperkirakan habis; null bila aman atau belum bisa dihitung. */
export function stockoutText(flag: BatchOrderFlag): string | null {
  if (!flag.runs_out_on) return null;
  const date = `Habis ${formatDayMonth(flag.runs_out_on)}`;
  if (flag.risk === "AT_RISK_IF_LATE") return `${date} bila kiriman telat`;
  return flag.short_days ? `${date}, kurang ${flag.short_days} hari` : date;
}

/** Tanda keadaan toko. Stok cukup tetapi gudang kepenuhan tidak ditampilkan sebagai "Aman". */
export function riskBadge(flag: BatchOrderFlag): { label: string; tone: Tone } {
  return flag.risk === "SAFE" && flag.overfull_from ? { label: "Gudang kepenuhan", tone: "wait" } : RISK_TEXT[flag.risk];
}

/** Satu kalimat hasil perintah: jawaban agen, atau kalimat aplikasi dari keadaan tugasnya. */
export function headline(data: BatchStatusPayload): string {
  if (data.reply) return data.reply;
  if (WORKING.includes(data.status)) return "Agen sedang membaca perintah dan memeriksa semua toko.";
  if (data.status === "CANCELLED") return "Perintah dihentikan.";
  if (data.status === "CLOSED") {
    // Pesan sebelum ada percakapan tidak punya jawaban tersimpan.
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

export function taskBadge(task: BatchTask): { label: string; tone: Tone } {
  if (task.proposal_state) return PROPOSAL_STATE_TEXT[task.proposal_state];
  if (task.status === "QUEUED") return { label: "Menunggu giliran", tone: "wait" };
  return { label: ANALYSIS_STATUS_TEXT[task.status].label, tone: statusTone(task.status) };
}
