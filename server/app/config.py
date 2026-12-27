from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent  # .../server
PROJECT_ROOT = BASE_DIR.parent  # .../kiranapulse
_DEFAULT_DATA_DIR = (
    Path("/tmp/kiranapulse_data")
    if os.environ.get("K_SERVICE")
    else BASE_DIR / "data"
)
DATA_DIR = Path(os.environ.get("KIRANAPULSE_DATA_DIR", _DEFAULT_DATA_DIR))
DB_PATH = Path(os.environ.get("KIRANAPULSE_DB_PATH", DATA_DIR / "kiranapulse.db"))
STORES_DIR = DATA_DIR / "stores"
SNAPSHOT_DIR = DATA_DIR / "snapshots"
BACKUP_DIR = DATA_DIR / "backups"
MODEL_DIR = Path(os.environ.get("KIRANAPULSE_MODEL_DIR", DATA_DIR / "models"))
WEB_DIST_DIR = PROJECT_ROOT / "web" / "dist"
FIREBASE_CONFIG_PATH = PROJECT_ROOT / "firebase-applet-config.json"

APP_VERSION = "4.0.0"
STATUTORY_PACK_VERSION = "GST-2.0-2025.09.22"
DPDP_NOTICE_VERSION = "v1.0-2026-12"

CLOUD_GEMMA_DEFAULT_MODEL = os.environ.get("KIRANAPULSE_CLOUD_GEMMA_MODEL", "gemma-4-26b-a4b-it")

# Hosted Cloud Gemma (zero laptop download for Web Portal) + Local Gemma 4 E2B checkpoints.
AI_MODEL_CATALOG = [
    {
        "id": "gemma-4-26b-a4b-it",
        "display_name": "Cloud Gemma 4 26B A4B IT (Hosted · Zero Download)",
        "format": "cloud_gemma_api",
        "recommended": bool(os.environ.get("K_SERVICE")),
        "gated": False,
        "desktop_filename": None,
        "desktop_url": "https://aistudio.google.com/apikey",
        "desktop_size_bytes": 0,
        "web_filename": None,
        "web_url": None,
        "web_size_bytes": 0,
        "hf_uri": "google/gemma-4-26b-a4b-it",
        "modalities": ["text"],
        "notes": "Google-hosted Gemma 4 MoE (only 4B active params, 256K context) via Gemini API. Runs in the cloud with zero laptop download for web portal users.",
    },
    {
        "id": "gemma-3-4b-it",
        "display_name": "Cloud Gemma 3 4B IT (Hosted · Lightweight 4B)",
        "format": "cloud_gemma_api",
        "recommended": False,
        "gated": False,
        "desktop_filename": None,
        "desktop_url": "https://aistudio.google.com/apikey",
        "desktop_size_bytes": 0,
        "web_filename": None,
        "web_url": None,
        "web_size_bytes": 0,
        "hf_uri": "google/gemma-3-4b-it",
        "modalities": ["text"],
        "notes": "Ultra-fast Google-hosted 4B Gemma model via Gemini API — ideal lightweight cloud fallback with zero user download.",
    },
    {
        "id": "gemma-3-1b-it",
        "display_name": "Cloud Gemma 3 1B IT (Hosted · Smallest Gemma)",
        "format": "cloud_gemma_api",
        "recommended": False,
        "gated": False,
        "desktop_filename": None,
        "desktop_url": "https://aistudio.google.com/apikey",
        "desktop_size_bytes": 0,
        "web_filename": None,
        "web_url": None,
        "web_size_bytes": 0,
        "hf_uri": "google/gemma-3-1b-it",
        "modalities": ["text"],
        "notes": "Smallest Google-hosted Gemma model via Gemini API for ultra-low-latency text queries.",
    },
    {
        "id": "litert-community/gemma-4-E2B-it-litert-lm",
        "display_name": "Gemma 4 E2B IT (Local LiteRT-LM)",
        "format": "litertlm",
        "recommended": not bool(os.environ.get("K_SERVICE")),
        "gated": False,
        "desktop_filename": "gemma-4-E2B-it.litertlm",
        "desktop_url": "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it.litertlm",
        "desktop_size_bytes": 2587885568,  # ~2.47 GB
        "web_filename": "gemma-4-E2B-it-gpu.litertlm",
        "web_url": "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it-gpu.litertlm",
        "web_size_bytes": 2340421632,  # ~2.23 GB
        "hf_uri": "hf://litert-community/gemma-4-E2B-it-litert-lm",
        "modalities": ["text", "image", "audio"],
        "notes": "Recommended for local Windows/macOS/Linux & Browser WebGPU. 2/4/8-bit mixed quantization with memory-mapped embeddings (~1.4-1.8 GB RAM for text).",
    },
    {
        "id": "google/gemma-4-E2B-it",
        "display_name": "Gemma 4 E2B IT (HuggingFace Safetensors)",
        "format": "safetensors",
        "recommended": False,
        "gated": False,
        "desktop_filename": None,
        "desktop_url": "https://huggingface.co/google/gemma-4-E2B-it",
        "desktop_size_bytes": 10200000000,
        "web_filename": None,
        "web_url": None,
        "web_size_bytes": None,
        "hf_uri": "google/gemma-4-E2B-it",
        "modalities": ["text", "image", "audio"],
        "notes": "Full PyTorch/Transformers instruction-tuned checkpoint (5.1B total / 2.3B effective params, 128K context). Best on 12+ GB RAM / GPU workstations or converted to .litertlm.",
    },
    {
        "id": "google/gemma-4-E2B",
        "display_name": "Gemma 4 E2B Base (HuggingFace Safetensors)",
        "format": "safetensors",
        "recommended": False,
        "gated": False,
        "desktop_filename": None,
        "desktop_url": "https://huggingface.co/google/gemma-4-E2B",
        "desktop_size_bytes": 10200000000,
        "web_filename": None,
        "web_url": None,
        "web_size_bytes": None,
        "hf_uri": "google/gemma-4-E2B",
        "modalities": ["text", "image", "audio"],
        "notes": "Pre-trained base Gemma 4 E2B checkpoint for custom fine-tuning / few-shot completion via Transformers or litert-torch export.",
    },
]


def ensure_directories() -> None:
    for d in (DATA_DIR, STORES_DIR, SNAPSHOT_DIR, BACKUP_DIR, MODEL_DIR):
        d.mkdir(parents=True, exist_ok=True)
