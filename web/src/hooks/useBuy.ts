import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { runBuy } from '../lib/buy'
import { describeThrown } from '../lib/errors'
import type { AppConfig, BuyPhase, BuyResult } from '../types'

export function useBuy(config: AppConfig | null, onSent: () => void) {
  const { connection } = useConnection()
  const { publicKey, signTransaction } = useWallet()
  const [phase, setPhase] = useState<BuyPhase>('idle')
  const [result, setResult] = useState<BuyResult | null>(null)

  const wallet = publicKey?.toBase58() ?? null
  const currentWallet = useRef(wallet)
  useEffect(() => {
    currentWallet.current = wallet
    setResult(null)
  }, [wallet])

  const buy = useCallback(
    async (amountSol: number) => {
      if (!publicKey || !config) return
      setResult(null)
      let next: BuyResult | null
      try {
        if (!signTransaction) throw new Error("This wallet can't sign transactions.")
        next = await runBuy({
          connection,
          config,
          owner: publicKey,
          amountSol,
          signTransaction,
          onPhase: setPhase,
        })
      } catch (err) {
        next = { kind: 'failed', reason: describeThrown(err) }
      }
      setPhase('idle')
      if (next && 'signature' in next) onSent()
      // Ignore a result that belongs to a wallet the user has since switched away from.
      if (currentWallet.current === publicKey.toBase58()) setResult(next)
    },
    [connection, config, publicKey, signTransaction, onSent],
  )

  const clearResult = useCallback(() => setResult(null), [])

  return { phase, result, buy, clearResult }
}
