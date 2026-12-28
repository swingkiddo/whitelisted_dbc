import { DYNAMIC_BONDING_CURVE_PROGRAM_ID } from '@meteora-ag/dynamic-bonding-curve-sdk'
import { PublicKey, SystemProgram, type Transaction, TransactionInstruction } from '@solana/web3.js'
import {
  DEFAULT_HOOK_PROGRAM_ID,
  EXTRA_ACCOUNT_METAS_SEED,
  GUARD_STATE_SEED,
  IX_INITIALIZE,
  IX_STAMP_BUY_PASS,
} from './constants'

export function deriveExtraMetasPda(
  mint: PublicKey,
  programId = DEFAULT_HOOK_PROGRAM_ID,
): PublicKey {
  return PublicKey.findProgramAddressSync([EXTRA_ACCOUNT_METAS_SEED, mint.toBuffer()], programId)[0]
}

export function deriveGuardStatePda(
  mint: PublicKey,
  programId = DEFAULT_HOOK_PROGRAM_ID,
): PublicKey {
  return PublicKey.findProgramAddressSync([GUARD_STATE_SEED, mint.toBuffer()], programId)[0]
}

/**
 * Builds the `Initialize(verifier, max_wallet_balance)` instruction for `whitelisted-dbc-hook`.
 * Append to the same transaction as `client.creator.createPoolWithTransferHook(...)`.
 */
export function buildInitializeHookIx(params: {
  payer: PublicKey
  mint: PublicKey
  dbcPool: PublicKey
  baseVault: PublicKey
  verifier: PublicKey
  maxWalletBalanceRaw: bigint
  programId?: PublicKey
}): TransactionInstruction {
  const programId = params.programId ?? DEFAULT_HOOK_PROGRAM_ID
  const data = Buffer.alloc(41)
  data.writeUInt8(IX_INITIALIZE, 0)
  params.verifier.toBuffer().copy(data, 1)
  data.writeBigUInt64LE(params.maxWalletBalanceRaw, 33)

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: params.payer, isSigner: true, isWritable: true },
      { pubkey: params.mint, isSigner: false, isWritable: false },
      { pubkey: params.dbcPool, isSigner: false, isWritable: false },
      { pubkey: params.baseVault, isSigner: false, isWritable: false },
      { pubkey: deriveExtraMetasPda(params.mint, programId), isSigner: false, isWritable: true },
      { pubkey: deriveGuardStatePda(params.mint, programId), isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  })
}

/** Builds the 33-byte `StampBuyPass(buyerOwner)` instruction co-signed by your 0-SOL backend verifier. */
export function buildStampBuyPassIx(
  verifier: PublicKey,
  buyerOwner: PublicKey,
  programId = DEFAULT_HOOK_PROGRAM_ID,
): TransactionInstruction {
  const data = Buffer.alloc(33)
  data.writeUInt8(IX_STAMP_BUY_PASS, 0)
  buyerOwner.toBuffer().copy(data, 1)
  return new TransactionInstruction({
    programId,
    keys: [{ pubkey: verifier, isSigner: true, isWritable: false }],
    data,
  })
}

/** Splices `StampBuyPass(buyerOwner)` directly before Meteora DBC's swap instruction. */
export function insertStampBeforeDbcSwap(
  tx: Transaction,
  verifier: PublicKey,
  buyerOwner: PublicKey,
  programId = DEFAULT_HOOK_PROGRAM_ID,
): Transaction {
  const swapIdx = tx.instructions.findIndex((ix) =>
    ix.programId.equals(DYNAMIC_BONDING_CURVE_PROGRAM_ID),
  )
  if (swapIdx === -1) {
    throw new Error('Could not find Meteora DBC swap instruction in transaction')
  }
  tx.instructions.splice(swapIdx, 0, buildStampBuyPassIx(verifier, buyerOwner, programId))
  return tx
}
