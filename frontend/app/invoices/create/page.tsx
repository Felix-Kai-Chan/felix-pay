'use client'

import * as React from 'react'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Copy, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
  CardFooter,
} from '@/components/ui/card'
import { createOrder } from '@/lib/api'
import type { Address, Hex } from 'viem'
import { concat, keccak256, stringToBytes, toHex } from 'viem'

interface CreateInvoiceForm {
  merchant: string
  amount: string
  invoiceId?: string
  validAfter?: string
  validBefore?: string
}


// invoiceId 参与 nonce 派生（keccak256(abi.encode(Payment, invoiceId))），必须全局唯一，
// 否则同一描述的第二张发票会复用已消费的 EIP-3009 nonce。
function newInvoiceId(description?: string): Hex {
  const random = new Uint8Array(32)
  crypto.getRandomValues(random)
  const seed = `${description?.trim() || 'invoice'}|${Date.now()}|${toHex(random)}`
  return keccak256(concat([stringToBytes(seed)]))
}

function toSmallestUnit(value: string): string {
  const [whole, fraction = ''] = value.trim().split('.')
  if (!whole || !/^\d+$/.test(whole) || !/^\d*$/.test(fraction) || fraction.length > 6) return value
  return (BigInt(whole) * BigInt(1000000) + BigInt((fraction + '000000').slice(0, 6))).toString()
}

export default function CreateInvoicePage() {
  const router = useRouter()
  const [form, setForm] = React.useState<CreateInvoiceForm>({
    merchant: '',
    amount: '',
    invoiceId: '',
    validAfter: '',
    validBefore: '',
  })
  const [loading, setLoading] = React.useState(false)
  const [created, setCreated] = React.useState<{
    paymentId: string
    invoiceId: string
    nonce: string
    validAfter: number
    validBefore: number
  } | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      const res = await createOrder({
        merchant: form.merchant as Address,
        amount: toSmallestUnit(form.amount),
        invoiceId: newInvoiceId(form.invoiceId),
        validAfter: form.validAfter || undefined,
        validBefore: form.validBefore || undefined,
      })
      setCreated({
        paymentId: res.paymentId,
        invoiceId: res.invoiceId,
        nonce: res.nonce,
        validAfter: res.validAfter,
        validBefore: res.validBefore,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建发票失败')
    } finally {
      setLoading(false)
    }
  }

  function copyToClipboard(text: string) {
    navigator.clipboard.writeText(text)
  }

  if (created) {
    const checkoutUrl = `${window.location.origin}/checkout?paymentId=${created.paymentId}&invoiceId=${created.invoiceId}&nonce=${created.nonce}&validAfter=${created.validAfter}&validBefore=${created.validBefore}&merchant=${form.merchant}&amount=${toSmallestUnit(form.amount)}`
    return (
      <div className="max-w-2xl mx-auto">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-green-500" />
              发票创建成功
            </CardTitle>
            <CardDescription>将以下链接发送给付款方，或在付款页面打开。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground">支付 ID</p>
                <p className="text-xs font-mono text-muted-foreground truncate">{created.paymentId}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">发票 ID</p>
                <p className="text-xs font-mono text-muted-foreground truncate">{created.invoiceId}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">签名 Nonce</p>
                <p className="text-xs font-mono text-muted-foreground truncate">{created.nonce}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">生效时间</p>
                <p className="text-xs font-mono text-muted-foreground">{new Date(created.validAfter * 1000).toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">过期时间</p>
                <p className="text-xs font-mono text-muted-foreground">{new Date(created.validBefore * 1000).toLocaleString()}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <p className="text-sm font-medium text-muted-foreground">Checkout 链接:</p>
              <div className="flex-1 flex items-center gap-2 rounded-md border border-input bg-background">
                <input
                  type="text"
                  value={checkoutUrl}
                  readOnly
                  className="flex-1 px-3 py-2 text-sm text-muted-foreground bg-transparent outline-none"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    copyToClipboard(checkoutUrl)
                  }}
                >
                  <Copy className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </CardContent>
          <CardFooter>
            <Button onClick={() => router.push(`/checkout?paymentId=${created.paymentId}&invoiceId=${created.invoiceId}&nonce=${created.nonce}&validAfter=${created.validAfter}&validBefore=${created.validBefore}&merchant=${form.merchant}&amount=${toSmallestUnit(form.amount)}`)}>
              前往付款页面
            </Button>
          </CardFooter>
        </Card>
        <div className="mt-6">
          <Button variant="outline" onClick={() => {
            setCreated(null)
            setForm({ merchant: '', amount: '', invoiceId: '', validAfter: '', validBefore: '' })
          }}>
            创建另一张发票
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-lg mx-auto">
      <Card>
        <CardHeader>
          <CardTitle>创建发票</CardTitle>
          <CardDescription>填写收款信息，生成付款链接发送给付款方。</CardDescription>
        </CardHeader>
        <CardContent>
          {error && (
            <div className="mb-4 p-3 rounded-md bg-red-50 text-red-700 text-sm border border-red-100">
              {error}
            </div>
          )}
          <form id="create-invoice-form" onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">收款金额 (tUSD8)</label>
                <Input
                  type="number"
                  placeholder="例如 100"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">收款地址</label>
                <Input
                  type="text"
                  placeholder="0x..."
                  value={form.merchant}
                  onChange={(e) => setForm({ ...form, merchant: e.target.value })}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-foreground">发票描述 (可选)</label>
              <Input
                type="text"
                placeholder="例如：订单 #12345"
                value={form.invoiceId}
                onChange={(e) => setForm({ ...form, invoiceId: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">生效时间 (Unix 秒)</label>
                <Input
                  type="number"
                  value={form.validAfter}
                  onChange={(e) => setForm({ ...form, validAfter: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">过期时间 (Unix 秒)</label>
                <Input
                  type="number"
                  value={form.validBefore}
                  onChange={(e) => setForm({ ...form, validBefore: e.target.value })}
                />
              </div>
            </div>
          </form>
        </CardContent>
        <CardFooter>
          <Button type="submit" form="create-invoice-form" disabled={loading}>
            创建发票
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
