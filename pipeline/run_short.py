#!/usr/bin/env python3
"""
Multi-Agent Stickman-3D YouTube Shorts Orchestrator:
  1. Strategist Agent   -> hook + 145-170w script + YT metadata (multi-gateway LLM failover)
  2. Voice/Timing Agent -> edge-tts (or Kokoro) + exact word timestamps + -14 LUFS normalize
  3. Shot Director Agent-> clause-by-clause film.json (validated + safe deterministic fallback)
  4. Render Agent       -> studio/export.mjs (headless Chromium -> ffmpeg stdin, zero temp PNGs)
  5. QA Reviewer Agent  -> review_video.py (1080x1920, duration, LUFS, peak)
  6. Publisher Agent    -> Cloudflare R2 upload + Zapier YouTube webhook + optional cleanup
"""
import argparse
import asyncio
import csv
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

from env_loader import load_dotenv
from llm_provider import generate_json_with_failover

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PIPELINE_DIR = os.path.dirname(os.path.abspath(__file__))
STUDIO_DIR = os.path.join(BASE_DIR, "studio")
TOPICS_CSV = os.path.join(PIPELINE_DIR, "topics.csv")
OUT_ROOT = os.path.join(BASE_DIR, "out", "runs")

AVAILABLE_SETS = ["cell", "vault", "control", "cross-section", "exterior"]
AVAILABLE_LIGHTING = [
    "day-interior-window", "night-cell-moon", "vault-gold",
    "canteen-spotlight", "fluorescent-institutional", "space-sun",
    "control-room-blue", "night-sleep-blue", "exterior-sunny",
]
AVAILABLE_POSES = [
    "stand", "hand-on-hip", "arms-crossed", "point", "shrug", "wave",
    "facepalm", "shout-with-fist-up", "carry-bag", "dig", "sneak", "hold-phone",
]
AVAILABLE_FACES = ["neutral", "smug", "happy", "shock", "shout", "worried", "suspicious", "angry"]
AVAILABLE_MOVES = ["pushIn", "pullOut", "arcLeft", "arcRight", "revealPullback", "snapZoom", "handheld"]

STRATEGIST_PROMPT = """You are an expert YouTube Shorts Strategist writing for a viral "flat ink stickmen in painted 3D diorama" channel.
Formula: absurd paradox hook (0-4s) -> rule/setup -> skeptic reaction -> action -> weird consequence -> "You see..." pivot -> visual mechanism -> satisfying button ending.
Rules:
- 90 to 135 words (~35-55s spoken at crisp pace).
- Short punchy visual sentences (6-13 words each). Every sentence must show concrete physical action.
- Return ONLY a valid JSON object with exact keys:
{
  "title": "Compelling YouTube Shorts title (max 85 chars)",
  "description": "Short description + hashtags (#Shorts #Stickman #Facts)",
  "tags": ["Shorts", "Animation", "Facts", "Story"],
  "script": "Clean spoken narration text with punctuation."
}
Topic: """

DIRECTOR_PROMPT = """You are a Shot Director for a vertical 1080x1920 3D stickman diorama engine.
Given the spoken script and its total duration ({duration:.2f}s), design a tight shot list covering [0, {duration:.2f}] with NO gaps.
Each shot lasts 1.8 to 3.4 seconds and uses ONLY these valid values:
- sets: {sets}
- lighting: {lighting}
- poses: {poses}
- faces: {faces}
- camera moves: {moves}
- cast IDs: "pip" (yellow bean, hero), "chief" (blue tall guard), "maya" (teal pear, analyst)
Return ONLY valid JSON:
{{
  "shots": [
    {{
      "id": "s01",
      "t0": 0.0,
      "t1": 2.6,
      "set": "cell",
      "setOpts": {{"window": "night", "hole": true, "sign": "NO DIGGING"}},
      "lighting": "night-cell-moon",
      "camera": {{"move": "pushIn", "from": [0, 1.5, 4.3], "to": [0.1, 1.35, 3.6], "lookAt": [0, 1.15, -0.3], "lens": 38}},
      "actors": [{{"id": "pip", "pos": [-0.3, 0, -0.2], "pose": "sneak", "faces": [{{"at": 0.0, "face": "suspicious"}}]}}],
      "fx": [{{"type": "embers", "count": 50}}]
    }}
  ]
}}
Script:
{script}
"""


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


def probe_duration(audio_path: str) -> float:
    proc = subprocess.run(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", audio_path,
        ],
        capture_output=True, text=True, check=True,
    )
    return float(proc.stdout.strip())


def estimate_word_timings(text: str, duration: float) -> list[dict]:
    tokens = [t for t in re.split(r"\s+", text.strip()) if t]
    if not tokens:
        return []
    weights = [max(2, len(re.sub(r"[^A-Za-z0-9]", "", t))) for t in tokens]
    total_w = float(sum(weights))
    words = []
    cur = 0.0
    for tok, w in zip(tokens, weights):
        dt = (w / total_w) * duration
        words.append({"w": tok, "t0": round(cur, 3), "t1": round(cur + dt, 3)})
        cur += dt
    return words


async def _run_edge_tts(text: str, voice: str, out_mp3: str) -> list[dict]:
    import edge_tts

    comm = edge_tts.Communicate(text, voice)
    words = []
    with open(out_mp3, "wb") as fh:
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                fh.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                t0 = chunk["offset"] / 10_000_000.0
                dur = chunk["duration"] / 10_000_000.0
                words.append({"w": chunk["text"], "t0": round(t0, 3), "t1": round(t0 + dur, 3)})
    return words


def _run_gtts(text: str, out_mp3: str) -> None:
    from gtts import gTTS
    lang = os.environ.get("GTTS_LANG", "en").strip() or "en"
    tts = gTTS(text=text, lang=lang, slow=False)
    tts.save(out_mp3)


def _run_espeak(text: str, out_wav: str) -> None:
    subprocess.run(["espeak-ng", "-s", "160", "-w", out_wav, text], check=True)


def voice_agent(script: str, run_dir: str) -> tuple[str, list[dict], float]:
    raw_mp3 = os.path.join(run_dir, "vo_raw.mp3")
    raw_wav = os.path.join(run_dir, "vo_raw.wav")
    norm_wav = os.path.join(run_dir, "vo_norm.wav")
    primary_voice = os.environ.get("EDGE_VOICE", "en-US-AndrewMultilingualNeural").strip()
    tts_engine = os.environ.get("TTS_ENGINE", "edge").strip().lower()

    words: list[dict] = []
    source_audio = ""

    if tts_engine == "kokoro":
        script_file = os.path.join(run_dir, "script.txt")
        with open(script_file, "w", encoding="utf-8") as f:
            f.write(script)
        subprocess.run(
            [sys.executable, os.path.join(PIPELINE_DIR, "voice_pipeline.py"),
             "--text-file", script_file, "--out-dir", run_dir],
            check=True,
        )
        norm_wav = os.path.join(run_dir, "voice.wav")
    else:
        # Tier 1: edge-tts across multiple reliable voices
        edge_voices = [primary_voice, "en-US-GuyNeural", "en-US-AriaNeural"]
        seen = set()
        for v in edge_voices:
            if not v or v in seen:
                continue
            seen.add(v)
            try:
                words = asyncio.run(_run_edge_tts(script, v, raw_mp3))
                if os.path.isfile(raw_mp3) and os.path.getsize(raw_mp3) > 1024:
                    source_audio = raw_mp3
                    print(f"  [Voice] Synthesized via edge-tts ({v})")
                    break
            except Exception as exc:
                print(f"  [Voice] edge-tts ({v}) failed: {str(exc)[:140]}")

        # Tier 2: gTTS (free Google TTS, works reliably on GitHub Actions IPs)
        if not source_audio:
            try:
                _run_gtts(script, raw_mp3)
                if os.path.isfile(raw_mp3) and os.path.getsize(raw_mp3) > 1024:
                    source_audio = raw_mp3
                    words = []
                    print("  [Voice] Fallback succeeded via gTTS")
            except Exception as exc:
                print(f"  [Voice] gTTS failed: {str(exc)[:140]}")

        # Tier 3: offline espeak-ng fallback
        if not source_audio:
            _run_espeak(script, raw_wav)
            source_audio = raw_wav
            words = []
            print("  [Voice] Fallback succeeded via espeak-ng (offline)")

        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error", "-i", source_audio,
                "-af", "highpass=f=70,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=44100",
                "-c:a", "pcm_s16le", norm_wav,
            ],
            check=True,
        )

    duration = probe_duration(norm_wav)
    if not words:
        words = estimate_word_timings(script, duration)
    return norm_wav, words, duration


def fallback_shots(duration: float) -> list[dict]:
    """Deterministic multi-set shot list guaranteeing every film passes visual & pacing rules."""
    combos = [
        ("cell", "night-cell-moon", {"window": "night", "hole": True, "sign": "LIGHTS OUT"}, "embers", "pip", "sneak", "shock"),
        ("cell", "day-interior-window", {"window": "day", "hole": False, "sign": "NO DIGGING"}, "dust", "chief", "point", "angry"),
        ("control", "control-room-blue", {"sign": "SECURITY HUB"}, "sparkles", "maya", "hand-on-hip", "suspicious"),
        ("cross-section", "exterior-sunny", {"leftSign": "START", "rightSign": "VAULT"}, "leaves", None, None, None),
        ("vault", "vault-gold", {"sign": "VAULT 07"}, "sparkles", "pip", "shout-with-fist-up", "happy"),
    ]
    shot_len = 2.6
    shots = []
    t = 0.0
    idx = 0
    while t < duration - 0.1:
        t1 = min(duration, round(t + shot_len, 2))
        s_name, light, opts, fx_t, actor_id, pose, face = combos[idx % len(combos)]
        move = AVAILABLE_MOVES[idx % len(AVAILABLE_MOVES)]
        actors = []
        if actor_id:
            actors.append({
                "id": actor_id,
                "pos": [-0.25 if idx % 2 == 0 else 0.25, 0, -0.25],
                "pose": pose,
                "faces": [{"at": 0.0, "face": face}],
            })
        cam_z = 8.0 if s_name == "cross-section" else 4.35
        shots.append({
            "id": f"s{idx + 1:02d}",
            "t0": round(t, 2),
            "t1": round(t1, 2),
            "set": s_name,
            "setOpts": opts,
            "lighting": light,
            "camera": {
                "move": move,
                "from": [0.35 if idx % 2 == 0 else -0.35, 1.48, cam_z],
                "to": [-0.2 if idx % 2 == 0 else 0.2, 1.38, cam_z - 0.75],
                "lookAt": [0, 1.15, -0.25],
                "lens": 34 if s_name == "cross-section" else 38,
            },
            "actors": actors,
            "fx": [{"type": fx_t, "count": 55}],
        })
        t = t1
        idx += 1
    return shots


def director_agent(script: str, duration: float) -> list[dict]:
    prompt = DIRECTOR_PROMPT.format(
        duration=duration,
        sets=", ".join(AVAILABLE_SETS),
        lighting=", ".join(AVAILABLE_LIGHTING),
        poses=", ".join(AVAILABLE_POSES),
        faces=", ".join(AVAILABLE_FACES),
        moves=", ".join(AVAILABLE_MOVES),
        script=script,
    )
    try:
        data, provider = generate_json_with_failover(prompt, required_keys=("shots",))
        shots = data.get("shots", [])
        if not isinstance(shots, list) or len(shots) < 3:
            raise ValueError("Too few shots returned by Director LLM")
        # Normalize values safely
        cleaned = []
        for i, s in enumerate(shots):
            s_set = s.get("set") if s.get("set") in AVAILABLE_SETS else "cell"
            s_light = s.get("lighting") if s.get("lighting") in AVAILABLE_LIGHTING else "day-interior-window"
            cleaned.append({
                "id": s.get("id") or f"s{i + 1:02d}",
                "t0": float(s.get("t0", 0)),
                "t1": float(s.get("t1", 0)),
                "set": s_set,
                "setOpts": s.get("setOpts") or {},
                "lighting": s_light,
                "camera": s.get("camera") or {"move": "pushIn", "from": [0, 1.5, 4.3], "to": [0, 1.4, 3.6], "lookAt": [0, 1.2, -0.2], "lens": 38},
                "actors": s.get("actors") or [],
                "fx": s.get("fx") or [{"type": "dust", "count": 55}],
            })
        cleaned[0]["t0"] = 0.0
        cleaned[-1]["t1"] = round(duration, 2)
        print(f"  [Director] Planned {len(cleaned)} shots via {provider}")
        return cleaned
    except Exception as exc:
        print(f"  [Director] LLM fallback triggered ({exc}); using deterministic multi-set shot list.")
        return fallback_shots(duration)


def build_default_cast() -> dict:
    return {
        "pip": {"body": "bean", "color": "#f5c518", "hair": "tuft-brown", "extras": ["nametag:PIP"]},
        "chief": {"body": "capsule-tall", "color": "#2f5fd0", "hair": "cap-guard", "extras": ["mustache"]},
        "maya": {"body": "pear", "color": "#2fb5a6", "hair": "side-part-black", "extras": []},
    }


def main() -> None:
    load_dotenv()

    parser = argparse.ArgumentParser()
    parser.add_argument("--topic", default="", help="Override topic instead of reading topics.csv")
    parser.add_argument("--dry-run", action="store_true", help="Skip R2 upload & Zapier webhook")
    parser.add_argument("--keep-temp", action="store_true", help="Do not delete temp audio after success")
    parser.add_argument("--max-frames", type=int, default=0, help="Limit frames for smoke tests")
    args = parser.parse_args()

    rows = load_topics() if os.path.isfile(TOPICS_CSV) else []
    target = None
    if args.topic:
        topic_text = args.topic.strip()
        run_id = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    else:
        target = next((r for r in rows if r.get("status", "").strip().upper() == "PENDING"), None)
        if not target:
            print("No PENDING topics found in topics.csv.")
            return
        topic_text = target["topic"].strip()
        run_id = target["id"].strip()

    run_dir = os.path.join(OUT_ROOT, f"run_{run_id}")
    film_dir = os.path.join(STUDIO_DIR, "films", f"run_{run_id}")
    os.makedirs(run_dir, exist_ok=True)
    os.makedirs(film_dir, exist_ok=True)

    print(f"=== Stickman-3D Short Run #{run_id}: {topic_text} ===")

    try:
        # 1. Strategist Agent (multi-gateway failover)
        meta, llm_used = generate_json_with_failover(
            STRATEGIST_PROMPT + topic_text,
            required_keys=("title", "script"),
        )
        print(f"  [Strategist] Generated script via {llm_used}: {meta['title']}")

        # 2. Voice & Timing Agent
        vo_wav, words, duration = voice_agent(meta["script"], run_dir)
        print(f"  [Voice] Ready ({duration:.2f}s, {len(words)} words)")

        # 3. Shot Director Agent
        shots = director_agent(meta["script"], duration)

        film = {
            "slug": f"run_{run_id}",
            "title": meta["title"],
            "fps": int(os.environ.get("RENDER_FPS", "30")),
            "width": int(os.environ.get("RENDER_WIDTH", "1080")),
            "height": int(os.environ.get("RENDER_HEIGHT", "1920")),
            "words": words,
            "cast": build_default_cast(),
            "shots": shots,
        }
        film_path = os.path.join(film_dir, "film.json")
        with open(film_path, "w", encoding="utf-8") as f:
            json.dump(film, f, ensure_ascii=False, indent=2)

        # 4. Render Agent (streams frames straight into ffmpeg stdin)
        final_mp4 = os.path.join(run_dir, "final.mp4")
        node_bin = shutil.which("node") or "node"
        render_cmd = [
            node_bin, os.path.join(STUDIO_DIR, "export.mjs"),
            "--film", film_path,
            "--audio", vo_wav,
            "--out", final_mp4,
            "--width", str(film["width"]),
            "--height", str(film["height"]),
            "--fps", str(film["fps"]),
            "--crf", os.environ.get("RENDER_CRF", "18"),
        ]
        if args.max_frames > 0:
            render_cmd.extend(["--max-frames", str(args.max_frames)])
        subprocess.run(render_cmd, check=True)

        # 5. QA Reviewer Agent
        rev = subprocess.run(
            [sys.executable, os.path.join(PIPELINE_DIR, "review_video.py"), final_mp4],
            capture_output=True, text=True,
        )
        rev_data = json.loads(rev.stdout)
        if not rev_data.get("reviewPassed"):
            raise RuntimeError(f"QA Review failed: {rev_data.get('summary')}")
        print(f"  [QA] {rev_data['summary']}")

        # 6. Publish Agent (R2 -> Zapier -> YouTube)
        video_url = ""
        if not args.dry_run:
            if os.environ.get("R2_BUCKET") and os.environ.get("R2_PUBLIC_BASE_URL"):
                from r2_upload import upload_to_r2
                video_url = upload_to_r2(final_mp4, f"shorts/run_{run_id}.mp4")
                print(f"  [R2] Uploaded -> {video_url}")
            elif os.environ.get("PUBLIC_BASE_URL"):
                video_url = f"{os.environ['PUBLIC_BASE_URL'].rstrip('/')}/run_{run_id}/final.mp4"

            if video_url:
                tags = meta.get("tags") or ["Shorts", "Animation", "Facts"]
                tags_str = ",".join(str(t) for t in tags) if isinstance(tags, list) else str(tags)
                subprocess.run(
                    [
                        sys.executable, os.path.join(PIPELINE_DIR, "trigger_zapier.py"),
                        "--title", meta["title"],
                        "--description", meta.get("description", ""),
                        "--tags", tags_str,
                        "--privacy", os.environ.get("YOUTUBE_PRIVACY", "private"),
                        "--video-url", video_url,
                        "--review-passed",
                        "--review-summary", rev_data["summary"],
                    ],
                    check=True,
                )
                print("  [Zapier] Webhook triggered successfully!")

        # Cleanup heavy temp audio files
        if not args.keep_temp:
            for tmp in ("vo_raw.mp3", "vo_norm.wav"):
                tp = os.path.join(run_dir, tmp)
                if os.path.exists(tp):
                    os.remove(tp)

        if target is not None:
            target["status"] = "PUBLISHED" if (video_url and not args.dry_run) else "READY"
            target["title"] = meta["title"]
            target["video_path"] = final_mp4
            target["notes"] = f"LLM={llm_used}; {rev_data['summary']}"
            target["updated_at"] = datetime.now(timezone.utc).isoformat()
            save_topics(rows)

    except Exception as exc:
        if target is not None:
            target["status"] = "FAILED"
            target["notes"] = str(exc)[:300]
            target["updated_at"] = datetime.now(timezone.utc).isoformat()
            save_topics(rows)
        raise


if __name__ == "__main__":
    main()
