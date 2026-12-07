'use client'

import * as React from 'react'
import { Archive, type LucideIcon } from 'lucide-react'

interface EmptyStateProps {
  title?: string
  description?: string
  action?: React.ReactNode
  icon?: LucideIcon
}

const EmptyState = ({
  title = '暂无数据',
  description,
  action,
  icon: Icon = Archive,
}: EmptyStateProps) => (
  <div className="flex flex-col items-center justify-center text-center py-20">
    <Icon className="h-12 w-12 text-muted-foreground" />
    <h2 className="mt-4 text-sm font-semibold">{title}</h2>
    {description && <p className="mt-2 text-sm text-muted-foreground">{description}</p>}
    {action && <div className="mt-6">{action}</div>}
  </div>
)

export { EmptyState }
