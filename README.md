<p align="center"><img src="docs/assets/RePasok-logo-GPT.png" alt="Logo RePasok" width="400" /></p>

# RePasok

**Menyusun ulang jadwal pasokan agar toko tidak kehabisan stok atau kebanjiran barang, tanpa menimbulkan risiko baru.**

RePasok *(sebelumnya TukarGiliran)*, *Collaborative Supply Scheduling*, adalah proyek untuk **GDGoC IPB Software Development Tech League 2026**. Pelanggan utamanya distributor antarpulau yang melayani toko daring independen.

Agen AI memeriksa kondisi stok dan jadwal, lalu menyimpulkan apa yang sebaiknya dilakukan. **Menukar jadwal hanyalah salah satu kemungkinan.** Toko dan distributor yang memutuskan; server memeriksa ulang sebelum jadwal diubah. Yang bertukar hanya giliran tiba, bukan barang antar toko.

## Tampilan

Situs: <https://repasok-web.vercel.app>

![Halaman depan RePasok di laptop dan ponsel: kepulauan 3D berisi gudang distributor dan toko](docs/mockup/halaman-depan.webp)

**Jadwal kiriman dan agen.** Distributor melihat kiriman, usulan, dan risiko tiap toko pada kalender, lalu meminta bantuan agen lewat percakapan.

![Kalender kiriman di laptop dan percakapan dengan agen di ponsel](docs/mockup/jadwal-dan-agen.webp)

**Persetujuan.** Jadwal tidak berubah sebelum kedua toko setuju dan distributor mengesahkan.

![Distributor meninjau usulan di laptop; Toko A dan Toko B menjawab di ponsel masing-masing](docs/mockup/persetujuan.webp)

**Pengesahan dan riwayat.** Distributor mengesahkan, atau membatalkan usulan selama belum disahkan. Setiap langkah tercatat, lengkap dengan pelakunya.

![Halaman pengesahan dengan tombol Sahkan pertukaran dan Batalkan usulan, serta riwayat keputusan di ponsel](docs/mockup/riwayat.webp)

Layar aplikasi memakai data contoh, dan jawaban agen pada gambar berasal dari model tiruan, bukan Gemini.

## Lima Hasil Analisis

| Hasil | Kapan | Di API |
| --- | --- | --- |
| Pertahankan jadwal | Jadwal sekarang masih aman | `BASELINE_ALREADY_SAFE` |
| Minta klarifikasi | Data penting kurang atau basi | `INPUT_REQUESTED` (tugas `WAITING_INPUT`) |
| Usulkan pertukaran | Ada pasangan yang memenuhi syarat dan aman di semua skenario | `DRAFT_CREATED` |
| Tidak ada solusi layak | Tidak ada pasangan yang memenuhi syarat atau aman | `NO_ELIGIBLE_CANDIDATE`, `NO_SAFE_CANDIDATE` |
| Analisis tidak lengkap | Batas waktu, batas alat, atau model gagal | tugas `INCOMPLETE` atau `FAILED` |

Analisis yang tidak lengkap tidak pernah dilaporkan sebagai "tidak ada alternatif".

## Alur Penggunaan

1. **Toko** mencatat stok, kapasitas, dan kebutuhan harian. **Distributor** mencatat pesanan dan jadwal kirim.
2. **Distributor** melihat risiko di kalender, lalu menulis perintah ke agen atau memulai analisis satu pesanan.
3. **Agen** menyelidiki. Bila data kurang atau basi, agen bertanya dan menunggu input; bila ada pasangan yang lolos, agen menyimpan draf.
4. **Distributor** meninjau dan menerbitkan usulan. Kedua pesanan ditahan.
5. **Kedua toko** menyetujui atau menolak, masing-masing untuk tokonya sendiri.
6. **Distributor** mengesahkan. Server menghitung ulang dari data terbaru, lalu menukar dua jadwal sekaligus. Selama belum disahkan, distributor masih bisa membatalkan usulan.
7. Semua peristiwa tercatat di riwayat.

Bila data berubah di tengah jalan, usulan lama menjadi `STALE`, persetujuan lama gugur, analisis diulang otomatis, dan persetujuan harus diberikan lagi. Bila ditolak, dibatalkan, atau lewat batas waktu, jadwal tidak berubah.

## Kasus yang Diselesaikan

Dua toko masing-masing memesan 20 unit barang yang sama. Toko A perlu barang lebih cepat, sedangkan ruang Toko B terbatas. Kiriman tiba setelah penjualan harian. *Seluruh angka bersifat sintetis.*

| Toko dan stok awal | Jadwal awal | Jika giliran ditukar |
| --- | --- | --- |
| A, stok 12 dari 30 | Tiba hari ke-6. Permintaan 4 unit/hari menyisakan 12 unit tak terpenuhi. | Tiba hari ke-2. Stok setelah penerimaan 24 unit; permintaan tujuh hari terpenuhi. |
| B, stok 30 dari 40 | Tiba hari ke-2. Permintaan 2 unit/hari membuat stok saat tiba 46 unit. | Tiba hari ke-6. Stok setelah penerimaan 38 unit; masih ada ruang 2 unit. |
| C, stok 28 dari 40 | Tiba hari ke-2. Permintaan 2 unit/hari membuat stok saat tiba 44 unit. | Calon pasangan kedua untuk A. |

**Saat data berubah.** Pasangan A–B dipilih lebih dulu karena mencegah kelebihan stok lebih banyak (6 unit, C hanya 4). Setelah Toko A setuju, Toko B memperbarui kebutuhan menjadi 5 unit/hari. Usulan A–B langsung gugur; saat dihitung ulang, B akan kekurangan 5 unit bila kirimannya terlambat sehari. Analisis ulang mengusulkan A–C, Toko A dan C menyetujui dari awal, dan Toko B tetap pada jadwalnya.

Data demo memuat tujuh toko. Selain B dan C, Toko D juga aman tetapi manfaatnya paling kecil, Toko E berisiko kurang bila kiriman terlambat, dan Toko F kehabisan stok bila kirimannya diundur. Toko G juga terancam kehabisan, sehingga satu perintah bisa menghasilkan lebih dari satu tugas.

## Fitur Utama

| Kemampuan | Yang dilakukan sistem |
| --- | --- |
| Data toko | Toko memasukkan stok, kapasitas, permintaan, dan waktu pembaruan. Distributor mencatat pesanan dan kesempatan kirim. |
| Kalender kiriman | Distributor melihat kiriman resmi, usulan agen, risiko habis, dan gudang penuh per tanggal. Bisa berpindah bulan, memilih tanggal, mencari toko, menyaring status, atau beralih ke tampilan daftar. Perkiraan stok hanya untuk tujuh hari ke depan. |
| Pemantauan perubahan | Saat stok atau pesanan berubah, usulan terkait ditandai tidak berlaku dan analisisnya diulang. Belum ada pemindaian risiko berkala. |
| Pencarian pasangan | Pesanan setara disaring, dua jadwal dibandingkan, dan empat kemungkinan keterlambatan diuji. |
| Percakapan dengan agen | Admin gudang bertanya atau memberi perintah dengan bahasa sehari-hari. Agen memeriksa data dulu, menghitung pertanyaan "bagaimana kalau", mengingat percakapan, dan menolak topik di luar jadwal kiriman. Bertanya tidak pernah membuat draf. Langkah kerja agen terlihat di percakapan. Percakapan tersimpan per akun: bisa dilanjutkan, dicari, diganti judulnya, atau dihapus. |
| Satu perintah, banyak pesanan | Distributor menulis satu perintah; agen memilih pesanan yang terancam, mengerjakannya satu per satu, dan tidak memakai toko pasangan yang sama dua kali. |
| Persetujuan | Kedua toko memberi keputusan sendiri; distributor mengesahkan pertukaran. |
| Pembatalan | Distributor bisa membuang draf atau membatalkan usulan yang sudah dikirim, selama belum disahkan. Pesanan yang ditahan dilepas, jadwal tetap, dan toko melihat pembatalannya. |
| Riwayat | Data yang dipakai, alat yang dipanggil, alasan berhenti, serta jadwal sebelum dan sesudah perubahan dapat diperiksa. |
| Masuk dengan Google | Opsional. Pendaftar Gmail menunggu; admin gudang menyetujui dan menentukan tokonya di halaman Akun, atau mencabut aksesnya. |

Setiap pihak hanya melihat keputusan yang perlu diambil dan dampaknya bagi dirinya. Stok rinci hanya terlihat oleh toko pemiliknya.

## Cara Menentukan Pertukaran yang Layak

Pesanan disaring dulu: distributor, SKU, satuan, jumlah, layanan, biaya, dan rute harus sama; tanggal tiba berbeda; keduanya belum berlabel; dan tanggal baru masuk rentang penerimaan masing-masing toko. Setiap jadwal lalu diuji pada empat skenario keterlambatan (tidak ada, A, B, keduanya).

| Kelas | Aturan |
| --- | --- |
| `FAIL` | Jadwal usulan normal sudah menimbulkan kekurangan atau kelebihan kapasitas. |
| `FRAGILE` | Aman bila tepat waktu, gagal bila ada yang terlambat satu hari. Usulan ditahan. |
| `PASS` | Keempat skenario aman, dan jadwal awal memang berisiko. Hanya kelas ini yang diusulkan. |

Bila lebih dari satu pasangan lolos, urutannya ditentukan kode, bukan model: penurunan kekurangan terbesar, lalu penurunan puncak kelebihan stok, batas perubahan paling awal, dan ID pesanan.

## Batas Versi Pertama

Satu distributor, tujuh toko demo pada koridor yang sama, paling banyak tiga tugas per perintah, pertukaran dua toko, satu kiriman aktif per SKU per toko, horizon tujuh hari, dan data stok berumur paling lama 24 jam.

Tidak termasuk: pembayaran, ERP, marketplace, optimasi rute, prediksi permintaan, banyak distributor, pertukaran berantai, dan notifikasi eksternal.

## Peran Agen dan Manusia

Distributor bisa menulis instruksi (mis. "jangan libatkan Toko B"). Agen (Gemini) menyusun rencana dari instruksi itu, lalu memilih langkah penyelidikan dari delapan alat yang diizinkan, dengan batas lima kandidat, empat belas panggilan alat, dan 60 detik kerja aktif. Instruksi hanya bisa mempersempit pilihan; pemahaman instruksi baru diuji dengan Gemini pada lima kalimat, masing-masing sekali. Perhitungan stok dan kelayakan dilakukan kode biasa, bukan model. Model tidak bisa menyetujui, menukar jadwal, membayar, atau mengirim pesan.

Distributor juga bisa memberi **satu perintah untuk semua pesanan** lewat percakapan, mis. "Amankan semua toko yang terancam kehabisan, jangan libatkan Toko D". Agen koordinator memahami batasannya, memeriksa semua pesanan, lalu menyusun paling banyak tiga tugas. Koordinator memakai lima alat tambahan (`scan_orders`, `queue_subtasks`, `check_swap`, `check_delay`, `answer_user`), sehingga seluruhnya ada 13 alat. Tiap tugas dikerjakan seperti analisis biasa dan berhenti di draf; tidak ada "setujui semua". Siapa yang terancam dihitung server dari simulasi, bukan ditebak model, dan distributor hanya melihat tanda, perkiraan tanggal habis, dan peringatan gudang kepenuhan, bukan jumlah stok ([rincian](docs/agent-and-simulation.md#satu-perintah-untuk-banyak-pesanan)). Dengan Gemini sungguhan baru diuji satu perintah, di situs publik (27 Desember 2026); percakapan diuji enam kalimat dari komputer pengembang (1 Januari 2027), masing-masing sekali. Enam pertanyaan yang lebih rumit (saran, tanggal habis, "bagaimana kalau") juga dijawab sesuai hitungan, masing-masing sekali. Peringatan gudang kepenuhan ditambahkan sesudahnya dan diuji dengan tiga pertanyaan lagi, juga masing-masing sekali.

```text
DRAFT  ->  PENDING  ->  READY  ->  COMMITTED
(agen)     (terbit)     (dua toko   (distributor mengesahkan;
                         setuju)     server memeriksa ulang)

Usulan berhenti sebagai REJECTED (ditolak toko), DISCARDED (dibuang atau
dibatalkan distributor), EXPIRED (kedaluwarsa), atau STALE (datanya berubah).
```

> **Asumsi yang belum dikonfirmasi:** apakah dua pesanan yang sudah dibayar masih boleh bertukar jadwal sebelum label dibuat. Sampai ada jawaban distributor, hanya pesanan `ALLOCATED` yang boleh ditukar.

## Status

- **Sudah ada di API:** autentikasi, stok, slot, pesanan, analisis agen, penerbitan dan pembatalan usulan, keputusan toko, pengesahan, dan riwayat.
- **Landing page publik:** ada di `/`, berisi kepulauan 3D buatan sendiri ([sumber aset](docs/landing-aset.md)) yang menceritakan enam langkah pertukaran memakai angka simulator, simulasi setuju atau tolak, dan gambar layar aplikasi. Halaman ini hanya menjelaskan; semua tombol **Masuk** menuju `/login`.
- **Aplikasi web:** satu halaman masuk (`/login`); akun menentukan ruang kerjanya. Akun admin gudang (distributor) mendapat kalender kiriman, percakapan dengan agen, pengesahan, dan pembatalan. Akun toko mendapat usulan untuk dijawab dan stoknya sendiri.
- **Pengujian (2 Januari 2027):** 351 tes server lulus (194 unit, 157 integrasi PostgreSQL) dan 67 tes peramban lulus di Edge, termasuk alur tiga akun. Semuanya memakai model tiruan. Safari, Firefox, dan ponsel fisik belum dicoba.
- **Pemasangan:** berjalan di Vercel + Supabase ([panduan](docs/deploy-vercel.md)); akses akun demo untuk juri belum diputuskan. Citra server ([panduan](docs/deploy.md)) belum dicoba di layanan hosting.
- **Gemini sungguhan:** satu alur sampai disahkan berhasil dengan `gemini-3.5-flash-lite` (25 Desember 2026), dan satu instruksi "Jangan libatkan Toko B" dipatuhi di situs publik (26 Desember 2026). Uji berulang belum. Angka dan peringkat dihitung server, bukan model ([rincian](docs/agent-and-simulation.md)).

## Arsitektur dan Tech Stack

```text
Next.js  <->  FastAPI  <->  PostgreSQL  <->  Pekerja Python  <->  Gemini API
(web)         (sesi, data,  (jadwal,         (pengendali agen)    (memilih alat)
               keputusan)    tugas, audit)          |
                                              Mesin simulasi
```

Next.js 16 dan TypeScript (Node.js 22) · Python 3.12, FastAPI, Pydantic 2 · PostgreSQL 17 dan Alembic · Google Gen AI SDK. Hanya API pengesahan yang boleh mengganti alokasi; pekerja tidak punya izin database untuk mengubah jadwal.

## Struktur Repositori

```text
.
├── .env.example                 # Template variabel lingkungan (tanpa rahasia nyata)
├── compose.yaml                 # Layanan lokal: db, api, worker, web
├── infra/postgres/init/         # Login role least-privilege pekerja
├── docs/                        # Arsitektur, kontrak, asumsi, verifikasi, deklarasi AI
├── scripts/                     # Uji peramban tiga akun
└── apps/
    ├── api/                     # FastAPI (dependensi dikunci di uv.lock)
    │   ├── app/
    │   │   ├── api/             # Router /api/v1, sesi, CSRF, error
    │   │   ├── models/          # Model SQLAlchemy
    │   │   ├── schemas/         # Kontrak Pydantic
    │   │   ├── services/        # Autentikasi, idempotency, alur persetujuan
    │   │   ├── domain/          # Simulasi 7 hari, kelayakan, peringkat
    │   │   └── agent/           # Koordinator, pekerja, dan 13 alat agen (Gemini)
    │   ├── migrations/          # Alembic
    │   └── tests/               # pytest: unit dan integrasi PostgreSQL
    └── web/                     # Next.js
        ├── src/app/             # Landing page (/) dan rute aplikasi
        ├── src/screens/         # Isi layar operasional
        ├── src/components/      # Komponen landing, kalender, percakapan, AppShell
        ├── assets-src/blender/  # Skrip adegan 3D landing
        ├── src/lib/             # Klien API dan tipe
        └── e2e/                 # Playwright (landing, kalender, dan alur tiga akun)
```

## Menjalankan Secara Lokal

Prasyarat: Docker dengan Compose.

> ⚠️ **`GEMINI_API_KEY` di shell mengalahkan `.env` dan `--env-file`.** Bila variabel itu sudah ada di komputer Anda, `worker` akan memanggil Gemini sungguhan dan memakai kuota. Kosongkan dulu (PowerShell: `Remove-Item Env:GEMINI_API_KEY`; bash: `unset GEMINI_API_KEY`), atau jalankan tanpa pekerja: `docker compose up -d api web`.

1. Salin `.env.example` menjadi `.env`, ganti semua sandi placeholder, lalu untuk data demo isi `APP_ENV=local`, `ALLOW_DEMO_SEED=true`, dan `DEMO_PASSWORD` (minimal 8 karakter). Jangan commit `.env`.
2. Jalankan:

```bash
docker compose build
docker compose up -d db
docker compose run --rm api alembic upgrade head
docker compose run --rm api python -m app.seed_demo
docker compose up -d api worker web
```

3. API ada di `http://localhost:8000` (dokumentasi interaktif di `/docs`). Aplikasi web ada di `http://localhost:3000/login`.
4. Tes (tanpa `TEST_DATABASE_URL`, tes integrasi dilewati):

```bash
docker compose run --rm api pytest -q
```

Alur tiga akun di peramban, tanpa Gemini: `bash scripts/uji-operasional.sh` ([prasyarat](docs/local-setup-and-verification.md)).

Sandi role pekerja hanya diterapkan saat volume database pertama kali dibuat, dan data demo tidak bergeser bila seed dijalankan ulang di hari lain. Rincian, cara menjalankan tes integrasi, dan batas verifikasi ada di [docs/local-setup-and-verification.md](docs/local-setup-and-verification.md).

## Variabel Lingkungan

Semua contoh ada di [.env.example](.env.example).

| Variabel | Kegunaan |
| --- | --- |
| `APP_ENV`, `ALLOW_DEMO_SEED`, `DEMO_PASSWORD` | Mode lokal dan data demo |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DATABASE_URL` | Database untuk API |
| `WORKER_DB_PASSWORD`, `WORKER_DATABASE_URL` | Role pekerja dengan hak terbatas |
| `SESSION_SECRET`, `ALLOWED_ORIGINS` | Sesi dan CORS |
| `GOOGLE_CLIENT_ID` | Opsional: mengaktifkan "Masuk dengan Google" ([cara membuatnya](docs/deploy-vercel.md#masuk-dengan-google-opsional)) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Hanya untuk proses `worker` (atau `api` bila `AGENT_ON_DEMAND=true`) |
| `AGENT_ON_DEMAND` | `true` hanya di server tanpa proses pekerja ([Vercel + Supabase](docs/deploy-vercel.md)) |
| `DEFAULT_TIMEZONE`, `POLICY_VERSION` | Tanggal lokal dan versi aturan |
| `API_INTERNAL_URL`, `NEXT_PUBLIC_API_PREFIX` | Sambungan web ke API |

## Akun Demo

| Akun | Peran |
| --- | --- |
| `distributor` | Menjalankan analisis, menerbitkan, dan mengesahkan |
| `toko_a` sampai `toko_g` | Menyetujui atau menolak untuk tokonya |

Sandinya adalah nilai `DEMO_PASSWORD` yang Anda isi sendiri. Cara memberi akses akun demo kepada juri belum diputuskan.

## Contoh Penggunaan

Di web, distributor memulai dari `/antrean` (kalender dan agen), memeriksa draf di `/usulan`, lalu mengirimnya. Toko menjawab di `/usulan` pada akunnya sendiri, dan distributor mengesahkan atau membatalkan. Alur yang sama lewat API (setiap permintaan yang mengubah data memakai cookie sesi, `X-CSRF-Token`, dan `Idempotency-Key`):

1. Distributor: `POST /api/v1/analyses` dengan `{"order_id": "PO-A", "goal": "Cari jadwal aman"}`.
2. Distributor: `GET /api/v1/analyses/{id}` sampai muncul `proposal_id` (perlu `worker` dan `GEMINI_API_KEY`).
3. Distributor: `POST /api/v1/proposals/{id}/publish` dengan `{"revision": 1}`.
4. Toko A dan B: `POST /api/v1/proposals/{id}/decisions` dengan `{"revision": 1, "choice": "APPROVE"}`.
5. Distributor: `POST /api/v1/proposals/{id}/commit` dengan `{"revision": 1}`, lalu `GET /api/v1/proposals/{id}/history`.

## Dokumentasi

- [docs/architecture.md](docs/architecture.md): batas arsitektur dan hak akses `api` serta `worker`.
- [docs/api-contract.md](docs/api-contract.md): kontrak `/api/v1`, `Idempotency-Key`, dan format kesalahan.
- [docs/data-model.md](docs/data-model.md): entitas, versi input, dan siklus status usulan.
- [docs/agent-and-simulation.md](docs/agent-and-simulation.md): alat agen, instruksi distributor, dan konvensi simulasi.
- [docs/assumptions-and-open-questions.md](docs/assumptions-and-open-questions.md): asumsi yang masih harus divalidasi.
- [docs/ai-usage-declaration.md](docs/ai-usage-declaration.md): catatan penggunaan AI sesuai ketentuan lomba.

## Lisensi dan Ucapan Terima Kasih

Lisensi belum ditentukan oleh tim. Proyek memakai FastAPI, Pydantic, SQLAlchemy, Alembic, PostgreSQL, Next.js, Three.js, dan Google Gen AI SDK. Penggunaan alat bantu AI dicatat di [deklarasi AI](docs/ai-usage-declaration.md).

### Kredit aset

Kepulauan 3D di halaman depan dibuat dari skrip kami sendiri, tanpa aset pihak ketiga. Adegan 3D sebelumnya, yang
berkasnya masih ada di repositori, memakai model berlisensi [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), diubah
ukuran, jumlah segitiga, dan teksturnya: [truk](https://sketchfab.com/3d-models/90-light-commercial-truck-low-poly-model-663a0953c038434a918cb85725c88ffa)
oleh Daniel Zhabotinsky, [kardus](https://sketchfab.com/3d-models/set-of-cardboard-boxes-8986ba512f704ac5b253286a0d1ad8bb)
oleh NotAnotherApocalypticCo., [tabung gas](https://sketchfab.com/3d-models/gas-bottles-set-d671d93577b546b3bc8eda586ee75b31)
oleh Gamefruit, [palet](https://sketchfab.com/3d-models/wooden-pallets-dba5c00928cd400796d9f6fffdd724b3) oleh Erroratten,
[troli](https://sketchfab.com/3d-models/platform-trolley-fcedc57affa34dba9870cefd9668e8fe) oleh louis-muir,
[peti buah](https://sketchfab.com/3d-models/lowpoly-fruit-seller-set-bangkok-cityscene-3020e2e3f8b442c6b34cc93a1d8a51e3)
oleh ArneDC, dan [pohon mangga](https://sketchfab.com/3d-models/mango-tree-4b186052228d43d8b3fbb63213677de8) oleh
stealth86. Rinciannya ada di [sumber aset](docs/landing-aset.md), termasuk aset CC0 dari Poly Haven. Gambar
pembuka lama (`public/landing/hero/`) dibuat dengan ChatGPT; toko dan orang di dalamnya tidak nyata.
