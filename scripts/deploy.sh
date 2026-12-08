#!/usr/bin/env bash
# FELIX Pay 一键部署脚本 (中英注释)
# FELIX Pay One-Click Deploy Script (EN comments)

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

echo "========================================"
echo " FELIX Pay 一键部署 / One-Click Deploy"
echo "========================================"

# ---------- 检查工具 | Check tools ----------
for cmd in docker go node npm; do
  if ! command -v "$cmd" &>/dev/null; then
    echo "[ERR] 未安装 $cmd，请先安装 / $cmd not installed, please install first"
    exit 1
  fi
done

# ---------- 检查 .env ----------
ENV_FILE="$ROOT_DIR/.env"
if [ ! -f "$ENV_FILE" ]; then
  echo "[INFO] 未发现 .env，从 .env.example 复制 / .env not found, copy from .env.example"
  cp "$ROOT_DIR/.env.example" "$ENV_FILE"
fi
echo "[INFO] 使用环境文件 / Using env file: $ENV_FILE"

# ---------- 启动 PostgreSQL | Start PostgreSQL ----------
echo "[1/6] 启动 PostgreSQL / Starting PostgreSQL..."
if docker compose ps --services 2>/dev/null | grep -q postgres; then
  docker compose up -d postgres
else
  docker compose up -d
fi
echo "[OK] PostgreSQL 已启动 / PostgreSQL started"

# 等待 PostgreSQL 就绪 | Wait for PostgreSQL ready
for i in $(seq 1 30); do
  if docker exec felix-pay-postgres pg_isready -U felix -d felix_pay &>/dev/null 2>&1; then
    echo "[OK] PostgreSQL 就绪 / PostgreSQL ready"
    break
  fi
  sleep 1
done

# ---------- 编译 Go 二进制 | Build Go binaries ----------
echo "[2/6] 编译 Go 后端 / relayer / indexer / Building Go binaries..."
cd "$ROOT_DIR/backend"
go build -o /tmp/felix-server ./cmd/server
go build -o /tmp/felix-relayer ./cmd/relayer
go build -o /tmp/felix-indexer ./cmd/indexer
go build -o /tmp/felix-migrate ./cmd/migrate
echo "[OK] Go 二进制编译完成 / Go binaries built"

# ---------- 数据库迁移 | DB Migration ----------
echo "[3/6] 执行数据库迁移 / Running DB migration..."
set -a
. "$ENV_FILE"
set +a
/tmp/felix-migrate
echo "[OK] 数据库迁移完成 / DB migration done"

# ---------- 启动后端服务 | Start backend services ----------
echo "[4/6] 启动后端 / relayer / indexer / Starting backend services..."
pkill -f felix-server 2>/dev/null || true
pkill -f felix-relayer 2>/dev/null || true
pkill -f felix-indexer 2>/dev/null || true

nohup /tmp/felix-server > /tmp/felix-server.log 2>&1 < /dev/null &
nohup /tmp/felix-relayer > /tmp/felix-relayer.log 2>&1 < /dev/null &
nohup /tmp/felix-indexer > /tmp/felix-indexer.log 2>&1 < /dev/null &

# 等待后端健康检查 | Wait for backend health
for i in $(seq 1 30); do
  if curl -sf "http://127.0.0.1:9090/healthz" &>/dev/null; then
    echo "[OK] 后端 API 就绪 (9090) / Backend API ready (9090)"
    break
  fi
  sleep 1
done

for i in $(seq 1 30); do
  if curl -sf "http://127.0.0.1:9091/healthz" &>/dev/null; then
    echo "[OK] Relayer 就绪 (9091) / Relayer ready (9091)"
    break
  fi
  sleep 1
done

# ---------- 启动前端 | Start frontend ----------
echo "[5/6] 启动前端 / Starting frontend..."
cd "$ROOT_DIR/frontend"
if [ ! -d node_modules ]; then
  npm install
fi
nohup npm run dev > /tmp/felix-frontend.log 2>&1 < /dev/null &

# 等待前端就绪 | Wait for frontend ready
for i in $(seq 1 40); do
  if curl -sf "http://127.0.0.1:3000/" &>/dev/null; then
    echo "[OK] 前端就绪 (3000) / Frontend ready (3000)"
    break
  fi
  sleep 2
done

# ---------- 完成 | Done ----------
echo "[6/6] 部署完成 / Deploy completed"
echo ""
echo "========================================"
echo " 服务地址 / Service URLs"
echo "========================================"
echo "  商户后台 / Merchant Dashboard: http://localhost:3000"
echo "  发票管理 / Invoices:          http://localhost:3000/invoices"
echo "  后端 API / Backend API:       http://localhost:9090"
echo "  Relayer:                      http://localhost:9091"
echo "  PostgreSQL:                   localhost:5433"
echo ""
echo " 查看日志 / View logs:"
echo "  后端 / Backend:  tail -f /tmp/felix-server.log"
echo "  Relayer:         tail -f /tmp/felix-relayer.log"
echo "  Indexer:         tail -f /tmp/felix-indexer.log"
echo "  前端 / Frontend: tail -f /tmp/felix-frontend.log"
echo ""
echo " 提示 / Tip:"
echo "  若需对外演示，使用隧道 / For public demo, use a tunnel:"
echo "    cloudflared tunnel --url http://localhost:3000"
echo "    或 / or:  ngrok http 3000"
echo "========================================"
