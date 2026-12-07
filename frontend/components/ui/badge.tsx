'use client'

import * as React from 'react'
import { cn } from './button'

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'secondary' | 'destructive' | 'success' | 'pending' | 'failed' | 'submitted'
}

const badgeVariants = {
  default: 'border-border text-foreground',
  secondary: 'bg-muted text-muted-foreground',
  destructive: 'border-destructive text-destructive',
  success: 'border-green-200 bg-green-50 text-green-700',
  pending: 'border-amber-200 bg-amber-50 text-amber-700',
  failed: 'border-red-200 bg-red-50 text-red-700',
  submitted: 'border-indigo-200 bg-indigo-50 text-indigo-700',
}

const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant = 'default', ...props }, ref) => (
    <span
      ref={ref}
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        badgeVariants[variant],
        className
      )}
      {...props}
    />
  )
)
Badge.displayName = 'Badge'

export { Badge, badgeVariants }
