from __future__ import annotations

import asyncio
import json
import os
import re
import sqlite3
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, AsyncIterator

import httpx

from ..config import AI_MODEL_CATALOG, CLOUD_GEMMA_DEFAULT_MODEL, MODEL_DIR, ensure_directories
from . import gst_export, messaging, replenishment, search

CLOUD_GEMMA_MODELS = {
    "gemma-4-26b-a4b-it",
    "gemma-4-31b-it",
    "gemma-3-4b-it",
    "gemma-3-1b-it",
    "gemma-3-12b-it",
    "gemma-3-27b-it",
}


def get_cloud_gemma_api_key() -> str:
    return (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_AI_API_KEY") or "").strip()


def is_cloud_gemma_configured() -> bool:
    return bool(get_cloud_gemma_api_key())


def resolve_cloud_gemma_model(preferred_model: str) -> str:
    if preferred_model in CLOUD_GEMMA_MODELS:
        return preferred_model
    return CLOUD_GEMMA_DEFAULT_MODEL


@dataclass
class DownloadState:
    active: bool = False
    model_id: str = ""
    filename: str = ""
    status: str = "idle"  # idle | downloading | completed | cancelled | error
    downloaded_bytes: int = 0
    total_bytes: int = 0
    speed_mbps: float = 0.0
    error: str = ""
    cancel_requested: bool = False


_DOWNLOAD_STATE = DownloadState()
_DOWNLOAD_LOCK = threading.Lock()
_INFERENCE_LOCK = threading.Lock()
_LITERT_ENGINE_CACHE: dict[str, Any] = {"path": None, "vision": False, "engine": None}


def _find_local_litert_model(preferred_filename: str = "gemma-4-E2B-it.litertlm") -> Path | None:
    ensure_directories()
    candidates = [
        MODEL_DIR / preferred_filename,
        MODEL_DIR / "gemma-4-E2B-it.litertlm",
        MODEL_DIR / "gemma-4-E2B-it-gpu.litertlm",
        Path.home() / ".litert-lm" / "models" / "gemma-4-E2B-it.litertlm",
    ]
    for c in candidates:
        if c.exists() and c.stat().st_size > 100_000_000:
            return c
    return None


def get_system_capabilities() -> dict[str, Any]:
    mem_total_mb = 0
    mem_avail_mb = 0
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("MemTotal:"):
                    mem_total_mb = int(line.split()[1]) // 1024
                elif line.startswith("MemAvailable:"):
                    mem_avail_mb = int(line.split()[1]) // 1024
    except Exception:
        pass

    litert_py_available = False
    litert_py_version = None
    try:
        import litert_lm  # noqa: F401
        import importlib.metadata
        litert_py_available = True
        litert_py_version = importlib.metadata.version("litert-lm")
    except Exception:
        pass

    transformers_available = False
    try:
        import transformers  # noqa: F401
        import torch  # noqa: F401
        transformers_available = True
    except Exception:
        pass

    return {
        "cpu_count": os.cpu_count() or 2,
        "mem_total_mb": mem_total_mb,
        "mem_available_mb": mem_avail_mb,
        "litert_lm_python_available": litert_py_available,
        "litert_lm_version": litert_py_version,
        "transformers_torch_available": transformers_available,
        "cloud_gemma_configured": is_cloud_gemma_configured(),
        "cloud_gemma_default_model": CLOUD_GEMMA_DEFAULT_MODEL,
        "running_on_cloud_run": bool(os.environ.get("K_SERVICE")),
    }


def probe_litert_server(url: str) -> bool:
    if os.environ.get("K_SERVICE") and ("127.0.0.1" in url or "localhost" in url):
        return False
    try:
        resp = httpx.get(f"{url.rstrip('/')}/v1/models", timeout=1.0)
        return resp.status_code == 200
    except Exception:
        return False


def get_ai_status(conn: sqlite3.Connection) -> dict[str, Any]:
    ensure_directories()
    store = dict(conn.execute("SELECT ai_preferred_model, ai_preferred_runtime, ai_litert_server_url, ai_enable_thinking FROM store WHERE id = 1").fetchone())
    caps = get_system_capabilities()
    server_up = probe_litert_server(store["ai_litert_server_url"])

    local_files = []
    for f in sorted(MODEL_DIR.glob("*.litertlm")):
        local_files.append({"filename": f.name, "size_bytes": f.stat().st_size, "path": str(f)})

    catalog_enriched = []
    for entry in AI_MODEL_CATALOG:
        item = dict(entry)
        df = entry.get("desktop_filename")
        wf = entry.get("web_filename")
        item["desktop_downloaded"] = bool(df and (MODEL_DIR / df).exists() and (MODEL_DIR / df).stat().st_size > 100_000_000)
        item["web_downloaded"] = bool(wf and (MODEL_DIR / wf).exists() and (MODEL_DIR / wf).stat().st_size > 100_000_000)
        catalog_enriched.append(item)

    desktop_model = _find_local_litert_model()
    effective_backend = resolve_effective_backend(
        preferred_runtime=store["ai_preferred_runtime"],
        preferred_model=store["ai_preferred_model"],
        server_url=store["ai_litert_server_url"],
        caps=caps,
        server_up=server_up,
        has_local_litert=desktop_model is not None,
    )

    with _DOWNLOAD_LOCK:
        dl = {
            "active": _DOWNLOAD_STATE.active,
            "model_id": _DOWNLOAD_STATE.model_id,
            "filename": _DOWNLOAD_STATE.filename,
            "status": _DOWNLOAD_STATE.status,
            "downloaded_bytes": _DOWNLOAD_STATE.downloaded_bytes,
            "total_bytes": _DOWNLOAD_STATE.total_bytes,
            "percent": round(100.0 * _DOWNLOAD_STATE.downloaded_bytes / _DOWNLOAD_STATE.total_bytes, 1)
            if _DOWNLOAD_STATE.total_bytes > 0
            else 0.0,
            "speed_mbps": round(_DOWNLOAD_STATE.speed_mbps, 2),
            "error": _DOWNLOAD_STATE.error,
        }

    return {
        "preferred_model": store["ai_preferred_model"],
        "preferred_runtime": store["ai_preferred_runtime"],
        "litert_server_url": store["ai_litert_server_url"],
        "enable_thinking": bool(store["ai_enable_thinking"]),
        "effective_backend": effective_backend,
        "cloud_gemma_configured": caps["cloud_gemma_configured"],
        "cloud_gemma_model": resolve_cloud_gemma_model(store["ai_preferred_model"]),
        "running_on_cloud_run": caps["running_on_cloud_run"],
        "litert_server_reachable": server_up,
        "local_litert_model_path": str(desktop_model) if desktop_model else None,
        "local_files": local_files,
        "capabilities": caps,
        "models": catalog_enriched,
        "download": dl,
    }


def resolve_effective_backend(
    preferred_runtime: str,
    preferred_model: str,
    server_url: str,
    caps: dict[str, Any],
    server_up: bool,
    has_local_litert: bool,
) -> str:
    cloud_ready = bool(caps.get("cloud_gemma_configured"))

    if preferred_runtime == "local_deterministic":
        return "local_deterministic"
    if preferred_runtime == "browser_webgpu":
        return "browser_webgpu"
    if preferred_runtime == "cloud_gemma_api":
        return "cloud_gemma_api" if cloud_ready else "local_deterministic"
    if preferred_runtime == "litert_lm_server":
        return "litert_lm_server" if server_up else "local_deterministic"
    if preferred_runtime == "litert_lm_python":
        return "litert_lm_python" if (caps["litert_lm_python_available"] and has_local_litert) else "local_deterministic"
    if preferred_runtime == "hf_transformers":
        return "hf_transformers" if caps["transformers_torch_available"] else "local_deterministic"

    # auto resolution:
    # 1. Explicit Cloud Gemma model or Cloud Run hosting prioritizes hosted Cloud Gemma (zero laptop download).
    if (preferred_model in CLOUD_GEMMA_MODELS or caps.get("running_on_cloud_run")) and cloud_ready:
        return "cloud_gemma_api"

    # 2. Local desktop inference when local weights or local server exist.
    if preferred_model == "litert-community/gemma-4-E2B-it-litert-lm":
        if caps["litert_lm_python_available"] and has_local_litert:
            return "litert_lm_python"
        if server_up:
            return "litert_lm_server"
    else:
        if caps["transformers_torch_available"]:
            return "hf_transformers"
        if server_up:
            return "litert_lm_server"

    # 3. Cloud Gemma API fallback if configured even on local hosts without downloaded weights.
    if cloud_ready:
        return "cloud_gemma_api"

    return "local_deterministic"


def start_model_download(model_id: str, variant: str = "desktop") -> dict[str, Any]:
    ensure_directories()
    entry = next((m for m in AI_MODEL_CATALOG if m["id"] == model_id), None)
    if not entry:
        raise ValueError(f"Unknown model {model_id}")
    if os.environ.get("K_SERVICE"):
        raise ValueError(
            "Cloud Run uses hosted Cloud Gemma API or Browser WebGPU — local 2.5 GB disk downloads are disabled on serverless containers."
        )
    if entry["format"] == "cloud_gemma_api":
        raise ValueError(
            f"{model_id} runs directly in Google Cloud via Gemini API — no local download needed."
        )
    if entry["format"] != "litertlm":
        raise ValueError(
            f"{model_id} is a HuggingFace Transformers model. Download via `huggingface-cli download {model_id}` after installing `transformers` + `torch`, or choose `litert-community/gemma-4-E2B-it-litert-lm` for 1-click `.litertlm` download."
        )

    url = entry["web_url"] if variant == "web" else entry["desktop_url"]
    filename = entry["web_filename"] if variant == "web" else entry["desktop_filename"]
    expected_size = entry["web_size_bytes"] if variant == "web" else entry["desktop_size_bytes"]
    assert url and filename

    dest = MODEL_DIR / filename
    part = MODEL_DIR / f"{filename}.part"

    with _DOWNLOAD_LOCK:
        if _DOWNLOAD_STATE.active:
            return {"started": False, "reason": "Another download is already running."}
        _DOWNLOAD_STATE.active = True
        _DOWNLOAD_STATE.model_id = model_id
        _DOWNLOAD_STATE.filename = filename
        _DOWNLOAD_STATE.status = "downloading"
        _DOWNLOAD_STATE.downloaded_bytes = part.stat().st_size if part.exists() else 0
        _DOWNLOAD_STATE.total_bytes = expected_size or 0
        _DOWNLOAD_STATE.speed_mbps = 0.0
        _DOWNLOAD_STATE.error = ""
        _DOWNLOAD_STATE.cancel_requested = False

    def _worker() -> None:
        try:
            existing_bytes = part.stat().st_size if part.exists() else 0
            headers = {"Range": f"bytes={existing_bytes}-"} if existing_bytes > 0 else {}
            t0 = time.monotonic()
            session_bytes = 0
            with httpx.Client(follow_redirects=True, timeout=60.0) as client:
                with client.stream("GET", url, headers=headers) as resp:
                    if resp.status_code not in (200, 206):
                        raise RuntimeError(f"HTTP {resp.status_code} downloading model")
                    mode = "ab" if resp.status_code == 206 else "wb"
                    if resp.status_code == 200:
                        existing_bytes = 0
                    cl = resp.headers.get("Content-Length")
                    total = (existing_bytes + int(cl)) if cl else (expected_size or 0)
                    with _DOWNLOAD_LOCK:
                        _DOWNLOAD_STATE.total_bytes = total
                    with open(part, mode) as out:
                        for chunk in resp.iter_bytes(chunk_size=1024 * 512):
                            with _DOWNLOAD_LOCK:
                                if _DOWNLOAD_STATE.cancel_requested:
                                    _DOWNLOAD_STATE.status = "cancelled"
                                    _DOWNLOAD_STATE.active = False
                                    return
                            out.write(chunk)
                            existing_bytes += len(chunk)
                            session_bytes += len(chunk)
                            elapsed = max(0.05, time.monotonic() - t0)
                            with _DOWNLOAD_LOCK:
                                _DOWNLOAD_STATE.downloaded_bytes = existing_bytes
                                _DOWNLOAD_STATE.speed_mbps = (session_bytes * 8.0 / 1_000_000.0) / elapsed
            part.rename(dest)
            with _DOWNLOAD_LOCK:
                _DOWNLOAD_STATE.status = "completed"
                _DOWNLOAD_STATE.active = False
        except Exception as exc:
            with _DOWNLOAD_LOCK:
                _DOWNLOAD_STATE.status = "error"
                _DOWNLOAD_STATE.error = str(exc)
                _DOWNLOAD_STATE.active = False

    threading.Thread(target=_worker, daemon=True).start()
    return {"started": True, "filename": filename, "url": url}


def cancel_model_download() -> dict[str, Any]:
    with _DOWNLOAD_LOCK:
        _DOWNLOAD_STATE.cancel_requested = True
    return {"cancel_requested": True}


# ---------------------------------------------------------------------------
# LLM Invocation Backends (Verified litert_lm v0.20.1 Python API + HTTP Server)
# ---------------------------------------------------------------------------

def _get_or_load_litert_engine(model_path: Path, need_vision: bool = False) -> Any:
    import litert_lm

    litert_lm.set_min_log_severity(litert_lm.LogSeverity.ERROR)
    cached = _LITERT_ENGINE_CACHE
    if cached["engine"] is not None and cached["path"] == str(model_path) and (not need_vision or cached["vision"]):
        return cached["engine"]

    if cached["engine"] is not None:
        try:
            cached["engine"].close()
        except Exception:
            pass
        cached["engine"] = None

    kwargs: dict[str, Any] = {
        "backend": litert_lm.Backend.CPU(thread_count=max(2, (os.cpu_count() or 2))),
        "max_num_tokens": 4096,
    }
    if need_vision:
        kwargs["vision_backend"] = litert_lm.Backend.CPU()
    engine = litert_lm.Engine(str(model_path), **kwargs)
    cached["path"] = str(model_path)
    cached["vision"] = need_vision
    cached["engine"] = engine
    return engine


def _run_litert_python_sync(
    model_path: Path,
    system_prompt: str,
    user_prompt: str,
    enable_thinking: bool = False,
    max_output_tokens: int = 512,
    image_bytes: bytes | None = None,
) -> dict[str, Any]:
    import litert_lm

    with _INFERENCE_LOCK:
        t0 = time.monotonic()
        engine = _get_or_load_litert_engine(model_path, need_vision=image_bytes is not None)
        t_cfg = litert_lm.ThinkingConfig(
            enable_thinking=enable_thinking,
            thinking_token_budget=256 if enable_thinking else 0,
        )
        with engine.create_conversation(
            system_message=system_prompt,
            thinking_config=t_cfg,
            max_output_tokens=max_output_tokens,
        ) as conv:
            if image_bytes is not None:
                msg = litert_lm.Message.user(
                    [litert_lm.Content.ImageBytes(bytes=image_bytes), litert_lm.Content.Text(text=user_prompt)]
                )
            else:
                msg = user_prompt
            resp = conv.send_message(msg, max_output_tokens=max_output_tokens, thinking_config=t_cfg)

        text = ""
        if isinstance(resp, dict) or hasattr(resp, "get"):
            content = resp.get("content") or []
            if content and isinstance(content[0], dict):
                text = content[0].get("text", "")
            channels = resp.get("channels") or {}
            thought = channels.get("thought")
        else:
            text = str(resp)
            thought = None
        return {
            "text": text.strip(),
            "thought": thought,
            "latency_ms": round((time.monotonic() - t0) * 1000),
        }


def _run_litert_server_sync(
    server_url: str,
    model_name: str,
    system_prompt: str,
    user_prompt: str,
    max_tokens: int = 512,
) -> dict[str, Any]:
    t0 = time.monotonic()
    payload = {
        "model": model_name,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "max_tokens": max_tokens,
        "temperature": 0.2,
    }
    resp = httpx.post(f"{server_url.rstrip('/')}/v1/chat/completions", json=payload, timeout=90.0)
    resp.raise_for_status()
    data = resp.json()
    choice = data["choices"][0]["message"]
    return {
        "text": (choice.get("content") or "").strip(),
        "thought": choice.get("reasoning_content"),
        "latency_ms": round((time.monotonic() - t0) * 1000),
    }


_HF_MODEL_CACHE: dict[str, Any] = {"model_id": None, "processor": None, "model": None}


def _run_hf_transformers_sync(
    model_id: str,
    system_prompt: str,
    user_prompt: str,
    max_tokens: int = 512,
    image_bytes: bytes | None = None,
) -> dict[str, Any]:
    import io
    import torch
    from PIL import Image
    from transformers import AutoModelForCausalLM, AutoProcessor

    with _INFERENCE_LOCK:
        t0 = time.monotonic()
        if _HF_MODEL_CACHE["model_id"] != model_id or _HF_MODEL_CACHE["model"] is None:
            processor = AutoProcessor.from_pretrained(model_id)
            model = AutoModelForCausalLM.from_pretrained(
                model_id,
                torch_dtype=torch.bfloat16 if torch.cuda.is_available() else torch.float32,
                device_map="auto" if torch.cuda.is_available() else None,
            )
            _HF_MODEL_CACHE.update({"model_id": model_id, "processor": processor, "model": model})
        else:
            processor = _HF_MODEL_CACHE["processor"]
            model = _HF_MODEL_CACHE["model"]

        is_it = model_id.endswith("-it")
        if is_it and hasattr(processor, "apply_chat_template"):
            user_content: Any = (
                [
                    {"type": "image", "image": Image.open(io.BytesIO(image_bytes)).convert("RGB")},
                    {"type": "text", "text": user_prompt},
                ]
                if image_bytes is not None
                else user_prompt
            )
            messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ]
            inputs = processor.apply_chat_template(
                messages, add_generation_prompt=True, tokenize=True, return_dict=True, return_tensors="pt"
            )
        else:
            raw_prompt = f"{system_prompt}\n\n{user_prompt}\n"
            inputs = processor(text=raw_prompt, return_tensors="pt")

        if hasattr(model, "device"):
            inputs = {k: v.to(model.device) if hasattr(v, "to") else v for k, v in inputs.items()}
        input_len = inputs["input_ids"].shape[-1]
        with torch.no_grad():
            out_ids = model.generate(**inputs, max_new_tokens=max_tokens)
        decoded = processor.decode(out_ids[0][input_len:], skip_special_tokens=True)
        return {
            "text": decoded.strip(),
            "thought": None,
            "latency_ms": round((time.monotonic() - t0) * 1000),
        }


def _run_cloud_gemma_api_sync(
    preferred_model: str,
    system_prompt: str,
    user_prompt: str,
    max_tokens: int = 512,
) -> tuple[dict[str, Any], str]:
    api_key = get_cloud_gemma_api_key()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured on the server.")

    primary = resolve_cloud_gemma_model(preferred_model)
    candidates = [primary]
    for fallback_model in ("gemma-4-26b-a4b-it", "gemma-3-4b-it", "gemma-3-1b-it"):
        if fallback_model not in candidates:
            candidates.append(fallback_model)

    combined_prompt = f"{system_prompt}\n\n{user_prompt}"
    payload = {
        "contents": [{"role": "user", "parts": [{"text": combined_prompt}]}],
        "generationConfig": {
            "temperature": 0.25,
            "maxOutputTokens": max_tokens,
        },
    }

    last_err: Exception | None = None
    t0 = time.monotonic()
    for candidate_model in candidates:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{candidate_model}:generateContent"
        try:
            resp = httpx.post(
                url,
                headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                json=payload,
                timeout=45.0,
            )
            if resp.status_code in (404, 429, 503):
                last_err = RuntimeError(f"Cloud Gemma ({candidate_model}) HTTP {resp.status_code}")
                continue
            resp.raise_for_status()
            data = resp.json()
            cands = data.get("candidates") or []
            parts = (((cands[0] or {}).get("content") or {}).get("parts") or []) if cands else []
            text_chunks = [str(p.get("text") or "") for p in parts if isinstance(p, dict) and not p.get("thought")]
            thought_chunks = [str(p.get("text") or "") for p in parts if isinstance(p, dict) and p.get("thought")]
            text = "".join(text_chunks).strip()
            thought = "".join(thought_chunks).strip() or None
            if not text:
                last_err = RuntimeError(f"Empty response from Cloud Gemma ({candidate_model})")
                continue
            return (
                {
                    "text": text,
                    "thought": thought,
                    "latency_ms": round((time.monotonic() - t0) * 1000),
                },
                candidate_model,
            )
        except Exception as exc:
            last_err = exc
            continue

    raise RuntimeError(str(last_err or "Cloud Gemma API call failed."))


def _invoke_configured_llm_sync(
    conn: sqlite3.Connection,
    system_prompt: str,
    user_prompt: str,
    prefer_llm: bool = True,
    max_tokens: int = 512,
    image_bytes: bytes | None = None,
) -> tuple[dict[str, Any] | None, str, str, str | None]:
    """
    Returns (llm_result_or_none, engine_used, model_id, fallback_reason).
    """
    store = dict(conn.execute("SELECT ai_preferred_model, ai_preferred_runtime, ai_litert_server_url, ai_enable_thinking FROM store WHERE id = 1").fetchone())
    model_id = store["ai_preferred_model"]
    runtime = store["ai_preferred_runtime"]
    server_url = store["ai_litert_server_url"]
    enable_thinking = bool(store["ai_enable_thinking"])

    if not prefer_llm or runtime == "local_deterministic":
        return None, "local_deterministic", model_id, None

    caps = get_system_capabilities()
    server_up = probe_litert_server(server_url)
    local_model = _find_local_litert_model()
    effective = resolve_effective_backend(runtime, model_id, server_url, caps, server_up, local_model is not None)

    if effective == "cloud_gemma_api" and image_bytes is None:
        try:
            res, used_model = _run_cloud_gemma_api_sync(
                model_id, system_prompt, user_prompt, max_tokens=max_tokens
            )
            return res, "cloud_gemma_api", used_model, None
        except Exception as exc:
            return None, "local_deterministic", model_id, f"cloud_gemma_api error: {exc}"

    if effective == "litert_lm_python" and local_model is not None:
        try:
            res = _run_litert_python_sync(
                local_model, system_prompt, user_prompt, enable_thinking=enable_thinking, max_output_tokens=max_tokens, image_bytes=image_bytes
            )
            return res, "litert_lm_python", model_id, None
        except Exception as exc:
            return None, "local_deterministic", model_id, f"litert_lm error: {exc}"

    if effective == "litert_lm_server" and image_bytes is None:
        try:
            res = _run_litert_server_sync(server_url, "gemma4-e2b", system_prompt, user_prompt, max_tokens=max_tokens)
            return res, "litert_lm_server", model_id, None
        except Exception as exc:
            return None, "local_deterministic", model_id, f"litert-lm serve error: {exc}"

    if effective == "hf_transformers":
        try:
            res = _run_hf_transformers_sync(
                model_id, system_prompt, user_prompt, max_tokens=max_tokens, image_bytes=image_bytes
            )
            return res, "hf_transformers", model_id, None
        except Exception as exc:
            return None, "local_deterministic", model_id, f"transformers error: {exc}"

    reason = (
        "Set GEMINI_API_KEY on Cloud Run for zero-download Cloud Gemma AI, or load Browser WebGPU; currently using instant Offline Rule Engine."
        if caps.get("running_on_cloud_run")
        else (
            "gemma-4-E2B-it.litertlm not downloaded locally yet; using instant Offline Rule Engine. Download model or configure GEMINI_API_KEY in Digital Accountant."
            if model_id == "litert-community/gemma-4-E2B-it-litert-lm"
            else f"Runtime for {model_id} not configured on this host; using Offline Rule Engine."
        )
    )
    return None, "local_deterministic", model_id, reason


# ---------------------------------------------------------------------------
# 5 Kirana AI Tasks (with deterministic offline fallback + catalog grounding)
# ---------------------------------------------------------------------------

def _parse_qty_unit(text: str) -> tuple[int, str, int | None]:
    """Parse expressions like '2 kg', '500g', '2 litre', '₹50', '50 rs', '2 packet'."""
    t = text.lower()
    m_rs = re.search(r"(?:₹|rs\.?|rupaye|rupees)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:₹|rs\.?|rupaye|rupees)", t)
    if m_rs:
        amt = float(m_rs.group(1) or m_rs.group(2))
        return 0, "amount", round(amt * 100)

    m_wt = re.search(r"(\d+(?:\.\d+)?)\s*(kg|kilo|kilogram|g|gm|gram|grams|l|ltr|litre|liter|ml|pcs|pc|pack|packet|pkt|bottle|bar)", t)
    if m_wt:
        val = float(m_wt.group(1))
        unit = m_wt.group(2)
        if unit in ("kg", "kilo", "kilogram", "l", "ltr", "litre", "liter"):
            return round(val * 1000), "bu", None
        if unit in ("g", "gm", "gram", "grams", "ml"):
            return round(val), "bu", None
        return max(1, round(val)), "count", None

    # Bare leading number
    m_num = re.search(r"^\s*(\d+(?:\.\d+)?)\b|\b(\d+(?:\.\d+)?)\s*$", t)
    if m_num:
        val = float(m_num.group(1) or m_num.group(2))
        if val >= 20:
            # Probably grams if >= 50, else count
            return round(val), "guess", None
        return round(val), "unit_guess", None

    return 1, "unit_guess", None


def deterministic_parse_order(conn: sqlite3.Connection, text: str) -> list[dict[str, Any]]:
    chunks = re.split(r"[\n,;]+|\band\b|\baur\b", text, flags=re.IGNORECASE)
    results = []
    for raw in chunks:
        chunk = raw.strip()
        if len(chunk) < 2:
            continue
        val, kind, amount_paise = _parse_qty_unit(chunk)
        # Strip quantity/currency tokens to isolate item name
        item_query = re.sub(
            r"(?:₹|rs\.?|rupaye|rupees|\d+(?:\.\d+)?|\b(?:kg|kilo|g|gm|gram|grams|l|ltr|litre|liter|ml|pcs|pc|pack|packet|pkt|ki|ka|ke|chahiye|bhej|do|dein|bhai)\b)",
            " ",
            chunk,
            flags=re.IGNORECASE,
        )
        item_query = re.sub(r"\s+", " ", item_query).strip()
        if not item_query:
            continue

        matches = search.search_products(conn, item_query, limit=3)
        if not matches:
            results.append(
                {
                    "raw_line": chunk,
                    "matched": False,
                    "product_id": None,
                    "product_name": item_query,
                    "qty_bu": None,
                    "amount_paise": amount_paise,
                    "candidates": [],
                }
            )
            continue

        top = matches[0]
        base_qty = int(top["base_qty_bu"])
        base_unit = top.get("base_unit") or "count"

        qty_bu = None
        if amount_paise is not None:
            price = int(top["batches"][0]["sell_price_paise"]) if top["batches"] else 10000
            qty_bu = max(1, round(amount_paise * base_qty / price))
        elif kind == "bu":
            qty_bu = val
        elif kind == "count":
            qty_bu = val * base_qty if base_unit in ("g", "ml") else val
        elif kind == "guess" and base_unit in ("g", "ml"):
            qty_bu = val
        else:
            qty_bu = val * base_qty if base_unit in ("g", "ml") else val

        results.append(
            {
                "raw_line": chunk,
                "matched": True,
                "product_id": top["id"],
                "product_name": top["name"],
                "hindi_name": top.get("hindi_name", ""),
                "sell_unit": top["sell_unit"],
                "base_unit": base_unit,
                "base_qty_bu": base_qty,
                "batch_id": top["batches"][0]["id"] if top["batches"] else None,
                "unit_price_paise": top["batches"][0]["sell_price_paise"] if top["batches"] else 0,
                "qty_bu": qty_bu,
                "amount_paise": amount_paise,
                "candidates": [{"id": m["id"], "name": m["name"]} for m in matches],
            }
        )
    return results


async def parse_order_text(conn: sqlite3.Connection, text: str, prefer_llm: bool = True) -> dict[str, Any]:
    t0 = time.monotonic()
    # Ground prompt with top matching candidate product names if LLM is active
    sys_p = (
        "You convert Indian kirana WhatsApp/parchi grocery orders (Hindi/Hinglish/English) into JSON lines: "
        '[{"query": "<item name>", "qty": <number>, "unit": "kg|g|L|ml|pcs|rs"}]. Reply ONLY with JSON.'
    )
    llm_res, engine_used, model_id, fallback_reason = await asyncio.to_thread(
        _invoke_configured_llm_sync, conn, sys_p, text, prefer_llm, 384, None
    )

    items: list[dict[str, Any]] = []
    thought = None
    if llm_res is not None:
        thought = llm_res.get("thought")
        raw_text = llm_res["text"]
        m = re.search(r"\[[\s\S]*\]", raw_text)
        if m:
            try:
                parsed = json.loads(m.group(0))
                synthetic_lines = []
                for obj in parsed:
                    q = str(obj.get("query", "")).strip()
                    qty = obj.get("qty", 1)
                    unit = str(obj.get("unit", "pcs")).strip()
                    if unit == "rs":
                        synthetic_lines.append(f"₹{qty} {q}")
                    else:
                        synthetic_lines.append(f"{qty} {unit} {q}")
                if synthetic_lines:
                    items = deterministic_parse_order(conn, "\n".join(synthetic_lines))
            except Exception:
                items = []

    if not items:
        items = deterministic_parse_order(conn, text)

    return {
        "items": items,
        "engine_used": engine_used,
        "model_id": model_id,
        "is_llm": engine_used != "local_deterministic",
        "latency_ms": llm_res["latency_ms"] if llm_res else round((time.monotonic() - t0) * 1000),
        "thought": thought,
        "fallback_reason": fallback_reason,
    }


async def parse_parchi_image(conn: sqlite3.Connection, image_bytes: bytes, note_hint: str = "", prefer_llm: bool = True) -> dict[str, Any]:
    t0 = time.monotonic()
    sys_p = (
        "Read this handwritten Indian kirana grocery list (parchi) in Hindi/Hinglish/English and output JSON array: "
        '[{"query": "<item name>", "qty": <number>, "unit": "kg|g|L|ml|pcs|rs"}]. Reply ONLY with JSON.'
    )
    prompt = f"Extract every grocery item and quantity from this parchi image. {note_hint}".strip()
    llm_res, engine_used, model_id, fallback_reason = await asyncio.to_thread(
        _invoke_configured_llm_sync, conn, sys_p, prompt, prefer_llm, 512, image_bytes
    )

    items: list[dict[str, Any]] = []
    raw_ocr = ""
    thought = None
    if llm_res is not None:
        raw_ocr = llm_res["text"]
        thought = llm_res.get("thought")
        m = re.search(r"\[[\s\S]*\]", raw_ocr)
        if m:
            try:
                parsed = json.loads(m.group(0))
                synthetic = [
                    (f"₹{o.get('qty', 50)} {o.get('query', '')}" if o.get("unit") == "rs" else f"{o.get('qty', 1)} {o.get('unit', 'pcs')} {o.get('query', '')}")
                    for o in parsed
                ]
                items = deterministic_parse_order(conn, "\n".join(synthetic))
            except Exception:
                items = []

    if not items and note_hint.strip():
        items = deterministic_parse_order(conn, note_hint)
        raw_ocr = raw_ocr or f"Parsed caption hint without multimodal weights: {note_hint}"
    elif not items:
        raw_ocr = raw_ocr or (
            "Multimodal image OCR requires Gemma 4 E2B (.litertlm) weights downloaded locally or Browser WebGPU vision. "
            "You can paste or type the parchi text below right away."
        )

    return {
        "items": items,
        "raw_text": raw_ocr,
        "engine_used": engine_used,
        "model_id": model_id,
        "is_llm": engine_used != "local_deterministic",
        "latency_ms": llm_res["latency_ms"] if llm_res else round((time.monotonic() - t0) * 1000),
        "thought": thought,
        "fallback_reason": fallback_reason,
    }


async def craft_nudge_message(
    conn: sqlite3.Connection,
    household_id: int,
    basket_items: list[dict[str, Any]],
    language: str = "hindi",
    kind: str = "replenishment",
    prefer_llm: bool = True,
) -> dict[str, Any]:
    t0 = time.monotonic()
    store = dict(conn.execute("SELECT * FROM store WHERE id = 1").fetchone())
    hh = conn.execute("SELECT * FROM households WHERE id = ?", (household_id,)).fetchone()
    if not hh:
        raise ValueError("Household not found.")

    delivery_enabled = bool(store["delivery_enabled"] and hh["delivery_ok"])
    tpl_id, fallback_msg = messaging.render_template(
        store_name=store["name"],
        customer_name=hh["name"],
        basket_items=basket_items,
        language=language,
        kind=kind,
        delivery_enabled=delivery_enabled,
    )

    basket_desc = messaging.format_basket_summary(basket_items, language)
    sys_p = (
        "You write short, warm, polite WhatsApp reminders for an Indian neighborhood kirana store. "
        "Keep it under 45 words, natural conversational tone, NO spam/promotional discounts, and ALWAYS include how to reply STOP to opt out."
    )
    delivery_rule = "Offer morning home delivery." if delivery_enabled else "Do NOT mention home delivery; say it is kept ready at the shop counter."
    user_p = (
        f"Store: {store['name']}\nCustomer: {hh['name']}\nLanguage: {language}\nType: {kind}\n"
        f"Items: {basket_desc}\nRule: {delivery_rule}\nWrite ONLY the WhatsApp message."
    )

    llm_res, engine_used, model_id, fallback_reason = await asyncio.to_thread(
        _invoke_configured_llm_sync, conn, sys_p, user_p, prefer_llm, 220, None
    )

    msg_text = fallback_msg
    thought = None
    if llm_res is not None and llm_res["text"]:
        candidate = llm_res["text"].strip('"').strip()
        if "stop" not in candidate.lower():
            candidate += ' (Messages band karne ke liye "STOP" likhein)'
        msg_text = candidate
        thought = llm_res.get("thought")

    return {
        "message_text": msg_text,
        "template_id": tpl_id,
        "engine_used": engine_used,
        "model_id": model_id,
        "is_llm": engine_used != "local_deterministic",
        "latency_ms": llm_res["latency_ms"] if llm_res else round((time.monotonic() - t0) * 1000),
        "thought": thought,
        "fallback_reason": fallback_reason,
    }


def build_live_shop_context(conn: sqlite3.Connection) -> dict[str, Any]:
    store = dict(conn.execute("SELECT name, owner_name, tax_mode, lookahead_days FROM store WHERE id = 1").fetchone())
    daily = gst_export.get_daily_close(conn)
    aging = gst_export.get_udhaar_aging(conn)
    lift = replenishment.get_lift_metrics(conn)
    queue = messaging.get_morning_queue(conn)
    leakage = replenishment.get_leakage_winback(conn)
    low_stock = [
        dict(r)
        for r in conn.execute(
            """
            SELECT p.id, p.name, p.sell_unit, p.base_qty_bu, p.reorder_level_bu, COALESCE(vs.stock_bu, 0) AS stock_bu
            FROM products p
            LEFT JOIN v_product_stock vs ON vs.product_id = p.id
            WHERE p.active = 1 AND COALESCE(vs.stock_bu, 0) <= p.reorder_level_bu
            ORDER BY COALESCE(vs.stock_bu, 0) ASC
            LIMIT 12
            """
        ).fetchall()
    ]
    reorder_14d = [
        dict(r)
        for r in conn.execute(
            """
            SELECT sg.id AS staple_group_id, sg.canonical_name, sg.base_unit,
                   COUNT(*) AS households_due_14d,
                   COALESCE(SUM(pr.last_qty_bu), 0) AS expected_demand_bu
            FROM predictions pr
            JOIN staple_groups sg ON sg.id = pr.staple_group_id
            WHERE pr.predicted_date IS NOT NULL
              AND date(pr.predicted_date) <= date('now', '+14 days')
              AND pr.status IN ('due', 'ok')
            GROUP BY sg.id
            ORDER BY expected_demand_bu DESC
            LIMIT 10
            """
        ).fetchall()
    ]
    return {
        "store": store,
        "today_close": daily,
        "udhaar_aging": aging,
        "lift": lift,
        "due_queue_count": len(queue["queue"]),
        "due_queue_sample": [
            {"name": q["household_name"], "basket": [b["canonical_name"] for b in q["basket"]], "conf": q["confidence"]}
            for q in queue["queue"][:8]
        ],
        "leakage_count": len(leakage),
        "leakage_sample": [{"name": l["name"], "items": len(l["leaking_items"])} for l in leakage[:6]],
        "low_stock": low_stock,
        "reorder_14d": reorder_14d,
    }


def _deterministic_munim_answer(query: str, ctx: dict[str, Any]) -> str:
    q = query.lower()
    if any(k in q for k in ("udhaar", "credit", "baaki", "30", "overdue", "paisa", "hisaab")):
        ag = ctx["udhaar_aging"]
        top_hh = ag["households"][:5]
        lines = [
            f"**Total Udhaar Receivable:** ₹{ag['total_receivable_paise']/100:,.0f} "
            f"(0-15d: ₹{ag['buckets_paise']['0_15']/100:,.0f} | 16-30d: ₹{ag['buckets_paise']['16_30']/100:,.0f} | 30+d: ₹{ag['buckets_paise']['30_plus']/100:,.0f})"
        ]
        if top_hh:
            lines.append("**Top pending households:**")
            for h in top_hh:
                lines.append(f"- {h['name']}: ₹{h['balance_paise']/100:,.0f} ({h['age_days']} days old, {h['bucket']})")
        return "\n".join(lines)

    if any(k in q for k in ("reorder", "stock", "mandi", "supplier", "khatam", "demand", "order")):
        lines = []
        if ctx["low_stock"]:
            lines.append("**Low Stock Items at Counter:**")
            for ls in ctx["low_stock"][:6]:
                lines.append(f"- {ls['name']}: {ls['stock_bu']}/{ls['reorder_level_bu']} base units left")
        if ctx["reorder_14d"]:
            lines.append("\n**Next 14-Day Predicted Household Demand (Demand-Linked Reorder):**")
            for r in ctx["reorder_14d"][:6]:
                qty_str = f"{r['expected_demand_bu']/1000:.1f} kg/L" if r["base_unit"] in ("g", "ml") else f"{r['expected_demand_bu']} pcs"
                lines.append(f"- {r['canonical_name']}: ~{qty_str} across {r['households_due_14d']} households")
        return "\n".join(lines) or "Abhi sab stock healthy hai."

    if any(k in q for k in ("due", "queue", "sugar", "cheeni", "oil", "tel", "atta", "hafta", "week", "nudge", "whatsapp")):
        lines = [f"**Morning Suggestion Queue:** {ctx['due_queue_count']} households due (treatment arm) + {ctx['leakage_count']} possible leakage households."]
        for item in ctx["due_queue_sample"]:
            lines.append(f"- {item['name']} ({item['conf']}): {', '.join(item['basket'])}")
        if ctx["leakage_sample"]:
            lines.append("\n**Leakage Win-Back Candidates:**")
            for l in ctx["leakage_sample"]:
                lines.append(f"- {l['name']} ({l['items']} overdue staples)")
        return "\n".join(lines)

    # General summary (Today + Lift)
    dc = ctx["today_close"]
    lf = ctx["lift"]
    return (
        f"**{ctx['store']['name']} — Live Snapshot**\n"
        f"- **Aaj ki bikri ({dc['date']}):** ₹{dc['gross_sales_paise']/100:,.0f} ({dc['bill_count']} bills) | "
        f"Cash ₹{dc['expected_cash_drawer_paise']/100:,.0f} · UPI ₹{dc['expected_upi_bank_paise']/100:,.0f} · Udhaar ₹{dc['udhaar_issued_paise']/100:,.0f}\n"
        f"- **Due Queue:** {ctx['due_queue_count']} households ready for morning WhatsApp\n"
        f"- **Holdout Lift:** +{lf['lift_pp']} pp (Nudged {lf['p_treatment_pct']}% vs Holdout {lf['p_holdout_pct']}%) · Est. ₹{lf['irr_monthly_paise']/100:,.0f}/mo retained\n"
        f"- **Total Udhaar:** ₹{ctx['udhaar_aging']['total_receivable_paise']/100:,.0f}"
    )


def _compact_munim_llm_context(ctx: dict[str, Any]) -> dict[str, Any]:
    dc = ctx["today_close"]
    ag = ctx["udhaar_aging"]
    lf = ctx["lift"]
    overdue_30 = [
        {
            "name": h["name"],
            "due_inr": f"₹{h['balance_paise'] / 100:,.0f}",
            "age_days": h["age_days"],
        }
        for h in ag["households"]
        if int(h["age_days"]) > 30
    ]
    top_udhaar = [
        {
            "name": h["name"],
            "due_inr": f"₹{h['balance_paise'] / 100:,.0f}",
            "age_days": h["age_days"],
            "bucket": h["bucket"],
        }
        for h in ag["households"][:8]
    ]
    low_stock_fmt = [
        {
            "item": ls["name"],
            "stock": f"{ls['stock_bu'] / 1000:.1f} kg/L" if ls["base_qty_bu"] >= 1000 else f"{ls['stock_bu']} units",
            "reorder_at": f"{ls['reorder_level_bu'] / 1000:.1f} kg/L" if ls["base_qty_bu"] >= 1000 else f"{ls['reorder_level_bu']} units",
        }
        for ls in ctx["low_stock"][:8]
    ]
    reorder_fmt = [
        {
            "staple": r["canonical_name"],
            "households": r["households_due_14d"],
            "est_qty": f"{r['expected_demand_bu'] / 1000:.1f} kg/L" if r["base_unit"] in ("g", "ml") else f"{r['expected_demand_bu']} pcs",
        }
        for r in ctx["reorder_14d"][:8]
    ]
    return {
        "store": ctx["store"]["name"],
        "today_close_inr": {
            "date": dc["date"],
            "bills": dc["bill_count"],
            "gross_sales": f"₹{dc['gross_sales_paise'] / 100:,.0f}",
            "cash_drawer": f"₹{dc['expected_cash_drawer_paise'] / 100:,.0f}",
            "upi_bank": f"₹{dc['expected_upi_bank_paise'] / 100:,.0f}",
            "udhaar_issued": f"₹{dc['udhaar_issued_paise'] / 100:,.0f}",
            "udhaar_collected": f"₹{dc['udhaar_collected_paise'] / 100:,.0f}",
        },
        "udhaar_summary_inr": {
            "total": f"₹{ag['total_receivable_paise'] / 100:,.0f}",
            "0_15d": f"₹{ag['buckets_paise']['0_15'] / 100:,.0f}",
            "16_30d": f"₹{ag['buckets_paise']['16_30'] / 100:,.0f}",
            "30_plus_d": f"₹{ag['buckets_paise']['30_plus'] / 100:,.0f}",
            "overdue_30_plus_households": overdue_30,
            "top_pending_households": top_udhaar,
        },
        "lift_summary": {
            "lift_pp": f"+{lf['lift_pp']} pp",
            "treatment_vs_holdout": f"{lf['p_treatment_pct']}% vs {lf['p_holdout_pct']}%",
            "est_monthly_retained": f"₹{lf['irr_monthly_paise'] / 100:,.0f}/mo",
        },
        "due_queue_count": ctx["due_queue_count"],
        "due_queue_sample": ctx["due_queue_sample"][:6],
        "leakage_count": ctx["leakage_count"],
        "leakage_sample": ctx["leakage_sample"][:5],
        "low_stock": low_stock_fmt,
        "reorder_14d": reorder_fmt,
    }


async def munim_chat(
    conn: sqlite3.Connection,
    message: str,
    history: list[dict[str, str]] | None = None,
    prefer_llm: bool = True,
) -> dict[str, Any]:
    t0 = time.monotonic()
    ctx = build_live_shop_context(conn)
    llm_ctx = _compact_munim_llm_context(ctx)
    sys_p = (
        f"You are Digital Accountant, the offline local AI assistant for {ctx['store']['name']}. "
        "Answer concisely in Hinglish or the user's language using ONLY the LIVE STORE DATA below. "
        "Always format amounts in ₹ (Indian Rupees). "
        "Use plain text and simple '-' bullets only (no markdown ** asterisks or tables). "
        "List every matching household or item from the relevant section. Never invent names or numbers.\n"
        f"LIVE STORE DATA:\n{json.dumps(llm_ctx, ensure_ascii=False)}"
    )
    conv_text = ""
    if history:
        for h in history[-4:]:
            conv_text += f"{h['role'].upper()}: {h['content']}\n"
    conv_text += f"USER: {message}"

    llm_res, engine_used, model_id, fallback_reason = await asyncio.to_thread(
        _invoke_configured_llm_sync, conn, sys_p, conv_text, prefer_llm, 512, None
    )

    reply = llm_res["text"] if (llm_res is not None and llm_res["text"]) else _deterministic_munim_answer(message, ctx)
    return {
        "reply": reply,
        "engine_used": engine_used,
        "model_id": model_id,
        "is_llm": engine_used != "local_deterministic",
        "latency_ms": llm_res["latency_ms"] if llm_res else round((time.monotonic() - t0) * 1000),
        "thought": llm_res.get("thought") if llm_res else None,
        "fallback_reason": fallback_reason,
        "context_snapshot": ctx,
    }


async def stream_munim_chat_sse(
    conn: sqlite3.Connection,
    message: str,
    history: list[dict[str, str]] | None = None,
    prefer_llm: bool = True,
) -> AsyncIterator[str]:
    result = await munim_chat(conn, message, history, prefer_llm)
    meta = {
        "type": "meta",
        "engine_used": result["engine_used"],
        "model_id": result["model_id"],
        "is_llm": result["is_llm"],
        "latency_ms": result["latency_ms"],
        "fallback_reason": result["fallback_reason"],
        "thought": result["thought"],
    }
    yield f"data: {json.dumps(meta)}\n\n"
    # Stream word-by-word smoothly for crisp UX
    words = result["reply"].split(" ")
    for i, w in enumerate(words):
        tok = w + ("" if i == len(words) - 1 else " ")
        yield f"data: {json.dumps({'type': 'token', 'text': tok})}\n\n"
        await asyncio.sleep(0.012)
    yield f"data: {json.dumps({'type': 'done'})}\n\n"


def _deterministic_classify_sku(name: str, is_loose: bool) -> dict[str, Any]:
    n = name.lower()
    rules = [
        (["sugar", "cheeni", "chini", "shakkar", "misri"], "STAPLE_SUGAR", "1701-L" if is_loose else "1701", 0 if is_loose else 500, "g", "cheeni, chini, shakkar, चीनी"),
        (["atta", "aata", "wheat", "chakki"], "STAPLE_ATTA", "1101-L" if is_loose else "1101", 0 if is_loose else 500, "g", "atta, aata, gehun, आटा"),
        (["rice", "chawal", "basmati", "sona masoori", "kolam", "parmal"], "STAPLE_RICE", "1006-L" if is_loose else "1006", 0 if is_loose else 500, "g", "chawal, basmati, चावल"),
        (["mustard", "sarson", "kachi ghani"], "STAPLE_OIL_MUSTARD", "1514", 500, "ml", "sarson tel, mustard oil, सरसों तेल"),
        (["sunflower", "soyabean", "refined", "fortune oil", "saffola", "groundnut"], "STAPLE_OIL_REFINED", "1512", 500, "ml", "refined tel, cooking oil, तेल"),
        (["toor", "arhar", "tuvar"], "STAPLE_DAL_TOOR", "0713-L" if is_loose else "0713", 0 if is_loose else 500, "g", "toor dal, arhar, तूर दाल"),
        (["moong", "mung"], "STAPLE_DAL_MOONG", "0713-L" if is_loose else "0713", 0 if is_loose else 500, "g", "moong dal, मूंग दाल"),
        (["chana dal", "gram dal"], "STAPLE_DAL_CHANA", "0713-L" if is_loose else "0713", 0 if is_loose else 500, "g", "chana dal, चना दाल"),
        (["besan", "gram flour"], "STAPLE_BESAN", "1106-L" if is_loose else "1106", 0 if is_loose else 500, "g", "besan, बेसन"),
        (["salt", "namak", "tata salt", "sendha"], "STAPLE_SALT", "2501", 0, "g", "namak, tata namak, नमक"),
        (["tea", "chai", "patti", "tata tea", "red label", "taj mahal"], "STAPLE_TEA", "0902", 500, "g", "chai patti, tea, चाय"),
        (["coffee", "nescafe", "bru"], "STAPLE_COFFEE", "2101", 500, "g", "coffee, कॉफी"),
        (["ghee", "butter", "makkhan", "amul ghee", "gowardhan"], "STAPLE_GHEE", "0405", 500, "ml", "desi ghee, butter, घी"),
        (["surf", "tide", "ariel", "rin", "detergent", "wheel", "harpic", "vim"], "STAPLE_DETERGENT", "3402", 1800, "g", "surf, detergent, washing powder, सर्फ"),
        (["soap", "lux", "dettol", "lifebuoy", "dove", "santoor", "sabun"], "STAPLE_SOAP", "3401", 500, "count", "sabun, bath soap, साबुन"),
        (["toothpaste", "colgate", "pepsodent", "sensodyne", "paste"], "STAPLE_TOOTHPASTE", "3306", 500, "count", "toothpaste, manjan, पेस्ट"),
        (["shampoo", "clinic plus", "head & shoulders", "pantene", "sunsilk", "hair oil"], None, "3305", 500, "count", "shampoo, hair oil, शैम्पू"),
        (["milk", "doodh", "amul gold", "toned"], "STAPLE_MILK", "0401", 0, "ml", "doodh, milk, दूध"),
        (["paneer", "cheese"], "STAPLE_PANEER", "0406" if is_loose or "fresh" in n else "0406-P", 0 if is_loose or "fresh" in n else 500, "g", "paneer, पनीर"),
        (["poha"], "STAPLE_POHA", "1104-L" if is_loose else "1104", 0 if is_loose else 500, "g", "poha, chivda, पोहा"),
        (["suji", "rava", "sooji"], "STAPLE_SUJI", "1103-L" if is_loose else "1103", 0 if is_loose else 500, "g", "suji, rava, सूजी"),
        (["bread", "pav", "roti", "chapati"], None, "1905-B", 0, "count", "bread, pav, ब्रेड"),
        (["biscuit", "parle", "marie", "namkeen", "bhujia", "haldiram"], "STAPLE_BISCUIT", "1905", 500, "count", "biscuit, namkeen, बिस्कुट"),
        (["maggi", "noodles", "yippee"], "STAPLE_NOODLES", "1902", 500, "count", "maggi, noodles, मैगी"),
        (["thums up", "coca cola", "coke", "pepsi", "sprite", "fanta", "limca", "cold drink", "aerated", "soda"], None, "2202", 4000, "count", "cold drink, soda, aerated drink"),
        (["haldi", "mirch", "jeera", "masala", "dhaniya", "spice"], None, "0910", 500, "count", "masala, spice, मसाला"),
    ]
    for keywords, sg, hsn, gst_bp, base_unit, aliases in rules:
        if any(kw in n for kw in keywords):
            return {
                "staple_group_id": sg,
                "hsn": hsn,
                "gst_rate_bp": gst_bp,
                "base_unit": base_unit,
                "aliases": aliases,
                "sell_unit": "kg" if base_unit == "g" else ("L" if base_unit == "ml" else "pcs"),
            }
    return {
        "staple_group_id": None,
        "hsn": "2106",
        "gst_rate_bp": 500 if not is_loose else 0,
        "base_unit": "count",
        "aliases": name.lower(),
        "sell_unit": "pcs",
    }


async def classify_sku(conn: sqlite3.Connection, name: str, is_loose: bool = False, prefer_llm: bool = True) -> dict[str, Any]:
    t0 = time.monotonic()
    det = _deterministic_classify_sku(name, is_loose)
    sys_p = (
        "Classify an Indian kirana product into JSON: "
        '{"staple_group_id": "<STAPLE_* or null>", "hsn": "<HSN code, append -L for loose 0% staples>", "gst_rate_bp": <0|500|1800|4000>, "aliases": "<comma separated Hinglish+Hindi aliases>"}. '
        "Remember GST 2.0 (slabs 0/5/18/40%): loose unbranded grains/pulses/sugar/poha/suji/besan & milk/salt/bread=0 bp, packaged labelled staples/oil/ghee/butter/biscuits/soap/toothpaste/shampoo=500 bp (5%), detergents/cleaners=1800 bp (18%), aerated/sweetened drinks=4000 bp (40%)."
    )
    llm_res, engine_used, model_id, fallback_reason = await asyncio.to_thread(
        _invoke_configured_llm_sync, conn, sys_p, f"Product: {name}, is_loose={is_loose}", prefer_llm, 200, None
    )
    suggestion = dict(det)
    if llm_res is not None:
        m = re.search(r"\{[\s\S]*\}", llm_res["text"])
        if m:
            try:
                parsed = json.loads(m.group(0))
                if parsed.get("hsn"):
                    suggestion["hsn"] = str(parsed["hsn"])[:8]
                if parsed.get("aliases"):
                    suggestion["aliases"] = str(parsed["aliases"])
                if isinstance(parsed.get("gst_rate_bp"), int):
                    suggestion["gst_rate_bp"] = parsed["gst_rate_bp"]
            except Exception:
                pass
    return {
        "suggestion": suggestion,
        "engine_used": engine_used,
        "model_id": model_id,
        "is_llm": engine_used != "local_deterministic",
        "latency_ms": llm_res["latency_ms"] if llm_res else round((time.monotonic() - t0) * 1000),
        "fallback_reason": fallback_reason,
    }
