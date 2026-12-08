#!/usr/bin/env node
// FELIX Pay 单笔下单脚本 (中英注释)
// FELIX Pay Single Order Script (EN comments)
//
// 用法 / Usage:
//   ./scripts/order.sh            或 / or:  node scripts/order.js
//
// 功能 / Features:
//   1. 调用后端创建订单 / Create order via backend API
//   2. EIP-712 签名 / EIP-712 sign
//   3. 提交 relayer 广播 / Submit to relayer broadcast

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { randomBytes } from 'crypto';

// viem 装在 frontend/node_modules 下，脚本目录本身没有依赖，
// 因此用 createRequire 从 frontend 解析模块。
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const FRONTEND_DIR = path.resolve(ROOT_DIR, 'frontend');
const require = createRequire(path.join(FRONTEND_DIR, 'package.json'));

const { privateKeyToAccount } = require('viem/accounts');
const { parseSignature } = require('viem');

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

const API_PORT = process.env.API_PORT || '9090';
const RELAYER_PORT = process.env.RELAYER_PORT || '9091';
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const RELAYER_BASE = `http://127.0.0.1:${RELAYER_PORT}`;
const EXPLORER_URL = 'https://explorer-test.qday.info';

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

async function main() {
  let env;
  try {
    env = loadEnv(path.join(ROOT_DIR, '.env'));
  } catch {
    console.error('[ERR] 未找到 .env，请先复制 / .env not found, copy .env.example first');
    process.exit(1);
  }

  const PRIVATE_KEY = env.PRIVATE_KEY;
  const TUSD8_ADDRESS = env.TUSD8_ADDRESS || '0x456569838f1d43009A91ebA4263147Afd7233483';
  const CHAIN_ID = Number(env.CHAIN_ID || '44005');

  if (!PRIVATE_KEY) {
    console.error('[ERR] .env 中缺少 PRIVATE_KEY / PRIVATE_KEY missing in .env');
    process.exit(1);
  }
  if (PRIVATE_KEY.startsWith('0x') === false) {
    console.warn('[WARN] PRIVATE_KEY 看起来没有 0x 前缀 / PRIVATE_KEY may be missing 0x prefix');
  }

  const account = privateKeyToAccount(PRIVATE_KEY.startsWith('0x') ? PRIVATE_KEY : `0x${PRIVATE_KEY}`);
  const AMOUNT = process.env.AMOUNT || '1000000'; // 默认 1 tUSD8 (6 decimals)

  console.log(`[INFO] 付款方 / Payer:   ${account.address}`);
  console.log(`[INFO] tUSD8:           ${TUSD8_ADDRESS}`);
  console.log(`[INFO] 后端 / Backend:  ${API_BASE}`);
  console.log(`[INFO] Relayer:         ${RELAYER_BASE}`);
  console.log('');

  // ---------- 步骤 1：创建订单 / Step 1: Create order ----------
  console.log('[STEP 1] 创建订单 / Creating order...');
  const now = Math.floor(Date.now() / 1000);
  const invoiceId = '0x' + randomBytes(32).toString('hex');

  let createRes;
  try {
    createRes = await fetch(`${API_BASE}/api/v1/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchant: account.address,
        amount: AMOUNT,
        invoiceId,
        validAfter: String(now - 100),
        validBefore: String(now + 3600),
      }),
    });
  } catch (e) {
    console.error(`[ERR] 无法连接后端 ${API_BASE} / cannot reach backend: ${e.message}`);
    console.error('      请先运行 / run first: ./scripts/deploy.sh');
    process.exit(1);
  }

  if (!createRes.ok) {
    console.error('[ERR] 创建订单失败 / Create order failed:', await createRes.text());
    process.exit(1);
  }

  const order = await createRes.json();
  console.log(`  paymentId:   ${order.paymentId}`);
  console.log(`  invoiceId:   ${order.invoiceId}`);
  console.log(`  nonce:       ${order.nonce}`);
  console.log(`  validAfter:  ${order.validAfter}`);
  console.log(`  validBefore: ${order.validBefore}`);
  console.log(`  amount:      ${order.amount} (最小单位 / smallest unit)`);
  console.log('');

  // ---------- 步骤 2：EIP-712 签名 / Step 2: EIP-712 sign ----------
  console.log('[STEP 2] EIP-712 签名 / Signing...');
  const signature = await account.signTypedData({
    domain: {
      name: 'tUSD8',
      version: '2',
      chainId: CHAIN_ID,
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
  console.log(`  v: ${Number(parsed.v)}`);
  console.log(`  r: ${parsed.r}`);
  console.log(`  s: ${parsed.s}`);
  console.log('');

  // ---------- 步骤 3：提交 relayer / Step 3: Submit to relayer ----------
  console.log('[STEP 3] 提交 relayer 广播 / Submitting to relayer...');
  const batchId = '0x' + randomBytes(32).toString('hex');

  let relayRes;
  try {
    relayRes = await fetch(`${RELAYER_BASE}/relay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        batchId,
        orders: [
          {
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
          },
        ],
      }),
    });
  } catch (e) {
    console.error(`[ERR] 无法连接 relayer ${RELAYER_BASE} / cannot reach relayer: ${e.message}`);
    console.error('      请先运行 / run first: ./scripts/deploy.sh');
    process.exit(1);
  }

  if (!relayRes.ok) {
    console.error('[ERR] Relayer 广播失败 / Relayer broadcast failed:', await relayRes.text());
    process.exit(1);
  }

  const relayResp = await relayRes.json();
  console.log(`  txHash: ${relayResp.txHash}`);
  console.log(`  status: ${relayResp.status}`);
  console.log('');
  console.log('========================================');
  console.log('  单笔支付已提交 / Single payment submitted');
  console.log('========================================');
  console.log(`  Explorer:      ${EXPLORER_URL}/tx/${relayResp.txHash}`);
  console.log(`  查询订单:      curl ${API_BASE}/api/v1/orders/${order.paymentId}`);
  console.log('========================================');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
