# 测试与部署

> 状态：**待补充**。本文档为占位骨架，尚无测试用例与部署方案。
> 最后更新：2026-12-07

## 1. 测试策略

- TODO：合约单元测试（Foundry `forge test`）覆盖范围
- TODO：合约 fuzz / invariant 测试
- TODO：Go 单元测试与集成测试边界
- TODO：端到端流程测试（本地 anvil 起链）

## 2. 本地开发环境

- 合约：`cd contracts && forge build`
- 数据库：`cp .env.example .env && docker compose up -d`（宿主机端口 5433）
- 前端：`cd frontend && npm run dev`

### 2.1 让付款方在别的设备上打开 Checkout 链接

前端只监听本机 `:3000`。`localhost` 或局域网 IP 在付款方设备上指向他们自己的机器，钱包内置浏览器只会显示「此页面无法加载」。要把链接发给别人，先让前端有一个公网可达的 https 域名：

```bash
cloudflared tunnel --url http://localhost:3000   # 或 ngrok http 3000
```

拿到 `https://xxxx.trycloudflare.com` 这类地址后：

1. 用这个 https 地址打开后台、创建发票、复制 Checkout 链接（不要从 `localhost:3000` 复制）。
2. 后端与 relayer 不需要单独开隧道：`next.config.ts` 已把 `/api/v1/*` 代理到 `API_PROXY_TARGET`（默认 `127.0.0.1:9090`）、`/relay` 代理到 `RELAYER_PROXY_TARGET`（默认 `127.0.0.1:9091`）。
3. 需要固定域名时设置 `NEXT_PUBLIC_APP_BASE_URL=https://pay.example.com`；留空则使用当前访问的 origin。
4. 改过 `next.config.ts` 或 `.env.local` 必须重启 `next dev`；对外演示建议 `npm run build && npm start`，避免隧道上的 HMR 不稳定。

链也要选对：`.env.local` 里 `NEXT_PUBLIC_CHAIN=local` 指向本机 Anvil（`127.0.0.1:8546`），远程付款方的钱包连不上，EIP-712 域的 chainId 也和线上不一致。对外收款请改用 Aevum 测试网配置（`NEXT_PUBLIC_CHAIN=aevum`、`NEXT_PUBLIC_CHAIN_ID=44005`、`NEXT_PUBLIC_TUSD8_ADDRESS` 与 relayer 的 `TUSD8_ADDRESS` 一致）。

## 3. 部署流程

上线流程见 [deployment.md](deployment.md)：合约部署、Render/VPS 编排、Vercel 前端与环境变量清单。

- 合约部署脚本：`contracts/script/Deploy.s.sol`
- 编排文件：`deploy/docker-compose.prod.yml`、`deploy/render.yaml`
- 后端镜像：`backend/Dockerfile`（同一镜像通过 command 跑 server / relayer / indexer / migrate）
- 数据库迁移：`server` 启动时自动执行，也可单独运行 `cmd/migrate`

## 4. 环境划分

- TODO：local / testnet / production 的差异
- TODO：各环境的 RPC、合约地址、数据库配置来源

## 5. 回滚与监控

- TODO：发布失败的回滚步骤
- TODO：需要监控的指标与告警项

## 6. 当前状态

- 尚未部署任何合约
- 尚未发送任何链上交易
- 尚无任何测试用例
