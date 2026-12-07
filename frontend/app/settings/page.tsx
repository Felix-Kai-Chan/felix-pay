import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CHAIN_ID, CHAIN_LABEL, TUSD8_ADDRESS } from '@/lib/api'

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div><h1 className="text-2xl font-semibold">设置</h1><p className="mt-1 text-sm text-muted-foreground">当前商户和网络配置</p></div>
      <Card>
        <CardHeader><CardTitle className="text-base">网络与资产</CardTitle><CardDescription>FELIX Pay 当前运行网络：{CHAIN_LABEL}。</CardDescription></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="flex items-center justify-between border-b border-border pb-3"><span className="text-muted-foreground">网络</span><Badge variant="submitted">{CHAIN_LABEL} · {CHAIN_ID}</Badge></div>
          <div className="flex items-center justify-between gap-4 border-b border-border pb-3"><span className="text-muted-foreground">结算资产</span><span className="font-medium">tUSD8 · 6 decimals</span></div>
          <div className="flex flex-col gap-1"><span className="text-muted-foreground">tUSD8 合约</span><code className="break-all font-mono text-xs">{TUSD8_ADDRESS}</code></div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">商户账户</CardTitle><CardDescription>连接钱包后，账户地址会显示在顶部导航。</CardDescription></CardHeader>
        <CardContent className="text-sm text-muted-foreground">目前为单商户 MVP。账户权限、多商户隔离和团队管理不在本版本范围内。</CardContent>
      </Card>
    </div>
  )
}
