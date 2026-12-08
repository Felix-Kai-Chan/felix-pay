'use client'

import * as React from 'react'
import { CHAIN_LABEL } from '@/lib/api'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import {
  LayoutDashboard,
  FileText,
  CreditCard,
  Settings,
  CheckCircle2,
} from 'lucide-react'
import { cn } from '@/components/ui/button'
import { useTranslation } from '@/lib/i18n'

const navigation = [
  { key: 'nav.dashboard', href: '/', icon: LayoutDashboard },
  { key: 'nav.invoices', href: '/invoices', icon: FileText },
  { key: 'nav.payments', href: '/payments', icon: CreditCard },
  { key: 'nav.settings', href: '/settings', icon: Settings },
]

interface SidebarProps {
  className?: string
}

export function Sidebar({ className }: SidebarProps) {
  const { t } = useTranslation()
  const pathname = usePathname()
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => setMounted(true), [])

  return (
    <aside
      className={cn(
        'hidden md:flex flex-col w-64 border-r border-input bg-background h-screen sticky top-0',
        className
      )}
    >
      <div className="flex items-center gap-2 p-6">
        <div className="w-8 h-8 rounded-md bg-navy-900 text-white flex items-center justify-center font-bold text-lg">
          F
        </div>
        <span className="text-sm font-semibold tracking-tight">FELIX PAY</span>
      </div>

      <nav className="flex-1 px-4 space-y-1">
        {navigation.map((item) => {
          const isActive = mounted && (pathname === item.href || pathname.startsWith(item.href + '/'))
          return (
            <Link
              key={item.key}
              href={item.href}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-navy-900 text-white'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
              )}
            >
              <item.icon className="w-4 h-4" />
              {t(item.key)}
            </Link>
          )
        })}
      </nav>

      <div className="p-6 border-t border-input">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <CheckCircle2 className="w-3 h-3 text-green-500" />
          <span>{CHAIN_LABEL}</span>
        </div>
      </div>
    </aside>
  )
}

interface MobileNavProps {
  className?: string
}

export function MobileNav({ className }: MobileNavProps) {
  const { t } = useTranslation()
  const pathname = usePathname()

  return (
    <div className={cn('hidden md:flex flex-col gap-1 border-t border-input pt-4', className)}>
      {navigation.map((item) => {
        const isActive = pathname === item.href || pathname.startsWith(item.href + '/')
        return (
          <Link
            key={item.key}
            href={item.href}
            className={cn(
              'flex items-center gap-3 rounded-md px-4 py-3 text-sm font-medium transition-colors',
              isActive
                ? 'bg-navy-900 text-white'
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
            )}
          >
            <item.icon className="w-4 h-4" />
            {t(item.key)}
          </Link>
        )
      })}
    </div>
  )
}
