import type { NextConfig } from 'next'

// 后端与 relayer 只在宿主机上监听，前端通过 rewrite 把同源路径代理过去。
// 这样隧道 / 正式域名只需要暴露前端一个端口，付款方也不会遇到跨域限制。
const backendTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8080'
const relayerTarget = process.env.RELAYER_PROXY_TARGET || 'http://127.0.0.1:8081'

// 隧道域名每次启动都会变，默认放行常见隧道服务的子域；需要固定域名时用 ALLOWED_DEV_ORIGINS 覆盖。
const defaultDevOrigins = [
  '*.trycloudflare.com',
  '*.ngrok-free.app',
  '*.ngrok-free.dev',
  '*.ngrok.io',
  '*.loca.lt',
  '*.lhr.life',
]

const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS
  ? process.env.ALLOWED_DEV_ORIGINS.split(',')
  : defaultDevOrigins
)
  .map((origin) => origin.trim())
  .filter(Boolean)

const nextConfig: NextConfig = {
  reactStrictMode: true,
  allowedDevOrigins,
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${backendTarget}/api/v1/:path*` },
      { source: '/relay', destination: `${relayerTarget}/relay` },
    ]
  },
}

export default nextConfig
