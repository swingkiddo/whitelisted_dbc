import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  type PublicKey,
  sendAndConfirmTransaction,
  type Transaction,
} from '@solana/web3.js'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { KEYS_DIR } from './constants'
import { UserError } from './settings'

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export function solscanTxUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}?cluster=devnet`
}

/**
 * Prepends ComputeBudget instructions only when absent (avoids duplicate-instruction errors on
 * SDK transactions such as `migrateToDammV2`) and retries transparently on transient Devnet 429s.
 */
export async function sendTx(
  connection: Connection,
  tx: Transaction,
  signers: Keypair[],
  cuLimit = 450_000,
): Promise<string> {
  const hasComputeBudget = tx.instructions.some((ix) =>
    ix.programId.equals(ComputeBudgetProgram.programId),
  )
  if (!hasComputeBudget) {
    tx.instructions.unshift(
      ComputeBudgetProgram.setComputeUnitLimit({ units: cuLimit }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }),
    )
  }

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      return await sendAndConfirmTransaction(connection, tx, signers, { commitment: 'confirmed' })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (/429|Too Many Requests|blockhash/i.test(msg) && attempt < 4) {
        await sleep(attempt * 1500)
        continue
      }
      throw err
    }
  }
  throw new Error('sendTx exhausted retries')
}

export function loadOrCreateKeypair(filePath: string): { keypair: Keypair; created: boolean } {
  if (fs.existsSync(filePath)) {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as number[]
    return { keypair: Keypair.fromSecretKey(Uint8Array.from(raw)), created: false }
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const keypair = Keypair.generate()
  fs.writeFileSync(filePath, JSON.stringify(Array.from(keypair.secretKey)), { mode: 0o600 })
  return { keypair, created: true }
}

/** The least a launch needs. We ask for a bit more to leave room for fees. */
const MIN_LAUNCH_SOL = 0.08
const POLL_MS = 10_000
const RETRY_MS = 20_000
const REQUEST_TIMEOUT_MS = 15_000
const REMIND_EVERY_MS = 5 * 60_000
const GIVE_UP_MINUTES = 30

/**
 * Returns the first wallet that holds `minSol`: PAYER_KEYPAIR_PATH, the keys folder, then the Solana
 * CLI wallet. If none does, asks for `askSol` to be sent to the wallet in the keys folder and waits
 * until it holds `minSol`.
 */
export async function loadPayerKeypair(
  connection: Connection,
  askSol = 0.1,
  minSol = MIN_LAUNCH_SOL,
): Promise<Keypair> {
  const payerFile = path.join(KEYS_DIR, 'payer-keypair.json')
  const wallets = [
    process.env.PAYER_KEYPAIR_PATH,
    payerFile,
    path.join(KEYS_DIR, 'devnet-payer.json'),
    path.join(os.homedir(), '.config/solana/id.json'),
  ]
    .filter((file): file is string => Boolean(file && fs.existsSync(file)))
    .map((file) => loadOrCreateKeypair(file).keypair)

  if (wallets.length > 0) {
    const balances = await readBalances(connection, wallets.map((wallet) => wallet.publicKey))
    const funded = wallets.find((_, i) => balances[i] >= minSol)
    if (funded) return funded
  }

  const { keypair } = loadOrCreateKeypair(payerFile)
  await waitForSol(connection, keypair.publicKey, askSol, minSol)
  return keypair
}

/** Asks for `askSol` to be sent to the wallet, then waits until it holds `minSol`. */
export async function waitForSol(
  connection: Connection,
  wallet: PublicKey,
  askSol: number,
  minSol = askSol,
): Promise<void> {
  const address = wallet.toBase58()
  console.log(`
======================================================================
  Send at least ${askSol} devnet SOL to this wallet. It's free test money.

  ${address}

  Get it at https://faucet.solana.com

  This continues by itself when the SOL arrives.
======================================================================
`)

  let lastSol = 0
  let lastNoticeAt = Date.now()
  const enough = ([sol]: number[]): boolean => {
    if (sol >= minSol) return true
    if (sol !== lastSol || Date.now() - lastNoticeAt >= REMIND_EVERY_MS) {
      console.log(`Still waiting. ${address} has ${sol} SOL and needs ${minSol}.`)
      lastSol = sol
      lastNoticeAt = Date.now()
    }
    return false
  }

  const balances = await pollBalances(connection, [wallet], enough)
  if (!balances) {
    throw new UserError(
      `Stopped, because the SOL didn't arrive in ${GIVE_UP_MINUTES} minutes. Send at least ${askSol} devnet SOL to ${address} and run the same command again. The address stays the same.`,
    )
  }
  console.log(`The SOL arrived. The wallet has ${balances[0]} SOL.\n`)
}

/** Balances in SOL. */
export async function readBalances(connection: Connection, wallets: PublicKey[]): Promise<number[]> {
  const balances = await pollBalances(connection, wallets, () => true)
  if (!balances) {
    throw new UserError(
      `Solana devnet didn't answer for ${GIVE_UP_MINUTES} minutes. Try again later, or set RPC_URL in .env to another devnet RPC.`,
    )
  }
  return balances
}

/**
 * Reads the balances until `accept` returns true, or returns null after GIVE_UP_MINUTES. RPC errors
 * and rate limits only slow it down.
 */
async function pollBalances(
  connection: Connection,
  wallets: PublicKey[],
  accept: (balances: number[]) => boolean,
): Promise<number[] | null> {
  const rpc = new Connection(connection.rpcEndpoint, {
    commitment: 'confirmed',
    // By default web3.js retries a 429 five times in a row and logs each one.
    disableRetryOnRateLimit: true,
    // By default a request that gets no answer hangs, and then the process never exits.
    fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }),
  })
  const giveUpAt = Date.now() + GIVE_UP_MINUTES * 60_000
  let answering = true

  while (Date.now() < giveUpAt) {
    const balances = await rpc.getMultipleAccountsInfo(wallets).then(
      (accounts) => accounts.map((account) => (account?.lamports ?? 0) / LAMPORTS_PER_SOL),
      () => null,
    )
    if (balances && accept(balances)) return balances
    if (!balances && answering) console.log("Solana devnet isn't answering. Trying again.")
    answering = balances !== null
    await sleep(answering ? POLL_MS : RETRY_MS)
  }
  return null
}
