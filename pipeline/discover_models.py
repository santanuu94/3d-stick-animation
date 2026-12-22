#!/usr/bin/env python3
"""
Discover and test available LLM models using configured API key(s)
(from environment variables / GitHub Secrets / .env).
Outputs a JSON report and an optional GitHub Actions Markdown summary table.
"""
import argparse
import json
import os
from datetime import datetime, timezone

from env_loader import load_dotenv
from llm_provider import candidate_models, is_text_chat_model, list_models, test_model

KEY_ENV_MAP = {
    "gemini": "GEMINI_API_KEY",
    "groq": "GROQ_API_KEY",
    "nvidia": "NVIDIA_API_KEY",
    "opencode": "OPENCODE_API_KEY",
    "openai": "OPENAI_API_KEY",
    "anthropic": "ANTHROPIC_API_KEY",
    "NaraRouter": "NARAROUTER_API_KEY",
}


def build_markdown(report: dict) -> str:
    lines = ["# LLM Model Discovery Report", ""]
    lines.append(f"Generated at `{report['generated_at']}`")
    lines.append("")

    for entry in report["providers"]:
        prov = entry["provider"]
        lines.append(f"## Provider: `{prov}`")
        if entry.get("error"):
            lines.append(f"> Error listing models: `{entry['error']}`")
            lines.append("")
            continue

        lines.append(
            f"- Total models returned: **{entry['total_models']}** "
            f"(text/chat candidates: **{entry['chat_models_count']}**)"
        )
        if entry.get("recommended"):
            lines.append(f"- Recommended working model: **`{entry['recommended']}`**")
        lines.append("")

        if entry["tested"]:
            lines.append("| Status | Model ID | Latency | Details |")
            lines.append("| --- | --- | --- | --- |")
            for t in entry["tested"]:
                badge = "PASS" if t["ok"] else "FAIL"
                err = (t["error"] or "Valid JSON").replace("|", "/").replace("\n", " ")[:120]
                lines.append(f"| {badge} | `{t['model']}` | {t['latency_ms']} ms | {err} |")
            lines.append("")

        if entry.get("recommended"):
            lines.append("Set these in **Repo Settings -> Secrets and variables -> Actions -> Variables**:")
            lines.append(f"- `LLM_PROVIDER` = `{prov}`")
            lines.append(f"- `LLM_MODEL` = `{entry['recommended']}`")
            lines.append("")

    return "\n".join(lines)


def main() -> None:
    load_dotenv()

    parser = argparse.ArgumentParser()
    parser.add_argument("--provider", default="", help="Optional single provider filter")
    parser.add_argument("--max-test", type=int, default=8, help="Max candidate models to probe per provider")
    parser.add_argument("--out", default="out/models_report.json", help="Output JSON report path")
    parser.add_argument("--skip-test", action="store_true", help="Only list models, do not probe")
    args = parser.parse_args()

    wanted = args.provider.strip().lower()
    targets = [(p, env_name) for p, env_name in KEY_ENV_MAP.items() if not wanted or p == wanted]

    providers_report = []
    for prov, env_name in targets:
        api_key = os.environ.get(env_name, "").strip()
        if not api_key:
            continue

        print(f"Discovering models for {prov} (using {env_name})...", flush=True)
        entry = {
            "provider": prov,
            "total_models": 0,
            "chat_models_count": 0,
            "all_models": [],
            "chat_models": [],
            "tested": [],
            "recommended": None,
            "error": "",
        }
        try:
            all_models = list_models(prov, api_key)
            chat_models = [m for m in all_models if is_text_chat_model(m)]
            entry["total_models"] = len(all_models)
            entry["chat_models_count"] = len(chat_models)
            entry["all_models"] = all_models
            entry["chat_models"] = chat_models
            print(f"  Found {len(all_models)} models ({len(chat_models)} text/chat candidates).", flush=True)

            if not args.skip_test:
                preferred = os.environ.get("LLM_MODEL", "").strip() or None
                to_test = candidate_models(prov, api_key, preferred=preferred, limit=args.max_test)
                for m in to_test:
                    print(f"  Testing {m}...", flush=True)
                    result = test_model(prov, api_key, m, timeout=25)
                    entry["tested"].append(result)
                    status = "PASS" if result["ok"] else "FAIL"
                    print(f"    {status} ({result['latency_ms']} ms) {result['error']}", flush=True)

                working = [t for t in entry["tested"] if t["ok"]]
                if working:
                    working.sort(key=lambda x: x["latency_ms"])
                    entry["recommended"] = working[0]["model"]
        except Exception as exc:
            entry["error"] = str(exc)[:400]
            print(f"  ERROR: {entry['error']}", flush=True)

        providers_report.append(entry)

    if not providers_report:
        raise RuntimeError(
            "No matching LLM API keys found in environment. Set GEMINI_API_KEY, GROQ_API_KEY, "
            "NVIDIA_API_KEY, OPENCODE_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY."
        )

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "providers": providers_report,
    }

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    print(f"Saved report to {args.out}")

    summary_path = os.environ.get("GITHUB_STEP_SUMMARY", "").strip()
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as f:
            f.write(build_markdown(report) + "\n")


if __name__ == "__main__":
    main()
