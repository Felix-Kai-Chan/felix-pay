'use client'

import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useAccount, useChainId, useSwitchChain, useSignTypedData } from 'wagmi'
import { parseSignature } from 'viem'
import { ArrowRight, CheckCircle2, Copy, Loader2, Lock, RefreshCw, Wallet, XCircle } from 'lucide-react'
import { activeChain } from '@/lib/wagmi'
import { EXPLORER_URL, TUSD8_ADDRESS, relayPayment } from '@/lib/api'
import { isOrderSettled, useOrderPolling } from '@/lib/use-order-polling'
import { useTranslation } from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { formatAmount, getStatusColor, getStatusLabel } from '@/lib/utils'

type Phase = 'idle' | 'signing' | 'submitting' | 'submitted' | 'error'

const EIP712_TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const

export default function CheckoutClient() {
  const { t } = useTranslation()
  const search = useSearchParams()
  const paymentId = search.get('paymentId') as `0x${string}` | null
  const qInvoiceId = search.get('invoiceId') as `0x${string}` | null
  const qNonce = search.get('nonce') as `0x${string}` | null
  const qValidAfter = search.get('validAfter')
  const qValidBefore = search.get('validBefore')
  const qMerchant = search.get('merchant') as `0x${string}` | null
  const qAmount = search.get('amount')

  const { address, isConnected } = useAccount()
  const chainId = useChainId()
  const { switchChainAsync } = useSwitchChain()
  const { signTypedDataAsync } = useSignTypedData()

  const { order, loading, error: orderError, timedOut, refresh, startPolling } = useOrderPolling(paymentId)

  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [localTxHash, setLocalTxHash] = useState<`0x${string}` | null>(null)

  // 后端订单是签名参数的权威来源，URL 参数仅作首屏兜底。
  const state = order?.state ?? 'submitted'
  const merchant = order?.merchant ?? qMerchant
  const amount = order?.amount ?? qAmount
  const invoiceId = order?.invoiceId ?? qInvoiceId
  const nonce = order?.nonce ?? qNonce
  const validAfter = order ? String(order.validAfter) : qValidAfter
  const validBefore = order ? String(order.validBefore) : qValidBefore
  const txHash = localTxHash ?? order?.txHash ?? null

  const signingReady = Boolean(invoiceId && nonce && validAfter && validBefore)
  const settled = isOrderSettled(state)
  const onChain = chainId === activeChain.id

  const pay = useCallback(async () => {
    if (!paymentId || !address || !merchant || !invoiceId || !nonce || !validAfter || !validBefore) {
      return
    }
    setError(null)
    try {
      if (!onChain) {
        await switchChainAsync({ chainId: activeChain.id })
      }

      setPhase('signing')
      const value = BigInt(amount ?? '0')

      const signature = await signTypedDataAsync({
        domain: {
          name: 'tUSD8',
          version: '2',
          chainId: activeChain.id,
          verifyingContract: TUSD8_ADDRESS,
        },
        types: EIP712_TYPES,
        primaryType: 'TransferWithAuthorization',
        message: {
          from: address,
          to: merchant,
          value,
          validAfter: BigInt(validAfter),
          validBefore: BigInt(validBefore),
          nonce,
        },
      })

      const { r, s, v } = parseSignature(signature)

      setPhase('submitting')
      const res = await relayPayment({
        batchId: `0x${paymentId.slice(2).padStart(64, '0')}` as `0x${string}`,
        orders: [
          {
            payer: address,
            merchant,
            value: value.toString(),
            validAfter,
            validBefore,
            nonce,
            v: Number(v),
            r,
            s,
            paymentId,
            invoiceId,
          },
        ],
      })
      setLocalTxHash(res.txHash)
      setPhase('submitted')
      // 交易已广播，开始轮询直到链上确认。
      startPolling()
    } catch (e) {
      setError(e instanceof Error ? e.message : t('checkout.failed'))
      setPhase('error')
    }
  }, [
    address, amount, merchant, onChain, paymentId, invoiceId, nonce,
    validAfter, validBefore, signTypedDataAsync, switchChainAsync, startPolling,
  ])

  const copy = (text: string) => void navigator.clipboard.writeText(text)

  const amountView = useMemo(() => (amount ? formatAmount(amount) : '—'), [amount])

  if (!paymentId) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <XCircle className="h-5 w-5 text-red-600" /> {t('checkout.title')}
          </CardTitle>
          <CardDescription>{t('checkout.noParams')}</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  if (loading && !order) {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <p className="mt-3 text-sm text-muted-foreground">{t('common.loading')}</p>
      </div>
    )
  }

  const showResult = Boolean(txHash) || settled || phase === 'submitted'
  const busy = phase === 'signing' || phase === 'submitting'

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="text-base">{t('checkout.title')}</CardTitle>
              <CardDescription className="mt-1">{t('checkout.subtitle')}</CardDescription>
            </div>
            <Badge variant={getStatusColor(state) as never}>{getStatusLabel(state)}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-lg bg-muted/60 p-5">
            <p className="text-sm text-muted-foreground">{t('checkout.due')}</p>
            <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight">
              {amountView}
              <span className="ml-2 text-base font-medium text-muted-foreground">tUSD8</span>
            </p>
          </div>
          <dl className="space-y-3 text-sm">
            <Row label="Payment ID" value={paymentId} />
            <Row label="Invoice ID" value={invoiceId ?? '—'} />
            <Row label="收款地址" value={merchant ?? '—'} />
          </dl>
        </CardContent>
      </Card>

      {!settled && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('checkout.payment')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Step done={isConnected} icon={<Wallet className="h-4 w-4" />} title={t('checkout.wallet')}>
              {isConnected && address ? (
                <span className="font-mono text-xs text-muted-foreground">
                  {address.slice(0, 6)}…{address.slice(-4)}
                </span>
              ) : (
                <p className="text-xs text-muted-foreground">请使用顶部导航的{t('checkout.wallet')}按钮。</p>
              )}
            </Step>

            <Step done={onChain} icon={<Lock className="h-4 w-4" />} title={`网络：${activeChain.name}`}>
              {onChain ? (
                <span className="text-xs text-muted-foreground">{t('checkout.correctNetwork')}</span>
              ) : (
                <Button size="sm" variant="outline" onClick={() => void switchChainAsync({ chainId: activeChain.id })}>
                  {t('checkout.switchNetwork')}
                </Button>
              )}
            </Step>

            <Step done={phase === 'submitted'} icon={<CheckCircle2 className="h-4 w-4" />} title="EIP-712 授权签名">
              {!signingReady && (
                <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
                  当前链接缺少 invoiceId / nonce / 有效期参数，且后端状态接口未返回这些字段。
                  请使用「创建发票」成功后生成的 Checkout 链接进入本页。
                </p>
              )}
              {signingReady && phase !== 'submitted' && (
                <Button onClick={() => void pay()} disabled={!isConnected || busy}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {phase === 'signing' ? t('checkout.waitingSign') : phase === 'submitting' ? t('checkout.submitting') : phase === 'error' ? t('checkout.retry') : t('checkout.sign')}
                </Button>
              )}
              {phase === 'submitted' && <span className="text-xs text-green-700">{t('checkout.submitted')}</span>}
            </Step>

            {(error || orderError) && (
              <p className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error ?? orderError}</p>
            )}
          </CardContent>
        </Card>
      )}

      {showResult && (
        <ResultCard
          state={state}
          txHash={txHash}
          reason={order?.reason}
          blockNumber={order?.blockNumber}
          timedOut={timedOut}
          onRefresh={() => void refresh()}
          onCopy={copy}
        />
      )}
    </div>
  )
}

function ResultCard({
  state,
  txHash,
  reason,
  blockNumber,
  timedOut,
  onRefresh,
  onCopy,
}: {
  state: string
  txHash: string | null
  reason?: string
  blockNumber?: number
  timedOut: boolean
  onRefresh: () => void
  onCopy: (text: string) => void
}) {
  const { t } = useTranslation()
  const failed = state === 'failed'
  const done = state === 'confirmed' || state === 'finalized'

  const title = failed ? t('checkout.failed') : state === 'finalized' ? t('checkout.finalized') : state === 'confirmed' ? t('checkout.confirmed') : t('checkout.waiting')
  const tone = failed ? 'text-red-700' : done ? 'text-green-700' : 'text-amber-700'
  const Icon = failed ? XCircle : done ? CheckCircle2 : Loader2

  return (
    <Card>
      <CardHeader>
        <CardTitle className={`flex items-center gap-2 text-base ${tone}`}>
          <Icon className={`h-5 w-5 ${!failed && !done ? 'animate-spin' : ''}`} /> {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {failed && reason && (
          <p className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {t('checkout.reason')}:{reason}
          </p>
        )}
        {!failed && !done && timedOut && (
          <div className="flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 sm:flex-row sm:items-center sm:justify-between">
            <span>{t('checkout.timeout')}</span>
            <Button size="sm" variant="outline" onClick={onRefresh}>
              <RefreshCw className="mr-1 h-3 w-3" /> {t('checkout.refresh')}
            </Button>
          </div>
        )}
        {txHash && (
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-2">
            <code className="flex-1 truncate font-mono text-xs">{txHash}</code>
            <Button size="sm" variant="ghost" onClick={() => onCopy(txHash)} aria-label={t('checkout.copyTx')}>
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
        {typeof blockNumber === 'number' && (
          <p className="text-xs text-muted-foreground">区块高度：{blockNumber}</p>
        )}
        {EXPLORER_URL && txHash && (
          <a
            className="inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline"
            href={`${EXPLORER_URL}/tx/${txHash}`}
            target="_blank"
            rel="noreferrer"
          >
            {t('checkout.explorer')} <ArrowRight className="h-3 w-3" />
          </a>
        )}
      </CardContent>
      <CardFooter>
        <p className="text-xs text-muted-foreground">
          {done
            ? state === 'finalized'
              ? '该笔支付已达到最终性，不可回滚。'
              : '已计入账本；达到最终性后会显示为「已最终确认」。'
            : failed
              ? '该笔授权未能在链上完成，可修正后重新发起。'
              : '页面每 2 秒自动查询一次状态。'}
        </p>
      </CardFooter>
    </Card>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border pb-2 sm:flex-row sm:items-center sm:justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-all font-mono text-xs">{value}</dd>
    </div>
  )
}

function Step({ done, icon, title, children }: { done: boolean; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2 rounded-lg border border-border p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <span className={done ? 'text-green-600' : 'text-muted-foreground'}>{icon}</span>
        {title}
        {done && <CheckCircle2 className="ml-auto h-4 w-4 text-green-600" />}
      </div>
      {children}
    </div>
  )
}
