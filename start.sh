#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$ROOT_DIR/server"
WEB_DIR="$ROOT_DIR/web"
PORT="${KIRANAPULSE_PORT:-8765}"

DEV_MODE=0
LITERT_SERVER=0

for arg in "$@"; do
  case "$arg" in
    --dev) DEV_MODE=1 ;;
    --litert-server) LITERT_SERVER=1 ;;
    *)
      echo "Usage: $0 [--dev] [--litert-server]"
      exit 1
      ;;
  esac
done

# Ensure Python virtualenv exists
if [ ! -d "$SERVER_DIR/.venv" ]; then
  echo "[KiranaPulse] Creating Python virtualenv..."
  python3 -m venv "$SERVER_DIR/.venv"
  "$SERVER_DIR/.venv/bin/pip" install -r "$SERVER_DIR/requirements.txt"
fi

# Build frontend bundle if needed (unless --dev)
if [ "$DEV_MODE" -eq 0 ] && [ ! -f "$WEB_DIR/dist/index.html" ]; then
  echo "[KiranaPulse] Building frontend bundle..."
  (cd "$WEB_DIR" && npm install && npm run build)
fi

PIDS=()
cleanup() {
  for pid in "${PIDS[@]:-}"; do
    kill "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT INT TERM

if [ "$LITERT_SERVER" -eq 1 ]; then
  MODEL_FILE="$SERVER_DIR/data/models/gemma-4-E2B-it.litertlm"
  if [ -f "$MODEL_FILE" ]; then
    echo "[KiranaPulse] Starting LiteRT-LM OpenAI-compatible server on :9379..."
    "$SERVER_DIR/.venv/bin/litert-lm" serve --model-path "$MODEL_FILE" --port 9379 &
    PIDS+=($!)
  else
    echo "[KiranaPulse] Model $MODEL_FILE not found yet. Download it from the Digital Accountant tab or HuggingFace first."
  fi
fi

if [ "$DEV_MODE" -eq 1 ]; then
  echo "[KiranaPulse] Starting FastAPI on :$PORT and Vite Dev Server on :5173..."
  (cd "$SERVER_DIR" && "$SERVER_DIR/.venv/bin/uvicorn" app.main:app --host 0.0.0.0 --port "$PORT" --reload) &
  PIDS+=($!)
  (cd "$WEB_DIR" && npm run dev)
else
  echo "[KiranaPulse] Starting KiranaPulse locally at http://localhost:$PORT"
  cd "$SERVER_DIR"
  exec env PYTHONUNBUFFERED=1 KIRANAPULSE_PORT="$PORT" "$SERVER_DIR/.venv/bin/python" "$SERVER_DIR/run_server.py"
fi
