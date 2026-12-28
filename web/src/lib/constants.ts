import { PublicKey } from '@solana/web3.js'

export const TOKEN_2022_PROGRAM_ID = new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb')
export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA')
export const ATA_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
export const NATIVE_MINT = new PublicKey('So11111111111111111111111111111111111111112')

/** Shown when the server doesn't know the symbol, as with pools launched before it was stored. */
export const DEFAULT_TOKEN_SYMBOL = 'WLDBC'

export const IX_STAMP_BUY_PASS = 1
export const GUARD_STATE_SEED = Buffer.from('whitelist-guard')
export const GUARD_STATE_LEN = 112
export const GUARD_STATE_MAX_CAP_OFFSET = 104

export const COMPUTE_UNIT_LIMIT = 350_000
export const PRIORITY_FEE_MICROLAMPORTS = 100_000
export const LAMPORTS_PER_SIGNATURE = 5_000

/** Error codes returned by the hook program (program/src/error.rs) that a buy can hit. */
export const HOOK_ERROR = {
  missingBuyPass: 7007,
  invalidBuyPass: 7008,
  maxBalanceExceeded: 7009,
} as const
