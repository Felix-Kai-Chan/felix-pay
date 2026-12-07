'use client'

import * as React from 'react'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { ExternalLink, Copy, CheckCircle2, Clock, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorState } from '@/components/ui/error-state'
import { EXPLORER_URL, getOrder, type OrderResponse } from '@/lib/api'
import { formatAmount, getStatusColor, getStatusLabel } from '@/lib/utils'

export default function PaymentDetailPage() {
  const params = useParams<{ paymentId: string }>()
  const [payment, setPayment] = useState<OrderResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const data = await getOrder(params.paymentId as `0x${string}`)
        if (active) setPayment(data)
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : '加载支付详情失败')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [params.paymentId])

  if (loading) {
    return <div className="mx-auto max-w-3xl space-y-4"><Skeleton className="h-12 w-1/3" /><Skeleton className="h-80 w-full" /></div>
  }
  if (error || !payment) {
    return <ErrorState title="无法加载支付详情" description={error || '未找到支付'} onRetry={() => window.location.reload()} />
  }

  const txUrl = payment.txHash && EXPLORER_URL ? `${EXPLORER_URL}/tx/${payment.txHash}` : undefined
  const copy = (text: string) => navigator.clipboard.writeText(text)

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">支付详情</h1>
        <p className="mt-1 text-sm text-muted-foreground">链上支付状态与交易信息</p>
      </div>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <CardTitle className="flex items-center gap-2">
              {payment.state === 'failed' ? <XCircle className="h-5 w-5 text-red-600" /> : payment.state === 'finalized' || payment.state === 'confirmed' ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Clock className="h-5 w-5 text-amber-600" />}
              {payment.state === 'failed' ? '支付失败' : payment.state === 'finalized' ? '支付已最终确认' : payment.state === 'confirmed' ? '支付已确认' : '支付处理中'}
            </CardTitle>
            <Badge variant={getStatusColor(payment.state) as never}>{getStatusLabel(payment.state)}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-lg bg-muted/50 p-5">
            <p className="text-sm text-muted-foreground">支付金额</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{formatAmount(payment.amount)} <span className="text-base font-medium text-muted-foreground">tUSD8</span></p>
          </div>
          <Detail label="Payment ID" value={payment.paymentId} mono onCopy={() => copy(payment.paymentId)} />
          <Detail label="Invoice ID" value={payment.invoiceId || "—"} mono={Boolean(payment.invoiceId)} />
          <Detail label="付款地址" value="Indexer 当前未在 orders API 暴露 payer" />
          <Detail label="收款地址" value={payment.merchant} mono onCopy={() => copy(payment.merchant)} />
          <Detail label="交易哈希" value={payment.txHash || '等待 relayer 提交交易'} mono onCopy={payment.txHash ? () => copy(payment.txHash!) : undefined} />
          <Detail label="区块高度" value={payment.blockNumber?.toString() || '待确认'} />
          {txUrl && <a className="inline-flex items-center gap-2 text-sm font-medium text-indigo-700 hover:underline" href={txUrl} target="_blank" rel="noreferrer">在 Aevum Explorer 查看<ExternalLink className="h-4 w-4" /></a>}
        </CardContent>
      </Card>
    </div>
  )
}

function Detail({ label, value, mono, onCopy }: { label: string; value: string; mono?: boolean; onCopy?: () => void }) {
  return <div className="flex flex-col gap-1 border-b border-border pb-3 sm:flex-row sm:items-center sm:justify-between"><span className="text-sm text-muted-foreground">{label}</span><span className={`flex items-center gap-2 break-all text-sm ${mono ? 'font-mono' : ''}`}>{value}{onCopy && <button type="button" onClick={onCopy} aria-label={`复制${label}`} className="text-muted-foreground hover:text-foreground"><Copy className="h-3.5 w-3.5" /></button>}</span></div>
}
