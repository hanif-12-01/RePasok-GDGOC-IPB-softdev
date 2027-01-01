"use client";

import { GoogleAccounts } from "@/components/GoogleAccounts";
import { Icon } from "@/components/Icon";
import { Empty, Skeleton } from "@/components/Empty";
import { ErrorNotice } from "@/components/Notice";
import { ProtectedPage } from "@/components/ProtectedPage";
import { formatStore } from "@/lib/format";
import { useResource } from "@/lib/hooks";
import type { GoogleAccount, ItemList, Me, Role, StoreItem } from "@/lib/types";

const RIGHTS: Record<Role, { can: string[]; cannot: string }> = {
  DISTRIBUTOR: {
    can: [
      "Melihat jadwal kiriman semua toko dan perkiraan risikonya",
      "Meminta agen mencari pertukaran jadwal",
      "Mengirim usulan ke toko, lalu mengesahkannya setelah kedua toko setuju",
    ],
    cannot: "Angka stok tiap toko tidak ditampilkan kepada Anda, dan Anda tidak bisa menjawab usulan atas nama toko.",
  },
  STORE: {
    can: [
      "Mencatat stok toko Anda sendiri",
      "Menentukan apakah jadwal kiriman Anda boleh ditukar",
      "Menyetujui atau menolak usulan yang menyangkut toko Anda",
    ],
    cannot: "Data toko lain tidak ditampilkan kepada Anda, dan angka stok Anda tidak ditampilkan kepada toko lain.",
  },
};

function Registrations() {
  const accounts = useResource<ItemList<GoogleAccount>>("/google-accounts");
  const stores = useResource<ItemList<StoreItem>>("/stores");
  return (
    <section aria-label="Akun toko lewat Google">
      <ErrorNotice error={accounts.error ?? stores.error} onRetry={() => void Promise.all([accounts.reload(), stores.reload()])} />
      {!accounts.data && accounts.loading && <Skeleton label="Memuat pendaftar…" rows={2} />}
      {accounts.data?.items.length === 0 && (
        <div className="card">
          <Empty icon="user" title="Belum ada pendaftar Google">
            Orang toko yang mendaftar dengan Gmail muncul di sini untuk Anda setujui.
          </Empty>
        </div>
      )}
      <GoogleAccounts
        accounts={accounts.data?.items ?? []}
        storeIds={stores.data?.items.map((store) => store.store_id) ?? []}
        reload={accounts.reload}
      />
    </section>
  );
}

function Account({ me }: { me: Me }) {
  const rights = RIGHTS[me.role];
  return (
    <div className="account-page">
      <section className="card" aria-labelledby="judul-akun-saya">
        <div className="profile">
          <span aria-hidden="true">
            <Icon name={me.role === "STORE" ? "shop" : "warehouse"} size={28} />
          </span>
          <div>
            <h2 id="judul-akun-saya">{me.store_id ? formatStore(me.store_id) : "Admin gudang"}</h2>
            <p className="muted">{me.role === "STORE" ? "Akun toko" : "Akun distributor"}</p>
          </div>
        </div>
        <h3>Yang bisa Anda lakukan</h3>
        <ul className="ticks">
          {rights.can.map((text) => (
            <li key={text}>
              <Icon name="check" size={18} /> {text}
            </li>
          ))}
        </ul>
        <p className="muted">{rights.cannot}</p>
      </section>
      {me.role === "DISTRIBUTOR" && <Registrations />}
    </div>
  );
}

export function AccountScreen() {
  return <ProtectedPage title="Akun">{(me) => <Account me={me} />}</ProtectedPage>;
}
