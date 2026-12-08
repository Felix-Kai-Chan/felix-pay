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
import { useTranslation } from '@/lib/i18n'
import { appBaseUrl, isUnshareableUrl } from '@/lib/share-url'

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
  const { t } = useTranslation()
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
      setError(e instanceof Error ? e.message : t('createFailed'))
    } finally {
      setLoading(false)
    }
  }

  function copyToClipboard(text: string) {
    navigator.clipboard.writeText(text)
  }

  if (created) {
    const checkoutPath = `/checkout?paymentId=${created.paymentId}&invoiceId=${created.invoiceId}&nonce=${created.nonce}&validAfter=${created.validAfter}&validBefore=${created.validBefore}&merchant=${form.merchant}&amount=${toSmallestUnit(form.amount)}`
    const checkoutUrl = `${appBaseUrl()}${checkoutPath}`
    const linkWarnings: string[] = [
      ...(isUnshareableUrl(checkoutUrl) ? [t('invoice.unshareableLink')] : []),
      ...(process.env.NEXT_PUBLIC_CHAIN === 'local' ? [t('invoice.localChainWarn')] : []),
    ]
    return (
      <div className="max-w-2xl mx-auto">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-green-500" />
              {t('invoice.created')}
            </CardTitle>
            <CardDescription>{t('invoice.sendLink')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-muted-foreground">{t('common.id')}</p>
                <p className="text-xs font-mono text-muted-foreground truncate">{created.paymentId}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t('common.invoiceId')}</p>
                <p className="text-xs font-mono text-muted-foreground truncate">{created.invoiceId}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Signature Nonce</p>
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
              <p className="text-sm font-medium text-muted-foreground">{t('invoice.checkoutLink')}:</p>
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

            {linkWarnings.map((warning) => (
              <p
                key={warning}
                className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800"
              >
                {warning}
              </p>
            ))}
          </CardContent>
          <CardFooter>
            <Button onClick={() => router.push(checkoutPath)}>
              {t('invoice.goCheckout')}
            </Button>
          </CardFooter>
        </Card>
        <div className="mt-6">
          <Button variant="outline" onClick={() => {
            setCreated(null)
            setForm({ merchant: '', amount: '', invoiceId: '', validAfter: '', validBefore: '' })
          }}>
            {t('invoice.createAnother')}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-lg mx-auto">
      <Card>
        <CardHeader>
          <CardTitle>{t('invoice.createTitle')}</CardTitle>
          <CardDescription>{t('invoice.createSubtitle')}</CardDescription>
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
                <label className="text-sm font-medium text-foreground">{t('invoice.amount')}</label>
                <Input
                  type="number"
                  placeholder={t('invoice.amountHint')}
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">{t('invoice.merchant')}</label>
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
              <label className="text-sm font-medium text-foreground">{t('invoice.description')}</label>
              <Input
                type="text"
                placeholder={t('invoice.descriptionHint')}
                value={form.invoiceId}
                onChange={(e) => setForm({ ...form, invoiceId: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">{t('invoice.validAfter')}</label>
                <Input
                  type="number"
                  value={form.validAfter}
                  onChange={(e) => setForm({ ...form, validAfter: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">{t('invoice.validBefore')}</label>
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
            {t('invoice.submit')}
          </Button>
        </CardFooter>
      </Card>
    </div>
  )
}
