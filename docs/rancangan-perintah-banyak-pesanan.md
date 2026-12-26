# Rancangan: satu perintah untuk banyak pesanan

Status 26 Desember 2026: disetujui anggota tim dan **kodenya sudah ditulis** di branch `feat/perintah-banyak-pesanan`; lulus 265 tes API dan 12 tes peramban dengan model tiruan. Terpasang di situs publik pada 27 Desember 2026 dan lulus satu perintah dengan Gemini sungguhan. Rincian teknis yang berlaku ada di [agent-and-simulation.md](agent-and-simulation.md#satu-perintah-untuk-banyak-pesanan).

## Untuk apa

Syarat tema nomor 3 meminta agen memecah instruksi tingkat tinggi menjadi tahapan kerja. Sekarang satu analisis hanya untuk satu pesanan, dan urutan alatnya hampir selalu dikunci server. Fitur ini membuat pemecahan tugasnya terlihat: satu perintah menjadi beberapa tugas yang saling memengaruhi.

## Yang dilihat distributor

1. Di Antrean ada kolom **Perintah untuk semua pesanan**.
2. Muncul halaman rencana: perintahnya, apa yang dipahami, dan daftar tugas beserta statusnya.

Contoh pada data demo, dengan model tiruan. Perintah: *"Amankan semua toko yang terancam kehabisan, jangan libatkan Toko D."*

| Tugas | Hasil yang diharapkan |
| --- | --- |
| 1. PO-A | Draf: tukar dengan Toko B |
| 2. PO-G (toko demo tambahan) | Draf: tukar dengan Toko C, karena B sudah dipakai tugas 1 |
| 3. PO-F | Terancam bila kiriman terlambat; tidak ada pasangan aman, dilaporkan apa adanya |

## Pembagian peran

| Siapa | Memutuskan |
| --- | --- |
| Gemini | Arti perintah (cakupan, toko yang dikecualikan, prioritas, permintaan yang tidak boleh) dan urutan pengerjaan tugas |
| Server | Toko mana yang terancam (simulasi 7 hari yang sudah ada), satu pasangan tidak dipakai dua kali, semua angka dan batas |
| Manusia | Tiap draf dikirim sendiri, disetujui dua toko, dan disahkan satu per satu. Tidak ada tombol "setujui semua" |

## Cara kerja

1. **Tugas koordinator** (baru). Gemini membaca perintah, meminta server memindai pesanan (`scan_orders`, alat baru), lalu menyusun antrean tugas (`queue_subtasks`, alat baru).
2. **Tiap tugas** memakai analisis yang sudah ada, dikerjakan **berurutan**. Server mengecualikan pasangan yang sudah ada di draf sebelumnya dan melewati pesanan yang sudah terpakai sebagai pasangan.
3. **Ringkasan** disusun aplikasi dari hasil tiap tugas, bukan dikarang model.

Harus berurutan karena pesanan baru dikunci saat usulan **dikirim** ke toko (`publish_proposal`), bukan saat jadi draf.

Tahap lanjutan, hanya bila sempat: koordinator membaca hasil tiap tugas lalu memutuskan lanjut, lewati, atau minta data.

## Batas

- Paling banyak **3 tugas** per perintah, sama dengan batas tiga tugas per permintaan `/agent/run` (fungsi Vercel 300 detik; tugas baru tidak dimulai setelah 150 detik).
- Tiap tugas tetap 60 detik, 14 alat, 5 calon, dan dihitung dalam batas 30 analisis per jam.
- Satu analisis memakai sekitar 5 panggilan Gemini (uji B-15), jadi satu perintah berisi 3 tugas memakai sedikitnya tiga kali lipat. Cek kuota sebelum demo.

## Yang berubah

| Bagian | Perubahan |
| --- | --- |
| Database | Tabel `agent_batches` dan kolom `agent_jobs.batch_id`. Migrasinya dijalankan di Supabase lewat alur GitHub **Database demo**, tugas `siapkan` |
| API | `POST /batches` dan `GET /batches/{id}` |
| Web | Kolom perintah di Antrean dan halaman rencana |
| Data demo | Toko G yang kehabisan seperti Toko A, dengan akun `toko_g`. Tanpa ini hanya PO-A yang menghasilkan draf |
| Tes | Model tiruan, uji peramban (jumlah pesanan demo ikut berubah), lalu satu uji Gemini dengan izin |

## Keputusan tim (26 Desember 2026)

1. Distributor hanya melihat **tanda** toko yang terancam, tanpa angka stok.
2. Toko G ditambahkan.
3. Bila belum lulus uji pada **31 Desember**, fitur tidak dimasukkan.

## Dianggap selesai bila

- Satu perintah menghasilkan sedikitnya dua tugas yang terlihat.
- Tidak ada pasangan yang dipakai dua kali.
- Tugas yang tidak bisa diselesaikan dilaporkan dengan alasannya.
- Jadwal resmi tidak berubah tanpa persetujuan.
- Satu uji dengan Gemini sungguhan berhasil di situs publik.

## Tidak termasuk

Persetujuan atau pengesahan massal, obrolan dengan agen, dan perintah di luar mencari jadwal.

## Batas klaim kepada juri

Setelah fitur ini pun, urutan alat di dalam satu pesanan tetap dipagari server. Yang baru adalah agen menentukan tugas apa saja yang perlu dikerjakan dan urutannya.
