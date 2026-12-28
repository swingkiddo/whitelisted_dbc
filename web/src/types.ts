export interface AppConfig {
  readonly verifier: string | null
  readonly hookProgramId: string | null
  readonly dbcPool: string | null
  readonly baseMint: string | null
  /** Missing when an older launch or server didn't record it. */
  readonly tokenSymbol?: string | null
  readonly demoMode: boolean
}

export interface PoolSnapshot {
  /** False once Meteora removes the hook from the mint, which it does when the curve fills. */
  readonly hookActive: boolean
  /** Per-wallet cap in tokens. 0 means the pool was launched without one. */
  readonly walletCap: number
  readonly supply: number
  /** Tokens held by the connected wallet, or null when no wallet is connected. */
  readonly holdings: number | null
}

export type BuyPhase = 'idle' | 'checking' | 'signing' | 'confirming'

export type BuyResult =
  | { readonly kind: 'rejected'; readonly code: number }
  | { readonly kind: 'bought'; readonly tokens: number | null; readonly signature: string }
  | { readonly kind: 'no-sol'; readonly balanceSol: number }
  | { readonly kind: 'failed'; readonly reason: string; readonly signature?: string }
