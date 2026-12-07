'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, CreditCard } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { ErrorState } from '@/components/ui/error-state'
import { exportPayments } from '@/lib/api'
import { formatAmount, getStatusColor, getStatusLabel } from '@/lib/utils'

interface Row { paymentId: string; invoiceId: string; merchant: string; value: string; status: string }

export default function PaymentsPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const text = await (await exportPayments()).text()
        const lines = text.trim().split('\n')
        setRows(lines.slice(1).filter(Boolean).map((line) => {
          const c = line.split(',')
          return { paymentId: c[0], invoiceId: c[1], merchant: c[3], value: c[4], status: c[5] }
        }))
      } catch (e) {
        setError(e instanceof Error ? e.message : '加载支付列表失败')
      } finally { setLoading(false) }
    })()
  }, [])

  if (loading) return <div className="space-y-4"><Skeleton className="h-10 w-48" /><Skeleton className="h-72 w-full" /></div>
  if (error) return <ErrorState title="无法加载支付列表" description={error} onRetry={() => window.location.reload()} />

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-semibold">支付记录</h1><p className="mt-1 text-sm text-muted-foreground">已索引到数据库的链上支付</p></div>
      <Card>
        <CardHeader><CardTitle className="text-base">全部支付</CardTitle></CardHeader>
        <CardContent>
          {rows.length === 0 ? <EmptyState title="暂无支付记录" description="创建发票并完成付款后，记录会出现在这里。" icon={CreditCard} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="pb-3 font-medium">Payment ID</th><th className="pb-3 font-medium">收款地址</th><th className="pb-3 font-medium">金额</th><th className="pb-3 font-medium">状态</th><th className="pb-3" />
                </tr></thead>
                <tbody>{rows.map((r) => (
                  <tr key={r.paymentId} className="border-b border-border last:border-0 hover:bg-muted/50">
                    <td className="py-3 font-mono text-xs text-muted-foreground">{r.paymentId.slice(0, 12)}…</td>
                    <td className="py-3 font-mono text-xs text-muted-foreground">{r.merchant.slice(0, 10)}…</td>
                    <td className="py-3 tabular-nums">{formatAmount(r.value)} tUSD8</td>
                    <td className="py-3"><Badge variant={getStatusColor(r.status) as never}>{getStatusLabel(r.status)}</Badge></td>
                    <td className="py-3 text-right"><Link href={`/payments/${r.paymentId}`} className="inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline">详情<ArrowRight className="h-3 w-3" /></Link></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
