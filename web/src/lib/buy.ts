import { type Connection, LAMPORTS_PER_SOL, PublicKey, type Transaction } from '@solana/web3.js'
import type { AppConfig, BuyPhase, BuyResult } from '../types'
import { ApiError } from './api'
import { buildStampedBuyTx, buildUnstampedBuyTx, fetchBoughtTokens, simulateBuy } from './dbcTx'
import {
  describeChainError,
  describeThrown,
  isWalletDecline,
  readHookErrorCode,
  sendErrorLogs,
} from './errors'
import { checkSolBalance } from './poolState'

interface BuyParams {
  readonly connection: Connection
  readonly config: AppConfig
  readonly owner: PublicKey
  readonly amountSol: number
  readonly signTransaction: (tx: Transaction) => Promise<Transaction>
  readonly onPhase: (phase: BuyPhase) => void
}

/** Runs one buy from balance check to confirmation. Null means the user declined to sign. */
export async function runBuy(params: BuyParams): Promise<BuyResult | null> {
  const { connection, config, owner, signTransaction, onPhase } = params
  const pool = new PublicKey(config.dbcPool!)
  const mint = new PublicKey(config.baseMint!)
  const lamports = Math.round(params.amountSol * LAMPORTS_PER_SOL)

  onPhase('checking')
  const sol = await checkSolBalance(connection, mint, owner, lamports)
  if (!sol.enough) return { kind: 'no-sol', balanceSol: sol.balanceSol }

  const unstamped = await buildUnstampedBuyTx({ connection, pool, owner, lamports })
  let stamped: Transaction
  try {
    stamped = await buildStampedBuyTx(unstamped, config, owner)
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'wallet_not_whitelisted')) throw err
    // The server said no. Ask the chain what happens to the same buy without the server's approval.
    return (
      (await simulateForFailure(connection, config, unstamped)) ?? {
        kind: 'failed',
        reason:
          'The whitelist server refused this wallet, but the pool would have let the buy through. Nothing was sent.',
      }
    )
  }

  const failure = await simulateForFailure(connection, config, stamped)
  if (failure) return failure

  onPhase('signing')
  let signed: Transaction
  try {
    signed = await signTransaction(stamped)
  } catch (err) {
    if (isWalletDecline(err)) return null
    throw err
  }
  if (!signed.serializeMessage().equals(stamped.serializeMessage())) {
    return {
      kind: 'failed',
      reason: "The wallet changed the transaction, so the server's approval no longer fits. Nothing was sent.",
    }
  }

  onPhase('confirming')
  let signature: string
  try {
    signature = await connection.sendRawTransaction(signed.serialize(), {
      preflightCommitment: 'confirmed',
    })
  } catch (err) {
    const code = readHookErrorCode(sendErrorLogs(err), config.hookProgramId)
    if (code !== null) return { kind: 'rejected', code }
    throw err
  }

  try {
    const { value } = await connection.confirmTransaction(
      {
        signature,
        blockhash: stamped.recentBlockhash!,
        lastValidBlockHeight: stamped.lastValidBlockHeight!,
      },
      'confirmed',
    )
    if (value.err) return { kind: 'failed', reason: describeChainError(value.err), signature }
  } catch (err) {
    return { kind: 'failed', reason: describeThrown(err), signature }
  }

  const tokens = await fetchBoughtTokens(connection, signature, owner.toBase58(), config.baseMint!)
  return { kind: 'bought', tokens, signature }
}

/** Simulates on chain and reports why the buy would fail, or null if it would go through. */
async function simulateForFailure(
  connection: Connection,
  config: AppConfig,
  tx: Transaction,
): Promise<BuyResult | null> {
  const { err, logs } = await simulateBuy(connection, tx)
  if (!err) return null
  const code = readHookErrorCode(logs, config.hookProgramId)
  return code !== null
    ? { kind: 'rejected', code }
    : { kind: 'failed', reason: describeChainError(err, logs) }
}
