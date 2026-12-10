export function formatAmount(raw: string | undefined | null, decimals: number = 6): string {
  if (!raw || typeof raw !== 'string') return '0.000000'
  // 只允许整数字符串（最小单位），防御非法输入
  if (!/^\d+$/.test(raw.trim())) return '0.000000'
  const num = BigInt(raw.trim())
  const divisor = BigInt(10 ** decimals)
  const integerPart = num / divisor
  const fractionalPart = num % divisor
  const padded = fractionalPart.toString().padStart(decimals, '0')
  return `${integerPart}.${padded}`
}

export function truncateAddress(addr: string, chars: number = 4): string {
  if (!addr) return ''
  return `${addr.slice(0, chars + 2)}…${addr.slice(-chars)}`
}

export function formatTime(ts: number): string {
  return new Date(ts * 1000).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function getStatusColor(state: string): string {
  switch (state) {
    case 'confirmed':
    case 'settled':
      return 'badge-success'
    case 'finalized':
      return 'badge-success'
    case 'pending':
    case 'submitted':
      return 'badge-pending'
    case 'failed':
      return 'badge-failed'
    default:
      return 'badge-submitted'
  }
}

export function getStatusLabel(state: string): string {
  switch (state) {
    case 'settled': return 'status.settled'
    case 'finalized': return 'status.finalized'
    case 'confirmed': return 'status.confirmed'
    case 'pending': return 'status.pending'
    case 'submitted': return 'status.submitted'
    case 'failed': return 'status.failed'
    default: return state
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
