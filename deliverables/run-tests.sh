#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "============================================================"
echo "  Hotel Rate Comparator — Full Test, Security & Latency Run"
echo "============================================================"

if [ ! -d "$ROOT_DIR/backend/node_modules" ]; then
  echo "[setup] Installing backend dependencies..."
  npm --prefix "$ROOT_DIR/backend" install
fi

if [ ! -d "$ROOT_DIR/frontend/node_modules" ]; then
  echo "[setup] Installing frontend dependencies..."
  npm --prefix "$ROOT_DIR/frontend" install
fi

echo ""
echo "[1/4] Typechecking backend..."
npm --prefix "$ROOT_DIR/backend" run typecheck

echo ""
echo "[2/4] Typechecking and building frontend..."
npm --prefix "$ROOT_DIR/frontend" run typecheck
npm --prefix "$ROOT_DIR/frontend" run build

echo ""
echo "[3/4] Running unit, Temporal workflow (basic + advanced), security, and latency tests..."
npm --prefix "$ROOT_DIR/backend" test

echo ""
echo "[4/4] All checks passed cleanly!"
