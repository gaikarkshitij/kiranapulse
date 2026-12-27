# KiranaPulse — Open-Source Kirana POS, GST Billing, Udhaar Khata & Gemma 4 E2B Digital Accountant

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**Live App (Google Cloud Run):** https://kiranapulse.cloud.run (also at https://kiranapulse-712771355024.asia-southeast1.run.app)

Open-source, local-first web application implementing **[KiranaPulse PRD v4.0](./docs/KiranaPulse_PRD_v4.md)** — built for Indian kirana stores with **Google Sign-In & multi-store Kirana accounts**, sub-30s Counter POS billing, 58mm/80mm thermal & A4 GST invoices, Khatabook-inspired Udhaar Bahi-Khata, DPDP Act compliance, holdout-measured replenishment nudges, and an on-device **Gemma 4 E2B Digital Accountant**.

Designed to run locally (`http://localhost:8765`), host serverless on **Google Cloud Run**, and package cleanly into **macOS (`.dmg`)** and **Windows (`.msi`)** desktop apps via **Tauri v2** without rewriting the UI or business logic.

---

## Quick Start (Local Hosting)

```bash
git clone https://github.com/gaikarkshitij/kiranapulse.git
cd kiranapulse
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

KiranaPulse explicitly supports all three Gemma 4 E2B checkpoints in **Digital Accountant (`Digital Accountant` tab)**:

| Model ID | Format | Best Runtime |
|---|---|---|
| `litert-community/gemma-4-E2B-it-litert-lm` *(Recommended)* | `.litertlm` (2.47 GB CPU/GPU, 2.23 GB WebGPU) | **LiteRT-LM Python (`litert-lm==0.20.1`)**, **`litert-lm serve` (:9379)**, or **Browser WebGPU (`@litert-lm/core`)** |
| `google/gemma-4-E2B-it` | HuggingFace Safetensors (IT, 128K context) | **HuggingFace Transformers** (`pip install torch transformers`) or convert to `.litertlm` |
| `google/gemma-4-E2B` | HuggingFace Safetensors (Base) | **HuggingFace Transformers** for custom fine-tuning / completion |

### Option 0 — Hosted Cloud Gemma AI on Web Portal (Zero Laptop Download)
When hosted on Google Cloud Run (or any server), set a free Google AI Studio key (`GEMINI_API_KEY`) so web portal users get live **Cloud Gemma 4 (`gemma-4-26b-a4b-it`)** / **Cloud Gemma 3 4B (`gemma-3-4b-it`)** directly in the browser with zero local model download:
```bash
export GEMINI_API_KEY="your-free-aistudio-key"
```
If `GEMINI_API_KEY` is not set, KiranaPulse seamlessly runs its instant **Offline Rule Engine** (grounded in live SQLite) and still supports client-side **Browser WebGPU Gemma 4 E2B**.

### Option A — 1-Click In-App Download (Local Desktop / Server)
1. Open **Digital Accountant** inside KiranaPulse.
2. Click **Download Desktop `.litertlm` (2.47 GB)** (resumable download from HuggingFace into `server/data/models/gemma-4-E2B-it.litertlm`, ungated Apache-2.0).
3. Once downloaded, every AI task (*WhatsApp/Parchi Order Importer*, *Craft Nudge*, *Digital Accountant Chat*, *Auto-Classify SKU*) automatically switches from the instant **Offline Rule Engine** to local **Gemma 4 E2B**.

### Option B — Browser WebGPU (`@litert-lm/core`) — Works on Cloud Run Too!
- In Chrome/Edge with WebGPU enabled, click **Load from HF (WebGPU)** or pick a local `.litertlm` file directly in the browser — Gemma 4 E2B runs client-side on your own GPU even when accessing the hosted Cloud Run app.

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

## Hosting on Google Cloud Run

KiranaPulse includes Cloud Run support out of the box ([`Procfile`](./Procfile), [`server/requirements-cloudrun.txt`](./server/requirements-cloudrun.txt), [`.gcloudignore`](./.gcloudignore)):

- Lands visitors on the **KiranaPulse Web Portal Homepage** (with top-right **Sign In with Google**, live demo launch, comparison guide, and in-app **Docs & Guide**).
- Automatically binds `0.0.0.0:${PORT:-8080}` and initializes isolated SQLite workspaces under `/tmp/kiranapulse_data` when `K_SERVICE` is detected.
- Serves the built React 19 + Tailwind v4 + Liquid Glass UI v3.1 frontend (`web/dist/`) directly from FastAPI with `Cache-Control: no-store` on `index.html`.
- Supports **Hosted Cloud Gemma (`gemma-4-26b-a4b-it` / `gemma-3-4b-it`)** via `GEMINI_API_KEY`, client-side **Browser WebGPU Gemma 4 E2B** (`@litert-lm/core`), and instant **Offline Rule Engine** with zero server GPU cost.

### Multi-Store Kirana Accounts & Google Sign-In (Firebase Auth + Cloud Firestore)

- Visitors can explore the Portal Homepage, read the in-app **Docs & Guide**, and test the seeded **Demo Store (Sharma Kirana, Jaipur)** immediately with no sign-in wall.
- Clicking **Sign In** (top-right corner) lets any Kirana store owner sign in with Google, create one or more isolated Kirana store accounts (with custom GST mode, state code, GSTIN, UPI VPA, and optional 46-SKU starter catalog), and switch between stores.
- Store profiles persist in **Cloud Firestore Enterprise** (governed by [`firestore.rules`](./firestore.rules) & [`firebase-blueprint.json`](./firebase-blueprint.json)), easily supporting our Early Access cohort (first 100+ stores) on Starter Tier, while the FastAPI backend verifies every Firebase Auth ID token via `google-auth` and isolates each store into its own SQLite namespace.
- For self-hosted clones, copy [`firebase-applet-config.example.json`](./firebase-applet-config.example.json) to `firebase-applet-config.json` with your own Firebase project settings, or leave it absent to run 100% locally in Demo Store mode.

---

## Implemented PRD v4.0 Capabilities

- **Sub-30s Counter POS & Receipt Register:** Hinglish/Devanagari phonetic + trigram search (`"chini"`, `"चीनी"`, `"sarson tel"`), barcode scanner burst detection, `₹` amount-based loose billing (`"₹50 sugar"`), RS-232/USB-serial weighing scale (`F8` + live simulator), multi-MRP batch picker, `F9` parked bills, Cash Change Calculator, split Cash + UPI + Udhaar with Owner PIN credit override, dynamic UPI QR (`upi://pay?...`) + 1-key **UPI Mila**, 58mm/80mm thermal raster preview, A4 GST Tax Invoice, WhatsApp digital receipt share, ESC/POS `.bin` download, and Sales Returns / GST Credit Notes with automatic stock reversal.
- **Canonical Household Replenishment & Holdout Lift Lab:** 2-day top-up merging, `>2.5x` long-gap filtering, median baseline + Monthly-Ration Day detector, leakage win-back, 7-day consolidated baskets, deterministic SHA-256 **15% random holdout**, **Incremental Retained Revenue (`₹/mo`) + 95% CI**, and 90-day **Model Governance** backtest against naive last-interval baseline.
- **Compliant WhatsApp Queue:** `whatsapp://send` / `wa.me` deep links (owner always hits Send), delivery-aware Hindi/Hinglish/English/Marathi/Telugu templates, quiet hours (`21:00–09:00` + demo override), 14-day & 2/month household caps, 3-miss suppression, `"Order aaya"` → Pending Orders → 1-click POS load.
- **DPDP Act & GST Accounting:** Versioned consent log, immediate `"STOP"` opt-out, lawful erasure (defers when udhaar > ₹0, retains B2B GSTIN invoices 72 months, anonymizes B2C), printable Hindi counter poster, breach notice generator, AES-256-GCM encrypted backups with verified Recovery Key, GSTR-1 JSON, CMP-08, GSTR-4, GSTR-3B, and Tally XML export.

---

## Packaging for macOS & Windows (Tauri v2 Path)

> **Coming soon:** a one-click KiranaPulse app for Windows 10/11 and macOS (Apple silicon & Intel) that works fully offline. No release date yet — watch [Releases](https://github.com/gaikarkshitij/kiranapulse/releases). Until then, use the free web portal at https://kiranapulse.cloud.run or run `./start.sh` from this repo.

The project is split cleanly so desktop packaging requires no app rewrite:
1. `web/dist/` compiles to static HTML/JS/CSS for Tauri's `frontendDist` (WebView2 on Windows 10 22H2 / Windows 11, WKWebView on macOS).
2. `server/` can either run as a Tauri sidecar (`pyinstaller` / embedded Python + `litert-lm`) or its pure domain logic can be ported module-by-module to Rust while keeping the exact SQLite schema (`server/app/db.py`) and HTTP contract unchanged.

---

## Tests & Contributing

```bash
cd server && .venv/bin/pytest -v
cd ../web && npx tsc -b --noEmit && npm run build
```

See [DESIGN.md](./DESIGN.md) and [CONTRIBUTING.md](./CONTRIBUTING.md) for architecture and contribution guidelines. Licensed under the [MIT License](./LICENSE).
