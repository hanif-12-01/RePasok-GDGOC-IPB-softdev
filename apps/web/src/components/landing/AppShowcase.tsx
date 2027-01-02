"use client";

// Layar aplikasi yang sebenarnya, diambil dari aplikasi berjalan dengan data contoh (assets-src/potret-aplikasi.mjs).
import { useRef, useState, type KeyboardEvent } from "react";

import styles from "./showcase.module.css";

const VIEWS = [
  { id: "jadwal", tab: "Papan jadwal", who: "Distributor", text: "Semua kiriman di kalender, risiko tiap toko, dan hal yang perlu ditindak." },
  { id: "agen", tab: "Agen", who: "Distributor", text: "Tulis perintah, lalu lihat langkah agen dan usulannya di samping jadwal." },
  { id: "usulan", tab: "Usulan", who: "Distributor", text: "Jadwal lama dan baru berdampingan, lengkap dengan hasil uji keterlambatan." },
  { id: "toko", tab: "Persetujuan toko", who: "Toko A", text: "Toko melihat dampak ke stoknya sendiri, lalu menyetujui atau menolak." },
  { id: "riwayat", tab: "Riwayat", who: "Distributor", text: "Usulan yang sudah selesai dan siapa saja yang memutuskan." },
] as const;

export function AppShowcase() {
  const [now, setNow] = useState(0);
  const tabs = useRef<HTMLDivElement>(null);
  const view = VIEWS[now];

  function move(event: KeyboardEvent) {
    const way = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!way) return;
    event.preventDefault();
    const next = (now + way + VIEWS.length) % VIEWS.length;
    setNow(next);
    (tabs.current?.children[next] as HTMLElement | undefined)?.focus();
  }

  return (
    <section id="aplikasi" className={styles.showcase} data-surface="light" aria-labelledby="judul-aplikasi">
      <div className={styles.inner}>
        <h2 id="judul-aplikasi">Semua keputusan di satu meja kerja.</h2>
        <div className={styles.tabs} role="tablist" aria-label="Layar aplikasi" ref={tabs} onKeyDown={move} data-js>
          {VIEWS.map(({ id, tab }, i) => (
            <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={i === now} aria-controls="layar-aplikasi" tabIndex={i === now ? 0 : -1} onClick={() => setNow(i)}>
              {tab}
            </button>
          ))}
        </div>
        <div className={styles.screens} id="layar-aplikasi" role="tabpanel" aria-labelledby={`tab-${view.id}`}>
          <p><strong>Akun {view.who}.</strong> {view.text}</p>
          <div className={styles.browser} key={view.id}>
            <i aria-hidden="true" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/landing/app/${view.id}.webp`} alt={`Layar ${view.tab} di komputer, akun ${view.who}`} width={1440} height={900} loading="lazy" />
          </div>
          <div className={styles.phone} key={`${view.id}-hp`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/landing/app/${view.id}-hp.webp`} alt={`Layar ${view.tab} di ponsel, akun ${view.who}`} width={585} height={1266} loading="lazy" />
          </div>
        </div>
      </div>
    </section>
  );
}
