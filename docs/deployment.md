# 上线部署

目标：前端在公网固定域名、后端/relayer/索引器常驻、数据库托管，别人不依赖你的电脑也能打开链接并付款。

> 本文只负责“把已有代码部署出去”。如果链上没有 Payment 合约，页面能打开但支付一定失败，所以第 1 步不能跳过。

## 1. 架构与部署位置

| 组件 | 角色 | 建议位置 | 是否对公网暴露 |
| --- | --- | --- | --- |
| `frontend` | 商户后台 + 收银台 | Vercel | 是（唯一入口） |
| `backend/cmd/server` | HTTP API | Render Web Service（Docker） | 是（被前端 rewrite 代理） |
| `backend/cmd/relayer` | 持私钥发交易 | Render Web Service（Docker） | 是（被前端 rewrite 代理） |
| `backend/cmd/indexer` | 订阅事件写库 | Render Background Worker（Docker） | 否 |
| PostgreSQL | 业务数据库 | Render Postgres | 否 |

前端之所以还要代理 relayer，是因为浏览器只和前端域名通信：`/api/v1/*` → `API_PROXY_TARGET`，`/relay` → `RELAYER_PROXY_TARGET`。这样**不需要给后端配 CORS**，也不需要把私钥进程的域名暴露给浏览器。

## 2. 前置条件

- [ ] 一个有 tQDAY 的部署钱包（faucet 领取，或让别人转给你）
- [ ] 一个有 tQDAY 的 relayer 钱包（可以是同一个，但建议分开），私钥只放进 Render 环境变量
- [ ] Vercel 账号（前端）
- [ ] Render 账号（后端 / relayer / indexer / 数据库）
- [ ] 仓库推到 GitHub（Vercel 和 Render 都从仓库构建）

## 3. 第一步：把合约部署到 Aevum

```bash
cd contracts
export AEVUM_RPC_URL=https://rpc-test.qday.info
export TUSD8_ADDRESS=0x456569838f1d43009A91ebA4263147Afd7233483

forge script script/Deploy.s.sol:DeployPayment \
  --rpc-url aevum \
  --broadcast \
  --private-key $PRIVATE_KEY
```

记下输出的 Payment 合约地址，后面所有 `CONTRACT_ADDR` 都用它。部署前确认：

- `TUSD8_ADDRESS` 在 Aevum 上确实有代码，否则脚本会直接报 `no contract code at tUSD8 address`；
- 部署钱包有 tQDAY，否则 `--broadcast` 失败。

## 4. 方式一：Render（推荐，免运维）

仓库里的 `deploy/render.yaml` 已经写好 Blueprint：

1. Render 控制台 → New → **Blueprint** → 选择本仓库；
2. 创建后逐个服务填 `sync: false` 的变量：`CONTRACT_ADDR`、`TUSD8_ADDRESS`、`RELAYER_PRIVATE_KEY`；
3. 等服务起来，记下两个公网地址：
   - `felix-backend` → `https://felix-backend-xxxx.onrender.com`
   - `felix-relayer` → `https://felix-relayer-xxxx.onrender.com`

数据库表结构不需要手动迁移：`server` 启动时会执行 `Migrate()`，`cmd/migrate` 只是单独跑迁移用的。

## 5. 方式二：一台 VPS + Docker Compose

仓库已提供 `deploy/docker-compose.prod.yml`：

```bash
cp deploy/.env.prod.example deploy/.env.prod   # 填 CONTRACT_ADDR / RELAYER_PRIVATE_KEY 等
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod up -d --build
```

对外需要放行 9090（API）和 9091（relayer），或者用 Nginx/Caddy 反向代理成两个 https 域名。

## 6. 前端：Vercel

导入仓库，Root Directory 选 `frontend`，然后在 Project → Settings → Environment Variables 填：

| 变量 | 值 |
| --- | --- |
| `API_PROXY_TARGET` | 后端公网地址，如 `https://felix-backend-xxxx.onrender.com` |
| `RELAYER_PROXY_TARGET` | relayer 公网地址，如 `https://felix-relayer-xxxx.onrender.com` |
| `NEXT_PUBLIC_APP_BASE_URL` | 前端自己的域名，如 `https://felix-pay.vercel.app` |
| `NEXT_PUBLIC_CHAIN` | `aevum` |
| `NEXT_PUBLIC_CHAIN_ID` | `44005` |
| `NEXT_PUBLIC_RPC_URL` | `https://rpc-test.qday.info` |
| `NEXT_PUBLIC_TUSD8_ADDRESS` | 与 relayer 的 `TUSD8_ADDRESS` **完全一致** |
| `NEXT_PUBLIC_EXPLORER_URL` | `https://explorer-test.qday.info` |
| `NEXT_PUBLIC_API_BASE_URL` | 留空（走同源代理） |
| `NEXT_PUBLIC_RELAYER_URL` | 留空（走同源代理） |

`NEXT_PUBLIC_*` 是构建期注入，改完必须重新部署一次。

## 7. 上线后验证清单

```bash
# 后端存活
curl -s https://felix-backend-xxxx.onrender.com/healthz

# relayer 存活
curl -s https://felix-relayer-xxxx.onrender.com/healthz

# 前端首页
curl -s -o /dev/null -w "%{http_code}\n" https://felix-pay.vercel.app/

# 前端代理到后端（应返回 order not found 而不是 500）
curl -s https://felix-pay.vercel.app/api/v1/orders/0x0000000000000000000000000000000000000000000000000000000000000001

# 创建一张发票（应返回 201 和 paymentId）
curl -s -X POST https://felix-pay.vercel.app/api/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"merchant":"0x你的商户地址","amount":"1000000","invoiceId":"0x60个十六进制字符"}'
```

然后在浏览器用前端域名创建发票、复制 Checkout 链接、用手机另一个钱包完整走一遍支付，到 explorer 确认交易。

## 8. 常见问题

- **页面 500 / `Internal Server Error`**：前端 rewrite 指不到后端。检查 `API_PROXY_TARGET` 是否有 `https://`、后端服务是否真起来了（先直接 curl `/healthz`）。
- **支付一直 failed**：`CONTRACT_ADDR` 没填、relayer 没 tQDAY、或 `TUSD8_ADDRESS` 与前端不一致。
- **钱包提示网络错误**：`NEXT_PUBLIC_CHAIN_ID` / `NEXT_PUBLIC_RPC_URL` 必须是公网可达的 Aevum 配置，不能是 `127.0.0.1`。
- **分享链接指向 localhost**：`NEXT_PUBLIC_APP_BASE_URL` 没配，或你是在本地 dev 环境复制的链接。创建发票页在链接不可分享时会给出黄色警告。
- **私钥安全**：`RELAYER_PRIVATE_KEY` 只允许存在于 relayer 服务，且是一个余额有限的测试钱包；不要放进 Vercel、不要提交进仓库。
- **本地 `docker build` 卡在 `go mod download` 或 `apk add`**：宿主机 `HTTP_PROXY=127.0.0.1:xxxx` 被带进构建容器，容器里的 `127.0.0.1` 指向容器自己。清除代理并换成可达的模块代理：

  ```bash
  docker build -t felix-backend \
    --build-arg HTTP_PROXY= --build-arg HTTPS_PROXY= \
    --build-arg http_proxy= --build-arg https_proxy= \
    --build-arg GOPROXY=https://goproxy.cn,direct \
    backend
  ```
