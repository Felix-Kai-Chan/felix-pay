'use client'

import * as React from 'react'
import { useConnect, useAccount } from 'wagmi'
import { Button } from '@/components/ui/button'
import { cn } from '@/components/ui/button'
import { Phone, Wifi } from 'lucide-react'

interface ConnectButtonProps {
  className?: string
}

const ConnectButton: React.FC<ConnectButtonProps> = ({ className }) => {
  const { connect, connectors, isPending, error } = useConnect()
  const { address, isConnected } = useAccount()

  if (isConnected) {
    return (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {}}
        className={cn('truncate max-w-[200px]', className)}
      >
        {address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '连接钱包'}
      </Button>
    )
  }

  return (
    <div className="flex items-center gap-2">
      {connectors.map((connector) => (
        <button
          key={connector.id}
          onClick={() => connect({ connector })}
          disabled={isPending}
          className="p-2 rounded-md border border-input bg-background hover:bg-accent"
          title={connector.name}
        >
          {connector.name === 'MetaMask' ? (
            <Phone className="w-4 h-4" />
          ) : (
            <Wifi className="w-4 h-4" />
          )}
        </button>
      ))}
      {error && <span className="text-xs text-destructive">{error.message}</span>}
    </div>
  )
}

export { ConnectButton }
