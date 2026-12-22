# Deployment Guide (GitHub Actions or Linux VM)

## Option 0 — GitHub Actions (Recommended: No VM, No Credit Card)
The repo includes [.github/workflows/auto_shorts.yml](.github/workflows/auto_shorts.yml), which runs the full pipeline on free Ubuntu runners:
- **Schedule**: Automatically runs twice daily at **12:30 PM IST (`07:00 UTC`)** and **7:30 PM IST (`14:00 UTC`)**.
- **Manual test**: Open the **Actions** tab → **Auto YouTube Shorts Pipeline** → **Run workflow** (defaults to `dry_run: true`, so you can preview `final.mp4` as a downloadable artifact before publishing).
- **Optional Zapier trigger**: Send a `POST` request from Zapier Webhooks to:
  `https://api.github.com/repos/santanuu94/3d-stick-animation/dispatches`
  with header `Authorization: Bearer <GITHUB_PAT>` (`repo` scope) and JSON body `{"event_type": "run-shorts"}`.

### One-time GitHub setup
1. Go to **Repo → Settings → Secrets and variables → Actions → Secrets**:
   - Add **`GEMINI_API_KEY`** (or `GROQ_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, etc.).
   - *(Optional)* Add **`ZAPIER_WEBHOOK_URL`** if you want to override the default webhook URL.
2. *(Optional)* Under the **Variables** tab, you can set:
   - `LLM_PROVIDER` (default: `gemini`)
   - `VIDEO` (default: `01_example`)
   - `REMOTION_COMP` (default: `Video` for `1080x1920`)
   - `REMOTION_GL` (set to `swiftshader` if headless Chromium needs explicit software WebGL)
   - `YOUTUBE_PRIVACY` (default: `private`)
3. For Zapier to download the published `final.mp4` URL from GitHub Releases without authentication, keep the repository **public** (and never commit `.env` or API keys).

---

# Linux VM Deployment Guide (AWS EC2 / Oracle Cloud Always Free)

This project is prepared for always-on Ubuntu 22.04 / 24.04 servers.

## Important note before your first automated run
`pipeline/auto_shorts.py` renders the Remotion composition selected by `VIDEO` (default `01_example`) and `REMOTION_COMP` (default `Video`, `1080x1920`).
- `src/videos/01_example/timeline.ts` is currently a **5-second template**. `pipeline/review_video.py` enforces **15–95 seconds** and **1080×1920**, so a run using `01_example` will fail the duration gate until you point `VIDEO` at a full-length story (e.g. a 15–95s `src/videos/<name>/` with generated `timeline.ts`).
- On headless Linux VMs without a GPU, Remotion/Three.js uses software WebGL. Keep `REMOTION_CONCURRENCY=1` and `REMOTION_LOOK=lite` initially; if Chromium fails to create a WebGL context, set `REMOTION_GL=swiftshader` or `REMOTION_GL=angle` in `.env`.

## Recommended VM Specs
- **Oracle Cloud Always Free**: Ampere A1 ARM (2–4 OCPU, 12–24 GB RAM) works well, or AMD Micro (note: very slow rendering on 1 GB RAM even with swap).
- **AWS EC2**: `t3.medium` (2 vCPU, 4 GB RAM) or larger, 25+ GB disk (for Chromium, Kokoro weights, and rendered MP4s).

## 1. Upload or clone the repo onto the VM
```bash
git clone <your-repo-url> ~/shorts-pipeline
cd ~/shorts-pipeline
```
*(Or copy `3d-stick-figure-animation/` via `scp`/`rsync` without `node_modules/` and `out/`.)*

## 2. Run the bootstrap script
```bash
chmod +x pipeline/setup_server.sh
./pipeline/setup_server.sh
```
This installs:
- `ffmpeg`, `espeak-ng`, Python `venv`, and Chromium/Remotion headless dependencies
- Node.js 22 LTS (if current Node < 20)
- A 4 GB swapfile (if RAM < 6 GB and swap < 2 GB)
- Python virtualenv (`.venv/`) with `pipeline/requirements.txt`
- Node packages (`npm ci`)
- `.env` copied from `.env.example`

## 3. Configure `.env`
Edit `.env`:
```bash
nano .env
```
Minimum required values:
- One LLM key (e.g. `GEMINI_API_KEY=...` with `LLM_PROVIDER=gemini`)
- `PUBLIC_BASE_URL=http://<YOUR_VM_PUBLIC_IP>:8787` (or `https://shorts.yourdomain.com` behind Nginx/Caddy)
- `TRIGGER_SECRET=<strong-random-string>` (protects `POST /run`)
- `REMOTION_COMP=Video` (for `1080x1920`)
- `YOUTUBE_PRIVACY=private` (recommended until you verify output)

## 4. Open firewall port (only if not using a reverse proxy)
- **AWS EC2 Security Group**: Inbound TCP `8787` (or `80`/`443` with Caddy/Nginx).
- **Oracle Cloud**: Add Ingress Rule for TCP `8787` (or `80`/`443`) in VCN Security List **and** open `ufw`/`iptables` on the VM:
  ```bash
  sudo ufw allow 8787/tcp
  ```

## 5. Run as an always-on `systemd` service
```bash
sed "s|__APP_DIR__|$(pwd)|g; s|__USER__|$USER|g" pipeline/systemd/shorts-pipeline.service | sudo tee /etc/systemd/system/shorts-pipeline.service
sudo systemctl daemon-reload
sudo systemctl enable --now shorts-pipeline
sudo systemctl status shorts-pipeline
```
View server logs:
```bash
journalctl -u shorts-pipeline -f
tail -f pipeline/server_runs.log
```

## 6. Test the endpoints
```bash
# Health check
curl http://127.0.0.1:8787/health

# Trigger a background run (returns 202 Accepted, or 409 if already running)
curl -X POST http://127.0.0.1:8787/run \
  -H "Authorization: Bearer YOUR_TRIGGER_SECRET"
```

## 7. Schedule automatic runs (choose one)
- **Option A — Cron on the VM** (12:30 PM IST = 07:00 UTC, 7:30 PM IST = 14:00 UTC):
  ```bash
  crontab -e
  ```
  Add:
  ```cron
  0 7,14 * * * cd /home/ubuntu/shorts-pipeline && /home/ubuntu/shorts-pipeline/.venv/bin/python pipeline/auto_shorts.py >> /home/ubuntu/shorts-pipeline/pipeline/cron.log 2>&1
  ```
- **Option B — Zapier Schedule**: Send a `POST` request to `http://<PUBLIC_IP>:8787/run` with header `Authorization: Bearer <TRIGGER_SECRET>`.
  Note: `server.py` serves only `*.mp4` files inside `out/runs/` (e.g. `GET /run_1/final.mp4`), disables directory listing, and blocks access to `script.txt`, `metadata.json`, and raw audio files.

## 8. Dry-run test (no Zapier upload)
```bash
.venv/bin/python pipeline/auto_shorts.py --dry-run
```
