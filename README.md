# FELIX Pay

<div align="center">

**Aevum Testnet stablecoin payments with gasless EIP-712 authorization and a real relayer.**

[中文详细版](README_zh.md) · [English detailed guide](README_en.md)

<img src="docs/screenshots/merchant-dashboard.png" alt="FELIX Pay merchant dashboard" width="700" />

</div>

[![FELIX Pay Demo Video](https://img.youtube.com/vi/I9lyAV-XyoU/maxresdefault.jpg)](https://youtu.be/I9lyAV-XyoU)

> 💡 **Note**: If the cover image above is not clickable, please click **[here to watch the high-definition demo on YouTube](https://youtu.be/I9lyAV-XyoU)**.

## MVP status

FELIX Pay has been verified end to end on Aevum Testnet: order creation → EIP-712 authorization → relayer broadcast → on-chain Payment events → indexer/PostgreSQL → frontend status.

## Highlights

- **Gasless payer flow** — the payer signs an EIP-712 authorization; the relayer pays Aevum gas.
- **Real on-chain settlement** — Payment is deployed and verified on Aevum Testnet.
- **Batch relayer proof** — multiple signed orders can be submitted through one `payBatch` transaction.
- **Merchant checkout** — create an invoice, share a checkout link, and inspect the resulting transaction in Explorer.

## Quick start

Requirements: Go 1.25+, Node.js 22+, npm 10+, Docker, and Foundry for contract work.

```bash
cp .env.example .env
# Fill PRIVATE_KEY / RELAYER_PRIVATE_KEY / CONTRACT_ADDR in .env
chmod +x scripts/deploy.sh scripts/order.sh
./scripts/deploy.sh
```

Services:

| Service | URL / Port |
|---|---|
| Frontend | http://localhost:3000 |
| Backend API | http://localhost:9090 |
| Relayer | http://localhost:9091 |
| PostgreSQL | localhost:5433 |

Create and relay one order:

```bash
./scripts/order.sh
```

Run the batch proof (2–100 orders):

```bash
node scripts/batch-relay.js 5
```

Expected batch result: one `payBatch` transaction, `PaymentSettled` for each successful order, and one `BatchExecuted` summary event.

## Deployed contracts

| Contract | Address | Network |
|---|---|---|
| Payment | `0x0c7e323631980f77BBEc82D1737be0a0e55888fC` | Aevum Testnet, chain 44005 |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` | Aevum Testnet, chain 44005 |

RPC: `https://rpc-test.qday.info`  ·  Explorer: `https://explorer-test.qday.info`

## Repository guide

- `README_zh.md` — Chinese detailed README
- `README_en.md` — English detailed README
- `FRONTEND_DEMO_zh.md` / `FRONTEND_DEMO_en.md` — frontend demo guides
- `docs/deployment.md` — Render/VPS deployment guide
- `docs/payment-workflow.md` — payment flow and state machine
- `docs/security.md` — security and key management
- `scripts/` — one-click deploy, single-order, and batch-relayer scripts
- `backend/cmd/` — API, relayer, indexer, migration, and E2E entrypoints
- `contracts/test/Payment.t.sol` — Foundry contract tests

## Security

Never commit `.env`, private keys, mnemonics, or `contracts/broadcast/`. The relayer private key belongs only in the relayer process; the frontend never holds a private key.

MIT License © FELIX Pay
