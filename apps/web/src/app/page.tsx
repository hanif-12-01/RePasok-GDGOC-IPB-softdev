import type { Metadata } from "next";
import styles from "@/app/landing.module.css";
import { Icon } from "@/components/Icon";
import { AppShowcase } from "@/components/landing/AppShowcase";
import { Benefits } from "@/components/landing/Benefits";
import { Journey } from "@/components/landing/Journey";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { Logo } from "@/components/Logo";
import { appFont } from "@/lib/font";

export const metadata: Metadata = {
  title: "RePasok: tukar jadwal kirim sebelum rak kosong",
  description:
    "RePasok membantu toko dan distributor menemukan jadwal pasokan yang lebih aman. Agen mengusulkan, manusia memutuskan.",
};

const REPO_URL = "https://github.com/hanif-12-01/RePasok-GDGOC-IPB-softdev";

export default function LandingPage() {
  return (
    <div className={`${styles.page} ${appFont.className}`}>
      <a href="#utama" className={styles.skip}>
        Langsung ke isi
      </a>

      <SiteHeader />

      <main id="utama">
        <Journey>
          <h1 id="judul">
            Tukar jadwal kirim <span>sebelum rak kosong.</span>
          </h1>
          <p>
            RePasok menemukan toko yang akan kehabisan barang, mencari toko lain untuk bertukar jadwal, lalu meminta
            persetujuan semua pihak.
          </p>
          <div className={styles.actions}>
            <a href="/login">
              Coba aplikasinya <Icon name="arrow" size={20} />
            </a>
            <a href="#cara-kerja">Lihat cara kerjanya</a>
          </div>
        </Journey>

        <Benefits />
        <AppShowcase />

        <section className={styles.closing} id="penutup" data-surface="light" aria-labelledby="judul-penutup">
          <div>
            <h2 id="judul-penutup">Lihat jadwal minggu ini.</h2>
            <div className={styles.actions}>
              <a href="/login">
                Masuk ke aplikasi <Icon name="arrow" size={20} />
              </a>
              <a href={REPO_URL} rel="noreferrer">
                Lihat kodenya
              </a>
            </div>
          </div>
          <img src="/landing/dunia/penutup.webp" alt="" width={1200} height={900} loading="lazy" decoding="async" />
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.wrap}>
          <Logo on="dark" />
          <p>Prototipe GDGoC IPB Tech League 2026 dengan data sintetis.</p>
        </div>
      </footer>
    </div>
  );
}
