#!/usr/bin/env bash
set -euo pipefail

# Bootstrap script for Ubuntu 22.04 / 24.04 (AWS EC2 or Oracle Cloud Always Free)
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

echo "==> [1/6] Installing system packages (ffmpeg, espeak-ng, Python venv, Chromium deps)..."
sudo apt-get update -y
sudo apt-get install -y \
  ffmpeg \
  espeak-ng \
  python3 \
  python3-venv \
  python3-pip \
  curl \
  git \
  unzip \
  ca-certificates \
  libnss3 \
  libatk1.0-0 \
  libatk-bridge2.0-0 \
  libcups2 \
  libdrm2 \
  libxkbcommon0 \
  libxcomposite1 \
  libxdamage1 \
  libxfixes3 \
  libxrandr2 \
  libgbm1 \
  libpango-1.0-0 \
  libcairo2 \
  libegl1 \
  libgl1 \
  libdbus-1-3 \
  libexpat1 \
  libfontconfig1 \
  libxcb1 \
  libx11-6 \
  libx11-xcb1

# Ubuntu 24.04 uses libasound2t64; older Ubuntu uses libasound2
if apt-cache show libasound2t64 >/dev/null 2>&1; then
  sudo apt-get install -y libasound2t64
else
  sudo apt-get install -y libasound2
fi

echo "==> [2/6] Ensuring Node.js 22 LTS..."
NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed -E 's/^v([0-9]+).*/\1/')"
fi
if [ "$NODE_MAJOR" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node -v
npm -v

echo "==> [3/6] Checking swap space (recommended for Remotion + Kokoro on small VMs)..."
TOTAL_MEM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
SWAP_MB="$(awk '/SwapTotal/ {print int($2/1024)}' /proc/meminfo)"
if [ "$TOTAL_MEM_MB" -lt 6000 ] && [ "$SWAP_MB" -lt 2048 ] && [ ! -f /swapfile ]; then
  echo "Detected ${TOTAL_MEM_MB} MB RAM with ${SWAP_MB} MB swap. Creating 4 GB swapfile..."
  sudo fallocate -l 4G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=4096 status=progress
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> [4/6] Setting up Python virtualenv & dependencies..."
python3 -m venv "$APP_DIR/.venv"
"$APP_DIR/.venv/bin/pip" install --upgrade pip
"$APP_DIR/.venv/bin/pip" install -r "$APP_DIR/pipeline/requirements.txt"

echo "==> [5/6] Installing Node.js dependencies..."
if [ -f "$APP_DIR/package-lock.json" ]; then
  npm ci
else
  npm install
fi

echo "==> [6/6] Preparing .env file..."
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  echo "Created $APP_DIR/.env from .env.example — edit it before starting the service!"
fi

echo ""
echo "Setup complete!"
echo "Next steps:"
echo "  1. Edit $APP_DIR/.env (set LLM API key, PUBLIC_BASE_URL, TRIGGER_SECRET)."
echo "  2. Install systemd service:"
echo "       sed \"s|__APP_DIR__|$APP_DIR|g; s|__USER__|$USER|g\" pipeline/systemd/shorts-pipeline.service | sudo tee /etc/systemd/system/shorts-pipeline.service"
echo "       sudo systemctl daemon-reload && sudo systemctl enable --now shorts-pipeline"
echo "  3. Or run via cron (12:30 PM IST = 07:00 UTC, 7:30 PM IST = 14:00 UTC):"
echo "       0 7,14 * * * cd $APP_DIR && $APP_DIR/.venv/bin/python pipeline/auto_shorts.py >> $APP_DIR/pipeline/cron.log 2>&1"
