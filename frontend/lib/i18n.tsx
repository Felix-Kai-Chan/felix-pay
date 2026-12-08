'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

type Language = 'en' | 'zh'
type Dictionary = Record<string, string>

const messages: Record<Language, Dictionary> = {
  en: {
    'nav.dashboard': 'Dashboard', 'nav.invoices': 'Invoices', 'nav.payments': 'Payments', 'nav.settings': 'Settings',
    'network': 'Network', 'dashboard.title': 'Dashboard', 'dashboard.subtitle': 'Monitor your payment activity',
    'dashboard.total': 'Total payments', 'dashboard.volume': 'Total volume', 'dashboard.pending': 'Pending', 'dashboard.successful': 'Successful',
    'dashboard.trend': 'Payment trend', 'dashboard.recent': 'Recent payments', 'dashboard.viewAll': 'View all',
    'dashboard.noData': 'No payment data yet', 'dashboard.createFirst': 'Create an invoice to get started.', 'invoices.emptyFilter': 'No records with status',
    'dashboard.count': 'payments', 'dashboard.day': 'day', 'dashboard.days': 'days',
    'dashboard.chartSubtitle': 'Last 7 days · settled volume', 'dashboard.chartEmpty': 'No settled payments in this period',
    'dashboard.latestActivity': 'Latest activity', 'dashboard.dashboardCta': 'Create a payment request', 'dashboard.testnet': 'Testnet environment',
    'dashboard.totalLabel': 'Since tracking began', 'dashboard.successRate': 'success rate', 'dashboard.activeWindow': 'Last 7 days', 'dashboard.activeDays': 'active days', 'dashboard.settledVolume': 'Settled volume',
    'invoices.title': 'Invoices', 'invoices.subtitle': 'View and manage your invoices', 'invoices.create': 'Create invoice',
    'invoices.list': 'Invoice list', 'invoices.empty': 'No invoices yet', 'invoices.search': 'Search invoice ID or payer',
    'payments.title': 'Payments', 'payments.subtitle': 'On-chain payments indexed in the database', 'payments.all': 'All payments',
    'payments.empty': 'No payment records yet', 'payments.emptyDesc': 'Payment records will appear here after checkout.',
    'common.id': 'Payment ID', 'common.invoiceId': 'Invoice ID', 'common.payer': 'Payer', 'common.merchant': 'Merchant',
    'common.amount': 'Amount', 'common.status': 'Status', 'common.created': 'Created', 'common.actions': 'Actions', 'common.details': 'Details',
    'common.retry': 'Retry', 'common.error': 'Something went wrong', 'common.loading': 'Loading...',
    'status.all': 'All', 'status.submitted': 'Submitted', 'status.pending': 'Pending', 'status.confirmed': 'Confirmed', 'status.finalized': 'Finalized', 'status.failed': 'Failed', 'status.settled': 'Settled',
    'invoice.createTitle': 'Create invoice', 'invoice.createSubtitle': 'Enter payment details to generate a checkout link.',
    'invoice.amount': 'Amount (tUSD8)', 'invoice.amountHint': 'e.g. 100', 'invoice.merchant': 'Merchant address',
    'invoice.description': 'Invoice description (optional)', 'invoice.descriptionHint': 'e.g. Order #12345',
    'invoice.validAfter': 'Valid after (Unix seconds)', 'invoice.validBefore': 'Valid before (Unix seconds)',
    'invoice.submit': 'Create invoice', 'invoice.created': 'Invoice created', 'invoice.sendLink': 'Share the checkout link with the payer.',
    'invoice.checkoutLink': 'Checkout link', 'invoice.copy': 'Copy', 'invoice.goCheckout': 'Go to checkout', 'invoice.createAnother': 'Create another invoice',
    'invoice.unshareableLink': 'This link uses localhost or a LAN IP, so the payer cannot open it. Visit the site through a public tunnel or deployed domain before copying the link, or set NEXT_PUBLIC_APP_BASE_URL.',
    'invoice.localChainWarn': 'The frontend currently targets the local Anvil chain. A remote payer cannot reach 127.0.0.1:8546, so switch to the Aevum testnet profile before sharing the link.',
    'checkout.title': 'Payment confirmation', 'checkout.subtitle': 'Confirm the order and connect your wallet to pay.',
    'checkout.due': 'Amount due', 'checkout.payment': 'Payment', 'checkout.wallet': 'Connect wallet', 'checkout.switchNetwork': 'Switch network',
    'checkout.correctNetwork': 'Connected to the correct network', 'checkout.sign': 'Sign and pay', 'checkout.waitingSign': 'Waiting for wallet signature...',
    'checkout.submitting': 'Submitting transaction...', 'checkout.submitted': 'Payment submitted', 'checkout.confirmed': 'Payment confirmed',
    'checkout.finalized': 'Payment finalized', 'checkout.failed': 'Payment failed', 'checkout.waiting': 'Submitted — waiting for on-chain confirmation',
    'checkout.reason': 'On-chain reason', 'checkout.timeout': 'Auto-refresh stopped. Retry manually.', 'checkout.refresh': 'Refresh status',
    'checkout.noParams': 'Order signing details are unavailable. Please reopen the checkout link.', 'checkout.retry': 'Retry signature', 'checkout.copyTx': 'Copy transaction hash', 'checkout.explorer': 'View in Explorer',
    'settings.title': 'Settings', 'settings.networkAsset': 'Network and asset', 'settings.networkDesc': 'FELIX Pay currently runs on',
    'settings.asset': 'Settlement asset', 'settings.account': 'Merchant account', 'settings.accountDesc': 'Connect a wallet to see the account address in the top bar.',
  },
  zh: {
    'nav.dashboard': '概览', 'nav.invoices': '发票', 'nav.payments': '支付', 'nav.settings': '设置',
    'network': '网络', 'dashboard.title': '概览', 'dashboard.subtitle': '实时查看支付业务情况',
    'dashboard.total': '总支付笔数', 'dashboard.volume': '总成交金额', 'dashboard.pending': '待处理支付', 'dashboard.successful': '已完成支付',
    'dashboard.trend': '收款趋势', 'dashboard.recent': '最近支付', 'dashboard.viewAll': '查看全部',
    'dashboard.noData': '暂无支付记录', 'dashboard.createFirst': '创建第一笔发票开始收款。', 'invoices.emptyFilter': '没有状态为',
    'dashboard.count': '笔支付', 'dashboard.day': '天', 'dashboard.days': '天',
    'dashboard.chartSubtitle': '最近 7 天 · 已结算金额', 'dashboard.chartEmpty': '该时段内暂无成功收款',
    'dashboard.latestActivity': '最新动态', 'dashboard.dashboardCta': '创建收款请求', 'dashboard.testnet': '测试网环境',
    'dashboard.totalLabel': '累计数据', 'dashboard.successRate': '成功率', 'dashboard.activeWindow': '最近 7 天', 'dashboard.activeDays': '活跃天数', 'dashboard.settledVolume': '已结算金额',
    'invoices.title': '发票管理', 'invoices.subtitle': '查看和管理您的收款发票', 'invoices.create': '创建发票',
    'invoices.list': '发票列表', 'invoices.empty': '暂无发票', 'invoices.search': '搜索发票 ID 或付款地址',
    'payments.title': '支付记录', 'payments.subtitle': '已索引到数据库的链上支付', 'payments.all': '全部支付',
    'payments.empty': '暂无支付记录', 'payments.emptyDesc': '完成付款后，支付记录会显示在这里。',
    'common.id': '支付 ID', 'common.invoiceId': '发票 ID', 'common.payer': '付款方', 'common.merchant': '收款方',
    'common.amount': '金额', 'common.status': '状态', 'common.created': '创建时间', 'common.actions': '操作', 'common.details': '查看详情',
    'common.retry': '重试', 'common.error': '出错了', 'common.loading': '加载中...',
    'status.all': '全部', 'status.submitted': '已提交', 'status.pending': '待处理', 'status.confirmed': '已确认', 'status.finalized': '已最终确认', 'status.failed': '失败', 'status.settled': '已结算',
    'invoice.createTitle': '创建发票', 'invoice.createSubtitle': '填写收款信息，生成付款链接发送给付款方。',
    'invoice.amount': '收款金额 (tUSD8)', 'invoice.amountHint': '例如 100', 'invoice.merchant': '收款地址',
    'invoice.description': '发票描述 (可选)', 'invoice.descriptionHint': '例如：订单 #12345',
    'invoice.validAfter': '生效时间 (Unix 秒)', 'invoice.validBefore': '过期时间 (Unix 秒)',
    'invoice.submit': '创建发票', 'invoice.created': '发票创建成功', 'invoice.sendLink': '将付款链接发送给付款方。',
    'invoice.checkoutLink': 'Checkout 链接', 'invoice.copy': '复制', 'invoice.goCheckout': '前往付款页面', 'invoice.createAnother': '创建另一张发票',
    'invoice.unshareableLink': '这个链接是本机或局域网地址，付款方打不开。请先通过公网隧道或已部署的域名访问再把链接发出去，或设置 NEXT_PUBLIC_APP_BASE_URL。',
    'invoice.localChainWarn': '当前前端指向本地 Anvil 链，远程付款方的钱包连不上 127.0.0.1:8546；分享链接前请切换到 Aevum 测试网配置。',
    'checkout.title': '支付确认', 'checkout.subtitle': '确认订单信息后连接钱包完成付款。',
    'checkout.due': '应付金额', 'checkout.payment': '付款', 'checkout.wallet': '连接钱包', 'checkout.switchNetwork': '切换网络',
    'checkout.correctNetwork': '已连接正确网络', 'checkout.sign': '签名并支付', 'checkout.waitingSign': '等待钱包签名...',
    'checkout.submitting': '提交交易中...', 'checkout.submitted': '支付已提交', 'checkout.confirmed': '支付已确认',
    'checkout.finalized': '支付已最终确认', 'checkout.failed': '支付失败', 'checkout.waiting': '已提交，等待链上确认',
    'checkout.reason': '链上原因', 'checkout.timeout': '已停止自动刷新，可手动重试。', 'checkout.refresh': '刷新状态',
    'checkout.noParams': '缺少订单签名信息，请重新打开 Checkout 链接。', 'checkout.retry': '重新签名并支付', 'checkout.copyTx': '复制交易哈希', 'checkout.explorer': '在区块浏览器查看',
    'settings.title': '设置', 'settings.networkAsset': '网络与资产', 'settings.networkDesc': 'FELIX Pay 当前运行在',
    'settings.asset': '结算资产', 'settings.account': '商户账户', 'settings.accountDesc': '连接钱包后，账户地址会显示在顶部导航。',
  },
}

interface I18nValue { language: Language; setLanguage: (language: Language) => void; t: (key: string) => string }
const Context = createContext<I18nValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>('en')
  useEffect(() => {
    const saved = localStorage.getItem('felix-language')
    if (saved === 'en' || saved === 'zh') setLanguageState(saved)
  }, [])
  const setLanguage = useCallback((value: Language) => {
    setLanguageState(value)
    localStorage.setItem('felix-language', value)
  }, [])
  const t = useCallback((key: string) => messages[language][key] ?? messages.en[key] ?? key, [language])
  return <Context.Provider value={{ language, setLanguage, t }}>{children}</Context.Provider>
}

export function useTranslation() {
  const value = useContext(Context)
  if (!value) throw new Error('useTranslation must be used within I18nProvider')
  return value
}

export function LanguageSwitcher() {
  const { language, setLanguage } = useTranslation()
  return (
    <select
      aria-label="Language"
      value={language}
      onChange={(event) => setLanguage(event.target.value as Language)}
      className="rounded-md border border-input bg-background px-2 py-1 text-xs"
    >
      <option value="en">English</option>
      <option value="zh">中文</option>
    </select>
  )
}
