#!/usr/bin/env node
// FELIX Pay 下单脚本 (中英注释)
// FELIX Pay Order Script (EN comments)
//
// 用法 / Usage:
//   node scripts/order.js
//
// 功能 / Features:
//   1. 调用后端创建订单 / Create order via backend API
//   2. EIP-712 签名 / EIP-712 sign
//   3. 提交 relayer 广播 / Submit to relayer broadcast

import { privateKeyToAccount } from 'viem/accounts';
import { signTypedData, parseSignature } from 'viem';
import fs from 'fs';
import path from 'path';

const ROOT_DIR = path.resolve(process.cwd(), '..');

// ---------- 读取 .env / Read .env ----------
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

const env = loadEnv(path.join(ROOT_DIR, '.env'));

const PRIVATE_KEY = env.PRIVATE_KEY;
const RPC_URL = env.RPC_URL || 'https://rpc-test.qday.info';
const TUSD8_ADDRESS = env.TUSD8_ADDRESS || '0x456569838f1d43009A91ebA4263147Afd7233483';
const API_BASE = 'http://127.0.0.1:9090';
const RELAYER_BASE = 'http://127.0.0.1:9091';

if (!PRIVATE_KEY) {
  console.error('[ERR] .env 中缺少 PRIVATE_KEY / PRIVATE_KEY missing in .env');
  process.exit(1);
}

const account = privateKeyToAccount(PRIVATE_KEY);
console.log('[INFO] 付款方 / Payer:', account.address);
console.log('[INFO] tUSD8:', TUSD8_ADDRESS);

// ---------- EIP-712 类型 / Types ----------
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

// ---------- 步骤 1：创建订单 / Step 1: Create order ----------
const now = Math.floor(Date.now() / 1000);
const invoiceId = '0x' + Buffer.from(`order-${now}-${Math.random().toString(36).slice(2)}`).toString('hex').padStart(64, '0');

const createRes = await fetch(`${API_BASE}/api/v1/orders`, {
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

if (!createRes.ok) {
  const text = await createRes.text();
  console.error('[ERR] 创建订单失败 / Create order failed:', text);
  process.exit(1);
}

const order = await createRes.json();
console.log('[OK] 订单创建 / Order created:');
console.log('  paymentId:', order.paymentId);
console.log('  invoiceId:', order.invoiceId);
console.log('  nonce:', order.nonce);
console.log('  validAfter:', order.validAfter);
console.log('  validBefore:', order.validBefore);
console.log('  amount:', order.amount, 'tUSD8');

// ---------- 步骤 2：EIP-712 签名 / Step 2: EIP-712 Sign ----------
const signature = await signTypedData({
  privateKey: PRIVATE_KEY,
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
console.log('[OK] 签名完成 / Signed:');
console.log('  v:', Number(parsed.v));
console.log('  r:', parsed.r);
console.log('  s:', parsed.s);

// ---------- 步骤 3：提交 relayer / Step 3: Submit to relayer ----------
const batchId = '0x' + Buffer.from(`batch-${order.paymentId}`).toString('hex').padStart(64, '0');

const relayRes = await fetch(`${RELAYER_BASE}/relay`, {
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

if (!relayRes.ok) {
  const text = await relayRes.text();
  console.error('[ERR] Relayer 广播失败 / Relayer broadcast failed:', text);
  process.exit(1);
}

const relayResp = await relayRes.json();
console.log('[OK] Relayer 广播成功 / Broadcast success:');
console.log('  txHash:', relayResp.txHash);
console.log('  status:', relayResp.status);
console.log('');
console.log('  Explorer: https://explorer-test.qday.info/tx/' + relayResp.txHash);
console.log('');
console.log('  查询订单 / Query order:');
console.log('    curl ' + API_BASE + '/api/v1/orders/' + order.paymentId);
