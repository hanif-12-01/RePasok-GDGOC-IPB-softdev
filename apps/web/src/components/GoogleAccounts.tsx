"use client";

import { useState } from "react";
import { ErrorNotice } from "@/components/Notice";
import { apiMutate } from "@/lib/api-client";
import { formatStore } from "@/lib/format";
import { useAction } from "@/lib/hooks";
import type { GoogleAccount } from "@/lib/types";

/** Pendaftar Google: admin gudang menentukan tokonya, menolak, atau mencabut akses. */
export function GoogleAccounts({
  accounts,
  storeIds,
  reload,
}: {
  accounts: GoogleAccount[];
  storeIds: string[];
  reload: () => Promise<boolean>;
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const action = useAction(reload);
  const pending = accounts.filter((account) => account.status === "PENDING");
  const active = accounts.filter((account) => account.status === "APPROVED");
  if (accounts.length === 0 && !action.notice && !action.error) return null;

  function decide(account: GoogleAccount, verb: "approve" | "reject", message: string) {
    void action.run(
      account.id,
      async () => {
        await apiMutate(
          "POST",
          `/google-accounts/${encodeURIComponent(account.id)}/${verb}`,
          verb === "approve" ? { store_id: chosen[account.id] } : undefined
        );
        await reload();
      },
      message
    );
  }

  return (
    <section className="card accounts" aria-labelledby="judul-pendaftar">
      <h2 id="judul-pendaftar">
        {pending.length > 0 ? `Pendaftar menunggu persetujuan (${pending.length})` : "Akun Google"}
      </h2>
      <ErrorNotice error={action.error} mutation />
      {action.notice && <p role="status">{action.notice}</p>}
      {pending.length > 0 && (
        <ul>
          {pending.map((account) => (
            <li key={account.id}>
              <span>
                <strong>{account.full_name ?? account.email}</strong>
                <small>{account.email}</small>
              </span>
              <select
                aria-label={`Toko untuk ${account.email}`}
                value={chosen[account.id] ?? ""}
                onChange={(e) => setChosen((all) => ({ ...all, [account.id]: e.target.value }))}
              >
                <option value="" disabled>
                  Pilih toko
                </option>
                {storeIds.map((id) => (
                  <option key={id} value={id}>
                    {formatStore(id)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="primary"
                disabled={!chosen[account.id] || action.busy !== null}
                onClick={() =>
                  decide(account, "approve", `${account.email} bisa masuk sebagai ${formatStore(chosen[account.id])}.`)
                }
              >
                Setujui
              </button>
              <button
                type="button"
                disabled={action.busy !== null}
                onClick={() => decide(account, "reject", `Pendaftaran ${account.email} ditolak.`)}
              >
                Tolak
              </button>
            </li>
          ))}
        </ul>
      )}
      {active.length > 0 && (
        <details>
          <summary>Akun Google aktif ({active.length})</summary>
          <p className="muted">Mencabut akses juga mengeluarkan semua yang sedang masuk sebagai toko itu.</p>
          <ul>
            {active.map((account) => (
              <li key={account.id}>
                <span>
                  <strong>{account.full_name ?? account.email}</strong>
                  <small>
                    {account.email} · {formatStore(account.store_id ?? "")}
                  </small>
                </span>
                <button
                  type="button"
                  disabled={action.busy !== null}
                  onClick={() => decide(account, "reject", `Akses ${account.email} dicabut.`)}
                >
                  Cabut
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
