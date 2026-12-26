"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ErrorNotice } from "@/components/Notice";
import { apiMutate } from "@/lib/api-client";
import { useAction, useResource } from "@/lib/hooks";
import type { BatchListItem, ItemList } from "@/lib/types";

const EXAMPLE = "Amankan semua toko yang terancam kehabisan";

/** Satu perintah untuk semua pesanan; hasilnya dibuka di layar rencana. */
export function CommandCard() {
  const router = useRouter();
  const recent = useResource<ItemList<BatchListItem>>("/batches");
  const send = useAction(recent.reload);
  const [command, setCommand] = useState("");
  const latest = recent.data?.items[0];

  function submit(event: FormEvent) {
    event.preventDefault();
    const instruction = command.trim();
    if (!instruction) return;
    void send.run("command", async () => {
      const batch = await apiMutate<{ batch_id: string }>("POST", "/batches", { instruction });
      router.push(`/rencana/${encodeURIComponent(batch.batch_id)}`);
    });
  }

  return (
    <section className="card" aria-labelledby="judul-perintah">
      <h2 id="judul-perintah">Perintah untuk semua pesanan</h2>
      <form onSubmit={submit}>
        <div className="inline-form">
          <label className="field">
            <span>Tulis satu perintah untuk agen</span>
            <input maxLength={128} value={command} onChange={(e) => setCommand(e.target.value)} />
          </label>
          <button type="submit" className="primary" disabled={!command.trim() || send.busy !== null}>
            {send.busy ? "Mengirim…" : "Jalankan perintah"}
          </button>
        </div>
        <p className="example">
          <button type="button" className="chip" onClick={() => setCommand(EXAMPLE)}>
            Contoh: {EXAMPLE}
          </button>
        </p>
      </form>
      <ErrorNotice error={send.error} mutation />
      <p className="muted">
        Agen membuat satu tugas per toko yang terancam (paling banyak tiga). Tiap draf tetap Anda
        tinjau, dan kedua toko yang memutuskan.
      </p>
      {latest && (
        <p className="muted">
          <Link href={`/rencana/${encodeURIComponent(latest.batch_id)}`}>
            Buka perintah terakhir: “{latest.instruction}”
          </Link>
        </p>
      )}
    </section>
  );
}
