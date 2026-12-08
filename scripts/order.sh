#!/usr/bin/env bash
# FELIX Pay 下单脚本入口 / FELIX Pay Order Script Entry
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -d frontend/node_modules ]; then
  echo "[INFO] 前端依赖未安装，先 npm install / Frontend deps not installed, running npm install"
  (cd frontend && npm install)
fi

node scripts/order.js
