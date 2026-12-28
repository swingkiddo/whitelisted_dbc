import bs58 from 'bs58'
import {
  IX_STAMP_BUY_PASS,
  MAX_SOLANA_TX_BYTES,
  PROTOCOL_IDS,
  SPL_TOKEN_IX_CLOSE_ACCOUNT,
  SPL_TOKEN_IX_SYNC_NATIVE,
  STAMP_BUY_PASS_DATA_LEN,
  SYSTEM_IX_TRANSFER,
} from '../constants.js'
import {
  type ParsedInstruction,
  type ParsedLegacyTransaction,
  parseLegacyTransaction,
} from './legacyTx.js'
import { signMessageBytes, type VerifierSigner } from './verifier.js'

export type CosignResult =
  | { readonly ok: true; readonly signedTxBase64: string; readonly verifier: string }
  | { readonly ok: false; readonly error: string }

export interface CosignRequest {
  readonly wallet: string
  readonly serializedTxBase64: string
  readonly signer: VerifierSigner
  readonly hookProgramId: string
  readonly expectedDbcPool: string | null
}

/**
 * Strictly validates a whitelisted buyer's Meteora DBC buy transaction and co-signs
 * ONLY the `StampBuyPass(wallet)` signer slot with the 0-SOL backend `verifier`.
 *
 * Security invariants enforced before co-signing:
 * 1. `wallet` is the fee payer (signer index 0).
 * 2. `verifier` is a required signer ONLY inside `StampBuyPass(wallet)` — never in any other ix.
 * 3. Only known, harmless helper instructions are allowed (ComputeBudget, buyer ATA creation,
 *    WSOL wrap/unwrap for `wallet`).
 * 4. Exactly one `StampBuyPass(wallet)` immediately precedes one Meteora DBC swap on `expectedDbcPool`.
 */
export function validateAndCosignBuyTx(params: CosignRequest): CosignResult {
  const { wallet, serializedTxBase64, signer, hookProgramId, expectedDbcPool } = params

  const decoded = decodeTxBuffer(serializedTxBase64)
  if (!decoded.ok) return decoded

  let tx: ParsedLegacyTransaction
  try {
    tx = parseLegacyTransaction(decoded.raw)
  } catch (err) {
    return fail(err instanceof Error ? err.message : 'invalid_transaction')
  }

  const verifierSignerIndex = tx.accountKeys
    .slice(0, tx.numRequiredSignatures)
    .indexOf(signer.publicKey)
  if (verifierSignerIndex === -1) return fail('verifier_not_signer')
  if (tx.accountKeys[0] !== wallet) return fail('wallet_not_fee_payer')

  const validationError = validateInstructions({
    instructions: tx.instructions,
    wallet,
    walletBytes: bs58.decode(wallet),
    verifierPubkey: signer.publicKey,
    hookProgramId,
    expectedDbcPool,
  })
  if (validationError) return fail(validationError)

  // Co-sign ONLY the wire message into the verifier's designated 64-byte signature slot
  const signature = signMessageBytes(decoded.raw.subarray(tx.messageOffset), signer)
  const signed = new Uint8Array(decoded.raw)
  signed.set(signature, tx.signatureOffset + verifierSignerIndex * 64)

  return {
    ok: true,
    signedTxBase64: Buffer.from(signed).toString('base64'),
    verifier: signer.publicKey,
  }
}

function validateInstructions(ctx: {
  instructions: readonly ParsedInstruction[]
  wallet: string
  walletBytes: Uint8Array
  verifierPubkey: string
  hookProgramId: string
  expectedDbcPool: string | null
}): string | null {
  let stampIndex = -1
  let dbcSwapIndex = -1

  for (let i = 0; i < ctx.instructions.length; i++) {
    const ix = ctx.instructions[i]

    if (ix.programId === ctx.hookProgramId) {
      if (stampIndex !== -1) return 'duplicate_stamp_buy_pass'
      const err = validateStampInstruction(ix, ctx.verifierPubkey, ctx.walletBytes)
      if (err) return err
      stampIndex = i
      continue
    }

    // Never allow our backend verifier pubkey to appear in ANY instruction outside StampBuyPass
    if (ix.accounts.includes(ctx.verifierPubkey)) {
      return 'verifier_used_outside_stamp'
    }

    if (ix.programId === PROTOCOL_IDS.meteoraDbc) {
      if (dbcSwapIndex !== -1) return 'duplicate_dbc_swap'
      if (ctx.expectedDbcPool && !ix.accounts.includes(ctx.expectedDbcPool)) {
        return 'unexpected_dbc_pool'
      }
      if (!ix.accounts.includes(ctx.wallet)) return 'wallet_missing_from_swap'
      dbcSwapIndex = i
      continue
    }

    const helperErr = validateHelperInstruction(ix, ctx.wallet)
    if (helperErr) return helperErr
  }

  if (stampIndex === -1 || dbcSwapIndex === -1) return 'missing_stamp_or_swap'
  if (dbcSwapIndex !== stampIndex + 1) return 'stamp_must_precede_swap'
  return null
}

function validateStampInstruction(
  ix: ParsedInstruction,
  verifierPubkey: string,
  walletBytes: Uint8Array,
): string | null {
  if (ix.data.length !== STAMP_BUY_PASS_DATA_LEN || ix.data[0] !== IX_STAMP_BUY_PASS) {
    return 'invalid_stamp_payload'
  }
  if (!Buffer.from(ix.data.subarray(1, 33)).equals(Buffer.from(walletBytes))) {
    return 'stamp_wallet_mismatch'
  }
  if (ix.accounts.length !== 1 || ix.accounts[0] !== verifierPubkey) {
    return 'invalid_stamp_accounts'
  }
  return null
}

function validateHelperInstruction(ix: ParsedInstruction, wallet: string): string | null {
  switch (ix.programId) {
    case PROTOCOL_IDS.computeBudget:
      return null

    case PROTOCOL_IDS.ata:
      // CreateATA / CreateATAIdempotent: [payer, ata, owner, mint, ...]
      return ix.accounts.length >= 4 && ix.accounts[0] === wallet && ix.accounts[2] === wallet
        ? null
        : 'unauthorized_ata_instruction'

    case PROTOCOL_IDS.system:
      // Allow SystemProgram::Transfer (u32 LE == 2, 12 bytes) strictly FROM buyer wallet (WSOL wrap)
      return ix.data.length === 12 &&
        ix.data[0] === SYSTEM_IX_TRANSFER &&
        ix.data[1] === 0 &&
        ix.data[2] === 0 &&
        ix.data[3] === 0 &&
        ix.accounts.length >= 2 &&
        ix.accounts[0] === wallet
        ? null
        : 'unauthorized_system_instruction'

    case PROTOCOL_IDS.splToken: {
      const disc = ix.data[0]
      if (disc === SPL_TOKEN_IX_SYNC_NATIVE && ix.data.length === 1) return null
      if (
        disc === SPL_TOKEN_IX_CLOSE_ACCOUNT &&
        ix.data.length === 1 &&
        ix.accounts.length >= 3 &&
        ix.accounts[1] === wallet &&
        ix.accounts[2] === wallet
      ) {
        return null
      }
      return 'unauthorized_token_instruction'
    }

    default:
      return 'disallowed_program'
  }
}

function decodeTxBuffer(
  serializedTxBase64: string,
): { ok: true; raw: Uint8Array } | { ok: false; error: string } {
  try {
    const buf = Buffer.from(serializedTxBase64, 'base64')
    if (buf.length === 0 || buf.length > MAX_SOLANA_TX_BYTES) {
      return fail('invalid_tx_size')
    }
    return { ok: true, raw: new Uint8Array(buf) }
  } catch {
    return fail('invalid_base64')
  }
}

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error }
}
