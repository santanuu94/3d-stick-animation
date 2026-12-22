#!/usr/bin/env python3
"""Automated quality gate for rendered 1080x1920 YouTube Shorts MP4s."""
import argparse
import json
import re
import subprocess
import sys


def inspect_streams(mp4_path: str) -> dict:
    proc = subprocess.run(
        [
            "ffprobe", "-v", "error", "-show_entries",
            "stream=codec_type,codec_name,width,height,r_frame_rate,duration",
            "-of", "json", mp4_path,
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout)


def measure_audio(mp4_path: str) -> tuple[float, float]:
    proc = subprocess.run(
        ["ffmpeg", "-i", mp4_path, "-af", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True,
        text=True,
        check=True,
    )
    lufs_matches = re.findall(r"I:\s*(-?\d+(?:\.\d+)?)\s*LUFS", proc.stderr)
    peak_matches = re.findall(r"Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS", proc.stderr)
    lufs = float(lufs_matches[-1]) if lufs_matches else -99.0
    peak = float(peak_matches[-1]) if peak_matches else 0.0
    return lufs, peak


def review(mp4_path: str) -> dict:
    issues = []
    info = inspect_streams(mp4_path)
    streams = info.get("streams", [])
    v_streams = [s for s in streams if s.get("codec_type") == "video"]
    a_streams = [s for s in streams if s.get("codec_type") == "audio"]

    if not v_streams:
        issues.append("Missing video stream")
    else:
        v = v_streams[0]
        if v.get("width") != 1080 or v.get("height") != 1920:
            issues.append(f"Expected 1080x1920, got {v.get('width')}x{v.get('height')}")
        dur = float(v.get("duration", 0))
        if dur < 15 or dur > 95:
            issues.append(f"Duration {dur:.1f}s outside 15-95s Shorts range")

    if not a_streams:
        issues.append("Missing audio stream")
    else:
        lufs, peak = measure_audio(mp4_path)
        if lufs < -18.0 or lufs > -11.0:
            issues.append(f"Audio loudness {lufs:.1f} LUFS outside [-18, -11] LUFS")
        if peak >= 0.0:
            issues.append(f"Audio true peak {peak:.1f} dBFS >= 0 dBFS (clipping)")

    return {
        "reviewPassed": len(issues) == 0,
        "issues": issues,
        "summary": "All video, audio, and loudness gates passed." if not issues else "; ".join(issues),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("mp4_path", help="Path to rendered MP4")
    args = parser.parse_args()
    result = review(args.mp4_path)
    print(json.dumps(result, indent=2))
    sys.exit(0 if result["reviewPassed"] else 1)


if __name__ == "__main__":
    main()
