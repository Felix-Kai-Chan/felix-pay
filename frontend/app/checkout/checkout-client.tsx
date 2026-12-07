'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useAccount, useChainId, useSwitchChain, useSignTypedData } from 'wagmi'
import { parseSignature } from 'viem'
import { ArrowRight, CheckCircle2, Copy, Loader2, Lock, Wallet, XCircle } from 'lucide-react'
import { activeChain } from '@/lib/wagmi'
import { EXPLORER_URL, TUSD8_ADDRESS, getOrder, relayPayment } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { formatAmount, getStatusColor, getStatusLabel } from '@/lib/utils'

type Phase = 'idle' | 'signing' | 'submitting' | 'success' | 'error'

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

  const [loaded, setLoaded] = useState(false)
  const [state, setState] = useState<string>('submitted')
  const [merchant, setMerchant] = useState<`0x${string}` | null>(qMerchant)
  const [amount, setAmount] = useState<string | null>(qAmount)
  const [invoiceId, setInvoiceId] = useState<`0x${string}` | null>(qInvoiceId)
  const [nonce, setNonce] = useState<`0x${string}` | null>(qNonce)
  const [validAfter, setValidAfter] = useState(qValidAfter)
  const [validBefore, setValidBefore] = useState(qValidBefore)
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<`0x${string}` | null>(null)

  const signingReady = Boolean(invoiceId && nonce && validAfter && validBefore)

  useEffect(() => {
    if (!paymentId) {
      setLoaded(true)
      return
    }
    let active = true
    void (async () => {
      try {
        const res = await getOrder(paymentId)
        if (!active) return
        setState(res.state)
        if (res.merchant) setMerchant(res.merchant)
        if (res.amount) setAmount(res.amount)
        if (res.invoiceId) setInvoiceId(res.invoiceId)
        if (res.nonce) setNonce(res.nonce)
        setValidAfter(String(res.validAfter))
        setValidBefore(String(res.validBefore))
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : '加载订单失败')
      } finally {
        if (active) setLoaded(true)
      }
    })()
    return () => {
      active = false
    }
  }, [paymentId])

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
      setTxHash(res.txHash)
      setPhase('success')
    } catch (e) {
      setError(e instanceof Error ? e.message : '签名或支付失败')
      setPhase('error')
    }
  }, [address, amount, merchant, onChain, paymentId, invoiceId, nonce, validAfter, validBefore, signTypedDataAsync, switchChainAsync])

  const copy = (text: string) => void navigator.clipboard.writeText(text)

  const amountView = useMemo(() => (amount ? formatAmount(amount) : '—'), [amount])

  if (!loaded) {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <p className="mt-3 text-sm text-muted-foreground">加载订单信息…</p>
      </div>
    )
  }

  if (!paymentId) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <XCircle className="h-5 w-5 text-red-600" /> 缺少支付信息
          </CardTitle>
          <CardDescription>请从商户提供的 Checkout 链接进入本页面。</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="text-base">支付确认</CardTitle>
              <CardDescription className="mt-1">确认订单信息后连接钱包完成付款。</CardDescription>
            </div>
            <Badge variant={getStatusColor(state) as never}>{getStatusLabel(state)}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-lg bg-muted/60 p-5">
            <p className="text-sm text-muted-foreground">应付金额</p>
            <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight">
              {amountView}
              <span className="ml-2 text-base font-medium text-muted-foreground">tUSD8</span>
            </p>
          </div>
          <dl className="space-y-3 text-sm">
            <Row label="Payment ID" value={paymentId} />
            <Row label="Invoice ID" value={qInvoiceId ?? '链接未携带（后端状态接口未返回）'} />
            <Row label="收款地址" value={merchant ?? '—'} />
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">付款</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Step done={isConnected} icon={<Wallet className="h-4 w-4" />} title="连接钱包">
            {isConnected && address ? (
              <span className="font-mono text-xs text-muted-foreground">
                {address.slice(0, 6)}…{address.slice(-4)}
              </span>
            ) : (
              <p className="text-xs text-muted-foreground">请使用顶部导航的连接钱包按钮。</p>
            )}
          </Step>

          <Step done={onChain} icon={<Lock className="h-4 w-4" />} title={`网络：${activeChain.name}`}>
            {onChain ? (
              <span className="text-xs text-muted-foreground">已连接正确网络</span>
            ) : (
              <Button size="sm" variant="outline" onClick={() => void switchChainAsync({ chainId: activeChain.id })}>
                切换网络
              </Button>
            )}
          </Step>

          <Step done={phase === 'success'} icon={<CheckCircle2 className="h-4 w-4" />} title="EIP-712 授权签名">
            {!signingReady && (
              <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
                当前链接缺少 invoiceId / nonce / 有效期参数。后端 <code>GET /api/v1/orders/:paymentId</code> 未返回这些字段，
                请使用「创建发票」成功后生成的 Checkout 链接进入本页。
              </p>
            )}
            {signingReady && phase !== 'success' && (
              <Button onClick={() => void pay()} disabled={!isConnected || phase === 'signing' || phase === 'submitting'}>
                {phase === 'signing' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {phase === 'submitting' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {phase === 'signing' ? '等待钱包签名…' : phase === 'submitting' ? '提交交易…' : '签名并支付'}
              </Button>
            )}
            {phase === 'success' && <span className="text-xs text-green-700">签名与提交完成</span>}
          </Step>

          {error && (
            <p className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>
          )}
        </CardContent>
      </Card>

      {phase === 'success' && txHash && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-green-700">
              <CheckCircle2 className="h-5 w-5" /> 支付已提交
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-2">
              <code className="flex-1 truncate font-mono text-xs">{txHash}</code>
              <Button size="sm" variant="ghost" onClick={() => copy(txHash)} aria-label="复制交易哈希">
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
            <a
              className={EXPLORER_URL ? 'inline-flex items-center gap-1 text-sm font-medium text-indigo-700 hover:underline' : 'hidden'}
              href={EXPLORER_URL ? `${EXPLORER_URL}/tx/${txHash}` : '#'}
              target="_blank"
              rel="noreferrer"
            >
              在 Aevum Explorer 查看 <ArrowRight className="h-3 w-3" />
            </a>
          </CardContent>
          <CardFooter>
            <p className="text-xs text-muted-foreground">链上确认后，状态会更新为 confirmed / finalized。</p>
          </CardFooter>
        </Card>
      )}
    </div>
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
