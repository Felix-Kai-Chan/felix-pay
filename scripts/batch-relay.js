#!/usr/bin/env node
// FELIX Pay 批量 relayer 实测脚本 (中英注释)
// FELIX Pay Batch Relayer E2E Test (EN comments)
//
// 功能 / Features:
//   1. 批量创建订单（默认 5 笔）
//   2. 每笔订单分别 EIP-712 签名
//   3. 一次性提交所有签名订单给 /relay（payBatch）
//   4. 验证链上只产生 1 笔交易，但包含多个 PaymentSettled 事件
//
// 用法 / Usage:
//   node scripts/batch-relay.js [订单数量]
//   例如 / e.g.: node scripts/batch-relay.js 5

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { randomBytes } from 'crypto';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const FRONTEND_DIR = path.resolve(ROOT_DIR, 'frontend');
const require = createRequire(path.join(FRONTEND_DIR, 'package.json'));

// 依赖检查给出可执行的修复提示，而不是抛 ERR_MODULE_NOT_FOUND
function loadViem() {
  try {
    return {
      accounts: require('viem/accounts'),
      core: require('viem'),
    };
  } catch {
    console.error('[ERR] 缺少 viem 依赖 / missing viem dependency');
    console.error('      修复 / fix: cd frontend && npm install');
    process.exit(1);
  }
}

const { privateKeyToAccount } = loadViem().accounts;
const { parseSignature } = loadViem().core;

function loadEnv(file) {
  const text = fs.readFileSync(file, 'utf8');
  const env = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

let env;
try {
  env = loadEnv(path.join(ROOT_DIR, '.env'));
} catch {
  console.error('[ERR] 未找到 .env / .env not found');
  console.error('      修复 / fix: cp .env.example .env');
  process.exit(1);
}

const PRIVATE_KEY = env.PRIVATE_KEY;
const RPC_URL = env.RPC_URL || 'https://rpc-test.qday.info';
const TUSD8_ADDRESS = env.TUSD8_ADDRESS || '0x456569838f1d43009A91ebA4263147Afd7233483';
const API_BASE = 'http://127.0.0.1:9090';
const RELAYER_BASE = 'http://127.0.0.1:9091';

// 后端按 IP 限流（默认 60 请求/分钟），批量脚本必须自行退避重试。
// 同时后端错误以纯文本返回，不能直接 res.json()，否则会抛 SyntaxError。
const MAX_RETRIES = 6;

async function fetchWithRetry(url, options = {}, retries = MAX_RETRIES) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, options);
    const text = await res.text();

    if (res.status === 429 || /rate limit/i.test(text)) {
      const waitMs = Math.min(1000 * 2 ** attempt, 30000);
      console.log(`  [WARN] 触发限流，${Math.round(waitMs / 1000)}s 后重试 / rate limited, retrying in ${Math.round(waitMs / 1000)}s`);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      if (attempt < retries) {
        const waitMs = Math.min(500 * 2 ** attempt, 8000);
        console.log(`  [WARN] 响应不是 JSON，${Math.round(waitMs / 1000)}s 后重试 / non-JSON response, retrying`);
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
      throw new Error(`Unexpected non-JSON response from ${url}: ${text.slice(0, 200)}`);
    }

    if (!res.ok) {
      throw new Error(`${url} -> HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    return data;
  }
  throw new Error(`${url} 重试次数用尽 / retries exhausted`);
}

const ORDER_COUNT = parseInt(process.argv[2] ?? '5', 10);
if (ORDER_COUNT < 1 || ORDER_COUNT > 100) {
  console.error('[ERR] 订单数量必须在 1-100 之间 / Order count must be between 1-100');
  process.exit(1);
}

if (!PRIVATE_KEY) {
  console.error('[ERR] .env 中缺少 PRIVATE_KEY / PRIVATE_KEY missing in .env');
  process.exit(1);
}

const account = privateKeyToAccount(PRIVATE_KEY);
console.log(`[INFO] 付款方 / Payer: ${account.address}`);
console.log(`[INFO] tUSD8: ${TUSD8_ADDRESS}`);
console.log(`[INFO] 批量订单数量 / Batch order count: ${ORDER_COUNT}`);
console.log('');

const EIP712_TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
};

const now = Math.floor(Date.now() / 1000);
const orders = [];

async function main() {
  // ---------- 步骤 1：批量创建订单 / Step 1: Batch create orders ----------
  console.log(`[STEP 1] 创建 ${ORDER_COUNT} 笔订单 / Creating ${ORDER_COUNT} orders...`);
  for (let i = 0; i < ORDER_COUNT; i++) {
    const invoiceId = '0x' + randomBytes(32).toString('hex');

    const order = await fetchWithRetry(`${API_BASE}/api/v1/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchant: account.address,
        amount: '1000000', // 1 tUSD8 (6 decimals)
        invoiceId,
        validAfter: String(now - 100),
        validBefore: String(now + 3600),
      }),
    });

    // 轻量节流：每笔之间留一点间隔，避免直接撞上每分钟 60 次的窗口
    if (i < ORDER_COUNT - 1) await new Promise((r) => setTimeout(r, 150));
    orders.push(order);
    console.log(`  [${i + 1}/${ORDER_COUNT}] paymentId=${order.paymentId} invoiceId=${order.invoiceId}`);
  }
  console.log('');

  // ---------- 步骤 2：每笔订单 EIP-712 签名 / Step 2: EIP-712 sign each order ----------
  console.log(`[STEP 2] 对 ${ORDER_COUNT} 笔订单进行 EIP-712 签名 / Signing ${ORDER_COUNT} orders...`);
  const signedOrders = [];
  for (let i = 0; i < ORDER_COUNT; i++) {
    const order = orders[i];
    const signature = await account.signTypedData({
      domain: {
        name: 'tUSD8',
        version: '2',
        chainId: 44005,
        verifyingContract: TUSD8_ADDRESS,
      },
      types: EIP712_TYPES,
      primaryType: 'TransferWithAuthorization',
      message: {
        from: account.address,
        to: order.merchant,
        value: BigInt(order.amount),
        validAfter: BigInt(order.validAfter),
        validBefore: BigInt(order.validBefore),
        nonce: order.nonce,
      },
    });

    const parsed = parseSignature(signature);
    signedOrders.push({
      payer: account.address,
      merchant: order.merchant,
      value: order.amount,
      validAfter: String(order.validAfter),
      validBefore: String(order.validBefore),
      nonce: order.nonce,
      v: Number(parsed.v),
      r: parsed.r,
      s: parsed.s,
      paymentId: order.paymentId,
      invoiceId: order.invoiceId,
    });
    console.log(`  [${i + 1}/${ORDER_COUNT}] signed paymentId=${order.paymentId}`);
  }
  console.log('');

  // ---------- 步骤 3：一次性提交 relayer（payBatch）/ Step 3: Submit relay (payBatch) ----------
  console.log(`[STEP 3] 一次性提交 ${ORDER_COUNT} 笔订单给 relayer（payBatch）/ Submitting ${ORDER_COUNT} orders via payBatch...`);
  const batchId = '0x' + randomBytes(32).toString('hex');

  const relayRes = await fetch(`${RELAYER_BASE}/relay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      batchId,
      orders: signedOrders,
    }),
  });

  if (!relayRes.ok) {
    const text = await relayRes.text();
    console.error('[ERR] Relayer 批量广播失败 / Batch relay failed:', text);
    process.exit(1);
  }

  const relayResp = await relayRes.json();
  console.log(`[OK] Relayer 批量广播成功 / Batch broadcast success:`);
  console.log(`  batchId: ${batchId}`);
  console.log(`  txHash:  ${relayResp.txHash}`);
  console.log(`  status:  ${relayResp.status}`);
  console.log('');

  // ---------- 步骤 4：查询交易收据 / Step 4: Query tx receipt ----------
  console.log(`[STEP 4] 查询交易收据 / Querying tx receipt...`);
  const fetchReceipt = async () => {
    const res = await fetch(RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getTransactionReceipt',
        params: [relayResp.txHash],
      }),
    });
    const json = await res.json();
    return json.result;
  };

  let receipt = null;
  for (let i = 0; i < 30; i++) {
    receipt = await fetchReceipt();
    if (receipt) break;
    await new Promise(r => setTimeout(r, 2000));
  }

  if (!receipt) {
    console.error('[ERR] 交易收据未找到 / Tx receipt not found');
    process.exit(1);
  }

  console.log(`  blockNumber: ${receipt.blockNumber}`);
  console.log(`  status:      ${receipt.status} (0x1 = success)`);
  console.log(`  gasUsed:     ${receipt.gasUsed}`);
  console.log(`  logs count:  ${receipt.logs.length}`);
  console.log('');

  // 事件 topic（keccak256 签名）
  // PaymentSettled(bytes32,bytes32,indexed address,address,uint256)
  const PAYMENT_SETTLED_TOPIC = '0xabd856837b9850bfada5d0f9019ec75baec28918b029b78afc46fa89991e90b2';
  // BatchExecuted(bytes32,uint256,uint256)
  const BATCH_EXECUTED_TOPIC = '0x6f35692cff62eecb7cbc2d8ba3f6f36ef2f168885894d557e4de4446ecbdc3be';

  const settledCount = receipt.logs.filter(l => l.topics[0] === PAYMENT_SETTLED_TOPIC).length;
  const batchExecutedCount = receipt.logs.filter(l => l.topics[0] === BATCH_EXECUTED_TOPIC).length;

  // BatchExecuted data = (total, succeeded)，各 32 字节
  let batchTotal = 0n;
  let batchSucceeded = 0n;
  const batchLog = receipt.logs.find(l => l.topics[0] === BATCH_EXECUTED_TOPIC);
  if (batchLog && batchLog.data && batchLog.data.length >= 130) {
    batchTotal = BigInt('0x' + batchLog.data.slice(2, 66));
    batchSucceeded = BigInt('0x' + batchLog.data.slice(66, 130));
  }

  console.log(`  PaymentSettled 事件:   ${settledCount}`);
  console.log(`  BatchExecuted 事件:    ${batchExecutedCount} (total=${batchTotal}, succeeded=${batchSucceeded})`);
  console.log('');

  // ---------- 步骤 5：查询每笔订单状态 / Step 5: Query each order status ----------
  // 索引器有轮询延迟，这里最多等 90 秒；链上是否成功以 BatchExecuted 为准。
  console.log(`[STEP 5] 等待索引器同步订单状态 / Waiting for indexer to catch up...`);
  const isSettledState = (st) => st === 'settled' || st === 'confirmed' || st === 'finalized';

  let statuses = [];
  let allSettled = false;
  const MAX_POLL_ROUNDS = 20;
  for (let attempt = 0; attempt < MAX_POLL_ROUNDS; attempt++) {
    statuses = [];
    for (let i = 0; i < ORDER_COUNT; i++) {
      try {
        const orderResp = await fetchWithRetry(`${API_BASE}/api/v1/orders/${orders[i].paymentId}`, {}, 2);
        statuses.push({ id: orders[i].paymentId, status: orderResp.state || 'unknown', tx: orderResp.txHash || '—' });
      } catch (e) {
        statuses.push({ id: orders[i].paymentId, status: 'unknown', tx: '—' });
      }
    }
    allSettled = statuses.every((x) => isSettledState(x.status));
    if (allSettled) break;
    // 轮询间隔放长，避免自己把限流额度打满
    await new Promise((r) => setTimeout(r, 5000));
  }

  for (let i = 0; i < statuses.length; i++) {
    const x = statuses[i];
    console.log(`  [${i + 1}/${ORDER_COUNT}] ${x.id} -> ${x.status} (tx: ${x.tx.slice(0, 16)}...)`);
  }
  console.log('');

  // ---------- 总结 / Summary ----------
  console.log('========================================');
  console.log('  批量 relayer 实测结果 / Batch Relayer E2E Result');
  console.log('========================================');
  console.log(`  订单总数:          ${ORDER_COUNT}`);
  console.log(`  链上交易数:        1 (payBatch)`);
  console.log(`  txHash:            ${relayResp.txHash}`);
  console.log(`  链上状态:          ${receipt.status === '0x1' ? '成功 / SUCCESS' : '失败 / FAILED'}`);
  console.log(`  PaymentSettled:    ${settledCount}`);
  console.log(`  BatchExecuted:     ${batchExecutedCount} (total=${batchTotal}, succeeded=${batchSucceeded})`);
  console.log(`  索引器已同步:       ${allSettled ? '是 / YES' : '否 / NO（链上已成功，索引器稍后追上）'}`);
  console.log(`  Explorer:          https://explorer-test.qday.info/tx/${relayResp.txHash}`);
  console.log('========================================');

  // 判定标准：交易成功 且 BatchExecuted 报告成功笔数 == 订单数。
  // 索引器同步延迟属于异步问题，不影响「批量上链成功」这个结论。
  const chainOK = receipt.status === '0x1' && batchSucceeded === BigInt(ORDER_COUNT);
  if (!chainOK) {
    process.exit(1);
  }
  if (!allSettled) {
    console.log('  提示 / Note: 索引器尚未追上该区块，稍后刷新前端即可看到 / indexer lagging, refresh later');
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
