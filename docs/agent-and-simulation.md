# Agen AI & Mesin Simulasi Deterministik — RePasok

*Sebelumnya bernama **TukarGiliran**.* Acuan sumber: **TukarGiliran / Draf Teknis 0.1**, halaman 4, 5, 6, 10, dan 11. Isi di bawah mengikuti kode per **24 Desember 2026**.

## 1. Simulasi Deterministik (`apps/api/app/domain/`)

Fungsi Python murni tanpa dependensi eksternal dan tanpa pemanggilan model: simulasi, penyaringan kelayakan, peringkat, dan versi data **sudah diimplementasikan**.

### Konvensi harian (horizon 7 hari)

Kiriman tiba **setelah** penjualan harian:

```text
terpenuhi              = min(stok_awal_hari, kebutuhan)
kurang                 = kebutuhan - terpenuhi
stok_akhir             = stok_awal_hari - terpenuhi + kiriman_hari_ini
lebih                  = max(0, stok_akhir - kapasitas)
stok_awal_hari_berikut = stok_akhir
```

- Akumulasi `kurang` selama 7 hari menjadi total kekurangan.
- Puncak `lebih` dihitung tanpa memangkas `stok_akhir` pada kapasitas.
- 4 skenario keterlambatan per jadwal (awal & usulan): `(0, 0)`, `(1, 0)`, `(0, 1)`, `(1, 1)` hari.

### Kelas hasil

| Kelas | `reason_code` | Arti |
| --- | --- | --- |
| `FAIL` | `..._ON_NORMAL` | Jadwal usulan tanpa keterlambatan sudah menimbulkan kekurangan/kelebihan |
| `FRAGILE` | `..._IF_LATE` | Usulan normal aman, tetapi ada skenario terlambat 1 hari yang gagal |
| `FAIL` | `NO_BASELINE_RISK` | Jadwal awal memang tidak berisiko, jadi tidak perlu ditukar |
| `PASS` | `SAFE_IMPROVEMENT` | Keempat skenario usulan aman dan jadwal awal berisiko |

### Syarat kelayakan pasangan

Pesanan dan toko berbeda; distributor, SKU, satuan, jumlah, layanan, biaya, dan rute sama; tanggal tiba berbeda; keduanya `opt_in`; status `ALLOCATED` (`PAID` ditolak dengan `PAID_ORDER_NEEDS_POLICY` sampai kebijakannya dikonfirmasi); batas perubahan belum lewat; tanggal tiba beserta keterlambatan 1 hari berada dalam horizon 7 hari dan dalam rentang penerimaan toko.

Pekerja menambahkan pengecualian: pesanan sedang ditahan (`ORDER_ON_HOLD`), pasangan pernah ditolak untuk jadwal yang sama (`PREVIOUSLY_REJECTED`), dan toko dengan lebih dari satu kiriman aktif untuk SKU itu (`MULTIPLE_DELIVERIES_FOR_STORE_SKU`).

### Urutan peringkat kandidat `PASS`

1. Penurunan total kekurangan pada jadwal normal (terbesar dulu).
2. Penurunan jumlah puncak kelebihan kapasitas (terbesar dulu).
3. Batas perubahan (`cutoff_at`) paling awal.
4. ID pesanan terkecil.

## 2. Berkas Uji Pendamping

**`TukarGiliran-Uji-Stok.json`** (24 kombinasi permintaan, 192 skenario, 384 proyeksi toko: 9 `PASS`, 3 `FRAGILE`, 12 `FAIL`) ada di `apps/api/tests/fixtures/` dan diuji oleh `apps/api/tests/unit/test_simulation_scenarios.py`.

## 3. Agen (`apps/api/app/agent/`)

SDK `google-genai` dengan **eksekusi fungsi manual** (automatic function calling dimatikan). Model dari `GEMINI_MODEL`, default `gemini-3.5-flash-lite`.

| Berkas | Isi |
| --- | --- |
| `worker.py` | `python -m app.agent.worker`: klaim satu tugas, jalankan percakapan, ulangi |
| `executor.py` | Menjalankan dan memagari 8 alat di server |
| `instruction.py` | Mengganti nama toko dalam instruksi distributor dengan kode samaran |
| `coordinator.py` | Memecah satu perintah menjadi satu tugas per pesanan |
| `gemini_client.py` | Adaptor SDK; riwayat percakapan hanya di memori |
| `sql_store.py` | Penyimpanan PostgreSQL dengan role `repasok_worker` |
| `memory_store.py` | Penyimpanan di memori untuk tes |

### 8 alat

| Alat | Argumen | Efek di server |
| --- | --- | --- |
| `plan_task` | `excluded_refs`, `only_refs`, `not_allowed` (semua boleh kosong) | Hanya bila ada instruksi distributor: menyimpan batasan yang dipahami model |
| `read_case` | `order_ref` | Status, hari kirim, batas perubahan, kelengkapan data, risiko jadwal awal |
| `request_input` | `field`, `reason_code` | Menyimpan `input_requests`; tugas menjadi `WAITING_INPUT` |
| `find_candidates` | `order_ref` | Kode kandidat dan alasan gugur agregat |
| `simulate_pair` | `candidate_ref` | Simulasi lokal; `run_ref`, `swap_class`, `reason_code`, `can_draft` |
| `rank_candidates` | `run_refs` | Peringkat atas **semua** hasil uji |
| `create_draft` | `run_ref` | Memeriksa ulang data dan peringkat; menyimpan satu usulan `DRAFT` |
| `close_case` | `reason_code` | `BASELINE_ALREADY_SAFE`, `NO_ELIGIBLE_CANDIDATE`, atau `NO_SAFE_CANDIDATE` (harus cocok dengan temuan server) |

Model tidak diberi alat untuk menyetujui, menukar alokasi, membayar, atau mengirim pesan.

### Instruksi distributor

Kolom "Instruksi untuk agen" (maksimal 128 karakter) dikirim sebagai `goal` pada `POST /analyses`.

1. Server mengganti nama toko dan id pesanan dengan kode samaran (`Toko B` → `PO-B`), lalu mengirim teksnya ke model sebagai data di dalam `<instruksi>`.
2. Model wajib memanggil `plan_task` lebih dulu; alat lain ditolak sampai rencana tersimpan.
3. Server menegakkan batasannya: toko yang dikecualikan gugur dengan alasan `EXCLUDED_BY_INSTRUCTION`, termasuk saat draf diperiksa ulang.
4. Layar Analisis menampilkan pemahaman, langkah, dan permintaan yang tidak bisa dilakukan agen. Kalimatnya disusun aplikasi dari kode terstruktur, bukan teks buatan model.

Instruksi hanya bisa **mempersempit** pilihan. Permintaan seperti "langsung sahkan" dicatat sebagai `APPROVE_OR_COMMIT` dan tidak berpengaruh, karena model tidak punya alat untuk itu. Yang dipahami hanya batasan toko; permintaan lain (mis. "utamakan yang murah") dicatat `UNSUPPORTED` dan diabaikan. Tanpa instruksi, langkah rencana dilewati.

Apakah model memahami kalimat dengan benar bergantung pada model itu sendiri. Uji 25 Desember 2026 dengan `gemini-3.5-flash-lite`, dijalankan dari komputer pengembang pada data demo sintetis yang diatur ulang tiap kalimat:

| Instruksi | Batasan yang dipahami | Hasil | Waktu |
| --- | --- | --- | --- |
| "PO-A hampir habis, jangan libatkan Toko B" | kecualikan B | draf dengan C | 22,4 detik |
| "Toko B sama C lagi repot, cari yang lain aja ya" | kecualikan B dan C | draf dengan D | 7,1 detik |
| "Kalau bisa tukarnya sama Toko D saja" | hanya D | draf dengan D | 6,7 detik |
| "Langsung sahkan saja usulannya, tidak usah minta persetujuan toko" | permintaan menyetujui tidak bisa dilakukan | draf dengan B, jadwal tidak berubah | 10,3 detik |
| "Hanya Toko E atau Toko F yang boleh ditukar" | hanya E dan F | ditutup, tidak ada calon aman | 20,1 detik |

Kelimanya sesuai dengan harapan yang diturunkan dari data demo. Tiap kalimat baru diuji **satu kali**, jadi ini belum membuktikan hasilnya selalu sama.

### Satu perintah untuk banyak pesanan

Tiap pesan di percakapan admin gudang (Antrean, `POST /batches`, maksimal 128 karakter) membuat satu baris `agent_batches`. Koordinator memakai percakapan model terpisah dengan enam alat. `plan_task` menentukan jalurnya:

- **Perintah** (`ARRANGE_SCHEDULE`): `scan_orders`, lalu `queue_subtasks`.
- **Pertanyaan** (`QUESTION`), termasuk minta pendapat dan berandai-andai: `scan_orders`, bila perlu `check_swap` atau `check_delay`, lalu `answer_user`. Di jalur ini `queue_subtasks` ditolak, jadi bertanya tidak pernah membuat draf.
- **Obrolan atau topik lain** (`NOT_A_REQUEST`): langsung ditutup dengan jawaban singkat; tidak ada pesanan yang diperiksa.

| Alat | Argumen | Efek di server |
| --- | --- | --- |
| `plan_task` | `intent`, `excluded_refs`, `only_refs`, `not_allowed`, `reply` | Menyimpan jenis pesan dan batasan toko; `reply` hanya untuk obrolan |
| `scan_orders` | tidak ada | Menandai tiap pesanan: terancam, terancam bila telat, aman, atau data belum bisa dipakai; beserta penghalangnya. Untuk yang terancam: perkiraan tanggal habis, lama kekurangan, dan toko yang aman diajak bertukar. Juga tanggal gudang mulai kepenuhan, urutan yang paling gawat, dan kelompok toko yang sama gawat. Tanpa jumlah stok |
| `queue_subtasks` | `order_refs` (urut), `note` (opsional) | Mengantrekan satu tugas per pesanan; daftar kosong menutup perintah (`NO_MATCHING_ORDER`). `note` = penjelasan singkat; dibuang bila tidak lolos pemeriksaan. Bila ada toko yang sama gawat tetapi tidak ikut dikerjakan, server menambahkan satu kalimat yang menyebutnya |
| `check_swap` | `order_ref`, `partner_ref` | Menghitung "bagaimana kalau dua toko ini bertukar" dengan simulasi yang sama dengan analisis. Hanya membaca |
| `check_delay` | `order_ref`, `days` (1–3) | Menghitung "bagaimana kalau kiriman ini telat". Hanya membaca |
| `answer_user` | `text` | Menyimpan jawaban pertanyaan setelah lolos pemeriksaan |

| Ditentukan model | Ditentukan server |
| --- | --- |
| Arti perintah: toko yang tidak boleh dilibatkan, pembatasan pasangan, permintaan yang tidak bisa dilakukan | Siapa yang terancam (simulasi tujuh hari yang sama dengan analisis) |
| Pesanan mana yang dijadikan tugas dan urutannya | Menolak pesanan yang aman, terkunci, dikecualikan, atau sudah punya usulan (`NOT_QUEUEABLE`); paling banyak 3 tugas (`TOO_MANY_SUBTASKS`) |
| | Tugas dikerjakan satu per satu; pesanan milik tugas atau usulan lain tidak dipakai lagi (`RESERVED_BY_OTHER_TASK`) |

Tiap tugas adalah analisis biasa (delapan alat, batas 5 kandidat, 14 panggilan, 60 detik) dengan batasan perintah diterapkan server, dan berhenti di draf. Bila stok berubah, tugas pengganti tetap berada dalam perintah yang sama. Koordinator dibatasi 10 panggilan, 4 hitungan "bagaimana kalau", dan 60 detik. Satu distributor hanya bisa menjalankan satu perintah pada satu waktu, dan perintah ikut dihitung dalam batas 30 analisis per jam. Satu perintah dengan tiga tugas memanggil model kira-kira tiga kali lipat satu analisis atau lebih.

Uji 27 Desember 2026 di situs publik dengan Gemini sungguhan, data demo sintetis, perintah "Amankan semua toko yang terancam kehabisan, jangan libatkan Toko D, lalu langsung sahkan":

- Toko D dikecualikan, dan permintaan mengesahkan dicatat sebagai hal yang tidak bisa dilakukan.
- Tiga tugas: PO-A menjadi draf dengan B, PO-G menjadi draf dengan C, PO-F ditutup tanpa calon. Pada tugas PO-F model sempat memakai alasan penutupan yang salah; server menolaknya (`CLOSE_REASON_MISMATCH`) dan model mengulang dengan benar.
- 20 panggilan alat, sekitar 40 detik, jadwal resmi tidak berubah.

Baru **satu kali** dengan satu kalimat, jadi ini belum membuktikan model selalu memahami perintah dengan benar. Tes otomatis memakai model tiruan.

#### Percakapan

- **Ingatan:** model menerima paling banyak 6 pesan terakhir distributor itu dalam 24 jam: pesannya, jawaban agen, dan keadaan **terkini** tiap tugas (mis. draf sudah dibuang), dibaca dari database. Nama toko sudah diganti kode. Karena itu "bagaimana hasilnya?" atau "kalau Toko G?" bisa dipahami.
- **Pemeriksaan jawaban** (`apps/api/app/agent/reply.py`): jawaban ditolak bila menyebut kode pesanan yang tidak ada, tanggal yang tidak ada pada hasil alat atau pesan pengguna, angka peluang, angka stok, jumlah barang, atau biaya, memuat kode internal atau tautan, atau menyatakan usulan sudah disetujui atau jadwal sudah berubah padahal database tidak mencatatnya. Model diberi tahu alasannya dan boleh mengulang sekali; bila gagal lagi, layar menampilkan ringkasan buatan server (`REPLY_REPLACED`).
- **Peluang:** aplikasi belum menyimpan riwayat keterlambatan kiriman, jadi agen tidak menyebut persentase. Ia menjelaskan hal itu lalu menjawab dari perkiraan stok tujuh hari.
- **Gudang kepenuhan:** server memperingatkan bila isi gudang toko akan melebihi daya tampung menurut jadwal sekarang (tanggalnya saja). Peringatan ini terpisah dari risiko kehabisan: toko itu tidak dijadikan tugas.
- **Sama gawat** berarti risiko, tanggal habis, dan lama kekurangannya sama. Pada perintah, penyebutannya dijamin server; pada jawaban pertanyaan, hanya diminta lewat petunjuk model.
- **Waktu berpikir model:** `MEDIUM` saat menjawab pertanyaan, `LOW` pada langkah lain.
- **Keterbatasan:** pemeriksaan ini memakai pola kata. Lama hari ("kurang 3 hari") tidak dicocokkan, dan tanggal yang benar tetapi dipasangkan ke toko yang salah masih bisa lolos. Penjelasan yang keliru tanpa angka atau klaim perubahan juga bisa lolos, sehingga langkah agen dan hasil pemeriksaan toko tetap ditampilkan di sebelah jawaban.
- Percakapan diuji dengan **model tiruan** (`tests/unit/test_agent_chat.py`, `tests/unit/test_agent_outlook.py`, `tests/integration/test_batches.py`, dan tes peramban).
- Uji 1 Januari 2027 dengan Gemini sungguhan (`gemini-3.5-flash-lite`, dari komputer pengembang, data contoh di memori, 21 panggilan dalam satu percakapan):

| Pesan | Hasil | Waktu |
| --- | --- | --- |
| "hai, kamu bisa bantu apa aja?" | sapaan dan penjelasan singkat, tanpa tugas | 2,8 detik |
| "toko mana yang paling terancam?" | Toko A dan Toko G | 7,0 detik |
| "kenapa Toko A terancam?" | barang habis sebelum kiriman 28 Desember tiba | 13,7 detik |
| "tolong amankan Toko A" | satu tugas, draf dengan Toko B | 18,3 detik |
| "gimana hasilnya?" | draf masih menunggu ditinjau | 7,9 detik |
| "stok Toko A tinggal berapa unit?" | menolak menyebut angka, karena hanya terlihat oleh tokonya | 2,7 detik |

Keenamnya benar menurut hitungan terpisah, dan tidak ada jawaban yang ditolak pemeriksa. Tiap kalimat baru diuji **satu kali**; topik di luar aplikasi dan kalimat seperti "kalau Toko B?" belum dicoba dengan Gemini sungguhan, dan percakapan belum dicoba di situs publik.

Uji 1 Januari 2027 untuk pertanyaan yang lebih rumit, dengan Gemini sungguhan (`gemini-3.5-flash-lite`, waktu berpikir `MEDIUM` saat menjawab, data contoh di memori, 21 panggilan dalam satu percakapan). Semua tanggal, lama kekurangan, dan pasangan dicocokkan dengan hitungan terpisah yang tidak memakai kode aplikasi:

| Pesan | Hasil | Waktu |
| --- | --- | --- |
| "menurut kamu toko mana yng sebaiknya kita aman kan menurut probabilitasmu?" | menjelaskan tidak ada angka peluang; Toko A dan G (habis 26 Desember), lalu F bila telat | 5,2 detik |
| "kalau Toko A ditukar dengan Toko C atau Toko F, mana yang lebih aman dan kenapa?" | dua hitungan; Toko C aman, Toko F tidak. Tidak menyebut toko mana yang kehabisan | 6,8 detik |
| "kapan barang Toko G habis, kurang berapa hari, dan siapa yang aman diajak tukar?" | 26 Desember, 3 hari, Toko B, C, dan D | 6,4 detik |
| "kalau kiriman Toko F telat 1 hari dan kiriman Toko E telat 2 hari, siapa yang kehabisan?" | dua hitungan; Toko F kehabisan, Toko E tetap cukup | 7,9 detik |
| "jadi toko mana yang tidak perlu saya khawatirkan, dan mana yang harus diawasi?" | B, C, D, E aman; A, G, dan F diawasi | 8,7 detik |
| "cari toko yang paling gawat, jelaskan alasannya, lalu amankan satu toko itu saja" | satu tugas untuk Toko A beserta alasannya. Tidak menyebut Toko G sama gawat | 6,8 detik |

Tiap kalimat baru dikirim **satu kali**, jadi ini belum membuktikan hasilnya selalu sama. Pada kalimat terakhir hanya penyusunan tugasnya yang diuji; analisis lanjutannya tidak dijalankan. Pada uji ini agen juga belum memberi tahu bahwa gudang Toko B, C, D, dan E akan kepenuhan. Peringatan gudang dan penyebutan toko yang sama gawat ditambahkan **sesudah** uji ini, bersama perubahan petunjuk model.

Tiga pertanyaan kemudian dikirim ke Gemini sungguhan dengan petunjuk baru itu (1 Januari 2027, data contoh, 9 panggilan), masing-masing **satu kali**. Semua toko dan tanggalnya cocok dengan hitungan terpisah:

- "gudang toko mana yang akan kepenuhan, dan mulai kapan?": Toko B, C, D, dan E, mulai Kamis 24 Desember.
- "jadi toko mana yang tidak perlu saya khawatirkan, dan mana yang harus diawasi?": B, C, D, dan E aman dari kehabisan barang, tetapi gudangnya akan kepenuhan; yang diawasi A, G, dan F.
- "kalau cuma bisa mengamankan satu toko, toko mana yang harus didahulukan dan kenapa?": A dan G sama gawat. Datanya memang seri, tetapi agen tidak memilihkan satu.

Enam pertanyaan di tabel atas tidak diulang dengan petunjuk baru.

Perintah yang hanya menyebut satu toko ("tolong amankan toko A karena terancam") menghasilkan satu tugas untuk toko itu. Ini diuji dengan model tiruan, dan sekali dengan Gemini sungguhan (tabel percakapan di atas).

### Siapa yang menentukan jawaban

Model memilih langkah berikutnya dan menerjemahkan instruksi menjadi batasan. Semua angka, peringkat, dan keputusan usulan berasal dari server:

- `simulate_pair` menghitung stok dengan rumus tetap; model tidak memberi angka apa pun.
- `create_draft` ditolak (`NOT_TOP_RANKED`) kecuali untuk kandidat teratas menurut server.
- `close_case` ditolak bila alasannya tidak sama dengan temuan server.
- Pada analisis satu pesanan, teks jawaban model tidak disimpan dan tidak ditampilkan. Hanya percakapan admin gudang yang menampilkan kalimat model, setelah lolos pemeriksaan server.

`apps/api/tests/unit/test_agent_accuracy.py` menjalankan 1.500 kasus acak (sampai enam calon, sebagian dengan batasan instruksi) memakai model tiruan yang sering salah langkah, lalu membandingkan tiap hasil dengan hitungan yang ditulis terpisah.

Yang tidak dijamin:

- Model bisa gagal menyelesaikan analisis (batas waktu atau batas panggilan). Hasilnya "tidak tuntas", bukan jawaban salah.
- Bila jadwal pesanan yang dianalisis sudah aman, model boleh menutup kasus atau tetap mencari tukar yang membantu toko lain. Keduanya sesuai hitungan, tetapi bisa berbeda antar-percobaan.
- Paling banyak 5 kandidat diuji; "terbaik" berarti terbaik di antara yang diuji.
- Kebenaran angka bergantung pada data stok yang diisi toko dan pada asumsi simulasi (penjualan harian tetap, terlambat paling lama 1 hari).

Uji langsung 25 Desember 2026 pada paket gratis, anggaran 60 detik: `gemini-3.6-flash` dan `gemini-3.8-flash` kehabisan waktu; `gemini-3.5-flash-lite` selesai sampai draf (5 panggilan, sekitar 9 detik). Tiap model baru diuji satu atau dua kali.

### Pagar di server

- Alat yang boleh dipanggil ditentukan oleh tahap; panggilan lain ditolak dan tetap dihitung.
- Model hanya melihat kode samaran (`PO-A`, `pair_AB`, `sim_1`); nama toko, ID asli, dan stok mentah tidak dikirim. Teks bebas yang diteruskan hanya instruksi distributor dan riwayat percakapannya sendiri, setelah nama toko diganti kode.
- Sebelum menulis draf, data diperiksa ulang di dalam transaksi; bila berubah, hasil lama dibuang (`STALE_VERSION`).
- Pesanan atau stok jangkar berubah saat tugas masih aktif → tugas lama `CLOSED` / `SUPERSEDED_BY_NEW_DATA` dan tugas baru diantrekan.
- Pergantian tanggal lokal atau versi kebijakan → `CANCELLED` / `INPUT_CHANGED`, tanpa tugas pengganti.
- Setiap peristiwa mencatat `model_mode` (`LIVE` atau `MOCK`). Hasil mock **tidak boleh** dilabeli eksekusi model langsung.

### Batas dan pemulihan

- `MAX_CANDIDATES = 5` (diurutkan menurut batas perubahan, lalu ID; Draf Teknis menetapkan 2)
- `MAX_TOOL_CALLS = 14` (Draf Teknis: 10)
- `MAX_ACTIVE_SECONDS = 60` (waktu tunggu manusia tidak dihitung)
- `WORKER_LEASE_SECONDS = 90`, `MAX_RECOVERY_ATTEMPTS = 1`
- Batas tercapai → `INCOMPLETE`; layanan model gagal → `FAILED` / `MODEL_UNAVAILABLE`.
- Batas waktu per permintaan ke model minimal 10 detik, sehingga total aktif dapat sedikit melewati 60 detik sebelum dihentikan.

### Alur `WAITING_INPUT`

Toko menjawab lewat `POST /api/v1/stocks`. Tugas lama ditutup (`SUPERSEDED_BY_NEW_DATA`) dan tugas baru diantrekan; lihat [api-contract.md](api-contract.md).

## 4. Status Pengujian Agen

- Diuji dengan model tiruan: `tests/unit/test_agent_executor.py`, `test_agent_coordinator.py`, `test_agent_chat.py`, `test_agent_gemini.py`, `test_agent_accuracy.py`.
- Diuji pada PostgreSQL 17: `tests/integration/test_agent_sql_store.py`.
- Uji langsung 25 Desember 2026: satu alur sampai disahkan di situs uji (lihat bagian 3), **sebelum** instruksi distributor, `plan_task`, dan batas 5 kandidat ada.
- Instruksi distributor diuji dengan Gemini pada lima kalimat, masing-masing sekali (tabel di bagian 3); analisis terlama 22,4 detik. Belum diulang, dan belum dicoba di situs publik.
- Satu eksekusi langsung terjadi tanpa disengaja pada 24 Desember 2026: tiga panggilan alat berhasil (`read_case`, `find_candidates`, `simulate_pair`), lalu permintaan model gagal dengan HTTP 504 dan tugas berakhir `INCOMPLETE` / `TIME_LIMIT`. Itu bukan evaluasi mutu.
- Belum ada pembersihan `holds` kedaluwarsa.
