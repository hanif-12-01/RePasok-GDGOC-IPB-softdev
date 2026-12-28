import type { Metadata } from "next";
import styles from "@/app/landing.module.css";
import { GuidedSupplyTour } from "@/components/landing/GuidedSupplyTour";
import hero from "@/components/landing/hero.module.css";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { Logo } from "@/components/Logo";
import { appFont } from "@/lib/font";

export const metadata: Metadata = {
  title: "RePasok: atur ulang jadwal pasokan sebelum stok habis",
  description:
    "RePasok membantu toko dan distributor menemukan jadwal pasokan yang lebih aman. Agen mengusulkan, manusia memutuskan.",
};

const WORKSPACES = [
  {
    who: "Akun admin gudang",
    image: "/landing/app/gudang.webp",
    alt: "Papan kiriman tujuh hari di akun admin gudang, dengan usulan pertukaran Toko A dan Toko B",
    text: "Ketik satu perintah, misalnya “Amankan Toko A”. Agen memeriksa stok, membagi tugas, lalu menyiapkan draf pertukaran di papan ini.",
  },
  {
    who: "Akun toko",
    image: "/landing/app/toko.webp",
    alt: "Usulan jadwal di akun Toko A, dengan perbandingan stok tujuh hari sebelum dan sesudah pertukaran",
    text: "Toko melihat dampaknya ke stok sendiri, lalu setuju atau menolak. Data toko lain tidak ditampilkan.",
  },
] as const;

const REPO_URL = "https://github.com/hanif-12-01/RePasok-GDGOC-IPB-softdev";

/** Pembuat model 3D berlisensi CC BY 4.0; lisensinya mewajibkan nama ini tampil. Rincian: docs/landing-aset.md. */
export default function LandingPage() {
  return (
    <div className={`${styles.page} ${appFont.className}`}>
      <a href="#utama" className={styles.skip}>
        Langsung ke isi
      </a>

      <SiteHeader />

      <main id="utama">
        <div className={hero.band} id="atas" data-surface="dark">
          <section className={hero.hero} aria-labelledby="judul">
            {/* gambar pembuka: ganti kedua berkas di public/landing/hero/ tanpa menyentuh kode */}
            <picture className={hero.picture}>
              <source media="(max-width: 900px)" srcSet="/landing/hero/hp.webp" width={1024} height={1536} />
              <img
                src="/landing/hero/desktop.webp"
                alt="Truk distributor menurunkan kardus di depan toko kelontong sementara pemilik toko memeriksa barang"
                width={1536}
                height={1024}
                fetchPriority="high"
              />
            </picture>
            <div className={hero.copy}>
              <h1 id="judul">
                Atur ulang jadwal pasokan <span>sebelum stok habis</span>
              </h1>
              <p>
                RePasok menguji pertukaran giliran kirim antara dua toko dari distributor yang sama. Kedua toko
                menyetujui, distributor mengesahkan.
              </p>
              <div className={hero.actions}>
                <a href="/login">Masuk ke aplikasi</a>
                <a href="#cara-kerja">Lihat cara kerja</a>
              </div>
            </div>
          </section>
        </div>

        <section
          id="cara-kerja"
          className={`${styles.section} ${styles.screen} ${styles.white}`}
          data-surface="light"
          aria-labelledby="judul-cara"
        >
          <div className={styles.wrap}>
            <GuidedSupplyTour />
          </div>
        </section>

        <section id="ruang-kerja" className={`${styles.section} ${styles.screen}`} data-surface="light" aria-labelledby="judul-ruang">
          <div className={styles.wrap}>
            <header className={styles.head}>
              <h2 id="judul-ruang">Satu pintu masuk, dua ruang kerja.</h2>
              <p>Akun yang dipakai menentukan layar yang terbuka. Jadwal baru berlaku setelah kedua toko setuju dan admin gudang mengesahkan.</p>
            </header>
            <ul className={styles.spaces}>
              {WORKSPACES.map((space) => (
                <li key={space.who}>
                  <img src={space.image} alt={space.alt} width={1440} height={900} loading="lazy" />
                  <h3>{space.who}</h3>
                  <p>{space.text}</p>
                </li>
              ))}
            </ul>
            <p className={styles.note}>Gambar layar aplikasi dengan data sintetis.</p>
          </div>
        </section>

        <section className={styles.closing} data-surface="dark" aria-labelledby="judul-penutup">
          <img
            src="/landing/v3/closing-besar.webp"
            alt="Ilustrasi kendaraan distributor berhenti di depan Toko A, dengan rak ketiga toko terisi dan gudang di belakang"
            width={1741}
            height={918}
            loading="lazy"
          />
          <div className={styles.wrap}>
            <h2 id="judul-penutup">Masuk dan lihat jadwal minggu ini.</h2>
            <div className={styles.actions}>
              <a href="/login">Masuk ke aplikasi</a>
              <a href={REPO_URL} rel="noreferrer">
                Lihat repositori
              </a>
            </div>
          </div>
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
