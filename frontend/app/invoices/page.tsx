'use client'

import * as React from 'react'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { FileText, Search, Plus, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardFooter,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Skeleton, SkeletonText } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { formatAmount, formatTime, getStatusColor, getStatusLabel } from '@/lib/utils'
import { exportPayments } from '@/lib/api'

interface InvoiceRow {
  payment_id: string
  invoice_id: string
  payer: string
  merchant: string
  value: string
  status: string
  block_number: number | null
}

export default function InvoicesPage() {
  const [invoices, setInvoices] = React.useState<InvoiceRow[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [filterStatus, setFilterStatus] = React.useState<string>('all')

  useEffect(() => {
    loadInvoices()
  }, [])

  async function loadInvoices() {
    try {
      setLoading(true)
      const blob = await exportPayments()
      const text = await blob.text()
      const lines = text.trim().split('\n')
      if (lines.length <= 1) {
        setInvoices([])
        return
      }
      const rows: InvoiceRow[] = lines.slice(1).map((line) => {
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
      setInvoices(rows)
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }

  const filteredInvoices = invoices.filter((inv) => {
    if (filterStatus === 'all') return true
    return inv.status === filterStatus
  })

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4">
          <SkeletonText lines={1} className="w-1/3" />
          <SkeletonText lines={1} className="w-1/4" />
        </div>
        <div className="flex-1">
          <Card>
            <CardContent className="p-6">
              <div className="grid grid-cols-4 h-64 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-full" />
                ))}
              </div>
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold">发票管理</h1>
          <p className="text-muted-foreground">查看和管理您的收款发票</p>
        </div>
        <Link href="/invoices/create">
          <Button>
            <Plus className="ml-1 w-3 h-3" />
            创建发票
          </Button>
        </Link>
      </div>

      <div className="flex flex-col lg:flex-row gap-4">
        <div className="flex-1 lg:w-96">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="搜索发票 ID 或付款地址"
                  className="w-full max-w-xs"
                />
              </div>
            </CardHeader>
            <CardContent className="p-4 space-y-2">
              <div className="flex gap-2">
                {['all', 'submitted', 'pending', 'confirmed', 'failed', 'settled'].map((status) => (
                  <Button
                    key={status}
                    variant={filterStatus === status ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setFilterStatus(status)}
                  >
                    {getStatusLabel(status)}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex-1">
          <Card>
            <CardHeader>
              <CardTitle>发票列表</CardTitle>
            </CardHeader>
            <CardContent>
              {filteredInvoices.length === 0 ? (
                <EmptyState
                  title="暂无发票"
                  description={filterStatus === 'all' ? '还没有创建任何发票' : `没有状态为 ${getStatusLabel(filterStatus)} 的发票`}
                  action={
                    <Link href="/invoices/create">
                      <Button>创建发票</Button>
                    </Link>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="pb-3 font-medium text-muted-foreground">发票 ID</th>
                        <th className="pb-3 font-medium text-muted-foreground">付款方</th>
                        <th className="pb-3 font-medium text-muted-foreground">收款方</th>
                        <th className="pb-3 font-medium text-muted-foreground">金额</th>
                        <th className="pb-3 font-medium text-muted-foreground">创建时间</th>
                        <th className="pb-3 font-medium text-muted-foreground">状态</th>
                        <th className="pb-3 font-medium text-muted-foreground text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredInvoices.map((inv) => (
                        <tr key={inv.payment_id} className="border-b border-border hover:bg-muted/50 transition-colors">
                          <td className="py-3 text-xs font-mono text-muted-foreground">
                            {truncateMiddle(inv.invoice_id)}
                          </td>
                          <td className="py-3 text-xs font-mono text-muted-foreground">
                            {truncateMiddle(inv.payer)}
                          </td>
                          <td className="py-3 text-xs font-mono text-muted-foreground">
                            {truncateMiddle(inv.merchant)}
                          </td>
                          <td className="py-3 text-xs font-mono text-muted-foreground">
                            {formatAmount(inv.value)} tUSD8
                          </td>
                          <td className="py-3 text-xs text-muted-foreground">
                            {formatTime(Date.now() / 1000)}
                          </td>
                          <td className="py-3 text-xs">
                            <Badge variant={getStatusColor(inv.status) as any}>
                              {getStatusLabel(inv.status)}
                            </Badge>
                          </td>
                          <td className="py-3 text-right">
                            <Link href={`/payments/${inv.payment_id}`}>
                              <Button variant="outline" size="sm">
                                查看详情 <ArrowRight className="ml-1 w-3 h-3" />
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

function truncateMiddle(address: string, chars: number = 6): string {
  if (!address) return ''
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`
}
