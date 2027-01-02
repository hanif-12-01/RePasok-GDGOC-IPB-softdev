"use client";

import Link from "next/link";
import { NavIcon } from "@/components/NavIcon";
import { GoogleAccounts } from "@/components/GoogleAccounts";
import { Icon } from "@/components/Icon";
import { Empty, Skeleton } from "@/components/Empty";
import { ErrorNotice } from "@/components/Notice";
import { ProtectedPage } from "@/components/ProtectedPage";
import { formatStore } from "@/lib/format";
import { NAV_ITEMS } from "@/lib/navigation";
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
    <section className="registrations" aria-label="Akun toko lewat Google">
      <div className="account-counts">
        <div><b>{stores.data?.items.length ?? "—"}</b>Toko terdaftar</div>
        <div><b>{accounts.data?.items.filter((item) => item.status === "APPROVED").length ?? "—"}</b>Google aktif</div>
        <div><b>{accounts.data?.items.filter((item) => item.status === "PENDING").length ?? "—"}</b>Menunggu</div>
      </div>
      <ErrorNotice error={accounts.error ?? stores.error} onRetry={() => void Promise.all([accounts.reload(), stores.reload()])} />
      {!accounts.data && accounts.loading && <Skeleton label="Memuat pendaftar…" rows={2} />}
      {accounts.data?.items.length === 0 && (
        <div className="card">
          <Empty icon="user" title="Belum ada pendaftar Google">
            Saat toko mendaftar dengan Google, pilih tokonya di sini untuk memberikan akses.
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
      <section className="card identity" aria-labelledby="judul-akun-saya">
        <div className="profile">
          <span aria-hidden="true">
            <NavIcon href={me.role === "STORE" ? "/kondisi-toko" : "/akun"} />
          </span>
          <div>
            <h2 id="judul-akun-saya">{me.store_id ? formatStore(me.store_id) : "Admin gudang"}</h2>
            <p className="muted">{me.role === "STORE" ? "Akun toko" : "Akun distributor"}</p>
          </div>
        </div>
        <h3>Hak akses</h3>
        <ul className="ticks">
          {rights.can.map((text) => (
            <li key={text}>
              <Icon name="check" size={18} /> {text}
            </li>
          ))}
        </ul>
        <p className="muted privacy"><Icon name="hidden" size={18} />{rights.cannot}</p>
      </section>
      <div className="account-tools">
        {me.role === "DISTRIBUTOR" && <Registrations />}
        <section className="card shortcuts" aria-labelledby="judul-pintasan">
          <h2 id="judul-pintasan">Akses cepat</h2>
          <div>
            {NAV_ITEMS[me.role].filter((item) => item.href !== "/akun").map((item) => (
              <Link href={item.href} key={item.href} prefetch={false}>
                <NavIcon href={item.href} />{item.label}<Icon name="chevron" size={16} />
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function AccountScreen() {
  return <ProtectedPage title="Akun">{(me) => <Account me={me} />}</ProtectedPage>;
}
