# Contributing to KiranaPulse

Thank you for contributing to **KiranaPulse** — an open-source, local-first Indian kirana POS, GST billing, Khatabook-inspired Udhaar ledger, DPDP compliance, holdout lift lab, and on-device Gemma 4 E2B Digital Accountant.

## Local Development Setup

### Prerequisites
- Python 3.12+
- Node.js 22+ & npm

### 1. Run the App Locally
```bash
git clone https://github.com/gaikarkshitij/kiranapulse.git
cd kiranapulse
./start.sh
```
Or run backend + Vite hot-reload separately:
```bash
./start.sh --dev
```

### 2. Run Tests & Type Checks
```bash
# Backend unit & E2E API tests
cd server
.venv/bin/pytest -v

# Frontend TypeScript check & production build
cd ../web
npx tsc -b --noEmit && npm run build
```

## Design & Architecture Guidelines
- Read [DESIGN.md](./DESIGN.md) before modifying UI styles or animations.
- Do not edit verbatim files under `web/src/components/liquid-glass/` — customize via props and Tailwind classes.
- Never commit `.db` files, `.litertlm` model weights, `.env` secrets, `vendor/`, or `.firebaserc`.
- All currency values use integer paise (`100 paise = ₹1`) and quantities use integer base units (`g`, `ml`, `count`) to avoid floating-point rounding drift.

## Pull Requests
1. Fork the repository and create a descriptive feature branch.
2. Ensure both `pytest` and `tsc + vite build` pass with zero errors.
3. Open a pull request explaining the user-facing change and how you verified it.
