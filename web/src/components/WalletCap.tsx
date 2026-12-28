import { formatPercent, formatTokens } from '../lib/format'
import type { PoolSnapshot } from '../types'

interface WalletCapProps {
  pool: PoolSnapshot | null
  tokenSymbol: string
  connected: boolean
  /** True when the last buy was rejected for going over the cap. */
  exceeded: boolean
}

export function WalletCap({ pool, tokenSymbol, connected, exceeded }: WalletCapProps) {
  const cap = pool?.walletCap ?? 0
  const holdings = connected ? (pool?.holdings ?? null) : null
  const filled = cap > 0 && holdings !== null ? Math.min(1, holdings / cap) : 0

  return (
    <section
      aria-labelledby="cap-title"
      className="mt-12 lg:col-span-2 lg:mt-0 lg:grid lg:grid-cols-subgrid lg:pt-6 lg:pb-4 short:lg:pt-3 short:lg:pb-2"
    >
      <div className="min-h-13">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="cap-title" className="text-xl leading-[1.4] font-bold">
            Wallet cap
          </h2>
          {pool && (
            <p className="text-[19px]">
              {cap > 0
                ? `${formatTokens(cap)} ${tokenSymbol}, ${formatPercent(cap, pool.supply)} of supply`
                : 'No wallet cap on this pool'}
            </p>
          )}
        </div>
        <p className="mt-0.5 text-muted">Optional, set at launch</p>
      </div>

      {cap > 0 && (
        <div className="mt-4 lg:mt-0">
          <div className="relative h-6 overflow-hidden rounded-full bg-track" aria-hidden="true">
            <div className="h-full rounded-full bg-ink" style={{ width: `${filled * 100}%` }} />
            {exceeded && (
              // The border keeps the red apart from the fill when the wallet is nearly full.
              <div className="absolute inset-y-0 right-0 box-content w-11 border-l-2 border-track bg-stop" />
            )}
          </div>
          <div className="mt-1.5 flex min-h-6 justify-between">
            <p>{holdings !== null && `You hold ${formatTokens(holdings)}`}</p>
            <p className="text-muted">{formatTokens(cap)}</p>
          </div>
        </div>
      )}
    </section>
  )
}
