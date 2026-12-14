#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

echo "[1/4] Pulling latest code from GitHub..."
git pull origin main

echo "[2/4] Installing backend & frontend dependencies..."
npm run install:all

echo "[3/4] Building React Vite frontend..."
npm run build

echo "[4/4] Reloading PM2 process..."
pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pm2 save

echo "KlubHRMS deployment complete! Checking health..."
sleep 2
curl -fsS http://127.0.0.1:5055/api/health || true
echo ""
