#!/usr/bin/env python3
"""
Resilient multi-gateway LLM router with automatic failover & cooldown tracking.
Supports native Gemini / Anthropic plus any OpenAI-compatible proxy or provider:
  gemini, groq, nvidia, openrouter, nararouter, omnirouter, opencode, agnes, openai, custom.

Env vars per provider <P> (uppercase):
  <P>_API_KEY   - required to enable provider
  <P>_BASE_URL  - optional override (required for custom proxies if no default)
  <P>_MODEL     - optional model override
Ordered chain:
  LLM_CHAIN=gemini,nvidia,groq,nararouter,omnirouter,opencode,agnes,openrouter,openai,anthropic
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
    "openrouter": "https://openrouter.ai/api/v1",
    "nararouter": "https://api.nararouter.com/v1",
    "omnirouter": "https://api.omnirouter.ai/v1",
    "opencode": "https://api.opencode.ai/v1",
    "agnes": "https://api.agnes.ai/v1",
    "openai": "https://api.openai.com/v1",
}

DEFAULT_MODELS = {
    "gemini": "gemini-3.5-flash-lite",
    "groq": "llama-3.3-70b-versatile",
    "openrouter": "google/gemini-2.5-flash",
    "openai": "gpt-4o-mini",
}

DEFAULT_CHAIN = [
    "gemini",
    "nvidia",
    "groq",
    "openrouter",
    "nararouter",
    "omnirouter",
    "opencode",
    "agnes",
    "openai",
    "anthropic",
]

# In-process cooldown map so a rate-limited/down gateway is skipped during the same run.
_COOLDOWNS: dict[str, float] = {}


def _env_key(provider: str, suffix: str) -> str:
    return os.environ.get(f"{provider.upper()}_{suffix}", "").strip()


def _base_url(provider: str) -> str:
    return (_env_key(provider, "BASE_URL") or OPENAI_COMPATIBLE_URLS.get(provider, "")).rstrip("/")


def _http_json(url: str, headers: dict, body: dict | None = None, timeout: int = 90) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    merged_headers = {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept": "application/json",
        **headers,
    }
    req = urllib.request.Request(
        url,
        data=data,
        headers=merged_headers,
        method="POST" if body is not None else "GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(f"HTTP {exc.code} from {url.split('?')[0]}: {detail}") from exc


def _parse_json_text(text: str) -> dict:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned).strip()
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start == -1 or end <= start:
            raise
        parsed = json.loads(cleaned[start : end + 1])
    if not isinstance(parsed, dict):
        raise ValueError("LLM did not return a JSON object")
    return parsed


def list_models(provider: str, api_key: str) -> list[str]:
    provider = provider.lower().strip()
    if provider == "gemini":
        data = _http_json(
            f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}",
            headers={},
            timeout=30,
        )
        return [
            m["name"].replace("models/", "")
            for m in data.get("models", [])
            if "generateContent" in m.get("supportedGenerationMethods", [])
        ]

    base = _base_url(provider)
    if base and provider != "anthropic":
        data = _http_json(
            f"{base}/models",
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=30,
        )
        return sorted(m["id"] for m in data.get("data", []) if "id" in m)

    if provider == "anthropic":
        data = _http_json(
            "https://api.anthropic.com/v1/models",
            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
            timeout=30,
        )
        return [m["id"] for m in data.get("data", []) if "id" in m]

    raise ValueError(f"No base URL configured for provider '{provider}'")


def _pick_model(provider: str, api_key: str, override: str | None = None) -> str:
    candidate = (override or "").strip() or _env_key(provider, "MODEL") or DEFAULT_MODELS.get(provider, "")
    if candidate:
        return candidate
    models = list_models(provider, api_key)
    if not models:
        raise RuntimeError(f"No models returned for provider '{provider}'")
    skip_tokens = ("whisper", "embed", "tts", "dall-e", "guard", "vision", "audio", "rerank", "moderation")
    for m in models:
        low = m.lower()
        if not any(tok in low for tok in skip_tokens):
            return m
    return models[0]


def generate_json(prompt: str, provider: str, api_key: str, model: str | None = None) -> dict:
    provider = provider.lower().strip()
    chosen_model = _pick_model(provider, api_key, model)

    if provider == "gemini":
        data = _http_json(
            f"https://generativelanguage.googleapis.com/v1beta/models/{chosen_model}:generateContent?key={api_key}",
            headers={"Content-Type": "application/json"},
            body={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json"},
            },
        )
        return _parse_json_text(data["candidates"][0]["content"]["parts"][0]["text"])

    if provider == "anthropic":
        data = _http_json(
            "https://api.anthropic.com/v1/messages",
            headers={
                "Content-Type": "application/json",
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
            },
            body={
                "model": chosen_model,
                "max_tokens": 4096,
                "messages": [{"role": "user", "content": prompt}],
            },
        )
        return _parse_json_text(data["content"][0]["text"])

    base = _base_url(provider)
    if not base:
        raise ValueError(f"No base URL configured for provider '{provider}'. Set {provider.upper()}_BASE_URL.")

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }
    if provider == "openrouter":
        headers["HTTP-Referer"] = os.environ.get("PUBLIC_BASE_URL", "https://github.com/santanuu94/3d-stick-animation")
        headers["X-Title"] = "3D Stick Animation Pipeline"

    payload = {
        "model": chosen_model,
        "messages": [
            {"role": "system", "content": "Return ONLY a valid JSON object. No markdown, no explanation."},
            {"role": "user", "content": prompt},
        ],
        "response_format": {"type": "json_object"},
    }
    try:
        data = _http_json(f"{base}/chat/completions", headers=headers, body=payload)
    except RuntimeError as exc:
        # Some proxy gateways reject response_format; retry once without it.
        if "HTTP 400" in str(exc) or "HTTP 422" in str(exc):
            payload.pop("response_format", None)
            data = _http_json(f"{base}/chat/completions", headers=headers, body=payload)
        else:
            raise
    return _parse_json_text(data["choices"][0]["message"]["content"])


def get_chain() -> list[str]:
    raw_chain = os.environ.get("LLM_CHAIN", "").strip()
    if raw_chain:
        chain = [p.strip().lower() for p in raw_chain.split(",") if p.strip()]
    else:
        chain = list(DEFAULT_CHAIN)
    preferred = os.environ.get("LLM_PROVIDER", "").strip().lower()
    if preferred:
        chain = [preferred] + [p for p in chain if p != preferred]
    return chain


def configured_providers() -> list[str]:
    return [p for p in get_chain() if _env_key(p, "API_KEY")]


def generate_json_with_failover(
    prompt: str,
    required_keys: tuple[str, ...] = (),
    cooldown_seconds: int = 120,
) -> tuple[dict, str]:
    """
    Try every configured provider in LLM_CHAIN until one returns valid JSON
    containing all required_keys. Returns (parsed_dict, provider_used).
    """
    now = time.time()
    errors: list[str] = []
    candidates = configured_providers()
    if not candidates:
        raise RuntimeError(
            "No LLM API keys configured. Set at least one of: "
            + ", ".join(f"{p.upper()}_API_KEY" for p in DEFAULT_CHAIN)
        )

    global_model = os.environ.get("LLM_MODEL", "").strip() or None
    for provider in candidates:
        if _COOLDOWNS.get(provider, 0) > now:
            errors.append(f"{provider}: skipped (cooldown)")
            continue
        api_key = _env_key(provider, "API_KEY")
        model_override = _env_key(provider, "MODEL") or (global_model if provider == os.environ.get("LLM_PROVIDER", "").strip().lower() else None)
        try:
            try:
                result = generate_json(prompt, provider, api_key, model_override)
            except RuntimeError as first_exc:
                msg = str(first_exc)
                # If a model was retired (404/410) or temporarily overloaded (503/429), try live model(s) once.
                if any(code in msg for code in ("HTTP 404", "HTTP 410", "HTTP 503", "HTTP 429")) and not model_override:
                    live_models = list_models(provider, api_key)
                    skip_tokens = ("whisper", "embed", "tts", "dall-e", "guard", "vision", "audio", "rerank", "moderation")
                    candidates_m = [
                        m for m in live_models
                        if not any(tok in m.lower() for tok in skip_tokens)
                    ]
                    if "HTTP 503" in msg or "HTTP 429" in msg:
                        time.sleep(2)
                        # Prefer a different live model than the overloaded default
                        cur_def = DEFAULT_MODELS.get(provider, "")
                        candidates_m = [m for m in candidates_m if m != cur_def] + ([cur_def] if cur_def in candidates_m else [])
                    picked = candidates_m[0] if candidates_m else None
                    if not picked:
                        raise
                    result = generate_json(prompt, provider, api_key, picked)
                else:
                    raise
            missing = [k for k in required_keys if k not in result]
            if missing:
                raise ValueError(f"JSON missing required keys: {missing}")
            return result, provider
        except Exception as exc:
            _COOLDOWNS[provider] = time.time() + cooldown_seconds
            errors.append(f"{provider}: {str(exc)[:220]}")

    raise RuntimeError("All LLM providers failed:\n  - " + "\n  - ".join(errors))
