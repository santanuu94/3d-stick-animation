#!/usr/bin/env python3
"""
Prepare step for parallel GitHub Actions rendering:
1. Picks the next PENDING topic (or --topic-id) from pipeline/topics.csv
2. Generates Hinglish script + YouTube metadata via llm_provider (auto-fallback)
3. Generates Hindi voiceover with Kokoro TTS + cleans/normalizes to -14 LUFS
4. Computes total Remotion frames and splits them into N parallel shard ranges
5. Writes plan.json (and sets GITHUB_OUTPUT variables if running in Actions)
"""
import argparse
import csv
import json
import math
import os
import re
import subprocess
import sys
from datetime import datetime, timezone

from env_loader import load_dotenv
from llm_provider import generate_json

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIPELINE_DIR = os.path.dirname(os.path.abspath(__file__))
TOPICS_CSV = os.path.join(PIPELINE_DIR, "topics.csv")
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


def get_story_total_frames(video_id: str) -> int:
    """Read OLD_TOTAL from src/videos/<video_id>/timeline.ts as a fast zero-browser fallback."""
    timeline_path = os.path.join(BASE_DIR, "src", "videos", video_id, "timeline.ts")
    if not os.path.isfile(timeline_path):
        raise FileNotFoundError(f"Missing timeline file: {timeline_path}")
    with open(timeline_path, "r", encoding="utf-8") as f:
        content = f.read()
    m = re.search(r"export\s+const\s+OLD_TOTAL\s*=\s*(\d+)", content)
    if not m:
        raise RuntimeError(f"Could not find OLD_TOTAL in {timeline_path}")
    return int(m.group(1))


def compute_shards(total_frames: int, requested_shards: int) -> list[dict]:
    if total_frames <= 0:
        raise ValueError(f"Invalid total_frames: {total_frames}")
    n = max(1, min(requested_shards, total_frames))
    chunk = math.ceil(total_frames / n)
    shards = []
    for i in range(n):
        start = i * chunk
        if start >= total_frames:
            break
        end = min(total_frames - 1, (i + 1) * chunk - 1)
        shards.append({"index": i, "start": start, "end": end})
    return shards


def set_gh_output(key: str, value: str) -> None:
    out_path = os.environ.get("GITHUB_OUTPUT", "").strip()
    if out_path:
        with open(out_path, "a", encoding="utf-8") as f:
            f.write(f"{key}={value}\n")


def main() -> None:
    load_dotenv()

    parser = argparse.ArgumentParser()
    parser.add_argument("--topic-id", default="", help="Optional specific topic ID")
    parser.add_argument("--shards", type=int, default=int(os.environ.get("RENDER_SHARDS", "4")))
    parser.add_argument("--skip-tts", action="store_true", help="Skip Kokoro TTS (for local testing)")
    args = parser.parse_args()

    with open(TOPICS_CSV, "r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))

    if args.topic_id.strip():
        target = next((r for r in rows if r["id"].strip() == args.topic_id.strip()), None)
    else:
        target = next((r for r in rows if r["status"].strip().upper() == "PENDING"), None)

    if not target:
        print("No PENDING topics found in pipeline/topics.csv.")
        set_gh_output("has_topic", "false")
        return

    run_id = target["id"].strip()
    topic = target["topic"].strip()
    video_id = os.environ.get("VIDEO", "01_example").strip() or "01_example"
    total_frames = get_story_total_frames(video_id)
    shards = compute_shards(total_frames, args.shards)

    run_dir = os.path.join(OUT_ROOT, f"run_{run_id}")
    os.makedirs(run_dir, exist_ok=True)
    print(f"Prepared topic #{run_id}: {topic} | video={video_id} | frames={total_frames} | shards={len(shards)}")

    meta = call_llm(topic)
    script_text = meta.get("script_devanagari", "").strip()
    if not script_text:
        raise RuntimeError("LLM response missing non-empty 'script_devanagari'")

    script_path = os.path.join(run_dir, "script.txt")
    with open(script_path, "w", encoding="utf-8") as f:
        f.write(script_text)

    with open(os.path.join(run_dir, "metadata.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)

    if not args.skip_tts:
        voice = os.environ.get("KOKORO_VOICE", "hf_alpha").strip() or "hf_alpha"
        subprocess.run(
            [
                sys.executable,
                os.path.join(PIPELINE_DIR, "voice_pipeline.py"),
                "--text-file", script_path,
                "--out-dir", run_dir,
                "--voice", voice,
            ],
            check=True,
        )

    plan = {
        "run_id": run_id,
        "topic": topic,
        "video_id": video_id,
        "total_frames": total_frames,
        "shards": shards,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    with open(os.path.join(run_dir, "plan.json"), "w", encoding="utf-8") as f:
        json.dump(plan, f, indent=2)

    set_gh_output("has_topic", "true")
    set_gh_output("run_id", run_id)
    set_gh_output("run_dir", run_dir)
    set_gh_output("total_frames", str(total_frames))
    set_gh_output("shards_json", json.dumps(shards))


if __name__ == "__main__":
    main()
