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
  const [revoking, setRevoking] = useState<string | null>(null);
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
        <>
          {pending.length > 0 && <h3>Akun Google aktif ({active.length})</h3>}
          <ul>
            {active.map((account) => (
              <li key={account.id}>
                <span>
                  <strong>{account.full_name ?? account.email}</strong>
                  <small>{account.full_name && account.email + " · "}{formatStore(account.store_id ?? "")}</small>
                </span>
                <span className="google-state">Aktif</span>
                {revoking === account.id ? (
                  <div className="actions" role="group" aria-label="Konfirmasi pencabutan akses">
                    <small>Pencabutan akses juga mengeluarkan semua pengguna yang masuk sebagai toko ini.</small>
                    <button type="button" className="danger" disabled={action.busy !== null}
                      onClick={() => decide(account, "reject", `Akses ${account.email} dicabut.`)}>
                      Ya, cabut akses
                    </button>
                    <button type="button" disabled={action.busy !== null} onClick={() => setRevoking(null)}>Batal</button>
                  </div>
                ) : (
                  <button type="button" disabled={action.busy !== null} onClick={() => setRevoking(account.id)}>
                    Cabut akses
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
