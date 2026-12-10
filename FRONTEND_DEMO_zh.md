# FELIX Pay 前端演示说明书

> 黑客松展示用 / For hackathon demo

---

## 1. 前提条件 | Prerequisites

已运行 `./scripts/deploy.sh`，以下服务正常：

```text
前端 / Frontend:   http://localhost:3000
后端 API / API:    http://localhost:9090
Relayer:           http://localhost:9091
PostgreSQL:        localhost:5433
```

---

## 2. 演示流程 | Demo Flow

```mermaid
flowchart LR
    A[打开后台 / Open Dashboard] --> B[创建发票 / Create Invoice]
    B --> C[复制 Checkout 链接 / Copy Link]
    C --> D[付款方签名 / Payer Signs]
    D --> E[Relayer 广播 / Broadcast]
    E --> F[查看详情 / View Detail]
    F --> G[Explorer 链上验证 / Explorer Verify]
```

### 步骤 1：打开商户后台 | Open Merchant Dashboard

浏览器访问：

```
http://localhost:3000
```

左侧导航栏包含：概览 / 发票 / 支付 / 设置。

---

### 步骤 2：创建发票 | Create Invoice

点击左侧「发票 / Invoices」，再点击「创建发票 / Create invoice」。

填写字段：

| 字段 | 示例值 | 说明 |
|---|---|---|
| 金额 / Amount | `10` | 支付金额（tUSD8） |
| 商户地址 / Merchant | `0x98e2...48DF` | 收款方钱包地址 |
| 发票描述 / InvoiceId | 任意，留空自动生成 | 订单唯一标识 |
| 生效时间 / ValidAfter | 当前时间戳 | 订单生效时间 |
| 过期时间 / ValidBefore | 当前时间 + 1 小时 | 订单过期时间 |

点击「提交 / Submit」。

页面返回：

- 支付 ID / Payment ID
- 发票 ID / Invoice ID
- 签名 Nonce
- 生效 / 过期时间

页面会显示 **Checkout 链接**（收银台地址）。

---

### 步骤 3：复制并打开收银台链接 | Copy Checkout Link

复制页面上的 Checkout 链接：

```
http://localhost:3000/checkout?paymentId=...&invoiceId=...&nonce=...&validAfter=...&validBefore=...&merchant=...&amount=...
```

在同一浏览器新标签页，或另一台设备（通过隧道 / 公网域名）打开该链接。

---

### 步骤 4：付款方签名 | Payer Signs

在收银台页面：

1. 连接钱包（小狐狸 MetaMask，已添加 Aevum Testnet 网络）；
2. 确认网络为 Chain ID `44005`（Aevum Testnet）；
3. 点击「签名并支付 / Sign & Pay」；
4. 钱包弹窗请求签名 EIP-712 授权，点确认；
5. 页面进入「提交中 / Submitting」状态；
6. Relayer 广播交易，页面显示「已提交 / Submitted」；
7. 等待索引器更新，状态变为「已确认 / Confirmed」或「已结算 / Settled」。

---

### 步骤 5：查看支付详情 | View Payment Detail

点击「查看详情 / View details」，进入 `/payments/[paymentId]`：

- 支付金额、付款方、收款方、状态；
- 交易哈希 (TxHash)；
- 「在区块浏览器查看 / View on Explorer」按钮，点击后跳转 Aevum Explorer。

---

### 步骤 6：查看发票列表 | View Invoice List

回到 `/invoices`，可以看到刚才创建的发票，状态已更新。

---

## 3. 功能清单 | Feature Checklist

| 功能 / Feature | 路径 / Path | 预期结果 / Expected |
|---|---|---|
| 首页 / Home | `/` | 商户概览 |
| 创建发票 / Create Invoice | `/invoices/create` | 生成订单 + Checkout 链接 |
| 发票列表 / Invoice List | `/invoices` | 列出所有订单，支持筛选 |
| 收银台 / Checkout | `/checkout?...` | 付款方签名页面 |
| 支付详情 / Payment Detail | `/payments/[id]` | 状态、TxHash、Explorer 链接 |
| 设置 / Settings | `/settings` | 网络与资产信息 |

---

## 4. 演示要点 | Demo Talking Points

1. **零 gas 付款**：付款方只做钱包签名，不持有 tQDAY，gas 由 relayer 支付；
2. **批量 relayer（可选亮点）**：多笔订单可合并为一笔 `payBatch` 链上交易；
3. **链上可验证**：每笔支付都有交易哈希，可在 Aevum Explorer 查看；
4. **前端实时同步**：支付状态 `submitted` → `confirmed` → `finalized`。

---

## 5. 常见问题 | Troubleshooting

| 现象 / Symptom | 原因 / Cause | 解决 / Solution |
|---|---|---|
| 页面打不开 | 前端未启动 | 运行 `./scripts/deploy.sh` |
| 创建订单报错 | 后端未启动或 DB 未连 | 检查 `tail -f /tmp/felix-server.log` |
| 签名后没反应 | Relayer 未启动 | 检查 `tail -f /tmp/felix-relayer.log` |
| 状态长期不更新 | Indexer 未追上 | 检查 `tail -f /tmp/felix-indexer.log` |
| 钱包提示网络错误 | 前端链配置不是 Aevum | 检查 `.env.local` `NEXT_PUBLIC_CHAIN=aevum` |
| Checkout 页面崩溃 / 报错 | `formatAmount` 接收非法金额参数（已修复） | 已在 `lib/utils.ts` 做输入校验，最新版已部署 |

---

## 6. 对外演示（隧道） | Public Demo (Tunnel)

若需让评委用手机访问：

```bash
cloudflared tunnel --url http://localhost:3000
```

得到 `https://xxxx.trycloudflare.com` 后，用该域名打开后台并创建发票，把 Checkout 链接发给评委。

> 提示：隧道域名会周期轮换，每次重启都会变，现场演示前重新生成。

---

MIT License © FELIX Pay
