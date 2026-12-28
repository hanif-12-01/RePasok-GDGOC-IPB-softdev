"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ErrorNotice } from "@/components/Notice";
import { StoreMark } from "@/components/StoreMark";
import { apiMutate } from "@/lib/api-client";
import { formatStore } from "@/lib/format";
import { useAction, useResource } from "@/lib/hooks";
import { RISK_TEXT } from "@/lib/labels";
import type { BatchListItem, BatchOrderFlag, ItemList } from "@/lib/types";

const EXAMPLE = "Amankan semua toko yang terancam kehabisan";

/** Satu perintah untuk semua pesanan; hasilnya dibuka di layar rencana. */
export function CommandCard({ risks }: { risks: BatchOrderFlag[] | null }) {
  const router = useRouter();
  const recent = useResource<ItemList<BatchListItem>>("/batches");
  const send = useAction(recent.reload);
  const [command, setCommand] = useState("");
  const latest = recent.data?.items[0];
  const threatened = risks?.filter((flag) => flag.risk === "AT_RISK" || flag.risk === "AT_RISK_IF_LATE") ?? [];
  const first = threatened.find((flag) => flag.blocker === null);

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
    <section className="command" aria-labelledby="judul-perintah">
      <div>
        <h2 id="judul-perintah">Toko mana yang perlu diamankan?</h2>
        <form onSubmit={submit}>
          <label htmlFor="perintah">Tulis satu perintah untuk agen</label>
          <div className="command-box">
            <input
              id="perintah"
              maxLength={128}
              autoComplete="off"
              placeholder="Tolong amankan Toko A karena terancam"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
            <button type="submit" disabled={!command.trim() || send.busy !== null}>
              {send.busy ? "Mengirim…" : "Jalankan perintah"}
            </button>
          </div>
          <div className="command-examples">
            <button type="button" className="chip" onClick={() => setCommand(EXAMPLE)}>
              <span className="sr-only">Contoh: </span>
              {EXAMPLE}
            </button>
            {first && (
              <button
                type="button"
                className="chip"
                onClick={() => setCommand(`Amankan ${formatStore(first.store_id)} saja`)}
              >
                <span className="sr-only">Contoh: </span>
                Amankan {formatStore(first.store_id)} saja
              </button>
            )}
          </div>
        </form>
        <ErrorNotice error={send.error} mutation />
        <p className="command-note">
          Agen memecah perintah menjadi tugas, paling banyak tiga, lalu membuat draf. Anda dan kedua toko yang
          memutuskan.
        </p>
      </div>

      <div className="threat" role="status">
        {risks === null ? (
          <p>Memeriksa stok semua toko…</p>
        ) : threatened.length === 0 ? (
          <p>
            <strong>Semua toko aman</strong> Tidak ada yang terancam kehabisan dalam tujuh hari.
          </p>
        ) : (
          <>
            <p>
              <b>{threatened.length}</b> toko terancam dalam tujuh hari
            </p>
            <ul>
              {threatened.map((flag) => (
                <li key={flag.order_id}>
                  <StoreMark storeId={flag.store_id} tone={RISK_TEXT[flag.risk].tone} />
                  <span>
                    <strong>{formatStore(flag.store_id)}</strong>
                    <small>{RISK_TEXT[flag.risk].label}</small>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {latest && (
          <Link href={`/rencana/${encodeURIComponent(latest.batch_id)}`}>
            Buka perintah terakhir<span className="sr-only">: “{latest.instruction}”</span>
          </Link>
        )}
      </div>
    </section>
  );
}
