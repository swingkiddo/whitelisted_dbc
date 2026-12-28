import { type Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js'
import type { AppConfig, PoolSnapshot } from '../types'
import {
  COMPUTE_UNIT_LIMIT,
  LAMPORTS_PER_SIGNATURE,
  NATIVE_MINT,
  PRIORITY_FEE_MICROLAMPORTS,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from './constants'
import {
  deriveAta,
  deriveGuardStatePda,
  parseGuardMaxBalance,
  parseMint,
  parseMintTransferHook,
  parseTokenAmount,
} from './token2022'

/** Token-2022 account for a hooked mint: base account, type byte, two extensions. */
const HOOKED_TOKEN_ACCOUNT_LEN = 175
const TOKEN_ACCOUNT_LEN = 165
const ACCOUNT_OVERHEAD = 128
const BUY_SIGNATURES = 2

/** Reads everything the page shows in one RPC call. Returns null if the pool is not on chain. */
export async function fetchPoolSnapshot(
  connection: Connection,
  config: AppConfig,
  owner: PublicKey | null,
): Promise<PoolSnapshot | null> {
  if (!config.dbcPool || !config.baseMint || !config.hookProgramId) return null

  const mint = new PublicKey(config.baseMint)
  const keys = [
    new PublicKey(config.dbcPool),
    mint,
    deriveGuardStatePda(mint, new PublicKey(config.hookProgramId)),
  ]
  if (owner) keys.push(deriveAta(owner, mint, TOKEN_2022_PROGRAM_ID))

  const [pool, mintAccount, guard, tokens] = await connection.getMultipleAccountsInfo(keys)
  if (!pool || !mintAccount) return null

  const { supplyRaw, decimals } = parseMint(mintAccount.data)
  const toTokens = (raw: bigint) => Number(raw) / 10 ** decimals

  return {
    hookActive: parseMintTransferHook(mintAccount.data) !== null,
    walletCap: toTokens(parseGuardMaxBalance(guard?.data)),
    supply: toTokens(supplyRaw),
    holdings: owner ? toTokens(tokens ? parseTokenAmount(tokens.data) : 0n) : null,
  }
}

/** Whether the wallet can pay for the buy, its fees and the rent for accounts it has to open. */
export async function checkSolBalance(
  connection: Connection,
  mint: PublicKey,
  owner: PublicKey,
  lamports: number,
): Promise<{ enough: boolean; balanceSol: number }> {
  const [[wallet, tokens, wrappedSol], emptyAccountRent] = await Promise.all([
    connection.getMultipleAccountsInfo([
      owner,
      deriveAta(owner, mint, TOKEN_2022_PROGRAM_ID),
      deriveAta(owner, NATIVE_MINT, TOKEN_PROGRAM_ID),
    ]),
    connection.getMinimumBalanceForRentExemption(0),
  ])

  const rentFor = (size: number) => (emptyAccountRent / ACCOUNT_OVERHEAD) * (ACCOUNT_OVERHEAD + size)
  const fees =
    BUY_SIGNATURES * LAMPORTS_PER_SIGNATURE +
    Math.ceil((COMPUTE_UNIT_LIMIT * PRIORITY_FEE_MICROLAMPORTS) / 1_000_000)
  const tokenAccountRent = tokens ? 0 : rentFor(HOOKED_TOKEN_ACCOUNT_LEN)
  // The wrapped SOL account closes again inside the buy, so its rent is only needed on the way.
  const reserve = wrappedSol ? emptyAccountRent : rentFor(TOKEN_ACCOUNT_LEN)

  const balance = wallet?.lamports ?? 0
  return {
    enough: balance >= lamports + fees + tokenAccountRent + reserve,
    balanceSol: balance / LAMPORTS_PER_SOL,
  }
}
