import {
  DYNAMIC_BONDING_CURVE_PROGRAM_ID,
  DynamicBondingCurveClient,
  SwapMode,
} from '@meteora-ag/dynamic-bonding-curve-sdk'
import {
  ComputeBudgetProgram,
  type Connection,
  PublicKey,
  type SimulatedTransactionResponse,
  Transaction,
  TransactionInstruction,
  VersionedTransaction,
} from '@solana/web3.js'
import BN from 'bn.js'
import type { AppConfig } from '../types'
import { requestBuyPass } from './api'
import { COMPUTE_UNIT_LIMIT, IX_STAMP_BUY_PASS, PRIORITY_FEE_MICROLAMPORTS } from './constants'

function buildStampBuyPassIx(
  hookProgramId: PublicKey,
  verifier: PublicKey,
  buyer: PublicKey,
): TransactionInstruction {
  const data = Buffer.alloc(33)
  data.writeUInt8(IX_STAMP_BUY_PASS, 0)
  buyer.toBuffer().copy(data, 1)
  return new TransactionInstruction({
    programId: hookProgramId,
    keys: [{ pubkey: verifier, isSigner: true, isWritable: false }],
    data,
  })
}

/**
 * A plain Meteora DBC buy with no `StampBuyPass` in front of the swap. While the curve is live
 * the hook rejects it with `Custom(7007)`, so the page only ever simulates it.
 */
export async function buildUnstampedBuyTx(params: {
  connection: Connection
  pool: PublicKey
  owner: PublicKey
  lamports: number
}): Promise<Transaction> {
  const { connection, pool, owner, lamports } = params
  const client = new DynamicBondingCurveClient(connection, 'confirmed')
  const [swapTx, latest] = await Promise.all([
    client.pool.swap2WithTransferHook({
      owner,
      pool,
      swapBaseForQuote: false,
      swapMode: SwapMode.ExactIn,
      amountIn: new BN(lamports),
      minimumAmountOut: new BN(0),
      referralTokenAccount: null,
    }),
    connection.getLatestBlockhash('confirmed'),
  ])

  return new Transaction({ feePayer: owner, ...latest }).add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNIT_LIMIT }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICROLAMPORTS }),
    ...swapTx.instructions,
  )
}

/**
 * The same buy with `StampBuyPass(owner)` spliced in right before the DBC swap and signed by the
 * server. Throws `ApiError('wallet_not_whitelisted')` if the server refuses the wallet.
 */
export async function buildStampedBuyTx(
  unstamped: Transaction,
  config: AppConfig,
  owner: PublicKey,
): Promise<Transaction> {
  if (!config.hookProgramId || !config.verifier) {
    throw new Error('The whitelist server has no signing key. Run npm run launch:devnet.')
  }

  const instructions = [...unstamped.instructions]
  const swapIdx = instructions.findIndex((ix) =>
    ix.programId.equals(DYNAMIC_BONDING_CURVE_PROGRAM_ID),
  )
  if (swapIdx === -1) throw new Error('Missing Meteora DBC swap instruction')
  instructions.splice(
    swapIdx,
    0,
    buildStampBuyPassIx(new PublicKey(config.hookProgramId), new PublicKey(config.verifier), owner),
  )

  const tx = new Transaction({
    feePayer: owner,
    blockhash: unstamped.recentBlockhash!,
    lastValidBlockHeight: unstamped.lastValidBlockHeight!,
  }).add(...instructions)

  const signedBase64 = await requestBuyPass(
    owner.toBase58(),
    tx.serialize({ requireAllSignatures: false }).toString('base64'),
  )
  const signed = Transaction.from(Buffer.from(signedBase64, 'base64'))
  signed.lastValidBlockHeight = unstamped.lastValidBlockHeight
  return signed
}

/**
 * Simulates a legacy transaction without touching it. `simulateTransaction(Transaction)` in
 * web3.js 1.x recompiles with a new blockhash, so this wraps the compiled message instead. The
 * RPC node swaps the blockhash on its own copy, never on the transaction the wallet will sign.
 */
export async function simulateBuy(
  connection: Connection,
  tx: Transaction,
): Promise<SimulatedTransactionResponse> {
  const { value } = await connection.simulateTransaction(
    new VersionedTransaction(tx.compileMessage()),
    { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' },
  )
  return value
}

/** Tokens the wallet gained in a confirmed transaction, from the balances recorded with it. */
export async function fetchBoughtTokens(
  connection: Connection,
  signature: string,
  owner: string,
  mint: string,
): Promise<number | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const tx = await connection
      .getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
      .catch(() => null)
    if (tx?.meta) {
      const held = (balances: typeof tx.meta.postTokenBalances) =>
        Number(
          balances?.find((b) => b.owner === owner && b.mint === mint)?.uiTokenAmount
            .uiAmountString ?? 0,
        )
      return held(tx.meta.postTokenBalances) - held(tx.meta.preTokenBalances)
    }
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
  return null
}
