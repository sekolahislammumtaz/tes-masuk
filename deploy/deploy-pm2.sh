#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ "$(basename "$SCRIPT_DIR")" = "deploy" ]; then
  APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
else
  APP_DIR="$SCRIPT_DIR"
fi
cd "$APP_DIR"

REPO_URL="https://github.com/sekolahislammumtaz/tes-masuk.git"
BRANCH="main"

if [ ! -d .git ]; then
  git init
  git branch -M "$BRANCH"
  git remote add origin "$REPO_URL"
  git fetch origin "$BRANCH"
  git reset --hard "origin/$BRANCH"
else
  git remote set-url origin "$REPO_URL" 2>/dev/null || git remote add origin "$REPO_URL"
  git pull --ff-only origin "$BRANCH"
fi

if [ ! -f .env ]; then
  if [ ! -f .env.example ]; then
    echo "Error: .env and .env.example not found in $APP_DIR" >&2
    exit 1
  fi
  cp .env.example .env
  if command -v openssl >/dev/null 2>&1; then
    RANDOM_SECRET="$(openssl rand -hex 32)"
    RANDOM_ADMIN_PASSWORD="$(openssl rand -base64 12 | tr '+/' 'Ax')"
    sed -i "s|ganti-dengan-string-acak-minimal-32-karakter-aman|${RANDOM_SECRET}|g" .env
    sed -i "s|ganti-password-admin-yang-kuat|${RANDOM_ADMIN_PASSWORD}|g" .env
    echo "Created .env from .env.example with generated SESSION_SECRET and ADMIN_PASSWORD."
    echo "Generated ADMIN_PASSWORD: ${RANDOM_ADMIN_PASSWORD}"
  else
    echo "Warning: openssl not found; created .env from .env.example. Please update SESSION_SECRET and ADMIN_PASSWORD in .env." >&2
  fi
fi

set -a
source .env
set +a

DOMAIN="${DOMAIN:-tes-masuk.sekolahislammumtaz.sch.id}"

NODE_ENV=development npm ci
rm -rf .next
NEXT_TELEMETRY_DISABLED=1 npm run build

mkdir -p .next/standalone/.next
rm -rf .next/standalone/.next/static
cp -r .next/static .next/standalone/.next/static

if [ -d public ]; then
  rm -rf .next/standalone/public
  cp -r public .next/standalone/public
fi

mkdir -p "$APP_DIR/data"
ln -sfn "$APP_DIR/data" .next/standalone/data

export NODE_ENV=production PORT=3011 HOSTNAME=0.0.0.0

if ! command -v pm2 >/dev/null 2>&1; then
  echo "Error: pm2 is not installed or not in PATH." >&2
  exit 1
fi

if pm2 describe tes-masuk >/dev/null 2>&1; then
  pm2 delete tes-masuk
fi

pm2 start .next/standalone/server.js --name tes-masuk --cwd "$APP_DIR" --node-args="--optimize-for-size --max-old-space-size=128" --max-memory-restart 180M
pm2 save

if command -v nginx >/dev/null 2>&1; then
  NGINX_CONF="/etc/nginx/conf.d/tes-masuk.conf"
  HAS_CERT=false
  if sudo test -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem"; then
    HAS_CERT=true
  fi

  if [ "$HAS_CERT" = true ]; then
    sudo tee "$NGINX_CONF" >/dev/null <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    return 301 https://\$host\$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name ${DOMAIN};

    ssl_certificate /etc/letsencrypt/live/${DOMAIN}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${DOMAIN}/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;

EOF
  else
    sudo tee "$NGINX_CONF" >/dev/null <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

EOF
  fi

  sudo tee -a "$NGINX_CONF" >/dev/null <<'EOF'
    client_max_body_size 15M;

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    location / {
        proxy_pass http://127.0.0.1:3011;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        proxy_connect_timeout 10s;
        proxy_send_timeout 60s;
        proxy_read_timeout 60s;
    }
}
EOF

  if [ "$HAS_CERT" = false ]; then
    echo "Hint: SSL cert not found. Run 'sudo certbot --nginx -d ${DOMAIN}' to enable HTTPS."
  fi

  sudo nginx -t && sudo systemctl reload nginx
fi

echo "Deployed: http://0.0.0.0:3011"
