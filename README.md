# Mumtaz CBT — Aplikasi Tes Masuk SMP & SMA Islam Mumtaz

Aplikasi Computer-Based Test (CBT) berbasis web untuk seleksi penerimaan peserta didik baru SMP & SMA Islam Mumtaz. Dibangun dengan Next.js (App Router, `output: "standalone"`), SQLite (`better-sqlite3` + Drizzle ORM dalam mode WAL), serta antarmuka Tailwind CSS tanpa ketergantungan Google Fonts atau CDN eksternal.

## Fitur Utama

- **2 Jenjang & 5 Mata Pelajaran**: SMP dan SMA untuk Matematika, Bahasa Indonesia, Bahasa Inggris, IPAS, dan Agama Islam.
- **Impor Bank Soal Word (`.docx`)**: Unggah file `.docx` (maksimal 10 MB) dengan pratinjau soal, koreksi langsung di browser, serta mode *Tambah* (`append`) atau *Timpa* (`replace`).
- **Pengacakan & Skor Per Mata Pelajaran**: Soal dan urutan opsi A–D diacak per sesi peserta, dengan penilaian total dan rincian skor per mata pelajaran serta ekspor CSV aman.
- **Anti-Cheat & Pemulihan Peserta**: Mode Layar Penuh (*Fullscreen*), deteksi perpindahan tab/jendela/split-screen/DevTools, kunci otomatis 60 detik setelah ambang pelanggaran, **Kode Lanjut 4-digit**, serta pemantauan *real-time* admin (*Reset Kunci Perangkat* / *Force Submit*).
- **Siap Produksi HTTPS di Linux**: Mendukung cookie sesi `Secure` dan pembacaan IP asli di balik reverse proxy (`TRUST_PROXY=true`).

---

## 1. Persiapan Environment (`.env`)

Salin file contoh environment dan isi variabel wajib **sebelum** menjalankan aplikasi (Docker maupun PM2), karena akun admin awal langsung dibuat dari `ADMIN_USERNAME` dan `ADMIN_PASSWORD` saat database pertama kali diinisialisasi:

```bash
cp .env.example .env
```

Edit `.env` dan sesuaikan nilainya (terutama `SESSION_SECRET` dan `ADMIN_PASSWORD`):

```dotenv
DATABASE_PATH=./data/mumtaz-cbt.db
SESSION_SECRET=isi-dengan-string-acak-minimal-32-karakter
COOKIE_SECURE=true
TRUST_PROXY=true
ADMIN_USERNAME=admin
ADMIN_PASSWORD=ganti-password-admin-yang-kuat
```

- `SESSION_SECRET`: Wajib minimal 16 karakter di mode produksi (`NODE_ENV=production`); disarankan 32+ karakter acak (buat dengan `openssl rand -hex 32`).
- `ADMIN_PASSWORD`: Wajib diisi kata sandi yang kuat sebelum aplikasi pertama kali dijalankan.
- `COOKIE_SECURE=true`: Default produksi agar cookie `mumtaz_admin_session` dan `mumtaz_exam_session` hanya dikirim melalui HTTPS.
- `TRUST_PROXY=true`: Mengizinkan aplikasi membaca header `X-Forwarded-For` dari Caddy/Nginx untuk fitur pembatasan IP jaringan sekolah.
- **Akun Admin Awal**: Jika tabel `admins` masih kosong, sistem otomatis membuat akun admin dari `ADMIN_USERNAME` dan `ADMIN_PASSWORD` saat pertama kali diakses.

---

## 2. Deployment Produksi HTTPS — Opsi A: Docker Compose + Caddy (Disarankan)

Opsi ini menjalankan aplikasi Next.js bersama reverse proxy **Caddy** yang otomatis mengurus sertifikat SSL **Let's Encrypt** dan pembaruan (*auto-renewal*) HTTPS.

1. Pastikan DNS domain sekolah (mis. `cbt.mumtaz.sch.id`) sudah mengarah ke IP publik server Linux dan port `80` serta `443` terbuka di firewall.
2. Tambahkan variabel `DOMAIN` ke file `.env`:

   ```dotenv
   DOMAIN=cbt.mumtaz.sch.id
   ```

3. Jalankan container:

   ```bash
   docker compose up -d --build
   ```

4. Verifikasi log dan status layanan:

   ```bash
   docker compose ps
   docker compose logs -f caddy app
   ```

Catatan Docker:
- Database SQLite disimpan persisten pada volume Docker `mumtaz_data` di path `/app/data/mumtaz-cbt.db` (variabel `DATABASE_PATH` otomatis diarahkan ke `/app/data/mumtaz-cbt.db` di `docker-compose.yml`).
- Aplikasi berjalan sebagai user non-root (`nextjs:nodejs`) di port internal `3000`, hanya terekspos ke `127.0.0.1:3000` dan jaringan internal Docker menuju Caddy.

---

## 3. Deployment Produksi HTTPS — Opsi B: Node.js + PM2 + Nginx + Certbot

Cocok jika server Linux sudah memakai Nginx dan Node.js langsung di host.

1. Pastikan `.env` sudah dibuat dan diisi (`SESSION_SECRET` acak 32+ karakter dan `ADMIN_PASSWORD` yang kuat; lihat Bagian 1). Jika `.env` belum ada saat menjalankan skrip, `setup-linux.sh` akan menyalin `.env.example`, mengisi `SESSION_SECRET` serta `ADMIN_PASSWORD` acak 16 karakter (bila `openssl` tersedia) dan menampilkannya satu kali, serta menolak build/PM2 jika masih memakai nilai placeholder.
2. Pastikan Node.js 22 LTS (minimal Node.js 20) sudah terpasang, lalu jalankan skrip setup:

   ```bash
   chmod +x deploy/setup-linux.sh
   ./deploy/setup-linux.sh
   ```

   Skrip akan menginstal dependensi, menjalankan `npm run build` (standalone), dan menyalakan proses `mumtaz-cbt` lewat PM2 di `127.0.0.1:3000`.

3. **Terbitkan sertifikat SSL terlebih dahulu sebelum memuat konfigurasi TLS [`deploy/nginx.conf`](deploy/nginx.conf)** (karena `deploy/nginx.conf` merujuk file sertifikat Let's Encrypt yang belum ada pada server baru). Buat konfigurasi HTTP port 80 minimal sementara, lalu jalankan Certbot:

   ```bash
   sudo tee /etc/nginx/sites-available/mumtaz-cbt >/dev/null <<'EOF'
   server {
       listen 80;
       listen [::]:80;
       server_name cbt.mumtaz.sch.id;

       location / {
           proxy_pass http://127.0.0.1:3000;
       }
   }
   EOF
   sudo ln -sf /etc/nginx/sites-available/mumtaz-cbt /etc/nginx/sites-enabled/mumtaz-cbt
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d cbt.mumtaz.sch.id
   ```

   *(Ganti `cbt.mumtaz.sch.id` dengan domain Anda. Perintah `certbot --nginx` akan menerbitkan sertifikat sekaligus membuat `options-ssl-nginx.conf` dan `ssl-dhparams.pem`.)*

4. Setelah sertifikat terbit, terapkan konfigurasi final [`deploy/nginx.conf`](deploy/nginx.conf) (yang sudah menyertakan redirect HTTPS, header `X-Forwarded-For`, dan `client_max_body_size 15M;` untuk unggah file soal `.docx`):

   ```bash
   sudo cp deploy/nginx.conf /etc/nginx/sites-available/mumtaz-cbt
   sudo sed -i 's/cbt\.mumtaz\.sch\.id/DOMAIN_ANDA/g' /etc/nginx/sites-available/mumtaz-cbt
   sudo nginx -t && sudo systemctl reload nginx
   ```

---

## 4. Menjalankan di Lokal (Development HTTP)

Saat pengujian di komputer lokal melalui `http://localhost:3000` (tanpa HTTPS), browser akan menolak menyimpan cookie bertanda `Secure`. Oleh karena itu, ubah sementara di `.env` lokal Anda:

```dotenv
COOKIE_SECURE=false
TRUST_PROXY=false
```

Lalu jalankan server pengembangan:

```bash
npm install
npm run dev
```

Buka `http://localhost:3000` untuk halaman peserta dan `http://localhost:3000/admin` untuk panel admin.

> **Penting:** Jangan pernah menggunakan `COOKIE_SECURE=false` pada server produksi online.

---

## 5. Catatan Chromebook Kiosk Mode & Anti-Cheat

- **HTTPS Wajib di Chromebook**: ChromeOS/Chromebook Kiosk Mode dan API Fullscreen modern bekerja optimal melalui origin `https://`. Gunakan salah satu skema HTTPS di atas sebelum pelaksanaan ujian.
- **Layar Penuh & Pelanggaran**: Peserta masuk ke mode Layar Penuh saat memulai ujian. Keluar fullscreen, berpindah tab/aplikasi, split-screen, atau membuka DevTools dicatat sebagai pelanggaran. Setelah mencapai ambang pelanggaran (default `3x`), layar terkunci selama `60` detik secara otomatis dan peserta dapat melanjutkan kembali setelah hitungan mundur berakhir.
- **Kode Lanjut 4-Digit**: Setiap peserta mendapat Kode Lanjut 4-digit di bar atas layar ujian. Jika perangkat terputus atau berpindah perangkat, peserta dapat melanjutkan sesi dari form awal menggunakan Nama Lengkap + Token + Kode Lanjut (atau admin dapat melakukan **Reset Kunci Perangkat** di menu **Monitor Ujian**).
- **Pembatasan IP Jaringan Sekolah**: Di `/admin/settings`, admin dapat mengisi prefiks IP jaringan ujian (mis. `192.168.10., 10.20.`). Pastikan `TRUST_PROXY=true` saat berjalan di belakang Caddy/Nginx agar IP asli perangkat peserta terbaca melalui `X-Forwarded-For`.

---

## 6. Backup & Restore SQLite

Karena database menggunakan mode **WAL** (`mumtaz-cbt.db`, `-wal`, `-shm`), gunakan perintah backup online SQLite (`.backup`) agar salinan konsisten tanpa menghentikan ujian.

### Backup Harian (Docker)

```bash
mkdir -p /var/backups/mumtaz-cbt
docker compose exec -T app node -e '
const Database = require("better-sqlite3");
const db = new Database("/app/data/mumtaz-cbt.db");
db.backup("/tmp/mumtaz-cbt-backup.db")
  .then(() => { db.close(); })
  .catch((e) => { console.error(e); process.exit(1); });
'
docker compose cp app:/tmp/mumtaz-cbt-backup.db "/var/backups/mumtaz-cbt/mumtaz-cbt-$(date +%F).db"
docker compose exec -T app rm -f /tmp/mumtaz-cbt-backup.db
```

Atau dengan `sqlite3` di host (mode PM2/host langsung):

```bash
sqlite3 /path/ke/data/mumtaz-cbt.db ".backup '/var/backups/mumtaz-cbt/mumtaz-cbt-$(date +%F).db'"
```

Contoh jadwal cron harian setiap pukul 02:00 WIB (`crontab -e`):

```cron
0 2 * * * mkdir -p /var/backups/mumtaz-cbt && sqlite3 /opt/mumtaz-cbt/data/mumtaz-cbt.db ".backup '/var/backups/mumtaz-cbt/mumtaz-cbt-$(date +\%F).db'"
```

Untuk restore, hentikan aplikasi terlebih dahulu (`docker compose stop app` atau `pm2 stop mumtaz-cbt`), timpa file `mumtaz-cbt.db` (dan hapus file `-wal` / `-shm` lama jika ada), lalu nyalakan aplikasi kembali.

---

## 7. Verifikasi & Pengujian

```bash
npm run test       # Menjalankan seluruh unit & integration test (Vitest)
npm run typecheck  # Pemeriksaan tipe TypeScript (tsc --noEmit)
npm run build      # Membangun bundle produksi Next.js standalone
```
