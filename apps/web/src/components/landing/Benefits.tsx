// Fitur dan manfaat. Potongan layarnya memakai angka simulator yang sama dengan cerita di atas.
import type { CSSProperties } from "react";

import { Icon } from "@/components/Icon";
import { DAYS, SCENARIOS, SHOPS } from "@/lib/landing";
import { DUE_A, DUE_B, EMPTY_DAY } from "./story";
import styles from "./benefits.module.css";

const stock = SHOPS.A.closing.awal;

export function Benefits() {
  return (
    <section id="fitur" className={styles.benefits} data-surface="light" aria-labelledby="judul-fitur">
      <div className={styles.inner}>
        <h2 id="judul-fitur">Masalah stok terlihat sebelum terjadi.</h2>

        <div className={styles.grid}>
          <article className={styles.early}>
            <div>
              <h3>Tahu hari apa rak akan kosong</h3>
              <p>RePasok menghitung sisa stok tiap toko untuk tujuh hari ke depan, jadi distributor tidak menunggu toko menelepon.</p>
            </div>
            <figure>
              <figcaption>Toko A, stok akhir hari</figcaption>
              <ol>
                {DAYS.map((day) => (
                  <li key={day} data-empty={stock[day - 1] === 0} style={{ "--isi": stock[day - 1] / SHOPS.A.capacity } as CSSProperties}>
                    <b>{stock[day - 1]}</b>
                    <i aria-hidden="true" />
                    <small>H{day}</small>
                  </li>
                ))}
              </ol>
              <p><Icon name="alert" size={18} /> Habis hari ke-{EMPTY_DAY}, kiriman baru tiba hari ke-{DUE_A}</p>
            </figure>
          </article>

          <article className={styles.ask}>
            <h3>Cukup tulis kebutuhan Anda</h3>
            <p>Agen membaca data, memilih langkahnya sendiri, dan menjelaskan alasannya.</p>
            <div className={styles.chat} role="img" aria-label="Contoh percakapan: pengguna meminta mengamankan Toko A, agen menyiapkan usulan tukar jadwal dengan Toko B">
              <p data-me>Amankan Toko A</p>
              <p>Toko A kehabisan pada hari ke-{EMPTY_DAY}. Toko B menerima barang dan jumlah yang sama pada hari ke-{DUE_B}.</p>
              <p><strong>Usulan: tukar jadwal A dan B</strong>Tetap aman walau kiriman terlambat satu hari.</p>
            </div>
          </article>

          <article className={styles.gate}>
            <h3>Tidak ada jadwal yang berubah diam-diam</h3>
            <ol>
              <li><Icon name="spark" size={20} /><span>Agen<small>mengusulkan</small></span></li>
              <li><Icon name="shop" size={20} /><span>Kedua toko<small>menyetujui</small></span></li>
              <li><Icon name="warehouse" size={20} /><span>Distributor<small>mengesahkan</small></span></li>
            </ol>
          </article>

          <ul className={styles.more}>
            <li><h3>Hanya harinya yang bertukar</h3><p>Barang tetap {SCENARIOS.qty} unit dari gudang yang sama. Tidak ada barang yang dipindah antartoko.</p></li>
            <li><h3>Data tiap toko tetap tertutup</h3><p>Toko melihat dampak ke stoknya sendiri, bukan stok toko lain.</p></li>
            <li><h3>Setiap keputusan tercatat</h3><p>Siapa yang setuju, menolak, atau membatalkan bisa dibuka lagi di riwayat.</p></li>
          </ul>
        </div>
      </div>
    </section>
  );
}
