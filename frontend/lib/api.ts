import { Address, Hex } from 'viem'

// 留空表示走同源路径：next.config.ts 把 /api/v1/* 与 /relay 代理到后端和 relayer。
// 这样隧道或正式域名下付款方的浏览器不需要再单独配置可达的 API 域名。
function trimBase(value: string | undefined): string {
  return value?.trim().replace(/\/+$/, '') || ''
}

export const API_BASE_URL = trimBase(process.env.NEXT_PUBLIC_API_BASE_URL)
export const RELAYER_URL = trimBase(process.env.NEXT_PUBLIC_RELAYER_URL)
const rawExplorerUrl = process.env.NEXT_PUBLIC_EXPLORER_URL
export const EXPLORER_URL =
  rawExplorerUrl === undefined ? 'https://explorer-test.qday.info' : rawExplorerUrl
export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || '44005')
export const CHAIN_LABEL =
  process.env.NEXT_PUBLIC_CHAIN === 'local' ? 'Anvil Local' : 'Aevum Testnet'

export const TUSD8_ADDRESS = (process.env.NEXT_PUBLIC_TUSD8_ADDRESS || '0x456569838f1d43009A91ebA4263147Afd7233483') as Address

export interface CreateOrderRequest {
  merchant: Address
  amount: string
  invoiceId?: Hex
  validAfter?: string
  validBefore?: string
}

export interface CreateOrderResponse {
  paymentId: Hex
  invoiceId: Hex
  nonce: Hex
  validAfter: number
  validBefore: number
  merchant: Address
  amount: string
}

export interface OrderResponse {
  paymentId: Hex
  state: string
  merchant: Address
  invoiceId?: Hex
  amount: string
  nonce: Hex
  validAfter: number
  validBefore: number
  txHash?: Hex
  blockNumber?: number
  confirmedAt?: number
  finalizedAt?: number
  payer?: Address
  reason?: string
}

export interface BatchResponse {
  batchId: Hex
  total: number
  succeeded: number
  txHash?: Hex
}

export interface RelayRequest {
  batchId: Hex
  orders: RelayOrder[]
}

export interface RelayOrder {
  payer: Address
  merchant: Address
  value: string
  validAfter: string
  validBefore: string
  nonce: Hex
  v: number
  r: Hex
  s: Hex
  paymentId: Hex
  invoiceId: Hex
}

export interface RelayResponse {
  txHash: Hex
  status: string
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const base = path === '/relay' ? RELAYER_URL : API_BASE_URL
  const res = await fetch(`${base}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
    ...options,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(text || `Request failed: ${res.status}`)
  }
  return (await res.json()) as T
}

export async function createOrder(data: CreateOrderRequest): Promise<CreateOrderResponse> {
  return request<CreateOrderResponse>('/api/v1/orders', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function getOrder(paymentId: Hex): Promise<OrderResponse> {
  return request<OrderResponse>(`/api/v1/orders/${paymentId}`)
}

export async function getBatch(batchId: Hex): Promise<BatchResponse> {
  return request<BatchResponse>(`/api/v1/batches/${batchId}`)
}

export async function relayPayment(data: RelayRequest): Promise<RelayResponse> {
  return request<RelayResponse>('/relay', {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function exportPayments(batchId?: Hex): Promise<Blob> {
  const origin = typeof window === 'undefined' ? 'http://localhost:3000' : window.location.origin
  const url = new URL(`${API_BASE_URL}/api/v1/export/payments`, origin)
  if (batchId) url.searchParams.set('batchId', batchId)
  const res = await fetch(url.toString())
  if (!res.ok) throw new Error('Export failed')
  return res.blob()
}
