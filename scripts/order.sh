#!/usr/bin/env bash
# FELIX Pay 单笔下单入口 / FELIX Pay Single Order Entry
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

# 依赖检查：node 与 frontend/node_modules 中的 viem
if ! command -v node &>/dev/null; then
  echo "[ERR] 未安装 Node.js / Node.js not installed"
  exit 1
fi

if [ ! -d frontend/node_modules/viem ]; then
  echo "[INFO] 缺少 viem，安装前端依赖 / missing viem, installing frontend deps..."
  (cd frontend && npm install)
fi

if [ ! -f .env ]; then
  echo "[ERR] 未找到 .env，请先 / .env not found, run: cp .env.example .env"
  exit 1
fi

node scripts/order.js
