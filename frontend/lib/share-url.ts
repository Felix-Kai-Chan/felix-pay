// 分享给付款方的链接必须指向对方能访问的地址。
// 未配置 NEXT_PUBLIC_APP_BASE_URL 时退化为当前页面的 origin：
// 在隧道 / 正式域名下打开时它就是公网地址，在 localhost 下打开时它就是本机地址。
export function appBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_BASE_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  if (typeof window === 'undefined') return ''
  return window.location.origin
}

// 本机回环、内网 IP、mDNS 名称都只有自己能访问，发给别人一定打不开。
export function isUnshareableUrl(url: string): boolean {
  let hostname: string
  try {
    hostname = new URL(url).hostname
  } catch {
    return false
  }
  if (hostname === 'localhost' || hostname === '::1' || hostname === '[::1]' || hostname.endsWith('.local')) {
    return true
  }
  if (/^127\./.test(hostname)) return true
  if (/^10\./.test(hostname)) return true
  if (/^192\.168\./.test(hostname)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(hostname)) return true
  return false
}
