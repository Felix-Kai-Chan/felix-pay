// SPDX-License-Identifier: MIT
import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import { Providers } from '@/components/providers'
import { LanguageSwitcher } from '@/lib/i18n'
import { Sidebar } from '@/components/nav/sidebar'
import { ConnectButton } from '@/components/wallet/connect-button'
import { CHAIN_LABEL } from '@/lib/api'
import '@/app/globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })

export const metadata: Metadata = {
  title: 'FELIX Pay',
  description: '稳定币支付平台 - 面向中小商户的收付款解决方案',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body className={`${inter.variable} font-sans antialiased min-h-screen bg-slate-50 text-slate-900`}>
        <Providers>
          <div className="flex min-h-screen">
            <Sidebar />
            <div className="flex min-w-0 flex-1 flex-col">
              <header className="sticky top-0 z-20 flex h-16 items-center gap-4 border-b border-border bg-white/95 px-4 backdrop-blur sm:px-6">
                <div className="flex items-center gap-2 md:hidden">
                  <div className="flex h-8 w-8 items-center justify-center rounded-md bg-navy-900 text-lg font-bold text-white">F</div>
                  <span className="text-sm font-semibold">FELIX PAY</span>
                </div>
                <div className="flex-1" />
                <div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
                  <span className="h-2 w-2 rounded-full bg-green-500" /> {CHAIN_LABEL}
                </div>
                <LanguageSwitcher />
                <ConnectButton />
              </header>
              <main className="flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
            </div>
          </div>
        </Providers>
      </body>
    </html>
  )
}
