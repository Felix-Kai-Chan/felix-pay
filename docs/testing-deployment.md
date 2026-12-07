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

## 3. 部署流程

- TODO：合约部署脚本（`contracts/script/`）与参数管理
- TODO：部署所需的环境变量清单
- TODO：后端 / relayer / indexer 的构建与运行方式
- TODO：数据库迁移方案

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
