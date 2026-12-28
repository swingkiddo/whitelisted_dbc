import { isValidSolanaPubkey } from './solana/verifier.js'

/**
 * Pluggable off-chain eligibility gate.
 *
 * Swap `InMemoryWhitelistStore` for your own production backend check:
 * Postgres allowlist, X/Discord OAuth verification, Proof of Human, Ethos score, or KYC API.
 */
export interface WhitelistStore {
  has(wallet: string): boolean
  /** Wallets in the order they were added. */
  list(): string[]
  size(): number
  /** No-op if the wallet is already listed. */
  add(wallet: string): void
  /** No-op if the wallet is not listed. */
  remove(wallet: string): void
}

export class InMemoryWhitelistStore implements WhitelistStore {
  private readonly wallets: Set<string>

  constructor(initialWallets: readonly string[] = []) {
    this.wallets = new Set(initialWallets.filter(isValidSolanaPubkey))
  }

  has(wallet: string): boolean {
    return this.wallets.has(wallet)
  }

  list(): string[] {
    return Array.from(this.wallets)
  }

  size(): number {
    return this.wallets.size
  }

  add(wallet: string): void {
    this.wallets.add(wallet)
  }

  remove(wallet: string): void {
    this.wallets.delete(wallet)
  }
}
