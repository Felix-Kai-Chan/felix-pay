# FELIX Pay

面向中小型 Web3 商户的稳定币支付系统，参赛项目：**QDay Aevum Builder Challenge #1**。

> **当前状态：Phase 0 — 项目初始化**
> 本仓库目前只有目录骨架、工具链配置和文档占位，**尚未实现任何业务功能**。
> 没有任何已部署的合约、没有任何链上交易、没有任何可运行的业务流程。

---

## 1. 项目定位

FELIX Pay 面向**中小型 Web3 商户**，解决稳定币收款场景中的基础问题：

- 商户可以为自己创建收款入口；
- 顾客用稳定币完成支付；
- 系统负责记录支付状态并完成结算。

**范围边界（刻意不做）**：

- 不做交易所、不做撮合、不做衍生品；
- 不做跨链桥、不做多链资产聚合；
- 不引入 Kafka / Kubernetes / 微服务拆分；
- 不做企业级多租户与复杂风控体系。

目标是**可跑通的最小完整链路**，而不是一个大而全的支付平台。

---

## 2. 技术架构

| 层 | 技术 | 目录 | 当前状态 |
| --- | --- | --- | --- |
| 前端 | Next.js 16（App Router）+ TypeScript + React 19 | `frontend/` | 仅依赖与 `tsconfig`，无页面 |
| 后端 API | Go 1.25 + Gin | `backend/` | 仅 `go.mod`（含 gin 依赖） |
| 中继服务 | Go | `relayer/` | 仅 `go.mod` |
| 链上合约 | Solidity + Foundry | `contracts/` | Foundry 骨架（含默认模板） |
| 索引器 | Go | `indexer/` | 仅 `go.mod` |
| 数据库 | PostgreSQL 18 | `docker-compose.yml` | 仅 compose 定义 |
| 编排 | Docker Compose | `docker-compose.yml` | 仅 PostgreSQL 服务 |

架构说明见 [docs/architecture.md](docs/architecture.md)。

---

## 3. 模块职责

### `contracts/` —— 链上合约层

稳定币支付的核心状态机所在。负责商户注册、支付单据的创建与状态流转、资金托管或直接转账逻辑。

当前：Foundry 初始化完成，仅有 Foundry 自带的 `Counter` 模板，**没有任何业务合约**。

### `backend/` —— 业务后端（Go + Gin）

对外提供商户与支付相关的 HTTP API，负责身份与权限、支付单据的创建与查询、数据库读写，以及与链上交互的业务编排。

当前：仅 `go.mod` / `go.sum`，**没有入口文件和任何 handler**。

### `relayer/` —— 链上中继（Go）

代表系统与链交互的独立进程：监听待处理任务、构造并发送交易、处理 nonce 与 gas、跟踪交易确认。与 `backend` 分离，避免把私钥和链交互塞进面向公网的 API 进程。

当前：仅 `go.mod`，**没有任何实现，也不持有任何私钥**。

### `indexer/` —— 链上索引（Go）

订阅链上事件，解析后写入 PostgreSQL，为后端提供可查询的支付状态视图，避免 API 直接依赖 RPC 查询。

当前：仅 `go.mod`，**没有事件解析逻辑**。

### `frontend/` —— 商户与收银台界面（Next.js）

商户后台与顾客支付页。当前只有 `package.json` / `tsconfig.json` 与已安装依赖，**没有任何页面或路由**。由于 Next.js 要求至少存在 `app/` 或 `pages/` 目录，当前 `npm run dev` 会直接报错退出：`Couldn't find any 'pages' or 'app' directory`。

### `docs/` —— 设计与过程文档

架构、支付流程、安全、测试部署、开发日志。

---

## 4. 仓库结构

```
felix-pay/
├── .env.example          # 环境变量示例（.env 被忽略）
├── .gitignore
├── README.md
├── docker-compose.yml    # PostgreSQL 18，宿主机端口 5433
├── docs/
│   ├── architecture.md
│   ├── payment-workflow.md
│   ├── security.md
│   ├── testing-deployment.md
│   └── development-log.md
├── frontend/             # Next.js
├── backend/              # Go + Gin
├── relayer/              # Go
├── indexer/              # Go
└── contracts/            # Foundry
    ├── foundry.toml
    ├── foundry.lock
    ├── lib/forge-std/    # git submodule
    ├── script/
    ├── src/
    └── test/
```

---

## 5. 本地环境

已在本机验证的版本：

| 工具 | 版本 |
| --- | --- |
| Go | 1.25.7 |
| Node.js | 22.23.4 |
| npm | 10.9.9 |
| Foundry | forge 1.7.1 / anvil 1.7.1 |
| Solc | 0.8.35（由 forge 自动获取） |
| PostgreSQL | 18.7（本机客户端） |

### 5.1 合约

```bash
cd contracts
forge build          # 已验证可编译
```

### 5.2 前端

```bash
cd frontend
npm install          # 已完成
npm run dev          # 目前会报错：缺少 app/ 或 pages/ 目录
```

### 5.3 后端 / 中继 / 索引器

三个目录各自是独立的 Go module（`felix-pay/backend`、`felix-pay/relayer`、`felix-pay/indexer`），**尚无 `main` 包，暂不可运行**。

### 5.4 数据库

```bash
cp .env.example .env     # 本地填写
docker compose up -d     # 需要 Docker daemon 运行
```

宿主机连接地址：`127.0.0.1:5433`（避开本机已有的 5432 实例）。

---

## 6. 安全约定

- **绝不提交**私钥、助记词、keystore、`.env`、任何真实凭证；`.gitignore` 已覆盖。
- 私钥只允许通过环境变量或本地未跟踪文件注入，且只交给 `relayer`，不进入 `backend` / `frontend`。
- 合约部署脚本与广播记录（`broadcast/`）不入库。
- 细节见 [docs/security.md](docs/security.md)。

---

## 7. 文档索引

| 文档 | 内容 |
| --- | --- |
| [architecture.md](docs/architecture.md) | 模块边界、数据流、技术选型理由 |
| [payment-workflow.md](docs/payment-workflow.md) | 支付状态机与端到端流程 |
| [security.md](docs/security.md) | 威胁模型、密钥管理、合约安全 |
| [testing-deployment.md](docs/testing-deployment.md) | 测试策略、部署步骤、环境划分 |
| [development-log.md](docs/development-log.md) | 按日期记录开发进度与决策 |

---

## 8. 开发约定

- 提交信息使用英文祈使句，例如 `add payment intent model`。
- 主分支 `main`。
- 不在 `main` 上直接提交未经编译验证的合约改动。
- 任何范围扩张（新服务、新中间件）需先在 `docs/development-log.md` 记录理由。
