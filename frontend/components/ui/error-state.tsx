'use client'

import * as React from 'react'
import { AlertCircle } from 'lucide-react'

interface ErrorStateProps {
  title?: string
  description?: string
  onRetry?: () => void
  retryLabel?: string
}

const ErrorState = ({
  title = '出错了',
  description,
  onRetry,
  retryLabel = '重试',
}: ErrorStateProps) => (
  <div className="flex flex-col items-center justify-center text-center py-20">
    <AlertCircle className="h-12 w-12 text-destructive" />
    <h2 className="mt-4 text-sm font-semibold">{title}</h2>
    {description && <p className="mt-2 text-sm text-muted-foreground">{description}</p>}
    {onRetry && (
      <button
        onClick={onRetry}
        className="mt-6 inline-flex items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium ring-offset-background transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
      >
        {retryLabel}
      </button>
    )}
  </div>
)

export { ErrorState }
