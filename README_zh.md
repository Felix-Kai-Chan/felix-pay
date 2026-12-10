# FELIX Pay

稳定币收款支付系统 — QDay Aevum Builder Challenge #1

[![FELIX Pay 演示视频](https://img.youtube.com/vi/I9lyAV-XyoU/maxresdefault.jpg)](https://youtu.be/I9lyAV-XyoU)

> 💡 **提示**：如果上方封面无法点击，请直接点击 **[这里跳转至 YouTube 观看高清演示](https://youtu.be/I9lyAV-XyoU)**。

> **状态：MVP 已验证**  
> 已跑通：合约部署（Aevum 测试网）→ 后端 API → relayer 广播 → indexer 索引 → 前端展示的完整链路。

---

<div align="center">

<img src="docs/screenshots/merchant-dashboard.png" alt="商户后台" width="600" />
<p><em>商户后台 — 发票管理与收银台</em></p>

</div>

---

## 1. 项目定位

FELIX Pay 面向中小型 Web3 商户，解决稳定币收款基础问题：

- 商户创建收款订单；
- 付款方用稳定币（tUSD8）完成支付；
- Relayer 代发链上交易，付款方零 gas；
- Indexer 索引链上事件，前端实时展示支付状态。

---

## 2. 系统架构

```mermaid
graph TD
    A[付款方 / Payer] -->|EIP-712 签名| B[前端 / Next.js]
    B -->|订单请求| C[后端 API / Go]
    C -->|订单数据| D[Relayer / Go]
    D -->|payBatch 广播| E[Aevum Testnet 链上]
    E -->|事件索引| F[Indexer / Go]
    F -->|写入| G[(PostgreSQL)]
    G -->|查询| B
    B -->|展示状态| A
```

| 层 | 技术 | 目录 | 状态 |
|---|---|---|---|
| 前端 | Next.js 16 + React 19 + TypeScript | `frontend/` | 商户后台 + 收银台 |
| 后端 API | Go 1.25 + Gin | `backend/` | `/api/v1/orders`, `/healthz` |
| 索引器 | Go | `backend/cmd/indexer` | 链上事件入库 |
| 合约 | Solidity + Foundry | `contracts/` | Payment 已部署 Aevum |
| 数据库 | PostgreSQL 18 | `docker-compose.yml` | 本地 5433 |

**网络**：Aevum Testnet（Chain ID 44005），RPC `https://rpc-test.qday.info`

---

## 3. 快速开始

### 3.1 环境要求

| 工具 | 版本 |
|---|---|
| Go | 1.25+ |
| Node.js | 22+ |
| Docker | 任意稳定版 |
| npm | 10+ |

### 3.2 一键部署

```bash
chmod +x scripts/deploy.sh
./scripts/deploy.sh
```

脚本会依次启动：PostgreSQL → 编译 Go 二进制 → 数据库迁移 → 后端(9090) → relayer(9091) → indexer → 前端(3000)。

### 3.3 配置

复制环境文件并填写关键变量：

```bash
cp .env.example .env
```

| 变量 | 说明 | 默认值 |
|---|---|---|
| `CONTRACT_ADDR` | Payment 合约地址 | (需先部署) |
| `RELAYER_PRIVATE_KEY` | Relayer 热钱包私钥 | 必填 |
| `TUSD8_ADDRESS` | tUSD8 合约地址 | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| `RPC_URL` | Aevum RPC | `https://rpc-test.qday.info` |
| `API_PORT` | 后端端口 | `9090` |
| `RELAYER_PORT` | Relayer 端口 | `9091` |
| `NEXT_PUBLIC_CHAIN` | 前端链配置 | `aevum` |
| `NEXT_PUBLIC_CHAIN_ID` | 前端链 ID | `44005` |

---

## 4. 核心功能

### 商户端

| 功能 | 路径 |
|---|---|
| 创建发票/订单 | `/invoices/create` |
| 查看发票列表 | `/invoices` |
| 收银台页面 | `/checkout?paymentId=...` |
| 支付详情 | `/payments/[paymentId]` |
| 系统设置 | `/settings` |

### 付款方

1. 打开收银台链接，钱包签名 EIP-712 授权；
2. Relayer 代发链上交易，付款方零 gas；
3. 支付状态实时刷新；
4. 支持在 Aevum Explorer 查看链上交易。

---

## 5. 下单脚本

创建订单 + 签名 + 广播，一条命令完成：

```bash
chmod +x scripts/order.sh
./scripts/order.sh
```

脚本自动完成：调用后端创建订单 → EIP-712 签名 → 提交 relayer 广播 → 打印 `txHash` 与 Explorer 链接。

---

## 6. 部署方案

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

## 7. 合约地址

| 合约 | 地址 | 网络 |
|---|---|---|
| Payment | `0x0c7e323631980f77BBEc82D1737be0a0e55888fC` | Aevum Testnet (44005) |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` | Aevum Testnet (44005) |

---

## 8. 文档索引

| 文档 | 内容 |
|---|---|
| `docs/deployment.md` | 生产部署手册（Render / VPS） |
| `docs/testing-deployment.md` | 测试与本地开发 |
| `docs/payment-workflow.md` | 支付状态机与端到端流程 |
| `docs/security.md` | 威胁模型、密钥管理 |
| `FRONTEND_DEMO_zh.md` | 前端演示说明书（黑客松展示用） |

---

## 9. 安全约定

- **绝不提交**私钥、助记词、`.env`、`broadcast/`；
- `RELAYER_PRIVATE_KEY` 仅进入 relayer 进程；
- 前端不持有任何私钥；
- `.env` 被 `.gitignore` 忽略。

---

## 10. 开发约定

- commit 使用英文祈使句，例如 `fix: indexer sync logic`；
- 主分支 `main`；
- 不在 `main` 上直接提交未验证的合约改动。

---

MIT License © FELIX Pay
