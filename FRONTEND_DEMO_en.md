# FELIX Pay Frontend Demo Guide

> For hackathon demo

---

## 1. Prerequisites

Run `./scripts/deploy.sh`, ensure the following services are up:

```text
Frontend:   http://localhost:3000
Backend API: http://localhost:9090
Relayer:    http://localhost:9091
PostgreSQL: localhost:5433
```

---

## 2. Demo Flow

```mermaid
flowchart LR
    A[Open Merchant Dashboard] --> B[Create Invoice]
    B --> C[Copy Checkout Link]
    C --> D[Payer Signs]
    D --> E[Relayer Broadcasts]
    E --> F[View Payment Detail]
    F --> G[Explorer Verify On-Chain]
```

### Step 1: Open Merchant Dashboard

Open in browser:

```
http://localhost:3000
```

Left navigation includes: Overview / Invoices / Payments / Settings.

---

### Step 2: Create Invoice

Click 「Invoices」 → 「Create invoice」.

Fill in fields:

| Field | Example | Description |
|---|---|---|
| Amount | `10` | Payment amount (tUSD8) |
| Merchant | `0x98e2...48DF` | Receiver wallet address |
| InvoiceId | Any, auto-generated if empty | Order unique ID |
| ValidAfter | Current timestamp | Order effective time |
| ValidBefore | Current time + 1 hour | Order expiration time |

Click 「Submit / 提交」.

Page returns:

- Payment ID
- Invoice ID
- Signature Nonce
- ValidAfter / ValidBefore

A **Checkout link** is displayed.

---

### Step 3: Copy and Open Checkout Link

Copy the Checkout link from the page:

```
http://localhost:3000/checkout?paymentId=...&invoiceId=...&nonce=...&validAfter=...&validBefore=...&merchant=...&amount=...
```

Open in a new browser tab, or on another device (via tunnel / public domain).

---

### Step 4: Payer Signs

On the checkout page:

1. Connect wallet (MetaMask with Aevum Testnet added);
2. Confirm network is Chain ID `44005` (Aevum Testnet);
3. Click 「Sign & Pay / 签名并支付」;
4. Wallet pops up EIP-712 authorization request, confirm;
5. Page enters 「Submitting / 提交中」;
6. Relayer broadcasts transaction, page shows 「Submitted / 已提交」;
7. Wait for indexer update, status becomes 「Confirmed / 已确认」 or 「Settled / 已结算」.

---

### Step 5: View Payment Detail

Click 「View details / 查看详情」, go to `/payments/[paymentId]`:

- Payment amount, payer, merchant, status;
- Transaction hash (TxHash);
- 「View on Explorer / 在区块浏览器查看」button, redirects to Aevum Explorer.

---

### Step 6: View Invoice List

Return to `/invoices`, the newly created invoice is shown with updated status.

---

## 3. Feature Checklist

| Feature | Path | Expected |
|---|---|---|
| Home | `/` | Merchant overview |
| Create Invoice | `/invoices/create` | Generate order + Checkout link |
| Invoice List | `/invoices` | List all orders, filterable |
| Checkout | `/checkout?...` | Payer signature page |
| Payment Detail | `/payments/[id]` | Status, TxHash, Explorer link |
| Settings | `/settings` | Network & asset info |

---

## 4. Demo Talking Points

1. **Zero gas payment**: Payer only signs with wallet, holds no tQDAY, gas paid by relayer;
2. **Batch relayer (optional highlight)**: Multiple orders can be merged into one `payBatch` on-chain transaction;
3. **On-chain verifiable**: Every payment has a transaction hash, viewable on Aevum Explorer;
4. **Frontend real-time sync**: Payment status `submitted` → `confirmed` → `finalized`.

---

## 5. Troubleshooting

| Symptom | Cause | Solution |
|---|---|---|
| Page won't open | Frontend not started | Run `./scripts/deploy.sh` |
| Create order error | Backend not started or DB not connected | Check `tail -f /tmp/felix-server.log` |
| No response after sign | Relayer not started | Check `tail -f /tmp/felix-relayer.log` |
| Status not updating | Indexer not caught up | Check `tail -f /tmp/felix-indexer.log` |
| Wallet network error | Frontend chain config not Aevum | Check `.env.local` `NEXT_PUBLIC_CHAIN=aevum` |
| Checkout page crashes / errors | `formatAmount` receives invalid amount parameter (fixed) | Input validation added in `lib/utils.ts`, latest version deployed |

---

## 6. Public Demo (Tunnel)

To let judges access via mobile:

```bash
cloudflared tunnel --url http://localhost:3000
```

Get `https://xxxx.trycloudflare.com`, open backend with that domain, create invoice, and send Checkout link to judges.

> Tip: Tunnel domain rotates periodically, regenerate before the live demo.

---

MIT License © FELIX Pay
