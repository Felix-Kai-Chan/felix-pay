'use client'

import * as React from 'react'
import { cn } from './button'
import { Loader2 } from 'lucide-react'

interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  className?: string
}

const Skeleton = React.forwardRef<HTMLDivElement, SkeletonProps>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('animate-pulse rounded-md bg-muted', className)}
      {...props}
    />
  )
)
Skeleton.displayName = 'Skeleton'

interface SkeletonTextProps {
  lines?: number
  className?: string
}

const SkeletonText = ({ lines = 3, className }: SkeletonTextProps) => (
  <div className={cn('space-y-4', className)}>
    {[...Array(lines)].map((_, i) => (
      <div key={i} className="h-4 w-full rounded-md bg-muted animate-pulse" />
    ))}
  </div>
)

export { Skeleton, SkeletonText }
