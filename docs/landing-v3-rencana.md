# Rencana Landing V3

Tanggal audit: 24 Desember 2026. Acuan: `RePasok_Master_Prompt_Landing_V3.md`.
Status: B1 sampai E selesai dibuat dan diuji (bagian 9 sampai 11). Bagian 1–8 adalah rencana awal, disimpan sebagai catatan.

Wireframe: [desktop](../apps/web/assets-src/v3-wireframe/wireframe-desktop.png) · [ponsel](../apps/web/assets-src/v3-wireframe/wireframe-mobile.png).
Gambar 3D di wireframe masih render diam (EEVEE); kontrolnya belum berfungsi.

## 1. Hasil audit

| Hal | Keadaan |
| --- | --- |
| Branch | `feat/landing-page` dari `0221c5f`; seluruh landing, aset, dan dokumen **belum di-commit** |
| Remote | `main` `e8fe604` (README baru) lebih maju satu commit; perubahan README lokal perlu direkonsiliasi |
| Stack | Next 16.5.3, React 19.3.1, TypeScript 5.9.3, Playwright 1.66.1 (baru satu smoke test yang dilewati) |
| Rute | `/` landing. `/kondisi-toko`, `/antrean`, `/analisis/[id]`, `/usulan/[id]`, `/pengesahan/[id]`, `/riwayat` masih kerangka |
| Repositori | Publik, jadi tautan `Lihat repositori` boleh dipakai |
| Fixture | Cocok dengan tabel brief (`ab` PASS 4/4, `ac` PASS 4/4, `abAfterChange` FRAGILE 2/4) |
| Higgsfield | Akun yang dicek tidak punya kredit; klip sinematik ditunda (P1) |

CTA `Masuk` dan `Buka aplikasi` dihilangkan selama rute aplikasi masih kerangka.

## 2. Yang dipakai ulang

| Aset atau kode | Pemakaian di V3 |
| --- | --- |
| `assets-src/blender/hero.py`, `render.py` | Sumber geometri untuk GLB dan poster |
| Enam frame storyboard | Tur cara kerja versi ringan dan fallback |
| `Demo.tsx` | Alur setuju, stale, dan replanning; dipindah ke reducer murni dengan penjaga transisi |
| `StockChart.tsx` | Ditambah hari terkendali agar sinkron dengan scrubber |
| `WeekStrip.tsx`, `MobileMenu.tsx`, `landing.ts`, fixture | Dipakai apa adanya atau dengan perubahan kecil |

`HeroStage.tsx` dan hero terang yang sudah terpasang diganti.

## 3. Peta halaman dan komponen

| Bagian | Latar | Komponen | State |
| --- | --- | --- | --- |
| Hero Model Explorer | forest | `HeroExperience`, `NetworkScene`, `SceneHotspots` | mode, titik terpilih, kamera, jeda |
| Tantangan | ivory | `ProblemNarrative` | fokus A/B, hari |
| Cara kerja (tur 4 bab) | gelap | `GuidedSupplyTour` | bab |
| Schedule Lab | ivory | `ScheduleLab`, `StockChart`, `StockVisual` | mode, hari, putar |
| Kendali AI dan persetujuan (`#coba`) | terang | `DecisionDemo` (reducer murni) | fase usulan |
| Penutup | gelap | footer | — |

`page.tsx` tetap Server Component. Hanya satu canvas WebGL yang aktif.

## 4. Dependensi baru

| Paket | Versi | Lisensi | Alasan |
| --- | --- | --- | --- |
| `three` | 0.188.0 (19 MB terurai, di-lazy-load) | MIT | Merender GLB, orbit terbatas, hotspot |
| `@types/three` (dev) | 0.188.0 | MIT | Tipe |

Tidak memakai React Three Fiber atau drei. Fiber 9.8.2 mensyaratkan React `<19.4`, sedangkan proyek memakai `^19`; satu adegan cukup ditulis langsung dengan Three.js, sama seperti ThermoBreath.

## 5. Uji kelayakan 3D yang sudah dilakukan

Adegan hero saat ini diekspor dari Blender dan digabung per kelompok dan material:
904 objek menjadi 133 mesh, 62.640 segitiga, GLB 3,9 MB atau **0,59 MB dengan Draco**.

Belum diuji: tampilan dan kelancaran di peramban. Cahaya real-time akan lebih datar daripada render Cycles.

## 6. Urutan kerja

| Tahap | Isi | Selesai bila |
| --- | --- | --- |
| B1 | Uji 3D di peramban: ekspor panggung gelap, putar, pilih toko | Tim melihatnya berjalan dan menyetujui tampilannya |
| B2 | Hero penuh: poster, hotspot, mode, jeda, reset, fallback | V01, V02, V03, V12 |
| B3 | Tantangan dan Schedule Lab | V05, V06 |
| C | Tur empat bab | V04 |
| D | Kendali AI dan persetujuan | V07–V11 |
| E | Aksesibilitas, performa, dokumentasi, tes Playwright | V13, V15, V16 |

B1 didahulukan karena itulah risiko terbesar. Kode V3 ditulis di rute `/` yang sama.

## 7. Risiko

| Risiko | Penanganan |
| --- | --- |
| Tampilan 3D real-time jauh di bawah render | B1; bila tidak layak, poster render dengan interaksi lapisan HTML, dan V3 tidak disebut final |
| Ponsel lemah | Poster dahulu, tombol `Aktifkan 3D` |
| Pekerjaan lama hilang atau tercampur | Satu commit lokal cadangan sebelum B1, tanpa `.claude/`, tanpa push |
| Cakupan terlalu besar | P0 saja; suara dan video menyusul |
| Penggunaan AI dan guidebook | `docs/ai-usage-declaration.md` diperbarui tiap tahap; tim wajib meninjau dan mampu menjelaskan kodenya |

## 8. Bedanya dari brief

- H1 di 1440 px sebesar 74 px agar pas tiga baris.
- Gudang, A, B, C disusun ulang dalam satu alas; susunan hero lama tidak dipakai.
- Ponsel memakai poster lebih dulu, bukan langsung 3D.
- Flowlity tidak bisa dibuka dari sini (domain tidak ter-resolve); prinsipnya diambil dari uraian brief.

## 9. Hasil B1 (uji 3D, 24 Desember 2026)

Rute uji `/lab/3d` sudah dihapus setelah hero dipasang di `/` pada B2.

| Diuji di Edge, laptop Intel Iris Xe | Hasil |
| --- | --- |
| Pilih toko lewat label, keyboard, dan klik model | berfungsi |
| Putar (tombol dan geser) | berhenti di ±25°, sekitar 60 fps |
| Ponsel 390 dan 320 px (emulasi) | tanpa geser mendatar; geser tegak tetap menggulir |
| WebGL mati atau GLB gagal | poster dan label tetap berfungsi |
| Poster lawan 3D | selisih rata-rata warna di bawah 1% |
| Unduhan `/lab/3d` (build produksi) | ±1,0 MB: model 462 KB, chunk 3D 159 KB, decoder 87 KB, poster 97 KB |
| Konsol | tanpa error selain `favicon.ico` yang belum ada |

Belum diuji: ponsel fisik, Safari dan Firefox, jaringan lambat, pembaca layar.

Penyimpangan dari rencana: kamera perspektif lensa panjang (bukan ortografis) supaya sama persis dengan poster.

## 10. Hasil B2 (hero penuh di `/`, 24 Desember 2026)

Tes: `apps/web/e2e/hero.spec.ts`, 14 lulus di Edge terhadap server dev. Satu tes lama (`smoke.spec.ts`) masih di-`skip`.

```powershell
cd apps/web; $env:PLAYWRIGHT_CHANNEL = "msedge"; npm run test:e2e
```

| Uji | Hasil |
| --- | --- |
| V01 | 1440x900, 1366x768, 390x844, dan 320 px: judul dan CTA terbaca, tanpa geser mendatar |
| V02 | Seret, titik Gudang/A/B/C, putar ±25°, zoom 0,9–1,25, jeda, dan reset mengubah kamera dan info |
| V03 | A H6 → H2, B H2 → H6, C tetap; label `Belum disetujui`; posisi kendaraan tidak berubah |
| V12 | GLB gagal, WebGL mati, dan tanpa JavaScript: poster, angka, dan tautan tetap ada; demo berjalan di dua kasus pertama |

| Ukuran di build produksi, lokal tanpa pembatasan jaringan | Desktop 1440 | Ponsel 390 |
| --- | --- | --- |
| Unduhan awal `/` | ±1,2 MB (termasuk 3D) | ±440 KB (3D belum dimuat) |
| Pergeseran tata letak (CLS) | 0,003 | 0,000 |

Render berhenti saat hero di luar layar. Seret: median 16,6 ms per frame di laptop Intel Iris Xe.

Belum diuji: ponsel fisik, Safari dan Firefox, jaringan lambat, pembaca layar, serta pemilihan otomatis
`Tampilan ringan` untuk hemat data dan memori kecil (yang diuji hanya ponsel).

Perilaku yang perlu diketahui tim:

- Ponsel, mode hemat data, dan perangkat bermemori kecil mulai dari `Tampilan ringan`; 3D dinyalakan lewat tombol.
- `Reset tampilan` juga mengembalikan mode ke `Kondisi awal` dan pilihan ke Toko A.

## 11. Hasil B3, C, D, dan E (seluruh halaman `/`, 24 Desember 2026)

Rekaman alur (61 detik): [walkthrough.mp4](landing-v3/walkthrough.mp4).
Gambar: [hero desktop](landing-v3/hero-desktop.webp) · [hero ponsel](landing-v3/hero-ponsel.webp) · [lab, jadwal awal](landing-v3/lab-awal.webp) · [lab, usulan](landing-v3/lab-usulan.webp) · [usulan batal](landing-v3/stale.webp) · [analisis ulang](landing-v3/replan.webp).

### Isi

| Bagian | Berkas utama |
| --- | --- |
| Tantangan | `ProblemNarrative.tsx` |
| Cara kerja (4 bab) | `GuidedSupplyTour.tsx` |
| Schedule Lab | `ScheduleLab.tsx`, `StockChart.tsx`, `WeekStrip.tsx` |
| Kendali AI dan persetujuan | `Trace.tsx`, `DecisionDemo.tsx`, aturan di `src/lib/decision.ts` |
| Panggung 3D bersama | `NetworkStage.tsx`, `NetworkScene.tsx`, `useStage.ts` |

Setiap bagian memakai model yang sama, dan hanya panggung yang paling terlihat yang memegang kanvas WebGL.
Persetujuan hanya hidup di memori halaman: tidak ada API, Gemini, atau penyimpanan yang dipanggil.

### Tes

38 lulus, 1 dilewati (`smoke.spec.ts`, alur aplikasi tiga pihak yang belum ada), di Edge terhadap build produksi.
Uji fixture simulator `apps/api/tests/unit/test_landing_data.py` juga lulus.

```powershell
cd apps/web; npm run build; npx next start -p 3100
```

```powershell
cd apps/web; $env:PLAYWRIGHT_CHANNEL = "msedge"; $env:PLAYWRIGHT_BASE_URL = "http://localhost:3100"; npm run test:e2e
```

| Uji | Hasil |
| --- | --- |
| V01–V03, V12 | lulus (`hero.spec.ts`), termasuk hemat data dan memori kecil yang mulai dari `Tampilan ringan` |
| V04 | bab lewat tombol dan guliran, satu kanvas, `Lewati tur` |
| V05, V06 | H1–H7 dan dua jadwal sinkron di kalender, rak, dan grafik; 12 → 0, 6 → 0, 4/4 sama dengan fixture |
| V07–V11 | satu persetujuan tidak cukup; B naik ke 5 membatalkan A–B; A–C butuh persetujuan baru; tolak tidak mengubah apa pun |
| V13 | alur persetujuan lengkap dengan papan ketik; gerak dikurangi; 1440, 1366, 768, 390, dan 320 px tanpa gulir mendatar |
| V14 | tidak berlaku: belum ada suara, jadi tidak ada tombolnya |
| V15, V16 | tidak ada panggilan ke luar atau selain GET, tautan punya tujuan, konsol bersih; tidak ada klaim dampak nyata |

`decision.spec.ts` menelusuri semua keadaan yang bisa dicapai: pengesahan hanya terjadi dari `Siap disahkan` dengan dua persetujuan.

### Performa

Build produksi di laptop Intel Iris Xe, server lokal, satu kali ukur per profil. Unduhan dihitung dari data yang diterima peramban.

| Profil | LCP | CLS seluruh halaman | Interaksi terlama | Unduhan awal / seluruh halaman |
| --- | --- | --- | --- | --- |
| Desktop 1440 | 0,5 dtk | 0,03 | 56 ms | 924 / 1.012 KB (termasuk 3D) |
| Ponsel 390 (emulasi) | 0,2 dtk | 0,01 | 40 ms | 260 / 348 KB |
| Ponsel 390, CPU 4x lebih lambat, 1,6 Mbps | 1,6 dtk | 0,01 | 88 ms | 260 / 348 KB |

Kontras teks diperiksa dengan skrip pada setiap tahap demo di 1440 dan 390 px: tidak ada yang di bawah AA. Teks di atas gambar tidak ikut terukur.

### Belum diuji atau belum ada

- Ponsel fisik, Safari, Firefox, dan pembaca layar.
- Uji pemahaman oleh 2–3 orang yang belum mengenal RePasok (brief bagian 11).
- Suara dan klip sinematik (P1) tidak dibuat.
- Kardus di adegan 3D kira-kira sebanding dengan stok; angka di layar yang menjadi acuan.
- Aplikasi operasional masih kerangka, jadi halaman tidak menawarkan `Masuk`.

### Urutan demo untuk juri

1. `Coba simulasi` di hero, atau menu `Simulasi` untuk membandingkan dulu.
2. Di Simulasi: `Jadwal awal` → H3 (rak A kosong) → `Usulan RePasok` (rak A 20 unit) → `Putar 7 hari`.
3. Di Kendali AI: `Cari jadwal aman` → `Terbitkan usulan` → `Setujui sebagai Toko A` → `Kebutuhan Toko B naik (2 → 5)`.
4. Usulan A–B batal. `Lihat hasil analisis ulang` → draf A–C.
5. Di bagian persetujuan: terbitkan → `Toko A: setuju` → `Toko C: setuju` → `Distributor: sahkan pertukaran`.

## 12. Perubahan sesudah tinjauan tim: foto menggantikan 3D

Berlaku sejak 24 Desember 2026 dan mengalahkan bagian 1 sampai 11 bila berbeda. Keterangan tentang model 3D, WebGL,
tampilan ringan, angka performa, serta tangkapan layar dan `walkthrough.mp4` di atas menggambarkan versi sebelumnya
(commit `3269523`).

| Catatan tim | Yang diubah |
| --- | --- |
| Bar kontrol dan label "Belum disetujui" di hero dihapus | Hero kini hanya judul, dua tombol, dan satu foto |
| Pakai foto, semuanya realistis | Sepuluh foto ([sumber dan lisensi](landing-foto.md)); komponen 3D dan paket `three` dihapus |
| Tantangan terlalu kosong | Toko A dan B tampil berdampingan, masing-masing dengan foto dan grafik tujuh hari, lalu ringkasan penyebabnya |
| Tur terlalu berjarak | Jarak antarbab dirapatkan; bab dan fotonya tetap utuh di layar saat dipilih |

Hasil Playwright pada build produksi (Edge): 32 lulus, 1 dilewati (`smoke.spec.ts`, alur aplikasi tiga pihak belum ada).
Waktu tampil gambar utama (LCP) di laptop pengembang, satu kali ukur: 424 ms pada 1440 px dan 224 ms pada lebar 390 px.
Belum diuji: ponsel fisik, Safari, Firefox, dan pembaca layar.

## 13. Koreksi: 3D kembali, dengan aset realistis

Berlaku sejak 24 Desember 2026 dan mengalahkan bagian 12. Tim meminta adegan 3D dikembalikan, dibuat realistis, dan foto
dipakai di beberapa tempat saja.

| Permintaan tim | Yang diubah |
| --- | --- |
| Kembalikan 3D | Hero, Tantangan, tur, dan demo persetujuan kembali memakai adegan 3D; foto tinggal tiga, di Tantangan |
| Aset realistis | Model kartun diganti truk, kardus, pohon, dan benda toko dari internet serta tekstur hasil foto ([sumber dan lisensi](landing-aset.md)) |
| Bar kontrol dan label "Belum disetujui" di hero tetap dihapus | Hero 3D bisa diseret dan titiknya bisa dipilih, tanpa tombol tambahan |

Hasil Playwright pada build produksi (Edge): 37 lulus, 1 dilewati (`smoke.spec.ts`, alur aplikasi
tiga pihak belum ada).
Pengukuran di laptop pengembang, satu kali: LCP 688 ms (1440 px) dan 204 ms (390 px); unduhan awal 5,2 MB di desktop
karena model 3D langsung dimuat, dan 0,4 MB di ponsel karena mulai dari gambar diam. Waktu per bingkai saat model
diseret: median 17 ms. Belum diuji: ponsel fisik, Safari, Firefox, pembaca layar, dan jaringan lambat dengan aset baru.

## 14. Penyusunan ulang: satu cerita, satu ajakan

Berlaku sejak 26 Desember 2026 dan mengalahkan bagian sebelumnya bila berbeda. Warna landing kini sama dengan aplikasi.

| Bagian | Yang diubah |
| --- | --- |
| Hero | Satu judul, satu paragraf, tombol `Coba demo` (ke `#coba`), dan tautan `Masuk ke aplikasi`. Pilihan jadwal muncul setelah `Jelajahi gambar ini` ditekan |
| Cara kerja | Empat langkah digerakkan tombol; gulir tidak lagi ditahan |
| Simulasi | Kalender dan hasil langsung terlihat; stok harian ada di `Lihat stok hari demi hari` |
| Coba demo | Persetujuan lebih dulu, lalu `Jejak tindakan agen` berlabel "Simulasi lokal, bukan panggilan model". Bagian Kendali AI yang terpisah dihapus |
| Logo | Logo tim di bar atas dan kaki halaman; versi terang untuk latar gelap (`apps/web/public/logo/`) |

Model 3D, tiga foto, atribusi, dan angka contoh A-B-C tidak berubah.

### Urutan demo untuk juri

1. `Coba demo` di hero.
2. `Distributor: cari jadwal aman`, `Distributor: terbitkan usulan`, `Toko A: setuju`, lalu `Kebutuhan Toko B naik`: usulan A-B gugur.
3. `Lihat hasil analisis ulang`, terbitkan usulan A-C, `Toko A: setuju`, `Toko C: setuju`, lalu `Distributor: sahkan pertukaran`. Baru di langkah ini kalender resmi berubah.

Hasil Playwright pada build produksi (Edge, 26 Desember 2026): 40 lulus. LCP dan ukuran unduhan belum diukur ulang.
Belum diuji: ponsel fisik, Safari, Firefox, dan pembaca layar. Contoh tampilan:
[desktop](aplikasi/landing-desktop.webp), [ukuran ponsel](aplikasi/landing-ponsel.webp).

## 15. Hanya halaman depan

Berlaku sejak 27 Desember 2026 dan mengalahkan bagian sebelumnya bila berbeda, termasuk urutan demo di bagian 14.

| Bagian | Yang diubah |
| --- | --- |
| Tujuan | Halaman ini hanya menjelaskan, lalu mengantar ke `/login`. `Simulasi` dan `Coba demo`, yang menggabungkan ketiga peran di satu layar, dihapus. Alurnya dicoba di aplikasi dengan akun masing-masing |
| Hero | Tombol utama `Masuk ke aplikasi`, tautan `Lihat cara kerja`. Isi melebar sampai 1640 piksel |
| Masalah | Dua foto dan grafik stok per toko; adegan 3D di bagian ini dihapus |
| Ruang kerja (baru) | Gambar layar aplikasi yang asli: papan admin gudang dan usulan di akun toko, data sintetis |
| Warna dan huruf | Sama dengan aplikasi; huruf Onest |

Demo untuk juri kini berjalan di aplikasi: admin gudang menulis perintah, kedua toko menjawab dari akun masing-masing, lalu admin gudang mengesahkan.

Hasil Playwright pada build produksi (Edge, 27 Desember 2026): 29 lulus, termasuk lebar 320 sampai 1440 piksel. LCP belum diukur ulang.
Belum diuji: ponsel fisik, Safari, Firefox, dan pembaca layar. Gambar di `docs/aplikasi/` dan `docs/landing-v3/` masih menampilkan versi lama.

## 16. Pembuka berisi gambar, 3D pindah ke demo (28 Desember 2026)

Atas tinjauan pemilik repo: halaman pertama terasa kosong.

- Pembuka menjadi gambar penuh dengan judul dan tombol di kiri bawah. Tidak ada lagi model 3D, kartu Toko A, atau tulisan contoh data di sana.
- Model 3D hanya ada di demo "Cara kerja". Keterangan toko pindah ke sana: Toko A terbuka lebih dulu, label lain bisa diklik, kartunya bisa ditutup. Di ponsel kartunya di bawah gambar.
- `HeroExperience.tsx` dihapus.
- Gambar pembuka ada di `apps/web/public/landing/hero/` (`desktop.webp` 1536x1024, `hp.webp` 1024x1536). Keduanya dibuat anggota tim dengan ChatGPT dari prompt yang disusun Claude, lalu disimpan ulang sebagai WebP. Toko dan orang di dalamnya tidak nyata; kaki halaman menyebutkannya.

Diuji di Edge dengan `e2e/hero.spec.ts` dan `e2e/landing.spec.ts`: 27 lulus. Belum diuji di HP fisik, Safari, dan Firefox; belum di situs publik.

## 17. Masalah dan Cara kerja digabung (28 Desember 2026)

Masukan pemilik repo: asetnya terlalu banyak, ada bagian yang baru terlihat utuh setelah diperkecil, dan bagian 2 dan 3
menceritakan alur yang sama.

- Bagian "Tantangan" (tiga foto, dua kartu toko, dua grafik) dihapus. Isinya menjadi langkah 1 demo: stok tujuh hari
  kedua toko sebagai dua baris angka.
- Demo pindah ke bagian kedua dan muat dalam satu layar, diuji di 390x844, 1280x620, 1366x650, 1440x900, 1920x950.
  Ruang kerja juga satu layar; di ponsel kedua kartunya digeser ke samping.
- Penutup dibuat selayar penuh bersama kaki halaman: gambar 3D diperbesar (`closing-besar.webp`, potongan `closing.webp`
  tanpa tepi kosong), tulisan di kiri bawah. Kaki halaman tinggal logo, satu kalimat, dan `Kredit gambar` yang bisa
  dibuka; atribusi CC BY tetap ada di situ. `closing.webp` masih dipakai halaman masuk.

## 18. Menyesuaikan lebar layar, kredit dipindah (28 Desember 2026)

- Di lebar 901-1199 px tombol langkah demo keluar kotak; sekarang tersusun dua baris.
- Panggung 3D tetap 4:3 di semua lebar, tidak lagi memanjang ke bawah di layar yang hampir persegi.
- Atas permintaan pemilik repo, `Kredit gambar` dihapus dari halaman. Atribusi CC BY 4.0 pindah ke "Kredit aset" di
  README.

## 19. Demo menjadi cerita yang digulir ke bawah (28 Desember 2026)

- Penjelasan tiap proses tersusun ke bawah di kiri. Panggung 3D di kanan diam, setinggi layar, sampai ke tepi.
- Selama satu penjelasan dibaca, adegannya berjalan: stok Toko A habis hari demi hari, syarat Toko B dan Toko C
  dicentang, hasil uji muncul per kolom, usulan terkirim, ketiga pihak menyetujui, lalu truk berangkat.
- Garis di kiri tiap penjelasan terisi seiring adegannya. Tidak ada tombol langkah, nomor, atau tulisan "Masih draf".
- Di layar sampai 760 px lebarnya, panggung menempel di atas dan penjelasannya digulir di bawahnya.
- Logikanya di `useStory.ts`, isi tiap adegan di `sceneAt()` pada `GuidedSupplyTour.tsx`; angkanya tetap dari simulator.
- Bila perangkat meminta gerak dikurangi, tiap proses langsung tampil dengan hasil akhirnya. Tanpa JavaScript semua
  penjelasan beserta isinya terbaca.
- Di layar lebar (mulai 1100 px) huruf dan kotak angka membesar, stok tampil sebagai batang berskala sama untuk kedua
  toko, dan ada kartu giliran kirim sebelum dan sesudah ditukar. Latar demo hijau muda bertitik; bagian "Ruang kerja"
  menjadi putih supaya batasnya terbaca.
- Bagian "Ruang kerja" menampilkan satu panel per akun: tangkapan layar asli aplikasi dalam bingkai laptop dan HP,
  ditambah nama menunya. Gambar ada di `apps/web/public/landing/app/` dan dipotret dari aplikasi lokal berdata sintetis
  (model tiruan); layar yang menampilkan label model tiruan sengaja tidak dipakai.
