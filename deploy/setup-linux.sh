#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

echo "==> Memeriksa Node.js..."
if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Node.js tidak ditemukan. Pasang Node.js 22 LTS terlebih dahulu."
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "ERROR: Diperlukan Node.js >= 20 (terdeteksi v$(node -v)). Disarankan Node.js 22 LTS."
  exit 1
fi

if [ ! -f ".env" ]; then
  echo "==> Membuat .env dari .env.example..."
  cp .env.example .env
  if command -v openssl >/dev/null 2>&1; then
    RANDOM_SECRET="$(openssl rand -hex 32)"
    RANDOM_ADMIN_PASSWORD="$(openssl rand -base64 12 | tr '+/' 'Ax')"
    sed -i "s|ganti-dengan-string-acak-minimal-32-karakter-aman|${RANDOM_SECRET}|g" .env
    sed -i "s|ganti-password-admin-yang-kuat|${RANDOM_ADMIN_PASSWORD}|g" .env
    echo "    SESSION_SECRET acak telah dibuat di .env."
    echo "    ADMIN_PASSWORD acak telah dibuat di .env: ${RANDOM_ADMIN_PASSWORD}"
    echo "    Simpan password admin tersebut sekarang (atau ubah di .env sebelum login)."
  else
    echo "    PERINGATAN: openssl tidak ditemukan; isi SESSION_SECRET dan ADMIN_PASSWORD secara manual di .env."
  fi
fi

set -a
# shellcheck disable=SC1091
source .env
set +a

if [ -z "${SESSION_SECRET:-}" ] || [[ "${SESSION_SECRET}" == ganti-dengan-string-acak-minimal-32-karakter* ]]; then
  echo "ERROR: SESSION_SECRET di .env belum diatur atau masih menggunakan nilai placeholder."
  exit 1
fi

if [ -z "${ADMIN_PASSWORD:-}" ] || [ "${ADMIN_PASSWORD}" = "ganti-password-admin-yang-kuat" ]; then
  echo "ERROR: ADMIN_PASSWORD di .env belum diatur atau masih menggunakan nilai placeholder."
  exit 1
fi

mkdir -p "$APP_DIR/data"

echo "==> Menginstal dependensi (npm ci)..."
npm ci

echo "==> Membangun aplikasi produksi (Next.js standalone)..."
NEXT_TELEMETRY_DISABLED=1 npm run build

# Salin aset statis ke folder standalone agar dapat dijalankan langsung oleh node server.js
mkdir -p .next/standalone/.next
rm -rf .next/standalone/.next/static
cp -R .next/static .next/standalone/.next/static
if [ -d "public" ]; then
  cp -R public .next/standalone/public
fi

# Pastikan direktori data tersedia dari working directory saat menjalankan standalone
ln -sfn "$APP_DIR/data" .next/standalone/data

if ! command -v pm2 >/dev/null 2>&1; then
  echo "==> Menginstal PM2 secara global..."
  npm install -g pm2
fi

echo "==> Menjalankan / memuat ulang Mumtaz CBT di PM2..."
set -a
# shellcheck disable=SC1091
source .env
set +a

export NODE_ENV=production
export PORT="${PORT:-3000}"
export HOSTNAME="${HOSTNAME:-127.0.0.1}"

if pm2 describe mumtaz-cbt >/dev/null 2>&1; then
  pm2 restart mumtaz-cbt --node-args="--optimize-for-size --max-old-space-size=128" --max-memory-restart 180M --update-env
else
  pm2 start .next/standalone/server.js --name mumtaz-cbt --cwd "$APP_DIR" --node-args="--optimize-for-size --max-old-space-size=128" --max-memory-restart 180M
fi

pm2 save

echo ""
echo "Selesai! Aplikasi berjalan di http://127.0.0.1:${PORT}."
echo "Langkah berikutnya untuk HTTPS dengan Nginx + Certbot:"
echo "  1. Pastikan .env sudah berisi SESSION_SECRET acak dan ADMIN_PASSWORD yang kuat."
echo "  2. Siapkan server block HTTP port 80 minimal untuk domain Anda, jalankan 'sudo nginx -t && sudo systemctl reload nginx',"
echo "     lalu terbitkan sertifikat SSL terlebih dahulu: 'sudo certbot --nginx -d domain-anda.sch.id'."
echo "  3. Setelah sertifikat terbit, salin deploy/nginx.conf ke /etc/nginx/sites-available/mumtaz-cbt,"
echo "     ganti cbt.mumtaz.sch.id dengan domain Anda, lalu jalankan 'sudo nginx -t && sudo systemctl reload nginx'."
echo "  4. Aktifkan auto-start PM2 saat boot: 'pm2 startup'."
