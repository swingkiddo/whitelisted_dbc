import { PublicKey } from '@solana/web3.js'
import {
  ATA_PROGRAM_ID,
  GUARD_STATE_LEN,
  GUARD_STATE_MAX_CAP_OFFSET,
  GUARD_STATE_SEED,
} from './constants'

const MINT_SUPPLY_OFFSET = 36
const MINT_DECIMALS_OFFSET = 44
const ACCOUNT_AMOUNT_OFFSET = 64

const ACCOUNT_TYPE_OFFSET = 165
const ACCOUNT_TYPE_MINT = 1
const TLV_START_OFFSET = 166
const EXT_TYPE_TRANSFER_HOOK = 14
const EXT_LEN_TRANSFER_HOOK = 64
const EXT_TRANSFER_HOOK_PROGRAM_OFFSET = 32

/** Derives the per-mint `["whitelist-guard", mint]` PDA. */
export function deriveGuardStatePda(mint: PublicKey, hookProgramId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([GUARD_STATE_SEED, mint.toBuffer()], hookProgramId)[0]
}

/** The only token account the hook lets a wallet buy into. */
export function deriveAta(owner: PublicKey, mint: PublicKey, tokenProgram: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [owner.toBuffer(), tokenProgram.toBuffer(), mint.toBuffer()],
    ATA_PROGRAM_ID,
  )[0]
}

export function parseMint(mintData: Buffer): { supplyRaw: bigint; decimals: number } {
  return {
    supplyRaw: mintData.readBigUInt64LE(MINT_SUPPLY_OFFSET),
    decimals: mintData[MINT_DECIMALS_OFFSET],
  }
}

export function parseTokenAmount(accountData: Buffer): bigint {
  return accountData.readBigUInt64LE(ACCOUNT_AMOUNT_OFFSET)
}

/**
 * Reads the Token-2022 `TransferHook` TLV extension directly from Mint account bytes.
 * Returns `null` once Meteora DBC auto-revokes the hook on graduation to DAMM v2.
 */
export function parseMintTransferHook(mintData: Buffer): string | null {
  if (mintData.length <= TLV_START_OFFSET || mintData[ACCOUNT_TYPE_OFFSET] !== ACCOUNT_TYPE_MINT) {
    return null
  }

  let cursor = TLV_START_OFFSET
  while (cursor + 4 <= mintData.length) {
    const extType = mintData.readUInt16LE(cursor)
    const extLen = mintData.readUInt16LE(cursor + 2)
    if (extType === 0) break

    const valStart = cursor + 4
    const valEnd = valStart + extLen
    if (valEnd > mintData.length) break

    if (extType === EXT_TYPE_TRANSFER_HOOK && extLen === EXT_LEN_TRANSFER_HOOK) {
      const programOffset = valStart + EXT_TRANSFER_HOOK_PROGRAM_OFFSET
      const hookPk = new PublicKey(mintData.subarray(programOffset, programOffset + 32))
      return hookPk.equals(PublicKey.default) ? null : hookPk.toBase58()
    }
    cursor = valEnd
  }
  return null
}

/** Reads `max_wallet_balance` in raw token units from the 112-byte `GuardState` PDA. 0 = no cap. */
export function parseGuardMaxBalance(guardData: Buffer | undefined): bigint {
  if (guardData?.length !== GUARD_STATE_LEN) return 0n
  return guardData.readBigUInt64LE(GUARD_STATE_MAX_CAP_OFFSET)
}
