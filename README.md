# FELIX Pay

稳定币收款支付系统 — QDay Aevum Builder Challenge #1  
Stablecoin payment system — QDay Aevum Builder Challenge #1

> **状态：MVP 已验证**  
> 已跑通：合约部署（Aevum Testnet）→ 后端 API → relayer 广播 → indexer 索引 → 前端展示的完整链路。

> **Status: MVP verified**  
> Full chain verified: Contract deployment (Aevum Testnet) → Backend API → Relayer broadcast → Indexer indexing → Frontend display.

---

## 一 / 1 · 项目定位 | Project Positioning

FELIX Pay 面向中小型 Web3 商户，解决稳定币收款基础问题：

- 商户创建收款订单；
- 付款方用稳定币（tUSD8）完成支付；
- Relayer 代发链上交易，付款方零 gas；
- Indexer 索引链上事件，前端展示支付状态。

FELIX Pay targets small Web3 merchants for stablecoin collection basics:

- Merchants create payment orders;
- Payers pay with stablecoin (tUSD8);
- Relayer broadcasts on-chain transactions, payer pays zero gas;
- Indexer indexes on-chain events; frontend displays payment status.

---

## 二 / 2 · 技术架构 | Tech Stack

| 层 / Layer | 技术 / Tech | 目录 / Dir | 当前状态 / Status |
|---|---|---|---|
| 前端 / Frontend | Next.js 16 + React 19 + TypeScript + Tailwind | `frontend/` | 已实现商户后台 + 收银台页 |
| 后端 API / Backend API | Go 1.25 + Gin | `backend/` | `/api/v1/orders`, `/healthz` |
| 计划 / Planner | Go | `backend/cmd/indexer` | 链上事件索引器 |
| 链上合约 / Chain | Solidity + Foundry | `contracts/` | Payment 合约已部署到 Aevum |
| 数据库 / Database | PostgreSQL 18 | `docker-compose.yml` | 本地 5433 |

网络：Aevum Testnet（Chain ID 44005），RPC `https://rpc-test.qday.info`

---

## 三 / 3 · 快速开始 | Quick Start

### 3.1 环境要求 | Requirements

| 工具 | 版本 |
|---|---|
| Go | 1.25+ |
| Node.js | 22+ |
| Docker | 任意稳定版 |
| npm | 10+ |

### 3.2 一键部署 | One-Click Deploy

本地一键启动：PostgreSQL + 后端 API + Relayer + Indexer + 前端：

```bash
chmod +x scripts/deploy.sh
./scripts/deploy.sh
```

该脚本会：

1. 启动 PostgreSQL（Docker，端口 5433）；
2. 编译 Go 后端/relayer/indexer；
3. 运行数据库迁移；
4. 启动后端（9090）、relayer（9091）、indexer；
5. 启动前端（3000）。

### 3.3 配置说明 | Configuration

复制 `.env.example` 到 `.env` 并填写：

```bash
cp .env.example .env
```

关键变量：

| 变量 | 说明 | 默认值 |
|---|---|---|
| `CONTRACT_ADDR` | Payment 合约地址 | (需先部署) |
| `RELAYER_PRIVATE_KEY` | Relayer 热钱包私钥 | (必填，不入库) |
| `TUSD8_ADDRESS` | tUSD8 合约地址 | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| `RPC_URL` | Aevum RPC | `https://rpc-test.qday.info` |
| `API_PORT` | 后端端口 | `9090` |
| `RELAYER_PORT` | Relayer 端口 | `9091` |
| `NEXT_PUBLIC_CHAIN` | 前端链配置 | `aevum` |
| `NEXT_PUBLIC_CHAIN_ID` | 前端链 ID | `44005` |

---

## 四 / 4 · 核心功能 | Core Features

### 商户端 | Merchant

| 功能 | 路径 |
|---|---|
| 创建发票/订单 | `/invoices/create` |
| 查看发票列表 | `/invoices` |
| 收银台页面 | `/checkout?paymentId=...` |
| 支付详情 | `/payments/[paymentId]` |
| 系统设置 | `/settings` |

### 付款方 | Payer

- 打开收银台链接，钱包签名 EIP-712 授权；
- Relayer 代发链上交易，付款方零 gas；
- 支付状态实时刷新；
- 支持在 Aevum Explorer 查看链上交易。

---

## 五 / 5 · 下单脚本 | Order Script

创建订单 + 签名 + 广播（一条命令）：

```bash
chmod +x scripts/order.sh
./scripts/order.sh
```

脚本会自动：

1. 调用后端创建订单；
2. 用 EIP-712 对订单签名；
3. 提交 relayer 广播到 Aevum；
4. 打印 `txHash` 与 Explorer 链接。

---

## 六 / 6 · 部署方案 | Deployment

### 方案 A：本地演示（推荐黑客松）

```bash
./scripts/deploy.sh
```

前端访问：`http://localhost:3000`

### 方案 B：Render（免费额度可跑通）

仓库已提供 `deploy/render.yaml`：

1. Render 控制台 → New → Blueprint；
2. 选择本仓库；
3. 填写 `CONTRACT_ADDR`、`RELAYER_PRIVATE_KEY`、`TUSD8_ADDRESS`；
4. 一键部署 Postgres + Backend + Relayer + Indexer。

前端部署到 Vercel，Root Directory 设为 `frontend`，填写 `API_PROXY_TARGET`、`RELAYER_PROXY_TARGET`、`NEXT_PUBLIC_APP_BASE_URL`。

### 方案 C：VPS（Docker Compose）

```bash
cp deploy/.env.prod.example deploy/.env.prod
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod up -d --build
```

---

## 七 / 7 · 合约地址 | Contract Addresses

| 合约 | 地址 | 网络 |
|---|---|---|
| Payment | `0x0c7e323631980f77BBEc82D1737be0a0e55888fC` | Aevum Testnet (44005) |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` | Aevum Testnet (44005) |

---

## 八 / 8 · 文档索引 | Documentation

| 文档 | 内容 |
|---|---|
| `docs/deployment.md` | 生产部署手册（Render / VPS） |
| `docs/testing-deployment.md` | 测试与本地开发 |
| `docs/payment-workflow.md` | 支付状态机与端到端流程 |
| `docs/security.md` | 威胁模型、密钥管理 |
| `FRONTEND_DEMO.md` | 前端演示说明书（黑客松展示用） |

---

## 九 / 9 · 安全约定 | Security

- **绝不提交**私钥、助记词、`.env`、`broadcast/`；
- `RELAYER_PRIVATE_KEY` 仅进入 relayer 进程；
- 前端不持有任何私钥；
- `.env` 被 `.gitignore` 忽略。

---

## 十 / 10 · 开发约定 | Conventions

- commit 使用英文祈使句，例如 `fix: indexer sync logic`；
- 主分支 `main`；
- 不在 `main` 上直接提交未验证的合约改动。

---

MIT License © FELIX Pay

---

# FELIX Pay

Stablecoin Collection Payment System — QDay Aevum Builder Challenge #1  
Stablecoin collection payment system — QDay Aevum Builder Challenge #1

> **Status: MVP verified**  
> Full chain verified: Contract deployment (Aevum Testnet) → Backend API → Relayer broadcast → Indexer indexing → Frontend display.

---

## 1 · Project Positioning

FELIX Pay targets small Web3 merchants for stablecoin collection basics:

- Merchants create payment orders;
- Payers pay with stablecoin (tUSD8);
- Relayer broadcasts on-chain transactions, payer pays zero gas;
- Indexer indexes on-chain events; frontend displays payment status.

---

## 2 · Tech Stack

| Layer | Tech | Dir | Status |
|---|---|---|---|
| Frontend | Next.js 16 + React 19 + TypeScript + Tailwind | `frontend/` | Merchant dashboard + checkout page |
| Backend API | Go 1.25 + Gin | `backend/` | `/api/v1/orders`, `/healthz` |
| Indexer | Go | `backend/cmd/indexer` | On-chain event indexer |
| Chain | Solidity + Foundry | `contracts/` | Payment deployed on Aevum |
| Database | PostgreSQL 18 | `docker-compose.yml` | Local 5433 |

Network: Aevum Testnet (Chain ID 44005), RPC `https://rpc-test.qday.info`

---

## 3 · Quick Start

### 3.1 Requirements

| Tool | Version |
|---|---|
| Go | 1.25+ |
| Node.js | 22+ |
| Docker | Any stable |
| npm | 10+ |

### 3.2 One-Click Deploy

Local one-click start: PostgreSQL + Backend API + Relayer + Indexer + Frontend:

```bash
chmod +x scripts/deploy.sh
./scripts/deploy.sh
```

The script will:

1. Start PostgreSQL (Docker, port 5433);
2. Build Go backend/relayer/indexer;
3. Run DB migration;
4. Start backend (9090), relayer (9091), indexer;
5. Start frontend (3000).

### 3.3 Configuration

Copy `.env.example` to `.env` and fill in:

```bash
cp .env.example .env
```

Key variables:

| Variable | Description | Default |
|---|---|---|
| `CONTRACT_ADDR` | Payment contract address | (deploy first) |
| `RELAYER_PRIVATE_KEY` | Relayer hot wallet private key | (required, not committed) |
| `TUSD8_ADDRESS` | tUSD8 contract address | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| `RPC_URL` | Aevum RPC | `https://rpc-test.qday.info` |
| `API_PORT` | Backend port | `9090` |
| `RELAYER_PORT` | Relayer port | `9091` |
| `NEXT_PUBLIC_CHAIN` | Frontend chain config | `aevum` |
| `NEXT_PUBLIC_CHAIN_ID` | Frontend chain ID | `44005` |

---

## 4 · Core Features

### Merchant

| Feature | Path |
|---|---|
| Create invoice/order | `/invoices/create` |
| Invoice list | `/invoices` |
| Checkout page | `/checkout?paymentId=...` |
| Payment detail | `/payments/[paymentId]` |
| Settings | `/settings` |

### Payer

- Open checkout link, sign EIP-712 authorization with wallet;
- Relayer broadcasts on-chain transaction, payer pays zero gas;
- Payment status updates in real time;
- Supports viewing transaction on Aevum Explorer.

---

## 5 · Order Script

Create order + sign + broadcast (one command):

```bash
chmod +x scripts/order.sh
./scripts/order.sh
```

The script will:

1. Call backend to create order;
2. Sign order with EIP-712;
3. Submit to relayer for broadcast to Aevum;
4. Print `txHash` and Explorer link.

---

## 6 · Deployment

### Option A: Local Demo (Recommended for Hackathon)

```bash
./scripts/deploy.sh
```

Frontend: `http://localhost:3000`

### Option B: Render (Free Tier OK)

Repo includes `deploy/render.yaml`:

1. Render Console → New → Blueprint;
2. Select this repo;
3. Fill `CONTRACT_ADDR`, `RELAYER_PRIVATE_KEY`, `TUSD8_ADDRESS`;
4. One-click deploy Postgres + Backend + Relayer + Indexer.

Frontend deploy to Vercel, Root Directory set to `frontend`, fill `API_PROXY_TARGET`, `RELAYER_PROXY_TARGET`, `NEXT_PUBLIC_APP_BASE_URL`.

### Option C: VPS (Docker Compose)

```bash
cp deploy/.env.prod.example deploy/.env.prod
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod up -d --build
```

---

## 7 · Contract Addresses

| Contract | Address | Network |
|---|---|---|
| Payment | `0x0c7e323631980f77BBEc82D1737be0a0e55888fC` | Aevum Testnet (44005) |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` | Aevum Testnet (44005) |

---

## 8 · Documentation

| Doc | Content |
|---|---|
| `docs/deployment.md` | Production deployment (Render / VPS) |
| `docs/testing-deployment.md` | Testing & local development |
| `docs/payment-workflow.md` | Payment state machine & E2E flow |
| `docs/security.md` | Threat model, key management |
| `FRONTEND_DEMO.md` | Frontend demo guide (for hackathon demo) |

---

## 9 · Security

- **Never commit** private keys, mnemonics, `.env`, `broadcast/`;
- `RELAYER_PRIVATE_KEY` only enters relayer process;
- Frontend holds no private keys;
- `.env` is ignored by `.gitignore`.

---

## 10 · Conventions

- Commit messages in English imperative, e.g. `fix: indexer sync logic`;
- Main branch `main`;
- Do not commit unverified contract changes directly to `main`.

MIT License © FELIX Pay
