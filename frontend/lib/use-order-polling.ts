'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Hex } from 'viem'
import { getOrder, type OrderResponse } from '@/lib/api'

// 轮询到这两个状态才停止：confirmed 之后还会链上最终性推进，需要继续跟踪。
const POLL_END_STATES = new Set(['finalized', 'failed'])

// 对用户而言已不可再操作的状态。
const SETTLED_STATES = new Set(['confirmed', 'finalized', 'failed'])

export function isOrderSettled(state?: string | null): boolean {
  return Boolean(state && SETTLED_STATES.has(state))
}

export function isPollingDone(state?: string | null): boolean {
  return Boolean(state && POLL_END_STATES.has(state))
}

export interface UseOrderPollingResult {
  order: OrderResponse | null
  loading: boolean
  error: string | null
  timedOut: boolean
  refresh: () => Promise<void>
  startPolling: () => void
}

interface Options {
  intervalMs?: number
  timeoutMs?: number
}

/**
 * 轮询订单状态直到进入终态（confirmed / finalized / failed）。
 * 只在未终结时轮询，命中终态或超时后自动停止，避免空转。
 */
export function useOrderPolling(
  paymentId: Hex | null,
  options?: Options
): UseOrderPollingResult {
  const intervalMs = options?.intervalMs ?? 2000
  const timeoutMs = options?.timeoutMs ?? 60000

  const [order, setOrder] = useState<OrderResponse | null>(null)
  const [loading, setLoading] = useState(Boolean(paymentId))
  const [error, setError] = useState<string | null>(null)
  const [timedOut, setTimedOut] = useState(false)

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const deadlineRef = useRef(0)
  const mountedRef = useRef(true)

  const stopPolling = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const fetchOnce = useCallback(async (): Promise<OrderResponse | null> => {
    if (!paymentId) return null
    try {
      const data = await getOrder(paymentId)
      if (!mountedRef.current) return null
      setOrder(data)
      setError(null)
      return data
    } catch (e) {
      if (!mountedRef.current) return null
      setError(e instanceof Error ? e.message : '查询订单失败')
      return null
    }
  }, [paymentId])

  const startPolling = useCallback(() => {
    stopPolling()
    deadlineRef.current = Date.now() + timeoutMs
    setTimedOut(false)
    timerRef.current = setInterval(() => {
      void (async () => {
        if (Date.now() > deadlineRef.current) {
          stopPolling()
          if (mountedRef.current) setTimedOut(true)
          return
        }
        const data = await fetchOnce()
        if (data && isPollingDone(data.state)) stopPolling()
      })()
    }, intervalMs)
  }, [fetchOnce, intervalMs, stopPolling, timeoutMs])

  const refresh = useCallback(async () => {
    setLoading(true)
    const data = await fetchOnce()
    if (!mountedRef.current) return
    setLoading(false)
    if (data && !isPollingDone(data.state)) startPolling()
    else stopPolling()
  }, [fetchOnce, startPolling, stopPolling])

  useEffect(() => {
    mountedRef.current = true
    if (!paymentId) {
      setLoading(false)
      return
    }

    void (async () => {
      const data = await fetchOnce()
      if (!mountedRef.current) return
      setLoading(false)
      if (data && !isPollingDone(data.state)) startPolling()
    })()

    return () => {
      mountedRef.current = false
      stopPolling()
    }
  }, [paymentId, fetchOnce, startPolling, stopPolling])

  return { order, loading, error, timedOut, refresh, startPolling }
}
