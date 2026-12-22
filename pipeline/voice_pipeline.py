#!/usr/bin/env python3
"""Generate Hindi voiceover with Kokoro TTS and clean/normalize it to -14 LUFS for YouTube Shorts."""
import argparse
import os
import re
import subprocess
import sys
import numpy as np
import soundfile as sf
from kokoro import KPipeline


def measure_lufs(wav_path: str) -> float:
    proc = subprocess.run(
        ["ffmpeg", "-i", wav_path, "-af", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True,
        text=True,
        check=True,
    )
    matches = re.findall(r"I:\s*(-?\d+(?:\.\d+)?)\s*LUFS", proc.stderr)
    if not matches:
        raise RuntimeError("Could not parse integrated LUFS from ffmpeg output")
    return float(matches[-1])


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text-file", required=True, help="Path to Hindi/Hinglish script text")
    parser.add_argument("--out-dir", required=True, help="Output directory for raw and cleaned audio")
    parser.add_argument("--voice", default="hf_alpha", help="Kokoro Hindi voice (e.g., hf_alpha, hf_beta, hm_omega, hm_psi)")
    parser.add_argument("--target-lufs", type=float, default=-14.0, help="Target LUFS (-14 for YouTube)")
    args = parser.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    with open(args.text_file, "r", encoding="utf-8") as f:
        text = f.read().strip()

    pipeline = KPipeline(lang_code="h", repo_id="hexgrad/Kokoro-82M")
    chunks = []
    for _, _, audio in pipeline(text, voice=args.voice):
        chunks.append(audio)
    if not chunks:
        raise RuntimeError("Kokoro returned no audio")

    raw_wav = os.path.join(args.out_dir, "voice_raw.wav")
    trimmed_wav = os.path.join(args.out_dir, "voice_trimmed.wav")
    clean_wav = os.path.join(args.out_dir, "voice.wav")
    clean_mp3 = os.path.join(args.out_dir, "voice_clean.mp3")

    sf.write(raw_wav, np.concatenate(chunks), 24000)

    trim_script = os.path.join(os.path.dirname(__file__), "trim.py")
    subprocess.run([sys.executable, "-I", trim_script, raw_wav, trimmed_wav, "-50", "0.3", "0.22"], check=True)

    current_i = measure_lufs(trimmed_wav)
    gain = (args.target_lufs - current_i) + 0.2

    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-i", trimmed_wav,
            "-af", f"highpass=f=70,volume={gain:.2f}dB,alimiter=limit=0.79:attack=5:release=50:level=disabled,aresample=44100",
            "-c:a", "pcm_s16le", clean_wav,
        ],
        check=True,
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-i", clean_wav,
            "-c:a", "libmp3lame", "-q:a", "2", clean_mp3,
        ],
        check=True,
    )

    final_i = measure_lufs(clean_wav)
    print(f"Generated {clean_wav} and {clean_mp3} (LUFS: {final_i:.1f})")


if __name__ == "__main__":
    main()
