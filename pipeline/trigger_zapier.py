#!/usr/bin/env python3
"""Trigger the published Zapier YouTube Shorts Auto-Publisher webhook."""
import argparse
import json
import os
import urllib.request

from env_loader import load_dotenv

DEFAULT_WEBHOOK_URL = "https://hooks.zapier.com/hooks/catch/29892246/iMGYveMyeOtE7wf4/"


def main() -> None:
    load_dotenv()
    webhook_url = os.environ.get("ZAPIER_WEBHOOK_URL", DEFAULT_WEBHOOK_URL).strip()
    if not webhook_url:
        raise RuntimeError("ZAPIER_WEBHOOK_URL is not set.")

    parser = argparse.ArgumentParser()
    parser.add_argument("--title", required=True)
    parser.add_argument("--video-url", required=True, help="Publicly accessible MP4 URL for YouTube upload")
    parser.add_argument("--description", default="")
    parser.add_argument("--tags", default="Shorts,Hindi,Animation,Facts")
    parser.add_argument("--privacy", default="private", choices=["private", "unlisted", "public"])
    parser.add_argument("--review-passed", action="store_true")
    parser.add_argument("--review-summary", default="Automated quality gates passed.")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    payload = {
        "title": args.title,
        "description": args.description or f"{args.title}\n\n#Shorts #HindiShorts",
        "videoUrl": args.video_url,
        "tags": [t.strip() for t in args.tags.split(",") if t.strip()],
        "privacyStatus": args.privacy,
        "reviewPassed": args.review_passed,
        "reviewSummary": args.review_summary,
        "dryRun": args.dry_run,
    }

    req = urllib.request.Request(
        webhook_url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        print(resp.status, resp.read().decode("utf-8"))


if __name__ == "__main__":
    main()
