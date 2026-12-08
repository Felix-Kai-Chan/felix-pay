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
for cmd in docker go node npm curl; do
  if ! command -v "$cmd" &>/dev/null; then
    echo "[ERR] 未安装 $cmd，请先安装 / $cmd not installed, please install first"
    exit 1
  fi
done

# Docker 守护进程必须运行，否则 compose 与镜像都无法拉起
if ! docker info &>/dev/null; then
  echo "[ERR] Docker 未运行，请先启动 Docker Desktop / Docker daemon is not running"
  exit 1
fi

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
DB_READY=0
for i in $(seq 1 30); do
  if docker compose exec -T postgres pg_isready &>/dev/null 2>&1; then
    DB_READY=1
    echo "[OK] PostgreSQL 就绪 / PostgreSQL ready"
    break
  fi
  sleep 1
done
if [ "$DB_READY" -eq 0 ]; then
  echo "[ERR] PostgreSQL 未能就绪，请检查 / PostgreSQL not ready, check: docker compose logs postgres"
  exit 1
fi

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

# 合约地址缺失时明确警告：服务能起，但链上支付不可用
if ! grep -qE '^CONTRACT_ADDR=0x[0-9a-fA-F]{40}$' "$ENV_FILE"; then
  echo "[WARN] .env 中没有有效的 CONTRACT_ADDR / no valid CONTRACT_ADDR in .env"
  echo "       页面可打开、可下单，但 relayer 无法广播 / UI works but relayer cannot broadcast"
fi

# ---------- 启动后端服务 | Start backend services ----------
echo "[4/6] 启动后端 / relayer / indexer / Starting backend services..."
pkill -f felix-server 2>/dev/null || true
pkill -f felix-relayer 2>/dev/null || true
pkill -f felix-indexer 2>/dev/null || true

nohup /tmp/felix-server > /tmp/felix-server.log 2>&1 < /dev/null &
nohup /tmp/felix-relayer > /tmp/felix-relayer.log 2>&1 < /dev/null &
nohup /tmp/felix-indexer > /tmp/felix-indexer.log 2>&1 < /dev/null &

# 等待后端健康检查 | Wait for backend health
API_READY=0
for i in $(seq 1 30); do
  if curl -sf "http://127.0.0.1:9090/healthz" &>/dev/null; then
    API_READY=1
    echo "[OK] 后端 API 就绪 (9090) / Backend API ready (9090)"
    break
  fi
  sleep 1
done
if [ "$API_READY" -eq 0 ]; then
  echo "[ERR] 后端未就绪 / Backend not ready. Check: tail -f /tmp/felix-server.log"
  exit 1
fi

RELAYER_READY=0
for i in $(seq 1 30); do
  if curl -sf "http://127.0.0.1:9091/healthz" &>/dev/null; then
    RELAYER_READY=1
    echo "[OK] Relayer 就绪 (9091) / Relayer ready (9091)"
    break
  fi
  sleep 1
done
if [ "$RELAYER_READY" -eq 0 ]; then
  echo "[ERR] Relayer 未就绪 / Relayer not ready. Check: tail -f /tmp/felix-relayer.log"
  exit 1
fi

# ---------- 启动前端 | Start frontend ----------
echo "[5/6] 启动前端 / Starting frontend..."
cd "$ROOT_DIR/frontend"
if [ ! -f .env.local ]; then
  echo "[INFO] 未发现 frontend/.env.local，从 .env.example 生成 / creating frontend/.env.local"
  cp .env.example .env.local
fi
if [ ! -d node_modules ]; then
  echo "[INFO] 安装前端依赖 / Installing frontend deps..."
  npm install
fi
# 下单脚本依赖 frontend/node_modules 里的 viem
if [ ! -d node_modules/viem ]; then
  echo "[ERR] 缺少 viem 依赖，请运行 / missing viem, run: cd frontend && npm install"
  exit 1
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
