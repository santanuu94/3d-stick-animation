#!/usr/bin/env python3
"""
Upload a rendered MP4 to Cloudflare R2 (10 GB free, 0 egress fees)
and return its public URL for Zapier YouTube Shorts upload.
"""
import argparse
import os
import sys

from env_loader import load_dotenv


def upload_to_r2(local_path: str, object_key: str) -> str:
    account_id = os.environ.get("R2_ACCOUNT_ID", "").strip()
    access_key = os.environ.get("R2_ACCESS_KEY_ID", "").strip()
    secret_key = os.environ.get("R2_SECRET_ACCESS_KEY", "").strip()
    bucket = os.environ.get("R2_BUCKET", "").strip()
    public_base = os.environ.get("R2_PUBLIC_BASE_URL", "").strip().rstrip("/")

    if not all([account_id, access_key, secret_key, bucket, public_base]):
        raise RuntimeError(
            "Missing Cloudflare R2 config. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, "
            "R2_SECRET_ACCESS_KEY, R2_BUCKET, and R2_PUBLIC_BASE_URL."
        )

    import boto3
    from botocore.config import Config

    s3 = boto3.client(
        "s3",
        endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        config=Config(signature_version="s3v4"),
        region_name="auto",
    )
    s3.upload_file(
        local_path,
        bucket,
        object_key,
        ExtraArgs={"ContentType": "video/mp4"},
    )
    return f"{public_base}/{object_key.lstrip('/')}"


def main() -> None:
    load_dotenv()
    parser = argparse.ArgumentParser()
    parser.add_argument("local_path")
    parser.add_argument("object_key")
    args = parser.parse_args()
    url = upload_to_r2(args.local_path, args.object_key)
    print(url)


if __name__ == "__main__":
    main()
