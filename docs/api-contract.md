# Kontrak API v1 — RePasok

*Sebelumnya bernama **TukarGiliran**.* Acuan sumber: **TukarGiliran / Draf Teknis 0.1**, halaman 8 dan 9. Isi di bawah mengikuti kode per **25 Desember 2026**.

Semua jalur aplikasi memakai awalan `/api/v1`. **Autentikasi, stok, slot, toko, pesanan, analisis, dan usulan sudah diimplementasikan.**

Endpoint operasional di luar awalan: `GET /health` — liveness proses API (`db_checked: false`; tidak memeriksa database).

## Daftar Endpoint

| Metode dan jalur (tanpa `/api/v1`) | Peran | Sukses | Ringkasan | Status |
| --- | --- | --- | --- | --- |
| `GET /ready` | Tanpa sesi | `200` / `503` | Kesiapan database, migrasi, hak role, dan pekerja ([arti nilainya](deploy.md#memeriksa-setelah-dipasang)) | Ada |
| `POST /auth/login` | Tanpa sesi | `200` | Masuk dan buat sesi cookie | Ada |
| `GET /auth/me` | Semua | `200` | Identitas sesi aktif | Ada |
| `POST /auth/logout` | Semua | `204` | Akhiri sesi | Ada |
| `GET /stocks` | Toko | `200` | Stok terkini toko sendiri | Ada |
| `POST /stocks` | Toko | `201` | Konfirmasi stok (snapshot baru) | Ada |
| `GET /slots` | Distributor | `200` | Daftar slot milik distributor | Ada |
| `POST /slots` | Distributor | `201` | Tambah slot pengiriman | Ada |
| `GET /stores` | Distributor | `200` | ID toko dalam lingkup distributor | Ada |
| `GET /orders` | Sesuai peran | `200` | Pesanan dalam lingkup pemanggil | Ada |
| `POST /orders` | Distributor | `201` | Tambah pesanan pada slot kosong | Ada |
| `PATCH /orders/{id}` | Toko / Distributor | `200` | Toko mengatur `opt_in`; distributor mengatur status label | Ada |
| `POST /batches` | Distributor | `202` | Antrekan satu perintah untuk banyak pesanan | Ada |
| `GET /batches` | Distributor | `200` | Lima perintah terakhir | Ada |
| `GET /conversation` | Distributor | `200` | Isi satu percakapan milik akun ini (`?thread_id=`), terlama dulu | Ada |
| `GET /conversations` | Distributor | `200` | Riwayat percakapan milik akun ini, terbaru dulu | Ada |
| `POST /conversations/{thread_id}/rename` | Distributor | `204` | Ganti judul percakapan | Ada |
| `POST /conversations/{thread_id}/delete` | Distributor | `204` | Hapus percakapan dari riwayat | Ada |
| `GET /batches/{id}` | Distributor pemilik | `200` | Batasan yang dipahami, tanda risiko, tugas, dan log alat koordinator | Ada |
| `POST /batches/{id}/cancel` | Distributor | `200` | Hentikan sisa pekerjaan perintah | Ada |
| `POST /analyses` | Distributor | `202` | Antrekan tugas analisis | Ada |
| `GET /analyses/{id}` | Distributor pemilik | `200` | Status, tahap, log alat, alasan, `order_id`, `proposal_id`, `proposal_state`, tugas pengganti | Ada |
| `POST /analyses/{id}/cancel` | Distributor | `200` | Hentikan analisis | Ada |
| `POST /agent/run` | Semua (CSRF, tanpa `Idempotency-Key`) | `200` / `503` | Kerjakan analisis yang menunggu di server tanpa pekerja (`AGENT_ON_DEMAND=true`); dijawab `{"mode", "processed"}` setelah selesai. Server berpekerja menjawab `mode: worker` tanpa melakukan apa pun. `503 MODEL_UNAVAILABLE` bila model belum disiapkan | Ada |
| `GET /proposals` | Sesuai peran | `200` | Daftar usulan yang boleh dilihat pemanggil (maks. 50) | Ada |
| `GET /proposals/{id}` | Pihak terkait | `200` | Ringkasan usulan | Ada |
| `POST /proposals/{id}/publish` | Distributor | `200` | Buat `holds`, undang toko | Ada |
| `POST /proposals/{id}/discard` | Distributor | `200` | Buang draf, atau batalkan usulan yang belum disahkan | Ada |
| `POST /proposals/{id}/decisions` | Toko diundang | `200` | `APPROVE` / `REJECT` pada `revision` | Ada |
| `POST /proposals/{id}/commit` | Distributor | `200` | Verifikasi ulang dan tukar dua slot | Ada |
| `GET /proposals/{id}/history` | Pihak terkait | `200` | Riwayat peristiwa | Ada |

## Autentikasi dan Header

- **Cookie sesi:** `repasok_session`, `HttpOnly`, `SameSite=Lax`, berlaku 8 jam. Flag `Secure` aktif bila `APP_ENV` **bukan** `local`, sehingga di luar lokal wajib memakai HTTPS. Database hanya menyimpan hash token.
- **`X-CSRF-Token`:** wajib pada setiap mutasi selain login. Nilainya `csrf_token` dari respons login atau `GET /auth/me`.
- **`Idempotency-Key`:** wajib pada `POST`/`PATCH` bisnis (maks. 128 karakter). Login dan logout tidak memerlukannya.
  - Unik per `(actor_id, operation, idempotency_key)`. ID pada jalur URL ikut dihitung dalam hash permintaan.
  - Kunci sama + isi sama → respons tersimpan diputar ulang. Kunci sama + isi berbeda → `409 IDEMPOTENCY_KEY_REUSED`.
  - Respons galat tidak disimpan. Bila galat itu disertai perubahan status (`PROPOSAL_STALE`, `PROPOSAL_EXPIRED`), perubahannya tetap tersimpan.
- **Identitas dari sesi saja:** `role`, `store_id` pelaku, dan `distributor_id` tidak pernah diambil dari body.
- **CORS:** hanya origin pada `ALLOWED_ORIGINS`.

### Bentuk respons sesi

`POST /auth/login` menerima `{"username", "password"}` (JSON). Respons login dan `GET /auth/me`:

```json
{
  "user_id": "user-toko_a",
  "role": "STORE",
  "store_id": "store-a",
  "distributor_id": "dist-demo",
  "csrf_token": "..."
}
```

`role` bernilai `DISTRIBUTOR` (dengan `store_id: null`) atau `STORE`. Salah nama atau sandi → `401 INVALID_CREDENTIALS`.

## Bentuk Data

Stempel waktu dikirim dalam UTC. Tanggal berformat `YYYY-MM-DD`.

### Stok

`POST /stocks` menerima `{sku, available ≥ 0, capacity > 0, daily_demand ≥ 0, unit, measured_at}`.

- `measured_at` wajib menyertakan zona waktu. Sampai 60 detik di depan jam server dipotong ke waktu server; lebih dari itu → `422 MEASURED_AT_IN_FUTURE`.
- Pengukuran berumur lebih dari 24 jam tetap diterima, tetapi `is_fresh: false`.

`GET /stocks` mengembalikan `{items: [...]}`; tiap item (juga respons `POST`): `id` (ID snapshot), `store_id`, `sku`, `available`, `capacity`, `daily_demand`, `unit`, `measured_at`, `revision`, `is_fresh`.

### Slot dan toko

- `POST /slots` menerima `{route_id, service, eta_date, cutoff_at, cost_idr ≥ 0}`; respons menambahkan `id`, `distributor_id`, `revision`. `eta_date` yang sudah lewat → `422 ETA_IN_PAST`; tanggal lokal `cutoff_at` setelah `eta_date` → `422 INVALID_CUTOFF`.
- `GET /slots` → `{items: [...]}` dengan kolom yang sama ditambah `order_id` (`null` bila slot kosong).
- `GET /stores` → `{items: [{store_id}]}`.

### Pesanan

- `POST /orders` menerima `{store_id, sku, qty > 0, unit, slot_id, earliest, latest}`. Pesanan baru berstatus `ALLOCATED` dengan `opt_in: false`. Slot terpakai → `409 SLOT_TAKEN`; `earliest > latest` → `422 INVALID_WINDOW`; `eta_date` slot di luar `earliest`–`latest` → `422 ETA_OUTSIDE_WINDOW`; toko atau slot di luar lingkup → `404`.
- `GET /orders` → `{items: [...]}`; tiap item: `id`, `store_id`, `sku`, `qty`, `unit`, `status`, `revision`, `opt_in`, `earliest`, `latest`, `slot{id, route_id, service, eta_date, cutoff_at, cost_idr, revision}`.
- `PATCH /orders/{id}` menerima `{opt_in?, label_status?, expected_revision}`.
  - Toko hanya boleh `opt_in`; distributor hanya `label_status` (`ALLOCATED`, `PAID`, `LABELED`, `LOADED`). Selain itu `403`.
  - Revisi tidak cocok → `409 VERSION_CONFLICT`. Revisi naik hanya bila nilainya benar-benar berubah.

Yang **belum** divalidasi server: urutan transisi status label (status boleh mundur) dan kesamaan `unit` pesanan dengan stok.

### Analisis

- `POST /analyses` menerima `{order_id, goal}` → `{job_id, status}`. Bila sudah ada tugas aktif identik (pesanan, tujuan, versi data), tugas itu yang dikembalikan. `goal` tidak pernah dikirim ke model.
- `GET /analyses/{id}`:

```json
{
  "job_id": "job-...",
  "order_id": "PO-A",
  "status": "RUNNING",
  "stage": "CANDIDATES",
  "tools": [{"seq": 1, "tool": "read_case", "result_code": "OK", "occurred_at": "..."}],
  "reason_code": null,
  "proposal_id": null,
  "proposal_state": null,
  "replacement_job_id": null,
  "model_mode": "MOCK",
  "pending_inputs": []
}
```

  - `proposal_state`: status usulan saat ini (mis. `DRAFT` atau `STALE`); tugas yang sudah selesai tidak berubah statusnya.
  - `status`: `QUEUED`, `RUNNING`, `WAITING_INPUT`, `COMPLETED`, `CLOSED`, `INCOMPLETE`, `FAILED`, `CANCELLED`.
  - `replacement_job_id`: tugas terbaru untuk pesanan dan tujuan yang sama bila tugas ini digantikan atau usulannya `STALE`; selain itu `null`.
  - `model_mode`: asal keputusan yang tercatat pada peristiwa tugas (`MOCK` = model tiruan), atau `null` bila belum tercatat.
  - `pending_inputs`: hanya terisi saat `WAITING_INPUT`; tiap item `{store_id, reason_code}`.
  - `instruction`: teks instruksi distributor, atau `null` bila `goal` bawaan (`Cari jadwal aman`, `FIND_SAFE_SWAP`).
  - `plan`: `null` tanpa instruksi atau sebelum rencana tersimpan; selain itu `{excluded_store_ids, only_requested, only_store_ids, not_allowed}`. `only_requested` benar dengan daftar kosong berarti toko yang disebut tidak punya pesanan aktif.
  - `stage` diambil dari peristiwa terakhir (`PLAN`, `START`, `NEEDS_INPUT`, `CASE_READ`, `CANDIDATES`, `SIMULATING`, `RANKED`), atau `null`.
  - `tools` hanya memuat 8 alat agen; nomor `seq` bisa berlompatan karena baris internal disaring.
  - `reason_code`: `DRAFT_CREATED`, `INPUT_REQUESTED`, `BASELINE_ALREADY_SAFE`, `NO_ELIGIBLE_CANDIDATE`, `NO_SAFE_CANDIDATE`, `SUPERSEDED_BY_NEW_DATA`, `INPUT_CHANGED`, `ORDER_NOT_FOUND`, `TIME_LIMIT`, `TOOL_LIMIT`, `CANDIDATE_LIMIT`, `MODEL_UNAVAILABLE`, `MODEL_NO_TOOL_CALL`, `INTERNAL_ERROR`, `RECOVERY_EXHAUSTED`.
- `POST /analyses/{id}/cancel` → bentuk yang sama. Tugas yang sudah selesai → `409 JOB_NOT_CANCELLABLE`; membatalkan tugas yang sudah `CANCELLED` tetap `200`.
- Toko mendapat `403`; distributor lain mendapat `404`.

### Perintah dan percakapan dengan agen

- `POST /batches` menerima `{instruction, thread_id}` (1–500 karakter; `thread_id` UUID dari klien, opsional) → `{batch_id, status}`. Selama koordinator atau tugas perintah sebelumnya masih `QUEUED`/`RUNNING` → `409 BATCH_ACTIVE`. Ikut batas 30 analisis per jam (`429 RATE_LIMITED`).
- `GET /batches/{id}`: `{batch_id, instruction, status, reason_code, created_at, active, model_mode, reply, note, tools, plan, orders, tasks}`.
  - Sebelum memeriksa pesanan, model wajib menilai isi kalimat lewat `plan_task` (`intent`). Sapaan, obrolan, atau permintaan yang seluruhnya di luar kemampuan agen menutup perintah dengan `CLOSED` / `NOT_A_COMMAND`: tidak ada pesanan yang diperiksa dan tidak ada tugas. Pertanyaan berakhir `COMPLETED` / `ANSWERED` setelah pesanan diperiksa, juga tanpa tugas.
  - `reply`: jawaban agen untuk pertanyaan atau obrolan, sudah diperiksa server dan memakai nama toko; `null` untuk perintah.
  - `note`: penjelasan singkat agen yang menyertai tugas, diperiksa dengan cara yang sama; `null` bila tidak ada.
  - `status` adalah status koordinator. `reason_code`: `NOT_A_COMMAND`, `ANSWERED`, `SUBTASKS_QUEUED`, `NO_ORDER_AT_RISK`, `NO_ORDER_ACTIONABLE`, `NO_MATCHING_ORDER` (toko yang disebut tidak perlu atau tidak bisa dikerjakan), `CANCELLED_BY_USER`, atau alasan gagal yang sama dengan analisis.
  - `active`: benar selama agen masih akan bekerja.
  - `orders`: `{order_id, store_id, risk, blocker, runs_out_on, short_days, overfull_from, safe_partner_count}` per pesanan; `risk` = `AT_RISK`, `AT_RISK_IF_LATE`, `SAFE`, `DATA_UNUSABLE`, atau `UNCHECKED`. `runs_out_on` (perkiraan tanggal barang habis) dan `short_days` (lama kekurangan) terisi untuk `AT_RISK`, dan untuk `AT_RISK_IF_LATE` dengan anggapan kiriman telat sehari; selain itu `null`. `overfull_from` = perkiraan tanggal isi gudang mulai melebihi daya tampung menurut jadwal sekarang, terpisah dari `risk`; `null` bila cukup atau belum bisa dihitung. `safe_partner_count` = banyaknya kiriman yang aman diajak bertukar; `null` pada pindaian lama. Jumlah stok tidak ada.
  - `tasks`: `{seq, order_id, store_id, job_id, status, reason_code, proposal_id, proposal_state, proposal_revision, partner_order_id, partner_store_id, pending_store_ids}`; tugas terbaru per urutan. `proposal_revision` dipakai untuk membuang draf.
- `GET /conversation` → `{items: [...]}`; tiap item sama dengan `GET /batches/{id}`. Dengan `thread_id`, seluruh isi percakapan itu; tanpa `thread_id` (klien lama), enam pesan terakhir dalam 24 jam. Agen sendiri hanya mengingat enam pesan terakhir dari percakapan yang sama.
- `GET /conversations` → `{items: [{thread_id, title, updated_at, count}]}`. Judulnya pesan pertama (paling banyak 80 karakter) sampai diganti lewat `rename` (`{title}`). Percakapan kosong tidak pernah tersimpan. Hanya percakapan milik akun yang sedang masuk; milik akun lain → `404`.
- `delete` menyembunyikan percakapan dari riwayat; usulan, keputusan, dan jejaknya tetap ada. Mengirim pesan ke percakapan yang sudah dihapus → `409 CHAT_DELETED`.
- `GET /orders/risks` → `{items: [...], checked_at}` untuk distributor; tiap item sama dengan `orders` di atas. Hitungan server yang sama dengan `scan_orders`; model tidak dipanggil, tanpa jumlah stok.
- `POST /batches/{id}/cancel` → bentuk yang sama. Membatalkan koordinator dan tugas yang belum menghasilkan draf; draf yang sudah ada tetap (bisa dibuang satu per satu). Tidak ada lagi yang bisa dihentikan → `409 BATCH_NOT_CANCELLABLE`.
- `GET /analyses/{id}` menambah `batch_id`; untuk tugas dari perintah, `instruction` dan `plan` berasal dari perintahnya.
- Toko mendapat `403`; distributor lain mendapat `404`.

### Usulan

| Endpoint | Body permintaan | Respons |
| --- | --- | --- |
| `GET /proposals` | — | `{items: [...]}`, terbaru dulu; tiap item sama dengan `GET /proposals/{id}` ditambah `published_at` |
| `GET /proposals/{id}` | — | `{proposal_id, revision, state, expires_at, my_impact}` |
| `POST /proposals/{id}/publish` | `{revision}` | Sama dengan `GET` |
| `POST /proposals/{id}/discard` | `{revision}` | Sama dengan `GET`, `state: DISCARDED`. Untuk `DRAFT`, `PENDING`, dan `READY`; melepas penahanan |
| `POST /proposals/{id}/decisions` | `{revision, choice: "APPROVE" \| "REJECT"}` | `{proposal_id, revision, state, my_choice}` |
| `POST /proposals/{id}/commit` | `{revision}` | `{proposal_id, revision, state, assignments: [{order_id, slot_id, eta_date}]}` |
| `GET /proposals/{id}/history` | — | `{proposal_id, state, events: [...]}` |

**Siapa yang boleh melihat.** Distributor pemilik slot melihat semua usulannya. Toko hanya melihat usulan yang **sudah diterbitkan** dan memuat pesanannya. Selain itu `404`.

**Alur status.** `DRAFT` → `PENDING` (terbit, dua pesanan ditahan) → `READY` (dua toko setuju) → `COMMITTED`. Jalur berhenti: `REJECTED`, `EXPIRED`, `STALE`; semuanya melepas penahanan. Selama belum disahkan, distributor bisa membuang draf atau membatalkan usulan yang sudah dikirim (`DISCARDED`): penahanan dilepas, jadwal tetap, dan toko yang sudah diundang melihat pembatalannya. Berbeda dengan `REJECTED`, pasangannya boleh diusulkan lagi. `revision` saat ini selalu `1`; usulan yang basi diganti usulan baru.

**`my_impact` untuk toko** (hanya data tokonya sendiri):

```json
{
  "order_id": "PO-A",
  "sku": "SKU-DEMO-01",
  "qty": 20,
  "unit": "unit",
  "current_eta_date": "2026-12-29",
  "proposed_eta_date": "2026-12-25",
  "cost_change_idr": 0,
  "my_choice": null,
  "projection": {
    "baseline": [{"late_days": 0, "total_shortage": 12, "peak_excess": 0, "ending_stock": 4, "safe": false}],
    "proposed": [{"late_days": 0, "total_shortage": 0, "peak_excess": 0, "ending_stock": 4, "safe": true}]
  }
}
```

`projection` memuat dua baris per jadwal (`late_days` 0 dan 1); contoh di atas dipersingkat. Tiap baris juga memuat `days`: tujuh `{date, stock, shortage, arrivals}` milik toko itu sendiri.

**`my_impact` untuk distributor** (tanpa angka stok): `{job_id, orders: [{order_id, store_id, current_eta_date, proposed_eta_date, decision}], swap_class, reason_code, cost_change_idr}`.

**Riwayat.** Tiap peristiwa: `{occurred_at, action, actor_role, store_id, choice, reason_code, changes: [{order_id, from_eta_date, to_eta_date}]}`. `action`: `PROPOSAL_DISCARDED`, `PROPOSAL_PUBLISHED`, `STORE_DECISION`, `PROPOSAL_REJECTED`, `PROPOSAL_EXPIRED`, `PROPOSAL_STALE`, `PROPOSAL_COMMITTED`. Toko tidak melihat keputusan toko lain, alasan teknis, atau perubahan jadwal pesanan lain.

**Pemeriksaan ulang.** Saat publikasi dan pengesahan, server membaca ulang data dengan baris terkunci lalu mengulang cek kelayakan dan simulasi tanpa model. Bila tidak lagi sah: `409 PROPOSAL_STALE`, penahanan dilepas, dan pesanan jangkar diantrekan ulang.

**Kedaluwarsa.** `expires_at` adalah batas terawal dari: `cutoff_at` kedua slot, usia stok 24 jam, pergantian tanggal lokal, dan 30 menit setelah terbit. Tidak ada proses berkala: status berubah menjadi `EXPIRED` saat usulan diakses atau saat penahanannya menghalangi publikasi lain. Pekerja sudah mengabaikan penahanan yang lewat waktu.

## Efek Samping Perubahan Data

Dijalankan dalam transaksi yang sama dengan perubahannya.

**`POST /stocks`:**
1. Pertanyaan data terbuka (`input_requests`) untuk toko + SKU itu ditandai terjawab. Tugas yang menunggunya menjadi `CLOSED` / `SUPERSEDED_BY_NEW_DATA` dan tugas baru diantrekan. `GET /analyses/{id}` tugas lama menunjuk tugas baru lewat `replacement_job_id`.
2. Usulan `DRAFT`/`PENDING`/`READY` yang dihitung dari snapshot toko + SKU itu menjadi `STALE`, `holds` dilepas, dan pesanan jangkarnya diantrekan ulang.

**`PATCH /orders/{id}`** (bila nilai berubah): usulan terbuka yang memuat pesanan itu menjadi `STALE` dengan akibat yang sama.

## Format dan Kode Kesalahan

```json
{ "code": "VERSION_CONFLICT", "message": "Pesan dalam Bahasa Indonesia.", "trace_id": "req-..." }
```

| HTTP | `code` |
| --- | --- |
| `401` | `UNAUTHORIZED`, `INVALID_CREDENTIALS` |
| `403` | `CSRF_INVALID`, `FORBIDDEN` |
| `404` | `NOT_FOUND` (termasuk objek di luar lingkup) |
| `405` | `METHOD_NOT_ALLOWED` |
| `409` | `VERSION_CONFLICT`, `IDEMPOTENCY_KEY_REUSED`, `SLOT_TAKEN`, `JOB_NOT_CANCELLABLE`, `BATCH_ACTIVE`, `BATCH_NOT_CANCELLABLE`, `CHAT_DELETED`, `ORDER_ON_HOLD`, `ALREADY_DECIDED`, `PROPOSAL_NOT_DRAFT`, `PROPOSAL_NOT_READY`, `PROPOSAL_REJECTED`, `PROPOSAL_STALE`, `PROPOSAL_ALREADY_COMMITTED`, `PROPOSAL_DISCARDED` |
| `410` | `PROPOSAL_EXPIRED` |
| `422` | `VALIDATION_ERROR`, `INVALID_WINDOW`, `MEASURED_AT_IN_FUTURE`, `ETA_IN_PAST`, `INVALID_CUTOFF`, `ETA_OUTSIDE_WINDOW` |
| `429` | `RATE_LIMITED` (dengan header `Retry-After` dalam detik) |
| `500` | `INTERNAL_ERROR` |
| `503` | `SERVICE_UNAVAILABLE` (database tidak tersedia) |

**Batas laju:**
- Login: 10 percobaan per nama pengguna dalam 60 detik; login yang berhasil menghapus hitungan. Hitungannya ada di memori proses `api`, jadi hilang saat proses dimulai ulang dan tidak dibagi antarproses.
- `POST /analyses`: 30 tugas baru per distributor per jam. Tugas ulang otomatis akibat perubahan data ikut dihitung, tetapi tidak pernah ditolak. Permintaan yang mengembalikan tugas aktif yang sama tidak dibatasi.

## Celah Kontrak yang Masih Terbuka

- Pendaftaran akun dan penggantian sandi (akun saat ini hanya dari seed demo).
