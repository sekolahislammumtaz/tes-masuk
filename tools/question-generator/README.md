# Generator & Validator Bank Soal CBT Mumtaz

Tool CLI mandiri untuk mengelola materi Kurikulum Merdeka, memvalidasi bank soal JSON, dan menghasilkan paket soal `.docx` yang siap diunggah ke halaman admin CBT (`/admin/questions`).

---

## 1. Struktur Folder

```text
tools/question-generator/
├── materials/                  # Ringkasan materi per jenjang & mapel
│   ├── kelas-5/                # Materi Kelas 5 SD (untuk ujian masuk SMP)
│   │   ├── matematika.json
│   │   ├── bahasa-indonesia.json
│   │   ├── bahasa-inggris.json
│   │   ├── ipas.json
│   │   └── agama-islam.json
│   └── kelas-8/                # Materi Kelas 8 SMP (untuk ujian masuk SMA)
│       └── <mapel>.json
├── bank/                       # Bank soal JSON (40 soal per file: 20 mudah + 20 menengah)
│   ├── kelas-5-smp/
│   │   └── <mapel>.json
│   └── kelas-8-sma/
│       └── <mapel>.json
├── output/                     # Hasil file .docx dan kisi-kisi.md
├── generate.mjs                # CLI generator .docx + kisi-kisi.md
├── verify.mjs                  # CLI validator JSON & parser .docx CBT
├── schema-guide.md             # Spesifikasi skema JSON dan aturan konten
└── package.json
```

---

## 2. Prasyarat

Pastikan Node.js terpasang dan dependensi lokal (`docx`, `mammoth`) tersedia. Jika folder `node_modules/` belum ada, jalankan di direktori `tools/question-generator/`:

```bash
npm install
```

---

## 3. Cara Generate Paket Soal (`.docx`)

Jalankan perintah berikut dari direktori `tools/question-generator/`:

```bash
npm run generate
```

Secara default, perintah di atas membuat semua kombinasi jenjang (`smp`, `sma`) dan seluruh 5 mata pelajaran masing-masing **25 soal** (`13 mudah` + `12 menengah`) ke folder `./output/` beserta ringkasan `output/kisi-kisi.md`.

### Opsi CLI `generate.mjs`

| Flag | Pilihan | Default | Keterangan |
| :--- | :--- | :--- | :--- |
| `--level` | `smp`, `sma`, `all` | `all` | Jenjang target ujian |
| `--subject` | `matematika`, `bahasa-indonesia`, `bahasa-inggris`, `ipas`, `agama-islam`, `all` | `all` | Mata pelajaran target |
| `--count` | Angka bulat `>= 1` | `25` | Jumlah soal per file (maksimal sesuai isi bank soal) |
| `--difficulty` | `mixed`, `mudah`, `menengah` | `mixed` | `mixed` mengambil ~50% mudah & ~50% menengah |
| `--seed` | Angka atau teks bebas | _(acak)_ | Seed deterministik agar hasil acakan dapat diulang persis |
| `--out` | Path direktori | `./output` | Folder tujuan file `.docx` dan `kisi-kisi.md` |

### Contoh Penggunaan

```bash
# Generate semua jenjang & mapel (masing-masing 25 soal) dengan seed tetap
npm run generate -- --seed 2026

# Generate khusus SMP Matematika sebanyak 20 soal
npm run generate -- --level smp --subject matematika --count 20

# Generate khusus SMA IPAS tingkat menengah saja sebanyak 15 soal
npm run generate -- --level sma --subject ipas --difficulty menengah --count 15

# Output ke folder khusus
node generate.mjs --level smp --count 30 --out ./paket-uji-coba
```

### Format Output `.docx`

Setiap file diberi nama `<level>-<subject>.docx` (misalnya `smp-matematika.docx`, `sma-ipas.docx`) menggunakan paragraf teks polos tanpa *automatic numbering* Word agar kompatibel penuh dengan importer CBT:

```text
1. Nilai tempat angka 7 pada bilangan 47.520 adalah ...
A. Puluh ribuan
B. Ribuan
C. Ratusan
D. Puluhan
Jawaban : B
```

File `kisi-kisi.md` di folder output merangkum daftar file `.docx` yang dihasilkan, komposisi tingkat kesulitan, serta pemetaan nomor soal terhadap `topicId` dan bab pada `materials/`.

---

## 4. Cara Validasi Bank Soal & `.docx`

Gunakan `verify.mjs` untuk memeriksa integritas seluruh JSON dan hasil `.docx`:

```bash
# Validasi semua file di materials/ dan bank/ (serta .docx di output/ jika ada)
npm run verify

# Validasi JSON + uji generate .docx sementara dan verifikasi round-trip dengan parser CBT
npm run verify -- --check-docx

# Uji --check-docx dengan jumlah soal khusus (misal 40 soal penuh)
npm run verify -- --check-docx --count 40
```

Hal yang diperiksa oleh `verify.mjs`:
1. Kelengkapan seluruh 10 pasang file `materials/` dan `bank/` (`smp` & `sma` × 5 mapel).
2. Tepat **40 soal** per file bank (`20 mudah` + `20 menengah`), ID unik lintas seluruh file, dan `topicId` cocok dengan `materials/`.
3. 4 opsi jawaban (`A`–`D`) tidak kosong dan unik, `correctOption` valid (`A`–`D`), tanpa aksara Arab (`\u0600-\u06FF`), tanpa LaTeX (`$...$`), tanpa prefix ganda, dan tanpa karakter mencurigakan.
4. Pengujian langsung file `.docx` menggunakan `mammoth` dan logika parser CBT (`src/lib/docx-parser.ts`) dengan syarat **0 error**, **0 warning**, dan **jumlah soal terparse persis sama**.

---

## 5. Cara Upload ke `/admin/questions`

1. Jalankan `npm run generate` (opsional tambahkan `--seed` untuk paket tertentu) hingga file `<level>-<subject>.docx` muncul di `output/`.
2. Disarankan menjalankan `npm run verify` untuk memastikan file `.docx` di `output/` lolos pemeriksaan 0 error dan 0 warning.
3. Buka aplikasi CBT di browser, masuk sebagai admin, lalu buka halaman **`/admin/questions`**.
4. Pilih jenjang (`SMP` atau `SMA`) dan mata pelajaran yang sesuai dengan nama file `.docx`.
5. Gunakan fitur impor/upload `.docx`, pilih file dari folder `tools/question-generator/output/`, lalu periksa pratinjau soal sebelum menyimpan ke bank soal aplikasi.
