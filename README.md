# KiranaPulse — Local-First Kirana POS, Accounting, DPDP Compliance & Household Replenishment

End-to-end local web application implementing **KiranaPulse PRD v4.0** (`../KiranaPulse_PRD_v4.md`), designed to run 100% locally on your machine today (`http://localhost:8765`) and package cleanly into **macOS (`.dmg`)** and **Windows (`.msi`)** desktop apps via **Tauri v2** without rewriting the UI or business logic.

---

## Quick Start (Local Hosting)

```bash
cd /home/antigravity/kiranapulse
chmod +x start.sh
./start.sh
```

Then open `http://localhost:8765` in your browser.

- **Dev hot-reload mode:** `./start.sh --dev` (FastAPI on `:8765`, Vite on `:5173`)
- **With LiteRT-LM OpenAI server:** `./start.sh --litert-server` (also serves `/v1/chat/completions` on `:9379`)
- **Demo PINs:**
  - **Owner (full access):** `1234` (*Ramesh Sharma*)
  - **Counter Helper (POS & Queue only; backend enforces 403 on Settings/Reports/Erasure):** `0000` (*Aman Verma*)

---

## Running Local Gemma 4 E2B Models

KiranaPulse explicitly supports all three requested Gemma 4 E2B checkpoints in **Digital Accountant (`Digital Accountant` tab)**:

| Model ID | Format | Best Runtime |
|---|---|---|
| `litert-community/gemma-4-E2B-it-litert-lm` *(Recommended)* | `.litertlm` (2.47 GB CPU/GPU, 2.23 GB WebGPU) | **LiteRT-LM Python (`litert-lm==0.20.1`)**, **`litert-lm serve` (:9379)**, or **Browser WebGPU (`@litert-lm/core`)** |
| `google/gemma-4-E2B-it` | HuggingFace Safetensors (IT, 128K context) | **HuggingFace Transformers** (`pip install torch transformers`) or convert to `.litertlm` |
| `google/gemma-4-E2B` | HuggingFace Safetensors (Base) | **HuggingFace Transformers** for custom fine-tuning / completion |

### Option A — 1-Click In-App Download (Recommended)
1. Open **Digital Accountant** inside KiranaPulse.
2. Click **Download Desktop `.litertlm` (2.47 GB)** (resumable download from HuggingFace into `server/data/models/gemma-4-E2B-it.litertlm`, ungated Apache-2.0).
3. Once downloaded, every AI task (*WhatsApp/Parchi Order Importer*, *Craft Nudge*, *Digital Accountant Chat*, *Auto-Classify SKU*) automatically switches from the instant **Offline Rule Engine** to local **Gemma 4 E2B**.

### Option B — Browser WebGPU (`@litert-lm/core`)
- In Chrome/Edge with WebGPU enabled, click **Load from HF (WebGPU)** or pick a local `.litertlm` file directly in the browser — inference executes client-side on your GPU with zero backend AI load.

### Option C — Standalone `litert-lm serve`
```bash
server/.venv/bin/litert-lm import --from-huggingface-repo=litert-community/gemma-4-E2B-it-litert-lm gemma-4-E2B-it.litertlm gemma4-e2b
server/.venv/bin/litert-lm serve --port 9379
```

### Option D — `google/gemma-4-E2B-it` / `google/gemma-4-E2B` via Transformers
```bash
server/.venv/bin/pip install torch transformers accelerate
```
Then select `google/gemma-4-E2B-it` (or `google/gemma-4-E2B`) and runtime `hf_transformers` in the Digital Accountant tab.

---

## Implemented PRD v4.0 Capabilities

- **Sub-30s Counter POS:** Hinglish/Devanagari phonetic + trigram search (`"chini"`, `"चीनी"`, `"sarson tel"`), barcode scanner burst detection, `₹` amount-based loose billing (`"₹50 sugar"`), RS-232/USB-serial weighing scale (`F8` + live simulator), multi-MRP batch picker, `F9` parked bills, split Cash + UPI + Udhaar with Owner PIN credit override, dynamic UPI QR (`upi://pay?...`) + 1-key **UPI Mila**, and Hindi+English raster thermal receipt preview + ESC/POS `.bin` download.
- **Canonical Household Replenishment & Holdout Lift Lab:** 2-day top-up merging, `>2.5x` long-gap filtering, median baseline + Monthly-Ration Day detector, leakage win-back, 7-day consolidated baskets, deterministic SHA-256 **15% random holdout**, **Incremental Retained Revenue (`₹/mo`) + 95% CI**, and 90-day **Model Governance** backtest against naive last-interval baseline.
- **Compliant WhatsApp Queue:** `whatsapp://send` / `wa.me` deep links (owner always hits Send), delivery-aware Hindi/Hinglish/English/Marathi/Telugu templates, quiet hours (`21:00–09:00` + demo override), 14-day & 2/month household caps, 3-miss suppression, `"Order aaya"` → Pending Orders → 1-click POS load.
- **DPDP Act & GST Accounting:** Versioned consent log, immediate `"STOP"` opt-out, lawful erasure (defers when udhaar > ₹0, retains B2B GSTIN invoices 72 months, anonymizes B2C), printable Hindi counter poster, breach notice generator, AES-256-GCM encrypted backups with verified Recovery Key, GSTR-1 JSON, CMP-08, GSTR-4, GSTR-3B, and Tally XML export.

---

## Packaging for macOS & Windows Later (Tauri v2 Path)

The project is split cleanly so desktop packaging requires no app rewrite:
1. `web/dist/` compiles to static HTML/JS/CSS for Tauri's `frontendDist` (WebView2 on Windows 10 22H2 / Windows 11, WKWebView on macOS).
2. `server/` can either run as a Tauri sidecar (`pyinstaller` / embedded Python + `litert-lm`) or its pure domain logic can be ported module-by-module to Rust while keeping the exact SQLite schema (`server/app/db.py`) and HTTP contract unchanged.

---

## Tests

```bash
cd /home/antigravity/kiranapulse/server && .venv/bin/pytest -v
cd /home/antigravity/kiranapulse/web && npx tsc --noEmit && npm run build
```
