#!/usr/bin/env python3
"""
Multi-provider LLM client with dynamic model discovery and smart auto-fallback.
Supports: gemini, groq, nvidia, opencode, openai, anthropic.
"""
import json
import os
import re
import time
import urllib.error
import urllib.request

OPENAI_COMPATIBLE_URLS = {
    "groq": "https://api.groq.com/openai/v1",
    "nvidia": "https://integrate.api.nvidia.com/v1",
    "opencode": os.environ.get("OPENCODE_BASE_URL", "https://api.opencode.ai/v1"),
    "openai": "https://api.openai.com/v1",
}

DEFAULT_MODELS = {
    "gemini": [
        "gemini-2.5-flash",
        "gemini-2.0-flash",
        "gemini-1.5-flash",
        "gemini-2.5-pro",
    ],
    "groq": [
        "llama-3.3-70b-versatile",
        "llama-3.1-8b-instant",
        "mixtral-8x7b-32768",
    ],
    "nvidia": [
        "meta/llama-3.3-70b-instruct",
        "meta/llama-3.1-70b-instruct",
        "meta/llama-3.1-8b-instruct",
        "deepseek-ai/deepseek-r1",
    ],
    "openai": [
        "gpt-4o-mini",
        "gpt-4.1-mini",
        "gpt-4o",
    ],
    "anthropic": [
        "claude-3-5-sonnet-latest",
        "claude-3-7-sonnet-latest",
        "claude-3-5-haiku-latest",
    ],
}

SKIP_KEYWORDS = (
    "whisper",
    "embed",
    "embedding",
    "tts",
    "dall-e",
    "guard",
    "moderation",
    "audio",
    "realtime",
    "transcribe",
    "speech",
    "imagen",
    "veo",
    "sora",
    "bge",
    "rerank",
    "clip",
    "nv-embed",
    "neva",
    "kosmos",
    "deplot",
    "paligemma",
    "vila",
    "reward",
    "parse",
    "ocr",
    "aqa",
)


def _http_json(url: str, headers: dict, body: dict | None = None, timeout: int = 90) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        url, data=data, headers=headers, method="POST" if body is not None else "GET"
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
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


def is_text_chat_model(model_id: str) -> bool:
    low = model_id.lower()
    return not any(skip in low for skip in SKIP_KEYWORDS)


def list_models(provider: str, api_key: str) -> list[str]:
    provider = provider.lower()
    if provider == "gemini":
        data = _http_json(
            f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}",
            headers={},
            timeout=30,
        )
        return sorted(
            m["name"].replace("models/", "")
            for m in data.get("models", [])
            if "generateContent" in m.get("supportedGenerationMethods", [])
        )

    if provider in OPENAI_COMPATIBLE_URLS:
        base = OPENAI_COMPATIBLE_URLS[provider].rstrip("/")
        data = _http_json(
            f"{base}/models",
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=30,
        )
        return sorted(m["id"] for m in data.get("data", []) if m.get("id"))

    if provider == "anthropic":
        data = _http_json(
            "https://api.anthropic.com/v1/models",
            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
            timeout=30,
        )
        return sorted(m["id"] for m in data.get("data", []) if m.get("id"))

    raise ValueError(f"Unsupported provider: {provider}")


def _call_single_model(prompt: str, provider: str, api_key: str, model: str, timeout: int = 90) -> dict:
    if provider == "gemini":
        data = _http_json(
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}",
            headers={"Content-Type": "application/json"},
            body={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json"},
            },
            timeout=timeout,
        )
        return _parse_json_text(data["candidates"][0]["content"]["parts"][0]["text"])

    if provider in OPENAI_COMPATIBLE_URLS:
        base = OPENAI_COMPATIBLE_URLS[provider].rstrip("/")
        body = {
            "model": model,
            "messages": [{"role": "user", "content": prompt}],
            "response_format": {"type": "json_object"},
        }
        try:
            data = _http_json(
                f"{base}/chat/completions",
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {api_key}",
                },
                body=body,
                timeout=timeout,
            )
        except RuntimeError as exc:
            # Some router models reject response_format=json_object; retry plain prompt once.
            if "response_format" in str(exc).lower() or "400" in str(exc):
                body.pop("response_format", None)
                data = _http_json(
                    f"{base}/chat/completions",
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {api_key}",
                    },
                    body=body,
                    timeout=timeout,
                )
            else:
                raise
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
            timeout=timeout,
        )
        return _parse_json_text(data["content"][0]["text"])

    raise ValueError(f"Unsupported provider: {provider}")


def test_model(provider: str, api_key: str, model: str, timeout: int = 25) -> dict:
    """Quickly verify whether a model responds with valid JSON."""
    t0 = time.monotonic()
    try:
        res = _call_single_model(
            'Return ONLY valid JSON: {"ok": true, "title": "test"}',
            provider.lower(),
            api_key,
            model,
            timeout=timeout,
        )
        ms = int((time.monotonic() - t0) * 1000)
        ok = isinstance(res, dict) and bool(res)
        return {"model": model, "ok": ok, "latency_ms": ms, "error": "" if ok else "Empty JSON"}
    except Exception as exc:
        ms = int((time.monotonic() - t0) * 1000)
        return {"model": model, "ok": False, "latency_ms": ms, "error": str(exc)[:220]}


def candidate_models(provider: str, api_key: str, preferred: str | None = None, limit: int = 6) -> list[str]:
    seen: list[str] = []

    def add(m: str | None) -> None:
        if m and m.strip() and m.strip() not in seen:
            seen.append(m.strip())

    add(preferred)
    for m in DEFAULT_MODELS.get(provider, []):
        add(m)

    try:
        discovered = [m for m in list_models(provider, api_key) if is_text_chat_model(m)]
        # Prefer instruct/chat/flash/70b models first for scriptwriting quality
        discovered.sort(
            key=lambda m: (
                0 if any(k in m.lower() for k in ("flash", "instruct", "versatile", "sonnet", "gpt-4o-mini")) else 1,
                m,
            )
        )
        for m in discovered:
            add(m)
    except Exception:
        pass

    return seen[:limit]


def generate_json(prompt: str, provider: str, api_key: str, model: str | None = None) -> dict:
    provider = provider.lower()
    candidates = candidate_models(provider, api_key, preferred=model, limit=8)
    if not candidates:
        raise RuntimeError(f"No usable models found for provider {provider}")

    errors = []
    for cand in candidates:
        try:
            print(f"[llm] Trying {provider} model: {cand}", flush=True)
            return _call_single_model(prompt, provider, api_key, cand)
        except Exception as exc:
            msg = str(exc)[:240]
            print(f"[llm] Model {cand} failed: {msg}", flush=True)
            errors.append(f"{cand}: {msg}")

    raise RuntimeError(f"All {provider} models failed:\n" + "\n".join(errors))
