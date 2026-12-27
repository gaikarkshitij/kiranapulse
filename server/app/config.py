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
SNAPSHOT_DIR = DATA_DIR / "snapshots"
BACKUP_DIR = DATA_DIR / "backups"
MODEL_DIR = Path(os.environ.get("KIRANAPULSE_MODEL_DIR", DATA_DIR / "models"))
WEB_DIST_DIR = PROJECT_ROOT / "web" / "dist"

APP_VERSION = "4.0.0"
STATUTORY_PACK_VERSION = "GST-2.0-2025.09.22"
DPDP_NOTICE_VERSION = "v1.0-2026-12"

# All 3 models requested by the user are explicitly registered here.
AI_MODEL_CATALOG = [
    {
        "id": "litert-community/gemma-4-E2B-it-litert-lm",
        "display_name": "Gemma 4 E2B IT (LiteRT-LM)",
        "format": "litertlm",
        "recommended": True,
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
    for d in (DATA_DIR, SNAPSHOT_DIR, BACKUP_DIR, MODEL_DIR):
        d.mkdir(parents=True, exist_ok=True)
