'use client'

import * as React from 'react'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  TrendingUp,
  DollarSign,
  Clock,
  CheckCircle2,
  XCircle,
  ArrowRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton, SkeletonText } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { formatAmount, formatTime, getStatusColor, getStatusLabel } from '@/lib/utils'
import { exportPayments } from '@/lib/api'

interface PaymentRow {
  payment_id: string
  invoice_id: string
  payer: string
  merchant: string
  value: string
  status: string
  block_number: number | null
}

export default function Dashboard() {
  const [payments, setPayments] = React.useState<PaymentRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  useEffect(() => {
    loadPayments()
  }, [])

  async function loadPayments() {
    try {
      setLoading(true)
      const blob = await exportPayments()
      const text = await blob.text()
      const lines = text.trim().split('\n')
      if (lines.length <= 1) {
        setPayments([])
        return
      }
      const rows: PaymentRow[] = lines.slice(1).map((line) => {
        const [payment_id, invoice_id, payer, merchant, value, status, , block_number] =
          line.split(',')
        return {
          payment_id,
          invoice_id,
          payer,
          merchant,
          value,
          status,
          block_number: block_number ? parseInt(block_number, 10) : null,
        }
      })
      setPayments(rows)
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }

  const totalPayments = payments.length
  const totalVolume = payments.reduce(
    (sum, p) => sum + (p.status === 'settled' || p.status === 'confirmed' || p.status === 'finalized' ? parseFloat(formatAmount(p.value)) : 0),
    0
  )
  const pendingPayments = payments.filter((p) => p.status === 'submitted' || p.status === 'pending').length
  const successfulPayments = payments.filter((p) => p.status === 'settled' || p.status === 'confirmed' || p.status === 'finalized').length

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4">
          <SkeletonText lines={1} className="w-1/3" />
          <SkeletonText lines={1} className="w-2/3" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          {[1, 2, 3, 4].map((i) => (
            <Card key={i}>
              <CardContent className="p-6">
                <Skeleton className="h-8 w-24" />
                <Skeleton className="h-6 w-32 mt-2" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="flex-1">
          <Card>
            <CardContent className="p-6">
              <Skeleton className="h-96" />
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center text-center py-20">
        <h2 className="text-sm font-semibold">{error}</h2>
        <Button variant="outline" onClick={() => window.location.reload()}>
          重试
        </Button>
      </div>
    )
  }

  if (payments.length === 0) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">概览</h1>
          <p className="text-muted-foreground">暂无支付记录，创建第一笔发票开始收款。</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <StatCard title="总支付笔数" value="0" icon={<DollarSign size={20} />} />
          <StatCard title="总成交金额" value="0 tUSD8" icon={<Clock size={20} />} />
          <StatCard title="待处理支付" value="0" icon={<Clock size={20} />} />
          <StatCard title="已完成支付" value="0" icon={<CheckCircle2 size={20} />} />
        </div>
        <div className="flex-1">
          <Card>
            <CardHeader>
              <CardTitle>最近支付</CardTitle>
            </CardHeader>
            <CardContent>
              <EmptyState
                title="暂无支付记录"
                description="创建发票后，客户支付会在此显示。"
                action={
                  <Link href="/invoices/create">
                    <Button>创建发票</Button>
                  </Link>
                }
              />
            </CardContent>
          </Card>
        </div>
        <div className="flex-1 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>收款趋势</CardTitle>
            </CardHeader>
            <CardContent className="h-96">
              <EmptyState title="暂无趋势数据" description="支付记录产生后将在此显示趋势图。" />
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">概览</h1>
          <p className="text-muted-foreground">实时查看您的支付业务运营情况</p>
        </div>
        <Link href="/invoices/create">
          <Button>创建发票</Button>
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        <StatCard title="总支付笔数" value={totalPayments} icon={<DollarSign size={20} />} trend="+12%" />
        <StatCard title="总成交金额" value={`${totalVolume.toFixed(2)} tUSD8`} icon={<Clock size={20} />} trend="+8%" />
        <StatCard title="待处理支付" value={pendingPayments} icon={<Clock size={20} />} trend="-3%" variant="pending" />
        <StatCard title="已完成支付" value={successfulPayments} icon={<CheckCircle2 size={20} />} trend="+15%" variant="success" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="flex-1">
          <Card>
            <CardHeader>
              <CardTitle>收款趋势</CardTitle>
              <CardDescription>最近 30 天支付趋势</CardDescription>
            </CardHeader>
            <CardContent className="h-96">
              <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
                <TrendingUp className="h-8 w-8 mb-2 opacity-50" />
                <p>趋势图数据将在有支付记录后显示</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-2 flex-1">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>最近支付</CardTitle>
                <Link href="/invoices">
                  <Button variant="outline" size="sm">
                    查看全部 <ArrowRight className="ml-1 w-3 h-3" />
                  </Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="pb-3 font-medium text-muted-foreground">支付 ID</th>
                      <th className="pb-3 font-medium text-muted-foreground">发票 ID</th>
                      <th className="pb-3 font-medium text-muted-foreground">付款方</th>
                      <th className="pb-3 font-medium text-muted-foreground">金额</th>
                      <th className="pb-3 font-medium text-muted-foreground">状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.slice(0, 5).map((payment) => (
                      <tr key={payment.payment_id} className="border-b border-border hover:bg-muted/50 transition-colors">
                        <td className="py-3 text-xs font-mono text-muted-foreground">
                          {truncateMiddle(payment.payment_id)}
                        </td>
                        <td className="py-3 text-xs font-mono text-muted-foreground">
                          {truncateMiddle(payment.invoice_id)}
                        </td>
                        <td className="py-3 text-xs font-mono text-muted-foreground">
                          {truncateMiddle(payment.payer)}
                        </td>
                        <td className="py-3 text-xs font-mono text-muted-foreground">
                          {formatAmount(payment.value)} tUSD8
                        </td>
                        <td className="py-3 text-xs">
                          <Badge variant={getStatusColor(payment.status) as any}>
                            {getStatusLabel(payment.status)}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {payments.length > 5 && (
                  <div className="pt-4 text-xs text-muted-foreground text-center">
                    共 {payments.length} 笔记录，前 5 笔显示
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

function StatCard({
  title,
  value,
  icon,
  trend,
  variant,
}: {
  title: string
  value: React.ReactNode
  icon: React.ReactNode
  trend?: string
  variant?: 'default' | 'success' | 'pending' | 'failed' | 'submitted'
}) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">{title}</p>
            <div className="flex items-baseline gap-1 mt-1">
              <span className="text-2xl font-bold">{value}</span>
            </div>
          </div>
          <div className="p-2 rounded-md bg-muted text-muted-foreground">
            {icon}
          </div>
        </div>
        {trend && (
          <p className="text-xs mt-2 text-muted-foreground">{trend}</p>
        )}
      </CardContent>
    </Card>
  )
}

function truncateMiddle(address: string, chars: number = 6): string {
  if (!address) return ''
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`
}
