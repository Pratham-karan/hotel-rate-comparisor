#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PIDS=()

cleanup() {
  echo ""
  echo "[shutdown] Stopping all services..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
  echo "[shutdown] Clean exit."
}
trap cleanup EXIT INT TERM

wait_for_port() {
  local host="$1"
  local port="$2"
  local attempts="${3:-40}"
  for _ in $(seq 1 "$attempts"); do
    if node -e "const s=require('net').createConnection({host:'$host',port:$port});s.on('connect',()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1));" 2>/dev/null; then
      return 0
    fi
    sleep 0.5
  done
  return 1
}

if [ ! -d "$ROOT_DIR/backend/node_modules" ]; then
  echo "[setup] Installing backend dependencies..."
  npm --prefix "$ROOT_DIR/backend" install
fi

if [ ! -d "$ROOT_DIR/frontend/node_modules" ]; then
  echo "[setup] Installing frontend dependencies..."
  npm --prefix "$ROOT_DIR/frontend" install
fi

echo "============================================================"
echo "  Starting Hotel Rate Comparator Stack"
echo "============================================================"

# 1. Start Temporal Dev Server (uses global 'temporal' CLI if present, else SDK dev server)
if command -v temporal >/dev/null 2>&1; then
  echo "[1/4] Starting Temporal Server via CLI on 127.0.0.1:7233 (UI :8233)..."
  temporal server start-dev --ip 127.0.0.1 --port 7233 --ui-port 8233 --log-level warn &
else
  echo "[1/4] Starting local Temporal Dev Server via SDK on 127.0.0.1:7233 (UI :8233)..."
  npx --prefix "$ROOT_DIR/backend" tsx "$ROOT_DIR/backend/src/temporal/devServer.ts" &
fi
PIDS+=($!)

echo "[wait] Waiting for Temporal server on 127.0.0.1:7233..."
wait_for_port 127.0.0.1 7233 40

# 2. Start Backend API + Mock Suppliers
echo "[2/4] Starting Backend API & Mock Suppliers on http://127.0.0.1:3001..."
npm --prefix "$ROOT_DIR/backend" run dev:server &
PIDS+=($!)

wait_for_port 127.0.0.1 3001 30

# 3. Start Temporal Worker
echo "[3/4] Starting Temporal Worker..."
npm --prefix "$ROOT_DIR/backend" run dev:worker &
PIDS+=($!)

# 4. Start Frontend Vite Server
echo "[4/4] Starting Frontend on http://localhost:5173..."
npm --prefix "$ROOT_DIR/frontend" run dev &
PIDS+=($!)

wait_for_port localhost 5173 30

echo ""
echo "============================================================"
echo "  Ready!"
echo "  Frontend UI : http://localhost:5173"
echo "  Backend API : http://127.0.0.1:3001"
echo "  Temporal UI : http://127.0.0.1:8233"
echo "  Press Ctrl+C to stop all services."
echo "============================================================"

if command -v open >/dev/null 2>&1; then
  open "http://localhost:5173" >/dev/null 2>&1 || true
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "http://localhost:5173" >/dev/null 2>&1 || true
fi

wait
