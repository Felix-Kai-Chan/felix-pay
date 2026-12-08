'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDownLeft,
  ArrowRight,
  CheckCircle2,
  Clock3,
  CreditCard,
  Plus,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { exportPayments } from '@/lib/api'
import { useTranslation } from '@/lib/i18n'
import { formatAmount, getStatusColor, getStatusLabel } from '@/lib/utils'

type PaymentRow = {
  paymentId: string
  invoiceId: string
  payer: string
  merchant: string
  value: string
  status: string
  blockNumber: number | null
  timestamp: number | null
}

const SUCCESS_STATES = new Set(['settled', 'confirmed', 'finalized'])

function short(value: string, size = 5) {
  if (!value) return '—'
  return `${value.slice(0, size + 2)}…${value.slice(-size)}`
}

function MetricCard({ title, value, detail, icon, tone = 'indigo' }: { title: string; value: string | number; detail: string; icon: React.ReactNode; tone?: 'indigo' | 'emerald' | 'amber' | 'blue' }) {
  const tones = {
    indigo: 'bg-indigo-50 text-indigo-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    blue: 'bg-sky-50 text-sky-600',
  }
  return (
    <Card className="border-border/70 shadow-sm">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-sm text-muted-foreground">{title}</p>
            <p className="mt-3 truncate text-2xl font-semibold tracking-tight">{value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
          </div>
          <div className={`rounded-xl p-2.5 ${tones[tone]}`}>{icon}</div>
        </div>
      </CardContent>
    </Card>
  )
}

export default function Dashboard() {
  const { t, language } = useTranslation()
  const [payments, setPayments] = useState<PaymentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        setLoading(true)
        const text = await (await exportPayments()).text()
        const lines = text.trim().split('\n')
        if (lines.length <= 1) {
          if (active) setPayments([])
          return
        }
        const rows = lines.slice(1).filter(Boolean).map((line) => {
          const columns = line.split(',')
          return {
            paymentId: columns[0] ?? '',
            invoiceId: columns[1] ?? '',
            payer: columns[2] ?? '',
            merchant: columns[3] ?? '',
            value: columns[4] ?? '0',
            status: columns[5] ?? '',
            blockNumber: columns[7] ? Number(columns[7]) : null,
            timestamp: columns[8] ? Number(columns[8]) : null,
          }
        })
        if (active) setPayments(rows)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : t('common.error'))
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [t])

  const successful = payments.filter((payment) => SUCCESS_STATES.has(payment.status))
  const totalVolume = successful.reduce((sum, payment) => sum + Number(formatAmount(payment.value)), 0)
  const pending = payments.filter((payment) => payment.status === 'submitted' || payment.status === 'pending').length
  const successRate = payments.length ? Math.round((successful.length / payments.length) * 100) : 0
  const recent = [...payments].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)).slice(0, 6)
  const money = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  if (loading) return <DashboardSkeleton />
  if (error) return <div className="mx-auto max-w-3xl py-20 text-center"><p className="text-sm text-destructive">{error}</p><Button className="mt-4" variant="outline" onClick={() => window.location.reload()}>{t('common.retry')}</Button></div>

  return (
    <div className="mx-auto max-w-[1400px] space-y-7">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 px-6 py-7 text-white shadow-lg sm:px-8 sm:py-8">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-slate-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> {t('dashboard.testnet')}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('dashboard.title')}</h1>
            <p className="mt-2 max-w-xl text-sm text-slate-300">{t('dashboard.subtitle')}</p>
          </div>
          <Link href="/invoices/create">
            <Button className="h-11 rounded-xl bg-white px-5 font-medium text-slate-950 shadow-sm hover:bg-slate-100">
              <Plus className="mr-2 h-4 w-4" /> {t('dashboard.dashboardCta')}
            </Button>
          </Link>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard title={t('dashboard.total')} value={payments.length} detail={t('dashboard.totalLabel')} tone="blue" icon={<CreditCard className="h-5 w-5" />} />
        <MetricCard title={t('dashboard.volume')} value={`${money.format(totalVolume)} tUSD8`} detail={t('dashboard.totalLabel')} tone="indigo" icon={<Wallet className="h-5 w-5" />} />
        <MetricCard title={t('dashboard.pending')} value={pending} detail={t('status.submitted')} tone="amber" icon={<Clock3 className="h-5 w-5" />} />
        <MetricCard title={t('dashboard.successful')} value={`${successRate}%`} detail={`${successful.length} / ${payments.length}`} tone="emerald" icon={<CheckCircle2 className="h-5 w-5" />} />
      </section>

      <section className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-5">
        <div className="xl:col-span-3"><PaymentTrend payments={payments} /></div>
        <Card className="xl:col-span-2">
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <div>
              <CardTitle className="text-base">{t('dashboard.latestActivity')}</CardTitle>
              <CardDescription className="mt-1">{t('dashboard.recent')}</CardDescription>
            </div>
            <Link href="/payments" className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700">
              {t('dashboard.viewAll')} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-1 px-4 pb-4 sm:px-6">
            {recent.length === 0 ? (
              <EmptyState title={t('dashboard.noData')} description={t('dashboard.createFirst')} action={<Link href="/invoices/create"><Button>{t('invoices.create')}</Button></Link>} />
            ) : recent.map((payment) => (
              <Link key={payment.paymentId} href={`/payments/${payment.paymentId}`} className="group flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-muted/70">
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${SUCCESS_STATES.has(payment.status) ? 'bg-emerald-50 text-emerald-600' : payment.status === 'failed' ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'}`}>
                  {SUCCESS_STATES.has(payment.status) ? <ArrowDownLeft className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs text-slate-700">{short(payment.paymentId)}</span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{money.format(Number(formatAmount(payment.value)))}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="truncate text-xs text-muted-foreground">{payment.timestamp ? new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(payment.timestamp * 1000)) : t('common.created')}</span>
                    <Badge variant={getStatusColor(payment.status) as never} className="shrink-0">{t(getStatusLabel(payment.status))}</Badge>
                  </div>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      </section>
    </div>
  )
}

function PaymentTrend({ payments }: { payments: PaymentRow[] }) {
  const { t, language } = useTranslation()
  const series = useMemo(() => {
    const today = new Date()
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today)
      date.setHours(0, 0, 0, 0)
      date.setDate(today.getDate() - 6 + index)
      return { key: dayKey(date), label: new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'zh-CN', { weekday: 'short' }).format(date) }
    })
    const map = new Map(days.map((day) => [day.key, 0]))
    for (const payment of payments) {
      if (!payment.timestamp || !SUCCESS_STATES.has(payment.status)) continue
      const date = new Date(payment.timestamp * 1000)
      map.set(dayKey(date), (map.get(dayKey(date)) ?? 0) + Number(formatAmount(payment.value)))
    }
    return days.map((day) => ({ ...day, volume: map.get(day.key) ?? 0 }))
  }, [language, payments])

  const max = Math.max(...series.map((item) => item.volume), 0)
  const sum = series.reduce((total, item) => total + item.volume, 0)
  const w = 700
  const h = 230
  const left = 8
  const right = 8
  const top = 18
  const bottom = 18
  const innerW = w - left - right
  const innerH = h - top - bottom
  const points = series.map((item, index) => ({
    x: left + index * (innerW / (series.length - 1)),
    y: top + innerH - (max > 0 ? (item.volume / max) * innerH : 0),
  }))
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ')
  const fill = `${line} L ${points[points.length - 1].x} ${top + innerH} L ${points[0].x} ${top + innerH} Z`
  const formatter = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'zh-CN', { maximumFractionDigits: 2 })

  return (
    <Card className="h-full overflow-hidden border-border/70 shadow-sm">
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="text-base">{t('dashboard.trend')}</CardTitle>
          <CardDescription className="mt-1">{t('dashboard.chartSubtitle')}</CardDescription>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">{t('dashboard.activeWindow')}</span>
      </CardHeader>
      <CardContent className="pt-1">
        <div className="mb-2 flex items-end justify-between">
          <div>
            <p className="text-3xl font-semibold tracking-tight">{formatter.format(sum)} <span className="text-sm font-medium text-muted-foreground">tUSD8</span></p>
            <p className="mt-1 text-xs text-muted-foreground">{series.reduce((count, item) => count + (item.volume > 0 ? 1 : 0), 0)} {t('dashboard.activeDays')}</p>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700"><TrendingUp className="h-3.5 w-3.5" />{t('dashboard.settledVolume')}</div>
        </div>
        {max === 0 ? (
          <div className="flex h-[250px] items-center justify-center rounded-xl bg-slate-50/80 text-sm text-muted-foreground">{t('dashboard.chartEmpty')}</div>
        ) : (
          <div className="mt-3">
            <svg className="h-[230px] w-full overflow-visible" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={t('dashboard.trend')}>
              <defs><linearGradient id="trendFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#6366f1" stopOpacity=".22"/><stop offset="100%" stopColor="#6366f1" stopOpacity="0"/></linearGradient></defs>
              {[0, 1, 2, 3].map((row) => { const y = top + (innerH * row) / 3; return <line key={row} x1={left} x2={w - right} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={row === 3 ? undefined : '4 5'} /> })}
              <path d={fill} fill="url(#trendFill)" />
              <path d={line} fill="none" stroke="#4f46e5" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              {points.map((point, index) => <g key={series[index].key}><circle cx={point.x} cy={point.y} r="5" fill="white" stroke="#4f46e5" strokeWidth="2" vectorEffect="non-scaling-stroke"/><title>{series[index].key}: {formatter.format(series[index].volume)} tUSD8</title></g>)}
            </svg>
            <div className="mt-1 grid grid-cols-7 text-center text-[11px] text-muted-foreground">{series.map((item) => <span key={item.key}>{item.label}</span>)}</div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function DashboardSkeleton() {
  return <div className="space-y-6"><Skeleton className="h-40 w-full rounded-2xl"/><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1,2,3,4].map((i)=><Skeleton key={i} className="h-28"/>)}</div><div className="grid gap-5 xl:grid-cols-5"><Skeleton className="h-[390px] xl:col-span-3"/><Skeleton className="h-[390px] xl:col-span-2"/></div></div>
}
