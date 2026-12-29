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
    text: "Ketik satu perintah, misalnya “Amankan Toko A”. Agen memeriksa stok, membagi tugas, lalu menyiapkan draf pertukaran di papan ini.",
    menu: ["Antrean", "Usulan", "Riwayat"],
    desktop: {
      src: "/landing/app/gudang.webp",
      alt: "Di desktop: papan kiriman tujuh hari dengan usulan pertukaran Toko A dan Toko B",
    },
    phone: { src: "/landing/app/gudang-hp.webp", alt: "Di HP: kotak perintah untuk agen dan jumlah toko yang terancam" },
  },
  {
    who: "Akun toko",
    text: "Toko melihat dampaknya ke stok sendiri, lalu setuju atau menolak. Data toko lain tidak ditampilkan.",
    menu: ["Usulan", "Kondisi toko", "Riwayat"],
    desktop: {
      src: "/landing/app/toko.webp",
      alt: "Di desktop: usulan jadwal Toko A dengan perbandingan stok tujuh hari sebelum dan sesudah pertukaran",
    },
    phone: { src: "/landing/app/toko-hp.webp", alt: "Di HP: stok Toko A saat ini dan kiriman yang akan datang" },
  },
] as const;

const REPO_URL = "https://github.com/hanif-12-01/RePasok-GDGOC-IPB-softdev";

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
          className={styles.demo}
          data-surface="light"
          aria-labelledby="judul-cara"
        >
          <GuidedSupplyTour />
        </section>

        <section id="ruang-kerja" className={styles.work} data-surface="light" aria-labelledby="judul-ruang">
          <div className={styles.wrap}>
            <h2 id="judul-ruang">Satu pintu masuk, dua ruang kerja.</h2>
            <ul className={styles.spaces}>
              {WORKSPACES.map((space) => (
                <li key={space.who}>
                  <div className={styles.about}>
                    <h3>{space.who}</h3>
                    <p>{space.text}</p>
                    <p className={styles.menu}>
                      <span className={styles.srOnly}>Menu: </span>
                      {space.menu.map((item) => (
                        <span key={item}>{item}</span>
                      ))}
                    </p>
                  </div>
                  {/* tangkapan layar aplikasi aslinya: desktop dalam laptop, HP di depannya */}
                  <div className={styles.devices}>
                    <div className={styles.laptop}>
                      <img src={space.desktop.src} alt={space.desktop.alt} width={1440} height={900} loading="lazy" />
                    </div>
                    <div className={styles.phone}>
                      <img src={space.phone.src} alt={space.phone.alt} width={585} height={1266} loading="lazy" />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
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
