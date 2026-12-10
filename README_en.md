# FELIX Pay

Stablecoin Collection Payment System — QDay Aevum Builder Challenge #1

[![FELIX Pay Demo Video](https://img.youtube.com/vi/I9lyAV-XyoU/maxresdefault.jpg)](https://youtu.be/I9lyAV-XyoU)

> 💡 **Note**: If the cover image above is not clickable, please click **[here to watch the high-definition demo on YouTube](https://youtu.be/I9lyAV-XyoU)**.

> **Status: MVP verified**  
> Full chain verified: Contract deployment (Aevum Testnet) → Backend API → Relayer broadcast → Indexer indexing → Frontend display.

---

<div align="center">

<img src="docs/screenshots/merchant-dashboard.png" alt="Merchant Dashboard" width="600" />
<p><em>Merchant Dashboard — Invoice management and checkout</em></p>

</div>

---

## 1. Project Positioning

FELIX Pay targets small Web3 merchants for stablecoin collection basics:

- Merchants create payment orders;
- Payers pay with stablecoin (tUSD8);
- Relayer broadcasts on-chain transactions, payer pays zero gas;
- Indexer indexes on-chain events; frontend displays payment status.

---

## 2. System Architecture

```mermaid
graph TD
    A[Payer] -->|EIP-712 Signature| B[Frontend / Next.js]
    B -->|Order Request| C[Backend API / Go]
    C -->|Order Data| D[Relayer / Go]
    D -->|payBatch Broadcast| E[Aevum Testnet Chain]
    E -->|Event Indexing| F[Indexer / Go]
    F -->|Write to| G[(PostgreSQL)]
    G -->|Query| B
    B -->|Display Status| A
```

| Layer | Tech | Dir | Status |
|---|---|---|---|
| Frontend | Next.js 16 + React 19 + TypeScript | `frontend/` | Merchant dashboard + checkout page |
| Backend API | Go 1.25 + Gin | `backend/` | `/api/v1/orders`, `/healthz` |
| Indexer | Go | `backend/cmd/indexer` | On-chain event indexer |
| Chain | Solidity + Foundry | `contracts/` | Payment deployed on Aevum |
| Database | PostgreSQL 18 | `docker-compose.yml` | Local 5433 |

**Network**: Aevum Testnet (Chain ID 44005), RPC `https://rpc-test.qday.info`

---

## 3. Quick Start

### 3.1 Requirements

| Tool | Version |
|---|---|
| Go | 1.25+ |
| Node.js | 22+ |
| Docker | Any stable |
| npm | 10+ |

### 3.2 One-Click Deploy

```bash
chmod +x scripts/deploy.sh
./scripts/deploy.sh
```

The script starts: PostgreSQL → builds Go binaries → runs DB migration → backend (9090) → relayer (9091) → indexer → frontend (3000).

### 3.3 Configuration

Copy env file and fill in key variables:

```bash
cp .env.example .env
```

| Variable | Description | Default |
|---|---|---|
| `CONTRACT_ADDR` | Payment contract address | (deploy first) |
| `RELAYER_PRIVATE_KEY` | Relayer hot wallet private key | Required |
| `TUSD8_ADDRESS` | tUSD8 contract address | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| `RPC_URL` | Aevum RPC | `https://rpc-test.qday.info` |
| `API_PORT` | Backend port | `9090` |
| `RELAYER_PORT` | Relayer port | `9091` |
| `NEXT_PUBLIC_CHAIN` | Frontend chain config | `aevum` |
| `NEXT_PUBLIC_CHAIN_ID` | Frontend chain ID | `44005` |

---

## 4. Core Features

### Merchant

| Feature | Path |
|---|---|
| Create invoice/order | `/invoices/create` |
| Invoice list | `/invoices` |
| Checkout page | `/checkout?paymentId=...` |
| Payment detail | `/payments/[paymentId]` |
| Settings | `/settings` |

### Payer

1. Open checkout link, sign EIP-712 authorization with wallet;
2. Relayer broadcasts on-chain transaction, payer pays zero gas;
3. Payment status updates in real time;
4. Supports viewing transaction on Aevum Explorer.

---

## 5. Order Script

Create order + sign + broadcast (one command):

```bash
chmod +x scripts/order.sh
./scripts/order.sh
```

The script will: call backend to create order → EIP-712 sign → submit to relayer → print `txHash` and Explorer link.

---

## 6. Deployment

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

## 7. Contract Addresses

| Contract | Address | Network |
|---|---|---|
| Payment | `0x0c7e323631980f77BBEc82D1737be0a0e55888fC` | Aevum Testnet (44005) |
| tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` | Aevum Testnet (44005) |

---

## 8. Documentation

| Doc | Content |
|---|---|
| `docs/deployment.md` | Production deployment (Render / VPS) |
| `docs/testing-deployment.md` | Testing & local development |
| `docs/payment-workflow.md` | Payment state machine & E2E flow |
| `docs/security.md` | Threat model, key management |
| `FRONTEND_DEMO_en.md` | Frontend demo guide (for hackathon demo) |

---

## 9. Security

- **Never commit** private keys, mnemonics, `.env`, `broadcast/`;
- `RELAYER_PRIVATE_KEY` only enters relayer process;
- Frontend holds no private keys;
- `.env` is ignored by `.gitignore`.

---

## 10. Conventions

- Commit messages in English imperative, e.g. `fix: indexer sync logic`;
- Main branch `main`;
- Do not commit unverified contract changes directly to `main`.

MIT License © FELIX Pay
