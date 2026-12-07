# 架构设计

> 状态：**待补充**。本文档为占位骨架，尚无最终设计结论。
> 最后更新：2026-12-07

## 1. 目标与约束

- TODO：系统的功能性目标
- TODO：明确的非目标（范围边界）
- TODO：性能与可用性的最低要求

## 2. 模块划分

| 模块 | 职责 | 不做的事 |
| --- | --- | --- |
| `frontend` | TODO | TODO |
| `backend` | TODO | TODO |
| `relayer` | TODO | TODO |
| `indexer` | TODO | TODO |
| `contracts` | TODO | TODO |
| PostgreSQL | TODO | TODO |

## 3. 数据流

- TODO：商户创建收款 → 顾客支付 → 链上确认 → 索引 → 结算 的完整链路图
- TODO：`indexer` 与 `backend` 的读写职责边界（谁是链上状态的唯一可信来源）

## 4. 技术选型理由

- TODO：为什么 `backend` 与 `relayer` 分离
- TODO：为什么需要独立 `indexer` 而不是 API 直连 RPC
- TODO：为什么现阶段不引入消息队列

## 5. 数据模型概览

- TODO：核心实体（商户、支付单据、交易记录、结算批次）
- TODO：状态字段与状态机定义位置

## 6. 待决策项

- TODO：链与稳定币的选择
- TODO：托管式收款 vs 直转式收款
- TODO：结算的触发方式
