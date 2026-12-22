#!/usr/bin/env python3
"""
Multi-provider LLM client with sensible default model selection.
Supports: gemini, groq, nvidia, opencode, openai, anthropic.
"""
import json
import os
import re
import urllib.error
import urllib.request

OPENAI_COMPATIBLE_URLS = {
    "groq": "https://api.groq.com/openai/v1",
    "nvidia": "https://integrate.api.nvidia.com/v1",
    "opencode": os.environ.get("OPENCODE_BASE_URL", "https://api.opencode.ai/v1"),
    "openai": "https://api.openai.com/v1",
}

DEFAULT_MODELS = {
    "gemini": "gemini-2.5-flash",
    "groq": "llama-3.3-70b-versatile",
    "nvidia": "meta/llama-3.3-70b-instruct",
    "openai": "gpt-4o-mini",
    "anthropic": "claude-3-5-sonnet-latest",
}


def _http_json(url: str, headers: dict, body: dict | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        url, data=data, headers=headers, method="POST" if body is not None else "GET"
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(f"LLM HTTP {exc.code} from {url.split('?')[0]}: {detail}") from exc


def _parse_json_text(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            return json.loads(cleaned[start : end + 1])
        raise


def list_models(provider: str, api_key: str) -> list[str]:
    provider = provider.lower()
    if provider == "gemini":
        data = _http_json(
            f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}",
            headers={},
        )
        return [
            m["name"].replace("models/", "")
            for m in data.get("models", [])
            if "generateContent" in m.get("supportedGenerationMethods", [])
        ]

    if provider in OPENAI_COMPATIBLE_URLS:
        base = OPENAI_COMPATIBLE_URLS[provider].rstrip("/")
        data = _http_json(
            f"{base}/models",
            headers={"Authorization": f"Bearer {api_key}"},
        )
        return sorted(m["id"] for m in data.get("data", []))

    if provider == "anthropic":
        data = _http_json(
            "https://api.anthropic.com/v1/models",
            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
        )
        return [m["id"] for m in data.get("data", [])]

    raise ValueError(f"Unsupported provider: {provider}")


def _pick_model(provider: str, api_key: str) -> str:
    preferred = DEFAULT_MODELS.get(provider)
    if preferred:
        return preferred
    models = list_models(provider, api_key)
    if not models:
        raise RuntimeError(f"No models returned for provider {provider}")
    for candidate in models:
        low = candidate.lower()
        if any(skip in low for skip in ("whisper", "embed", "tts", "dall-e", "guard", "vision", "audio")):
            continue
        return candidate
    return models[0]


def generate_json(prompt: str, provider: str, api_key: str, model: str | None = None) -> dict:
    provider = provider.lower()
    model = (model or "").strip() or _pick_model(provider, api_key)

    if provider == "gemini":
        data = _http_json(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}",
            headers={"Content-Type": "application/json"},
            body={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json"},
            },
        )
        return _parse_json_text(data["candidates"][0]["content"]["parts"][0]["text"])

    if provider in OPENAI_COMPATIBLE_URLS:
        base = OPENAI_COMPATIBLE_URLS[provider].rstrip("/")
        data = _http_json(
            f"{base}/chat/completions",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            body={
                "model": model,
                "messages": [{"role": "user", "content": prompt}],
                "response_format": {"type": "json_object"},
            },
        )
        return _parse_json_text(data["choices"][0]["message"]["content"])

    if provider == "anthropic":
        data = _http_json(
            "https://api.anthropic.com/v1/messages",
            headers={
                "Content-Type": "application/json",
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
            },
            body={
                "model": model,
                "max_tokens": 1500,
                "messages": [{"role": "user", "content": prompt}],
            },
        )
        return _parse_json_text(data["content"][0]["text"])

    raise ValueError(f"Unsupported provider: {provider}")
