#!/usr/bin/env python3
"""
Unattended YouTube Shorts Pipeline:
1. Reads next PENDING topic from topics.csv (locked + atomic writes)
2. Generates Hinglish script + YouTube metadata via configured LLM API
3. Generates Hindi voiceover with Kokoro TTS + cleans/normalizes to -14 LUFS
4. Renders 1080x1920 3D stick-figure Short with Remotion + Three.js
5. Runs automated quality review (review_video.py)
6. Triggers Zapier YouTube Shorts Auto-Publisher webhook (if PUBLIC_BASE_URL is set)
7. Marks topic as PUBLISHED, READY, or FAILED in topics.csv
"""
import argparse
import csv
import json
import os
import shutil
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from datetime import datetime, timezone

from env_loader import load_dotenv
from llm_provider import generate_json

try:
    import fcntl
except ImportError:  # Windows fallback
    fcntl = None

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIPELINE_DIR = os.path.dirname(os.path.abspath(__file__))
TOPICS_CSV = os.path.join(PIPELINE_DIR, "topics.csv")
LOCK_FILE = os.path.join(PIPELINE_DIR, ".pipeline.lock")
OUT_ROOT = os.path.join(BASE_DIR, "out", "runs")

STRATEGIST_PROMPT = """You are an expert YouTube Shorts Strategist & Hinglish Scriptwriter.
Given the topic below, write a 45-70 second faceless YouTube Short script in natural conversational Hinglish (Devanagari script with common English loanwords in English).
Requirements:
- Powerful curiosity hook in the very first line.
- High retention, short punchy sentences, no fluff, factually accurate.
- Strong memorable ending.
Return ONLY valid JSON with these exact keys:
{
  "title": "Compelling YouTube Shorts title (max 90 chars)",
  "description": "YouTube description with hashtags (#Shorts #HindiShorts)",
  "tags": ["Shorts", "Hindi", "Facts", "..."],
  "script_devanagari": "Clean spoken Hinglish lines for Kokoro Hindi TTS"
}
Topic: """


@contextmanager
def pipeline_lock():
    """Prevent overlapping pipeline runs (cron + HTTP trigger) on the VM."""
    os.makedirs(PIPELINE_DIR, exist_ok=True)
    with open(LOCK_FILE, "a+", encoding="utf-8") as fh:
        if fcntl is not None:
            try:
                fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError as exc:
                raise RuntimeError("Another pipeline run is already in progress.") from exc
        try:
            yield
        finally:
            if fcntl is not None:
                fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def call_llm(topic: str) -> dict:
    prompt = STRATEGIST_PROMPT + topic
    provider = os.environ.get("LLM_PROVIDER", "").lower().strip()
    model = os.environ.get("LLM_MODEL", "").strip() or None
    key_map = {
        "gemini": os.environ.get("GEMINI_API_KEY"),
        "groq": os.environ.get("GROQ_API_KEY"),
        "nvidia": os.environ.get("NVIDIA_API_KEY"),
        "opencode": os.environ.get("OPENCODE_API_KEY"),
        "openai": os.environ.get("OPENAI_API_KEY"),
        "anthropic": os.environ.get("ANTHROPIC_API_KEY"),
    }
    if provider and key_map.get(provider):
        return generate_json(prompt, provider, key_map[provider], model)
    for p, k in key_map.items():
        if k:
            return generate_json(prompt, p, k, model)
    raise RuntimeError(
        "Set an LLM API key (GEMINI_API_KEY, GROQ_API_KEY, NVIDIA_API_KEY, "
        "OPENCODE_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY)."
    )


def load_topics() -> list[dict]:
    with open(TOPICS_CSV, "r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def save_topics(rows: list[dict]) -> None:
    fieldnames = ["id", "topic", "status", "title", "video_path", "updated_at", "notes"]
    fd, tmp_path = tempfile.mkstemp(prefix="topics_", suffix=".csv", dir=PIPELINE_DIR)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(rows)
        os.replace(tmp_path, TOPICS_CSV)
    except Exception:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise


def build_remotion_cmd(out_mp4: str) -> list[str]:
    npx_bin = shutil.which("npx") or "npx"
    comp = os.environ.get("REMOTION_COMP", "Video").strip() or "Video"
    concurrency = os.environ.get("REMOTION_CONCURRENCY", "1").strip() or "1"
    gl_mode = os.environ.get("REMOTION_GL", "").strip()
    cmd = [
        npx_bin, "remotion", "render", "src/index.ts", comp, out_mp4,
        "--codec", "h264",
        f"--concurrency={concurrency}",
    ]
    if gl_mode:
        cmd.append(f"--gl={gl_mode}")
    return cmd


def main() -> None:
    load_dotenv()

    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--public-base-url",
        default=os.environ.get("PUBLIC_BASE_URL", ""),
        help="Public base URL where out/runs/run_<id>/final.mp4 is served for Zapier upload",
    )
    parser.add_argument("--topic-id", default="", help="Optional specific topic id from topics.csv")
    parser.add_argument("--dry-run", action="store_true", help="Skip Zapier upload")
    args = parser.parse_args()

    py = sys.executable

    with pipeline_lock():
        rows = load_topics()
        if args.topic_id:
            target = next((r for r in rows if r["id"].strip() == args.topic_id.strip()), None)
        else:
            target = next((r for r in rows if r["status"].strip().upper() == "PENDING"), None)

        if not target:
            print("No matching PENDING topics found in topics.csv.")
            return

        run_id = target["id"].strip()
        run_dir = os.path.join(OUT_ROOT, f"run_{run_id}")
        os.makedirs(run_dir, exist_ok=True)
        print(f"[{datetime.now(timezone.utc).isoformat()}] Processing topic #{run_id}: {target['topic']}")

        target["status"] = "RUNNING"
        target["updated_at"] = datetime.now(timezone.utc).isoformat()
        save_topics(rows)

        try:
            meta = call_llm(target["topic"])
            script_text = meta.get("script_devanagari", "").strip()
            if not script_text:
                raise RuntimeError("LLM response missing non-empty 'script_devanagari'")
            script_path = os.path.join(run_dir, "script.txt")
            with open(script_path, "w", encoding="utf-8") as f:
                f.write(script_text)

            with open(os.path.join(run_dir, "metadata.json"), "w", encoding="utf-8") as f:
                json.dump(meta, f, ensure_ascii=False, indent=2)

            # 1. Kokoro Hindi TTS + voice-cleanup (-14 LUFS)
            voice = os.environ.get("KOKORO_VOICE", "hf_alpha").strip() or "hf_alpha"
            subprocess.run(
                [
                    py, os.path.join(PIPELINE_DIR, "voice_pipeline.py"),
                    "--text-file", script_path,
                    "--out-dir", run_dir,
                    "--voice", voice,
                ],
                check=True,
            )

            # 2. Render Remotion + Three.js video (Video = 1080x1920 by default)
            raw_mp4 = os.path.join(run_dir, "video_raw.mp4")
            final_mp4 = os.path.join(run_dir, "final.mp4")
            render_env = os.environ.copy()
            render_env.setdefault("VIDEO", "01_example")
            render_env.setdefault("REMOTION_LOOK", "lite")
            subprocess.run(
                build_remotion_cmd(raw_mp4),
                cwd=BASE_DIR,
                env=render_env,
                check=True,
            )

            # 3. Mux cleaned voiceover onto rendered video
            clean_wav = os.path.join(run_dir, "voice.wav")
            subprocess.run(
                [
                    "ffmpeg", "-y", "-loglevel", "error",
                    "-i", raw_mp4, "-i", clean_wav,
                    "-map", "0:v", "-map", "1:a",
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                    "-shortest", final_mp4,
                ],
                check=True,
            )

            # 4. Automated quality review
            review_proc = subprocess.run(
                [py, os.path.join(PIPELINE_DIR, "review_video.py"), final_mp4],
                capture_output=True,
                text=True,
            )
            try:
                review_data = json.loads(review_proc.stdout)
            except json.JSONDecodeError as exc:
                raise RuntimeError(
                    f"review_video.py exited {review_proc.returncode}: "
                    f"{review_proc.stderr.strip() or review_proc.stdout.strip()}"
                ) from exc

            if not review_data.get("reviewPassed"):
                raise RuntimeError(f"Review failed: {review_data.get('summary', 'unknown error')}")

            # 5. Trigger Zapier YouTube upload if public URL is configured
            public_base_url = args.public_base_url.strip()
            should_publish = bool(public_base_url) and not args.dry_run
            if should_publish:
                video_url = f"{public_base_url.rstrip('/')}/run_{run_id}/final.mp4"
                privacy = os.environ.get("YOUTUBE_PRIVACY", "private").strip() or "private"
                tags = meta.get("tags") or ["Shorts", "Hindi", "Facts"]
                if isinstance(tags, list):
                    tags_str = ",".join(str(t) for t in tags)
                else:
                    tags_str = str(tags)
                subprocess.run(
                    [
                        py, os.path.join(PIPELINE_DIR, "trigger_zapier.py"),
                        "--title", meta["title"],
                        "--description", meta.get("description", ""),
                        "--tags", tags_str,
                        "--privacy", privacy,
                        "--video-url", video_url,
                        "--review-passed",
                        "--review-summary", review_data.get("summary", ""),
                    ],
                    check=True,
                )

            target["status"] = "PUBLISHED" if should_publish else "READY"
            target["title"] = meta["title"]
            target["video_path"] = final_mp4
            target["notes"] = review_data.get("summary", "")
            print(f"Completed topic #{run_id} -> {target['status']} ({final_mp4})")
        except Exception as exc:
            target["status"] = "FAILED"
            target["notes"] = str(exc)[:300]
            raise
        finally:
            target["updated_at"] = datetime.now(timezone.utc).isoformat()
            save_topics(rows)


if __name__ == "__main__":
    main()
