# Spesifikasi Virtual Office Konten — Intelligo ID

Untuk dikerjakan di session Claude Code "virtual office". Tujuan: otomatisasi pembuatan konten dari ide sampai terjadwal di media sosial, dengan **semua keputusan penting di tangan manusia**, memakai **akun langganan** (Claude & ChatGPT), bukan API key LLM.

## 1. Prinsip

1. **Tanpa API key LLM.** Teks pakai **Claude Code** (login akun Claude Pro/Max). Gambar pakai **Codex CLI** (login "Sign in with ChatGPT") dengan skill `$imagegen` (model gpt-image-2).
2. **Jangan mengotomatiskan situs chatgpt.com / claude.ai** (klik otomatis, scraping). Itu melanggar syarat layanan dan akun bisa diblokir. Hanya pakai CLI resmi.
3. **Manusia menyetujui** di 2 gerbang: (a) ide/brief, (b) konten final sebelum dijadwalkan. Tidak ada yang tayang tanpa persetujuan eksplisit.
4. **Upload lewat Tebar.app** (MCP/API Tebar, paket berbayar). Key Tebar boleh — itu bukan key LLM.
5. **Logo resmi ditempel skrip** dari file di `brand/`, tidak pernah digambar AI.
6. **Wajah orang tidak boleh dibuat AI.** Untuk poster pembicara: pakai foto asli tanpa diubah (ditempel/di-layout manual atau oleh skrip), jangan minta AI membuat ulang wajah.

## 2. Herdr perlu atau tidak?

**Tidak perlu** untuk server 24 jam. Herdr adalah aplikasi terminal di laptop (mod "office"-nya kebanyakan macOS). Boleh dipakai *opsional* di laptop untuk memantau agen secara visual, tapi bukan bagian dari sistem produksi.

## 3. Kenapa tidak semuanya di Vercel

Vercel = serverless: fungsi hidup per request (batas waktu beberapa menit), tidak ada proses yang terus menyala, tidak ada disk permanen. Claude Code / Codex CLI butuh proses yang bisa jalan lama dan menyimpan login. Jadi:

| Bagian | Jalan di | Isi |
|---|---|---|
| **Kantor (UI + data)** | **Vercel** (marketing.intelligo.id) | Papan kampanye & persetujuan, galeri hasil, log aktivitas, penerima webhook Tebar, cron pemicu |
| **Karyawan (agen)** | **Worker** — pilih salah satu di §4 | Claude Code + Codex CLI yang mengerjakan tugas |
| **Penyimpanan** | Vercel Blob privat (`DATA_STORE_ID`) atau Supabase | Status kampanye, file konten, riwayat |
| **Publikasi** | Tebar.app | Jadwal & posting ke IG/FB/TikTok/Threads/dll |

## 4. Pilihan worker (tempat agen hidup)

**A. Tugas terjadwal Claude Code di cloud (paling sederhana)**
- Session Claude Code cloud dengan *scheduled task* (mis. tiap jam 08.00 & 14.00 WIB) yang membaca antrean dari Vercel, mengerjakan, lalu menulis hasil balik.
- Kelebihan: tanpa server sendiri, pakai langganan Claude.
- Kekurangan: **Codex CLI + login ChatGPT di container cloud perlu dicek** (login perangkat/device code, token bisa kedaluwarsa). Kalau tidak stabil, gambar dibuat di opsi B atau oleh manusia.

**B. VPS kecil 24 jam (paling fleksibel)**
- VPS Linux (mis. 2 vCPU / 4 GB) dengan `claude` dan `codex` terpasang dan login sekali (`claude setup-token` / `codex login --device-auth`).
- Daemon kecil (Node/Python) mem-poll antrean di Vercel tiap 1–5 menit, menjalankan `claude -p ...` / `codex exec ...`, mengunggah hasil.
- Dijalankan dengan `systemd` atau `pm2` supaya restart otomatis.

> Catatan langganan: penggunaan otomatis 24 jam bisa cepat menghabiskan kuota paket. Cek syarat layanan paket (untuk bisnis lebih tepat ChatGPT Business/Team dan Claude Team). Siapkan perilaku saat kuota habis: tunda tugas, beri tahu manusia.

## 5. Peran agen

| Peran | Alat | Input → Output |
|---|---|---|
| **Strategist** | Claude Code | Kalender kelas, target bulan → `ide.md` (5–10 ide + alasan) |
| **Copywriter** | Claude Code | Brief disetujui → `copy.md` (headline, caption, CTA, hashtag per platform) |
| **Desainer** | Codex `$imagegen` | `copy.md` + panduan brand → `gambar/*.png` (tanpa logo, tanpa teks bila teks dipasang skrip) |
| **Finisher** | Skrip (Node/Python) | Gambar → tempel logo resmi + teks brand + ukuran final (1080×1350, 1080×1080, 1080×1920) |
| **Reviewer** | Claude Code | Semua file → `review.md` (fakta harga/tanggal, ejaan, aturan brand, larangan wajah AI). Gagal → kembali ke peran terkait |
| **Publisher** | Claude Code + MCP Tebar | **Hanya** kampanye berstatus `disetujui` → jadwalkan di Tebar, simpan `tebar_post_id` |

Setiap agen membaca `AGENTS.md` / `CLAUDE.md` perannya sendiri (folder `agents/<peran>/`).

## 6. Status kampanye (state machine)

```
draft_ide → menunggu_persetujuan_ide → (manusia: setuju | tolak + catatan)
  → produksi (copywriter → desainer → finisher → reviewer)
  → menunggu_persetujuan_final → (manusia: setuju + jadwal | revisi + catatan)
  → dijadwalkan (Publisher → Tebar) → tayang | gagal (webhook Tebar)
```

Aturan keras:
- Publisher **menolak** jalan bila status ≠ `disetujui` atau tidak ada `disetujui_oleh` + `disetujui_pada`.
- Setiap perubahan status dicatat (siapa, kapan, catatan).
- Revisi manusia selalu menang atas keputusan agen.

## 7. Struktur data

`kampanye`
- `id`, `judul`, `kelas_terkait`, `platform[]`, `akun_tebar[]`, `status`, `jadwal_tayang`, `catatan_manusia[]`, `disetujui_oleh`, `disetujui_pada`, `tebar_post_ids[]`, `dibuat_pada`.

`aset` (per kampanye)
- `ide.md`, `brief.md`, `copy.md`, `review.md`, `gambar/` (mentah & final per ukuran), `log.md`.

`tugas` (antrean worker)
- `id`, `kampanye_id`, `peran`, `status` (`antre | jalan | selesai | gagal`), `percobaan`, `terkunci_oleh`, `terkunci_sampai` (supaya satu tugas tidak dikerjakan dua worker), `hasil`, `error`.

## 8. Dashboard "kantor" di Vercel

Bisa jadi menu baru di Marketing Kit (sudah ada login access code):
- **Papan kampanye** (kolom per status, gaya kanban).
- **Kartu kampanye**: pratinjau gambar per ukuran, caption per platform, hasil review, tombol **Setujui** / **Minta revisi** (wajib catatan) / **Ubah jadwal**.
- **Karyawan**: daftar peran dengan status (bekerja / menunggu / idle), tugas terakhir, error terakhir — versi web dari "virtual office".
- **Notifikasi** saat ada yang menunggu persetujuan (email lewat Resend yang sudah ada, atau Telegram).
- **Webhook Tebar** `/api/tebar/webhook` (verifikasi HMAC `Tebar-Signature`) → update status `tayang`/`gagal`.

## 9. Integrasi Tebar.app

- Paket berbayar (Starter ke atas) untuk API/MCP. MCP: `https://api.tebar.app/mcp`.
- Publisher: upload media (dari URL Blob atau file) → buat post per akun dengan `scheduled_at` → simpan id.
- Pakai header `Idempotency-Key` = `kampanye_id + platform` supaya tidak dobel saat retry.
- Instagram harus akun Business/Creator; TikTok tidak bisa lewat impor CSV.
- Key Tebar disimpan sebagai secret di worker / env Vercel, tidak pernah di repo.

## 10. Panduan brand (ringkas, untuk semua agen)

- Warna: navy `#023047`, oranye `#ff5400`, putih. Font: Inter.
- Jangan mengarang harga, tanggal, kuota, testimoni, atau URL. Fakta hanya dari brief / data kelas.
- Logo ditempel skrip dari `brand/` (versi warna/putih otomatis sesuai latar).
- Tidak ada wajah orang buatan AI; foto pembicara asli dipakai apa adanya.
- Bahasa Indonesia yang santai-profesional, CTA jelas.

## 11. Keamanan

- Secret (login Claude/Codex, key Tebar, Resend) hanya di worker/env, tidak di repo, log, atau chat.
- Dashboard dilindungi login; aksi persetujuan dicatat dengan nama penyetuju.
- Data pembeli/peserta (email, HP) tidak dikirim ke agen kecuali perlu dan disetujui.

## 12. Tahapan pengerjaan

1. **Fondasi:** skema data + API antrean (ambil tugas dengan kunci, lapor hasil) di Vercel; papan kampanye read-only.
2. **Persetujuan:** tombol setujui/revisi + log + notifikasi.
3. **Worker v1:** satu peran (Copywriter) end-to-end di opsi A atau B; uji kuota & login tahan lama.
4. **Desainer + Finisher:** Codex `$imagegen` + skrip logo/ukuran. Uji 5 gambar nyata, cek kualitas & kuota.
5. **Reviewer + Publisher:** Tebar MCP, idempotensi, webhook status.
6. **Pemantauan:** halaman "Karyawan", alert kalau worker mati / kuota habis.

Setiap tahap: kerjakan kecil, uji dengan data nyata, minta persetujuan manusia sebelum lanjut ke tahap berikutnya.

## 13. Kriteria selesai

- Satu kampanye nyata berjalan dari ide → disetujui → terjadwal di Tebar → status `tayang` lewat webhook, tanpa API key LLM.
- Publisher terbukti menolak kampanye yang belum disetujui.
- Retry tidak membuat posting dobel.
- Worker hidup kembali sendiri setelah restart; tugas yang terputus diambil ulang.
- README berbahasa Indonesia: cara login Claude/Codex di worker, memasang key Tebar, menjalankan worker, dan menyetujui konten.
