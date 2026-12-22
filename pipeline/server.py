#!/usr/bin/env python3
"""
Lightweight HTTP server for always-on Linux VMs (EC2 / Oracle Cloud):
- GET  /health                  : JSON health check + job status
- POST /run                     : triggers auto_shorts.py in background (optional Bearer/X-API-Key auth)
- GET  /run_<id>/final.mp4      : serves rendered MP4s only (no directory listing or private files)
"""
import csv
import hmac
import http.server
import json
import os
import posixpath
import subprocess
import sys
import threading
import urllib.parse
from datetime import datetime, timezone

from env_loader import load_dotenv

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIPELINE_DIR = os.path.dirname(os.path.abspath(__file__))
RUNS_DIR = os.path.realpath(os.path.join(BASE_DIR, "out", "runs"))
TOPICS_CSV = os.path.join(PIPELINE_DIR, "topics.csv")
LOG_FILE = os.path.join(PIPELINE_DIR, "server_runs.log")
os.makedirs(RUNS_DIR, exist_ok=True)

_run_lock = threading.Lock()
_state = {
    "running": False,
    "last_started_at": None,
    "last_finished_at": None,
    "last_exit_code": None,
}


def _count_pending() -> int:
    if not os.path.isfile(TOPICS_CSV):
        return 0
    try:
        with open(TOPICS_CSV, "r", encoding="utf-8", newline="") as f:
            return sum(1 for r in csv.DictReader(f) if r.get("status", "").strip().upper() == "PENDING")
    except Exception:
        return -1


def _run_pipeline_bg() -> None:
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as log_fh:
            log_fh.write(f"\n=== RUN START {datetime.now(timezone.utc).isoformat()} ===\n")
            log_fh.flush()
            proc = subprocess.run(
                [sys.executable, os.path.join(PIPELINE_DIR, "auto_shorts.py")],
                cwd=BASE_DIR,
                stdout=log_fh,
                stderr=subprocess.STDOUT,
            )
            _state["last_exit_code"] = proc.returncode
            log_fh.write(f"=== RUN END rc={proc.returncode} {datetime.now(timezone.utc).isoformat()} ===\n")
    except Exception as exc:
        _state["last_exit_code"] = -1
        with open(LOG_FILE, "a", encoding="utf-8") as log_fh:
            log_fh.write(f"=== RUN ERROR {exc} ===\n")
    finally:
        _state["last_finished_at"] = datetime.now(timezone.utc).isoformat()
        _state["running"] = False
        _run_lock.release()


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=RUNS_DIR, **kwargs)

    def _send_json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _is_authorized(self) -> bool:
        secret = os.environ.get("TRIGGER_SECRET", "").strip()
        if not secret:
            return True
        auth = self.headers.get("Authorization", "")
        api_key = self.headers.get("X-API-Key", "")
        candidate = auth[7:].strip() if auth.lower().startswith("bearer ") else api_key.strip()
        return hmac.compare_digest(candidate, secret)

    def list_directory(self, path):
        self.send_error(403, "Directory listing disabled")
        return None

    def _resolve_mp4(self, raw_path: str) -> str | None:
        clean_path = urllib.parse.unquote(urllib.parse.urlsplit(raw_path).path)
        norm = posixpath.normpath(clean_path).lstrip("/")
        if not norm.lower().endswith(".mp4"):
            return None
        full_path = os.path.realpath(os.path.join(RUNS_DIR, norm))
        if not full_path.startswith(RUNS_DIR + os.sep):
            return None
        if not os.path.isfile(full_path):
            return None
        return full_path

    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if path == "/health":
            self._send_json(
                200,
                {
                    "status": "ok",
                    "running": _state["running"],
                    "pendingTopics": _count_pending(),
                    "lastStartedAt": _state["last_started_at"],
                    "lastFinishedAt": _state["last_finished_at"],
                    "lastExitCode": _state["last_exit_code"],
                },
            )
            return

        if self._resolve_mp4(path) is None:
            self._send_json(404, {"error": "Not found"})
            return
        super().do_GET()

    def do_HEAD(self):
        path = urllib.parse.urlsplit(self.path).path
        if path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            return
        if self._resolve_mp4(path) is None:
            self.send_response(404)
            self.end_headers()
            return
        super().do_HEAD()

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        if path != "/run":
            self._send_json(404, {"error": "Not found"})
            return

        if not self._is_authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return

        if not _run_lock.acquire(blocking=False):
            self._send_json(409, {"status": "busy", "message": "Pipeline run already in progress"})
            return

        _state["running"] = True
        _state["last_started_at"] = datetime.now(timezone.utc).isoformat()
        threading.Thread(target=_run_pipeline_bg, daemon=True).start()
        self._send_json(202, {"status": "started", "logFile": LOG_FILE})


def main() -> None:
    load_dotenv()
    host = os.environ.get("HOST", "0.0.0.0").strip() or "0.0.0.0"
    port = int(os.environ.get("PORT", "8787"))
    if not os.environ.get("TRIGGER_SECRET", "").strip():
        print("WARNING: TRIGGER_SECRET is not set. POST /run is unauthenticated.", file=sys.stderr)
    print(f"Listening on http://{host}:{port} (serving *.mp4 from {RUNS_DIR})")
    http.server.ThreadingHTTPServer((host, port), Handler).serve_forever()


if __name__ == "__main__":
    main()
