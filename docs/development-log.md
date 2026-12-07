# 开发日志

> 记录每日进度、关键决策与阻塞项。最新记录在最上方。

---

## 2026-12-07 — Phase 0：项目初始化

### 完成

- 建立仓库骨架：`frontend` / `backend` / `relayer` / `indexer` / `contracts` / `docs`
- 初始化 Git 仓库，主分支 `main`
- `contracts` 完成 Foundry 初始化（forge 1.7.1），`forge-std` 以 submodule 形式引入（tag v1.17.0）
- `forge build` 通过（Solc 0.8.35），仅编译 Foundry 默认模板，无业务合约
- 三个 Go module 初始化：`felix-pay/backend`、`felix-pay/relayer`、`felix-pay/indexer`；仅 `backend` 引入 Gin
- `frontend` 安装 Next.js 16 / React 19 / TypeScript，无页面与路由
- 新增根 `.gitignore`、`.env.example`、`docker-compose.yml`（仅 PostgreSQL 18）
- 新增 `README.md` 与 `docs/` 五个文档占位

### 决策

- **数据库端口映射为 5433**：本机已有 PostgreSQL 18.7 占用 5432，避免冲突
- **PostgreSQL 18 卷挂载到 `/var/lib/postgresql`**：官方镜像在 18+ 将 `PGDATA` 改为 `/var/lib/postgresql/18/docker`，`VOLUME` 改为 `/var/lib/postgresql`
- **`forge init` 使用 `--use-parent-git`**：复用仓库根目录的 Git，而不是在 `contracts/` 内再建仓库；Foundry 1.7.1 已移除 `--no-commit`，默认不自动提交
- **`backend` 与 `relayer` 保持独立进程**：私钥与链交互不进入面向公网的 API 进程
- **不引入 Kafka / Kubernetes / 微服务拆分**：范围控制，当前阶段没有对应需求

### 阻塞 / 待办

- Docker daemon 未运行，`docker compose up` 尚未验证
- `frontend` 无 `app/` 或 `pages/` 目录，`npm run dev` 会直接报错退出（Next.js 16 实测），需先确定首页与路由结构
- `backend` / `relayer` / `indexer` 均无 `main` 包，暂不可运行
- 链与稳定币的选择尚未确定（见 `architecture.md` 待决策项）
- `contracts` 内的 Foundry 默认模板（`Counter.sol` 等）待删除
- `forge init` 生成了 `contracts/.github/workflows/test.yml`，但 GitHub 只识别仓库根目录的 `.github/`，该文件目前不生效；待决定移到根目录或删除

---
