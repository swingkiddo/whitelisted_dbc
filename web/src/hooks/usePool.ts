import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchPoolSnapshot } from '../lib/poolState'
import type { AppConfig, PoolSnapshot } from '../types'

const RETRY_MS = 5_000

export type PoolStatus = 'loading' | 'ready' | 'missing' | 'unreachable'

/** Pool, cap and holdings from devnet. Re-read on wallet change, on tab focus and on `refresh`. */
export function usePool(config: AppConfig | null) {
  const { connection } = useConnection()
  const { publicKey } = useWallet()
  const [pool, setPool] = useState<PoolSnapshot | null>(null)
  const [status, setStatus] = useState<PoolStatus>('loading')
  const latestRequest = useRef(0)

  const refresh = useCallback(async () => {
    if (!config) return
    const request = ++latestRequest.current
    try {
      const snapshot = await fetchPoolSnapshot(connection, config, publicKey)
      if (request !== latestRequest.current) return
      setPool(snapshot)
      setStatus(snapshot ? 'ready' : 'missing')
    } catch {
      if (request === latestRequest.current) setStatus('unreachable')
    }
  }, [connection, config, publicKey])

  // Never show one wallet's holdings next to another wallet's address.
  useEffect(() => setPool((prev) => prev && { ...prev, holdings: null }), [publicKey])

  useEffect(() => {
    void refresh()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  useEffect(() => {
    if (status !== 'unreachable') return
    const timer = setInterval(() => void refresh(), RETRY_MS)
    return () => clearInterval(timer)
  }, [status, refresh])

  return { pool, status, refresh }
}
