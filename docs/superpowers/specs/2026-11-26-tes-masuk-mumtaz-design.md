# Desain Aplikasi Web Tes Masuk SMP & SMA Islam Mumtaz

**Tanggal:** 2026-11-26  
**Status:** Final — menunggu persetujuan pengguna  
**Target Deployment:** Server Linux lokal sekolah (Chromebook sebagai perangkat peserta di ruang tes)

---

## 1. Tujuan & Konteks

Membangun aplikasi web ujian seleksi masuk (*Computer-Based Test* / CBT) untuk calon siswa **SMP dan SMA Islam Mumtaz** yang dikerjakan secara mandiri di lingkungan sekolah menggunakan **Chromebook** dan di-hosting di **server Linux lokal sekolah**.

### Prinsip Utama
1. **Mandiri tanpa intervensi pengawas saat ujian normal maupun pelanggaran:** Calon siswa masuk sendiri menggunakan data diri + token aktif, dan jika melakukan pelanggaran hingga layar terkunci 1 menit, sistem membuka kunci secara otomatis setelah hitungan mundur berakhir.
2. **Anti-cheat semaksimal mungkin di level web browser ChromeOS:** Memanfaatkan kombinasi penguncian UI browser, deteksi aktivitas mencurigakan, aturan penalti berlapis, serta kontrol penuh sesi/timer/pengacakan di sisi server.
3. **Nilai instan dan rahasia:** Skor terhitung otomatis begitu ujian selesai (total + per 5 mata pelajaran), namun **hanya dapat dilihat oleh admin**—peserta hanya melihat halaman konfirmasi selesai.
4. **Pengelolaan soal praktis:** Admin dapat mengimpor bank soal pilihan ganda (A–D) langsung dari file `.docx` dan melihat pratinjau validasinya sebelum disimpan.

---

## 2. Ruang Lingkup (Goals, Non-Goals, Anti-Goals)

### Goals
- Landing page sederhana bagi calon siswa untuk memilih jenjang **SMP** atau **SMA**, lalu mengisi **Nama**, **Asal Sekolah**, dan **Token**.
- Sistem bank soal per jenjang (SMP & SMA terpisah) untuk 5 mata pelajaran tetap: **Matematika**, **Bahasa Indonesia**, **Bahasa Inggris**, **IPAS**, **Agama Islam**.
- Impor soal dari `.docx` (setiap soal berdiri sendiri tanpa wacana lintas-nomor, pilihan ganda `A`–`D` berurutan ke bawah 1 baris per opsi, diakhiri `Jawaban : X`), lengkap dengan pratinjau/koreksi sebelum masuk database.
- Pemilihan **10 soal acak per mata pelajaran** (total **50 soal**) dan pengacakan urutan opsi jawaban (`A`–`D`) per sesi siswa.
- Implementasi teknik anti-cheat web lengkap untuk Chromebook, termasuk **penguncian layar 1 menit (countdown) otomatis setiap 3x pelanggaran** yang persisten di server (anti-refresh).
- Penilaian otomatis langsung saat submit/waktu habis, dashboard hasil khusus admin, dan ekspor ke CSV/Excel.
- Paket deployment siap pakai untuk server Linux lokal sekolah (Docker Compose & Node.js/PM2).

### Non-Goals
- Dukungan gambar, rumus LaTeX/MathML, audio, video, atau tulisan Arab di dalam soal (seluruh soal teks biasa sesuai kebutuhan).
- Soal esai / isian bebas / koreksi manual.
- Instalasi aplikasi native/SEB di Chromebook (SEB tidak mendukung ChromeOS; aplikasi ini murni web + opsional kompatibel dengan ChromeOS Kiosk Mode bila sekolah memakai Google Admin Console).
- Webcam/audio proctoring atau perekaman layar (tidak diperlukan karena tes dilakukan di sekolah).
- Portal pengumuman nilai untuk calon siswa.

### Anti-Goals
- **Jangan** membocorkan kunci jawaban, skor, atau status benar/salah ke API atau HTML sisi siswa selama maupun setelah ujian.
- **Jangan** membuat mekanisme anti-cheat memblokir siswa selamanya tanpa alasan atau membutuhkan klik pengawas untuk membuka kunci 1 menit.
- **Jangan** meletakkan timer ujian atau timer kunci 1 menit hanya di JavaScript client (mudah diakali dengan *refresh* / ubah jam lokal).

---

## 3. Pendekatan Arsitektur yang Dipilih

### Pilihan yang Dipertimbangkan
1. **Next.js (Fullstack TypeScript) + SQLite + Tailwind CSS** *(Dipilih)*
   - Satu aplikasi terpadu (UI peserta, panel admin, API server, dan parser `.docx`) dengan SQLite (mode WAL).
   - Trade-off: Terbatas pada 1 mesin server (tidak untuk multi-server cloud terdistribusi), namun sangat pas, cepat, dan minim konfigurasi untuk 1 komputer server Linux lokal di sekolah.
2. **Python FastAPI + React (Vite)**
   - Unggul di `python-docx`, tetapi memecah proyek menjadi dua runtime dan dua bahasa berbeda.
3. **Express + Vanilla JS**
   - Minim dependensi, namun pengelolaan state UI (50 soal, auto-save, countdown kunci tahan refresh, pratinjau impor `.docx`, filter tabel admin) jauh lebih rawan bug.

### Keputusan Stack (Pilihan 1)
- **Framework:** Next.js (App Router, TypeScript) dengan output `standalone` untuk deployment ringan.
- **Database:** SQLite dengan `better-sqlite3` + Drizzle ORM (mode `WAL`, `busy_timeout`, foreign keys aktif) — tersimpan sebagai satu file DB yang mudah di-backup di server Linux.
- **Styling:** Tailwind CSS (tampilan bersih, responsif untuk layar Chromebook 11"–14", bebas elemen eksternal/CDN saat offline LAN).
- **Parser `.docx`:** `mammoth` (`convertToHtml` + fallback raw parsing) untuk menangani soal `.docx` baik yang ditulis manual (`1. ...`, `A. ...`) maupun yang memakai *automatic numbering/list* Microsoft Word.
- **Ekspor Hasil:** CSV UTF-8 BOM (langsung rapi dibuka di Excel Indonesia/umum) dan/atau `.xlsx` menggunakan pustaka ringan (`xlsx` / `exceljs` atau CSV terstruktur).

---

## 4. Alur Pengguna & Aturan Bisnis

### A. Alur Calon Siswa (Mandiri)
1. **Landing Page (`/`):**
   - Menampilkan identitas SMP & SMA Islam Mumtaz dan dua pilihan utama: **Tes Masuk SMP** dan **Tes Masuk SMA**.
2. **Form Masuk Tes (`/daftar/[jenjang]` atau modal/panel setelah pilih jenjang):**
   - Input: **Nama Lengkap**, **Asal Sekolah**, **Token Ujian**.
   - Validasi server:
     - Token harus ada, berstatus aktif, belum kedaluwarsa (jika ada batas waktu token), dan cocok dengan jenjang yang dipilih (`SMP` atau `SMA`).
     - Token hanya bisa dipakai jika bank soal untuk jenjang tersebut sudah memiliki minimal `questionsPerSubject` soal (default **10**) pada masing-masing dari 5 mata pelajaran.
     - **Resume Mandiri dengan Kode Lanjut 4-Digit & Proteksi Sesi Ganda:** Sistem mencocokkan `(tokenId, normalizedName, normalizedSchool)` + cookie sesi `httpOnly`.
       - Saat sesi pertama kali dibuat, sistem menghasilkan **Kode Lanjut 4-digit** yang tampil jelas di layar ujian (bagian header/info peserta) agar siswa dapat mencatat atau mengingatnya.
       - Jika siswa dengan Nama + Asal Sekolah + Token yang sama kembali dari browser yang masih memiliki cookie sesi valid (misal setelah *refresh* `F5`) dan ujian belum selesai → **otomatis lanjutkan sesi** tanpa meminta kode lagi.
       - Jika cookie sesi tidak ada/terhapus (misal Chromebook *Guest/Kiosk Mode* mengalami *restart* atau berpindah Chromebook) dan sesi masih `IN_PROGRESS` → form meminta siswa memasukkan **Kode Lanjut 4-digit** untuk melanjutkan ujian secara mandiri tanpa intervensi pengawas. Saat kode lanjut berhasil diverifikasi, `sessionSecret` di-rotasi ke browser baru sehingga browser lama otomatis terputus (tetap 1 perangkat aktif pada satu waktu). Admin juga tetap memiliki tombol *Reset Kunci Perangkat* di monitor apabila siswa lupa kode lanjutnya.
       - Jika sesi sudah `SUBMITTED` → ditolak masuk ulang dengan token yang sama.
3. **Halaman Ujian (`/ujian`):**
   - Sebelum soal tampil, siswa menekan tombol **"Mulai Ujian (Masuk Layar Penuh)"** untuk memicu Fullscreen API lewat *user gesture* yang valid di ChromeOS.
   - Menampilkan **50 soal** (10 soal acak per mata pelajaran × 5 mata pelajaran), dikelompokkan rapi per tab/label mata pelajaran atau navigasi nomor 1–50 dengan penanda bagian mapel.
   - Urutan soal dalam tiap mapel dan urutan pilihan jawaban (`A`–`D`) diacak per sesi siswa (mapping urutan opsi disimpan di DB agar konsisten saat *refresh* dan dinilai akurat oleh server).
   - Setiap klik pilihan jawaban langsung disimpan otomatis ke server (*auto-save* + indikator status tersimpan) dan di-debounce/antrekan bila koneksi LAN sempat berkedip.
   - Timer ujian dihitung berdasarkan `startedAt` + `durationMinutes` di server; sinkronisasi periodik memastikan waktu lokal perangkat tidak bisa memanipulasi durasi.
   - Saat klik **"Selesai & Kumpulkan"** (dengan konfirmasi jumlah soal terjawab/belum) atau waktu server habis → ujian difinalisasi, skor dihitung di server, fullscreen dilepas, dan siswa diarahkan ke halaman selesai (`/selesai`).
4. **Halaman Selesai (`/selesai`):**
   - Hanya menampilkan konfirmasi bahwa ujian telah selesai dan jawaban sudah diterima oleh panitia SMP/SMA Islam Mumtaz. **Tidak ada nilai, skor, atau pembahasan.**

### B. Sistem Anti-Cheat Web (Dioptimalkan untuk Chromebook)
Semua teknik anti-cheat web yang relevan diterapkan secara berlapis:

1. **Pencegahan & Penguncian Input (Client Layer):**
   - **Wajib Fullscreen:** Memantau `fullscreenchange`. Keluar dari fullscreen (misal tekan `Esc` atau tombol fullscreen Chromebook) memicu pelanggaran dan memunculkan layar wajib masuk fullscreen lagi.
   - **Blokir Clipboard & Konteks:** Mencegah event `contextmenu` (klik kanan), `copy`, `cut`, `paste`, `selectstart`, `dragstart`, serta CSS `user-select: none`.
   - **Blokir Print & Save:** Blokir `Ctrl+P`, `Ctrl+S`, dan CSS `@media print { body { display: none !important; } }`.
   - **Blokir Shortcut DevTools & Navigasi:** Menangkap dan membatalkan `F12`, `Ctrl+Shift+I`, `Ctrl+Shift+J`, `Ctrl+Shift+C`, `Ctrl+U`, `Ctrl+Shift+K`, serta shortcut pencarian/tab (`Ctrl+F` opsional, `Ctrl+T`, `Ctrl+N`, `Ctrl+W` dengan `beforeunload` warning).
   - **Chromebook Kiosk Friendly:** Antarmuka ujian bersih tanpa tautan eksternal, tanpa header navigasi, dan kompatibel penuh jika Chromebook dijalankan melalui ChromeOS Kiosk Mode (Google Admin Console).
2. **Deteksi Pelanggaran (Monitoring Layer):**
   - **Pindah Tab / Aplikasi (`visibilitychange`, `window.blur`):** Mendeteksi saat siswa menekan `Alt+Tab`, membuka tab baru, atau berpindah ke jendela lain.
   - **Keluar Fullscreen (`fullscreenchange`):** Mendeteksi keluarnya layar dari mode penuh.
   - **Split-Screen / Resize Chromebook (`resize`):** Mendeteksi perubahan ukuran viewport signifikan (misal membuka mode layar terbagi di ChromeOS).
   - **Deteksi DevTools:** Heuristik ukuran outer vs inner window untuk mendeteksi docked DevTools.
   - **Cooldown / Debounce 2 Detik:** Satu tindakan siswa (misal menekan `Esc` yang memicu `fullscreenchange` + `blur` bersamaan) diberi jeda 2 detik di client agar tercatat sebagai **1 pelanggaran**, bukan langsung 3.
   - **Banner Peringatan Pelanggaran:** Setiap pelanggaran ke-1 dan ke-2 pada siklus 3x menampilkan peringatan jelas jumlah pelanggaran saat ini (misal: *"Peringatan Pelanggaran 2/3 — Jika mencapai 3x, layar akan dikunci selama 1 menit."*).
3. **Aturan Kunci Layar 1 Menit Setiap 3x Pelanggaran (Server-Backed):**
   - Setiap pelanggaran dikirim ke `POST /api/exam/violation` dengan alasan (`TAB_SWITCH`, `WINDOW_BLUR`, `EXIT_FULLSCREEN`, `SPLIT_SCREEN`, `SHORTCUT_BLOCKED`, `DEVTOOLS`).
   - Server menambah `violationCount`. Setiap kali `violationCount % 3 === 0` (pelanggaran ke-3, ke-6, ke-9, dst.), server menetapkan `lockedUntil = now + 60_000 ms`.
   - **Tampilan Lock Screen:** Layar soal tertutup penuh oleh overlay kunci menampilkan:
     - Judul jelas: **"Layar Dikunci Sementara"**
     - Informasi penyebab: **"Layar Anda dikunci selama 1 menit karena sudah melakukan 3x pelanggaran."** (beserta catatan jenis pelanggaran terakhir & total pelanggaran).
     - **Countdown 1 menit (`01:00` → `00:00`)** yang dihitung dari `lockedUntil` server.
   - **Tahan Refresh & Mandiri:** Jika siswa me-refresh halaman atau menutup lalu membuka kembali browser selama masa kunci, server tetap mengembalikan `lockedUntil` sehingga layar tetap terkunci hingga sisa waktu 1 menit habis. Saat countdown mencapai `00:00`, kunci terbuka **otomatis tanpa pengawas** (siswa cukup klik **"Lanjutkan Ujian"** yang mengaktifkan Fullscreen kembali).
   - **Konsekuensi Waktu:** Timer ujian utama di server tetap berjalan selama masa kunci 1 menit, dan selama `lockedUntil > now` server menolak endpoint simpan jawaban.
4. **Integritas Sisi Server:**
   - Soal dikirim ke client **tanpa field kunci jawaban** (`correctOption` tidak pernah meninggalkan server).
   - Single active session cookie + opsi **IP Whitelist / Subnet LAN Sekolah** yang bisa diaktifkan admin agar tes tidak bisa diakses dari luar jaringan Wi-Fi sekolah.

### C. Alur Admin (`/admin`)
1. **Login Admin (`/admin/login`):** Autentikasi berbasis username & password (tersimpan hashed, cookie sesi `httpOnly`).
2. **Bank Soal & Impor `.docx` (`/admin/questions`):**
   - Filter berdasarkan **Jenjang (`SMP`/`SMA`)** dan **Mata Pelajaran (5 mapel)**.
   - **Impor `.docx`:** Admin memilih jenjang & mapel target (atau opsional mode tambah/timpa), mengunggah file `.docx`.
   - **Parser Toleran & Pratinjau:**
     - Mendukung pola nomor soal (`1.`, `1)`), teks soal berdiri sendiri, pilihan `A.`–`D.` berurutan ke bawah dengan/tanpa spasi (`D.18`, `C.!7`), dan baris jawaban (`Jawaban : D`, `Jawaban: D`, case-insensitive).
     - Menampilkan tabel pratinjau semua soal terdeteksi + menandai baris yang bermasalah (misal opsi kurang dari 4, jawaban bukan A–D, atau karakter mencurigakan) sehingga admin bisa edit langsung di halaman pratinjau sebelum klik **Simpan ke Bank Soal**.
   - **Impor Timpa, Edit, dan Hapus Aman (*Soft-Delete* & *Snapshot*):** `[Keputusan Desain]` Jika admin memilih mode timpa saat impor `.docx`, mengedit, atau menghapus soal yang sudah pernah dipakai di sesi ujian, baris lama di `questions` diarsipkan (`isArchived = true`) alih-alih dihapus fisik agar *foreign key* tetap aman dan riwayat skor/rincian jawaban peserta lama tidak pernah berubah.
   - Mendukung tambah/edit/hapus soal satuan secara manual jika ada revisi mendadak.
3. **Manajemen Token & Pengaturan Ujian (`/admin/tokens` & `/admin/settings`):**
   - Membuat token per jenjang (`SMP` / `SMA`), menentukan **durasi ujian** (default 90 menit), **jumlah soal per mapel** (default 10 soal/mapel = 50 total), status aktif/nonaktif, dan label sesi/gelombang.
   - Validasi kesiapan bank soal: menampilkan indikator kecukupan soal untuk tiap 5 mapel (minimal 10 soal per mapel agar token siap dipakai).
   - Pengaturan tambahan: IP/Subnet whitelist opsional & durasi lock pelanggaran (default 60 detik per 3 pelanggaran).
4. **Hasil Ujian & Monitor Sesi (`/admin/results` & `/admin/monitor`):**
   - **Hasil Ujian (Hanya Admin):**
     - Menampilkan daftar peserta selesai/berjalan dengan filter Jenjang (`SMP`/`SMA`), Token/Sesi, pencarian Nama/Asal Sekolah, dan pengurutan skor.
     - Kolom utama: Nama, Asal Sekolah, Jenjang, Token, Waktu Mulai/Selesai, **Skor Total (0–100 & benar/50)**, **Skor 5 Mapel** (MTK, B.Ind, B.Ing, IPAS, PAI), dan **Total Pelanggaran**.
     - Halaman/drawer **Detail Peserta**: melihat rincian jawaban per soal & log kronologis pelanggaran (waktu + jenis pelanggaran).
     - Tombol **Ekspor CSV / Excel** untuk diolah panitia PPDB.
   - **Monitor Aktivitas (Opsional dipantau panitia):**
     - Status sesi berjalan secara real-time/polling (Sedang Mengerjakan, Terkunci 1 Menit, Selesai) dan tombol darurat *Force Submit* atau *Reset Kunci Perangkat* jika Chromebook bermasalah.

---

## 5. Model Data Ringkas (SQLite)

- `admins`: `id`, `username`, `passwordHash`, `createdAt`
- `questions`: `id`, `level` (`SMP`|`SMA`), `subject` (`MATEMATIKA`|`BAHASA_INDONESIA`|`BAHASA_INGGRIS`|`IPAS`|`AGAMA_ISLAM`), `questionText`, `optionA`, `optionB`, `optionC`, `optionD`, `correctOption` (`A`|`B`|`C`|`D`), `isArchived` (boolean, default false), `createdAt`, `updatedAt`
- `exam_tokens`: `id`, `code` (unik), `label`, `level` (`SMP`|`SMA`), `durationMinutes`, `questionsPerSubject` (default 10), `isActive`, `expiresAt`, `createdAt`
- `exam_sessions`: `id`, `tokenId`, `level`, `studentName`, `originSchool`, `normalizedName`, `normalizedSchool`, `resumeCode` (4-digit), `sessionSecret`, `status` (`IN_PROGRESS`|`SUBMITTED`), `startedAt`, `expiresAt`, `submittedAt`, `violationCount`, `lockedUntil`, `totalScore`, `correctCount`, `subjectScoresJson`, `ipAddress`, `userAgent`
- `session_questions`: `id`, `sessionId`, `questionId` (nullable/referensi ke `questions.id`), `subject`, `orderIndex` (1..50), `questionTextSnapshot`, `optionsSnapshotJson` (salinan teks A–D saat sesi dibuat), `correctOptionSnapshot` (salinan kunci jawaban saat sesi dibuat, tidak pernah dikirim ke client), `optionOrderJson` (pemetaan tampilan `A..D` ke opsi asli soal), `selectedOption` (`A`|`B`|`C`|`D`|null), `isCorrect` (diisi saat submit, tidak pernah dikirim ke client), `answeredAt`
- `violation_logs`: `id`, `sessionId`, `type`, `detail`, `createdAt`
- `app_settings`: `key`, `value` (misal `allowedIpPrefixes`, `lockDurationSeconds`, `violationsPerLock`)

---

## 6. Deployment di Server Linux Lokal Sekolah

- **Opsi A — Docker Compose (Paling Praktis):**
  - `Dockerfile` multi-stage berbasis Node.js LTS (Alpine) + `docker-compose.yml` dengan volume persisten `./data:/app/data` untuk file SQLite agar data aman saat container di-restart/update.
- **Opsi B — Node.js + PM2 / systemd:**
  - Script `setup-linux.sh` / panduan langkah demi langkah untuk instalasi Node.js 22+, build produksi, inisialisasi akun admin dari `.env`, dan menjalankan server via `pm2` atau `systemd` pada port `3000` (atau dibalik oleh Nginx pada port `80`).
- **Kesiapan Produksi Online (HTTPS) & Bebas CDN:** `[Keputusan Desain]`
  - Tidak memakai Google Fonts eksternal, ikon CDN, atau layanan pihak ketiga saat ujian berjalan sehingga Chromebook tetap ringan dan stabil meskipun koneksi internet terbatas.
  - Default produksi dikonfigurasi untuk **HTTPS** (`COOKIE_SECURE=true`, `SameSite=Lax`, dan `TRUST_PROXY=true` agar IP whitelist membaca `X-Forwarded-For` dengan benar di balik Nginx/Caddy SSL), dilengkapi contoh konfigurasi Caddy/Nginx HTTPS otomatis untuk server Linux serta override `.env` lokal (`COOKIE_SECURE=false`) khusus saat pengembangan di `http://localhost`.

---

## 7. Keputusan yang Diserahkan ke Implementer

Detail teknis berikut dapat ditentukan langsung oleh builder selama sesuai batasan di atas:
- Skema endpoint API REST/Route Handlers spesifik dan validasi payload (`zod`).
- Penataan komponen UI, palet warna bernuansa Islami/modern untuk SMP & SMA Islam Mumtaz, serta desain halaman landing, ruang ujian, dan dashboard admin.
- Implementasi eksak strategi polling/sinkronisasi waktu antara client dan server serta struktur unit test untuk parser `.docx`, randomizer 5×10 soal, logika pelanggaran 3x lock 1 menit, dan mesin skoring otomatis.
