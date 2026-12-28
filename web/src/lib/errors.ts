import { SendTransactionError, TransactionExpiredBlockheightExceededError } from '@solana/web3.js'
import { ApiError, ServerUnreachableError } from './api'

const FAILED_PROGRAM = /^Program (\w+) failed: custom program error: 0x([0-9a-f]+)$/
const ANCHOR_MESSAGE = /Error Message: (.+?)\.?$/

/** The hook program's own error code, or null if something else made the transaction fail. */
export function readHookErrorCode(
  logs: readonly string[] | null | undefined,
  hookProgramId: string | null,
): number | null {
  for (const line of logs ?? []) {
    const match = line.match(FAILED_PROGRAM)
    // The innermost program fails first; its callers then repeat the same code.
    if (match) return match[1] === hookProgramId ? parseInt(match[2], 16) : null
  }
  return null
}

/** Turns a transaction error from a simulation or a confirmed transaction into one sentence. */
export function describeChainError(err: unknown, logs?: readonly string[] | null): string {
  for (const line of logs ?? []) {
    const anchor = line.match(ANCHOR_MESSAGE)
    if (anchor) return `The pool answered: ${anchor[1]}.`
    if (/insufficient lamports/i.test(line)) return "This wallet doesn't have enough SOL."
  }
  const raw = typeof err === 'string' ? err : JSON.stringify(err)
  if (/blockhash ?not ?found/i.test(raw)) return 'The transaction expired. Try again.'
  if (raw === 'AccountNotFound') return 'This wallet has no SOL on devnet.'
  const code = raw.match(/"Custom":(\d+)/)?.[1]
  return code ? `The buy failed with error ${code}.` : `Solana answered: ${raw}.`
}

export function sendErrorLogs(err: unknown): readonly string[] | undefined {
  return err instanceof SendTransactionError ? err.transactionError.logs : undefined
}

/** Turns anything thrown while building or sending a buy into one sentence. */
export function describeThrown(err: unknown): string {
  if (err instanceof ServerUnreachableError) return err.message
  if (err instanceof ApiError) {
    return err.code === 'server_not_configured'
      ? 'The whitelist server has no pool yet. Run npm run launch:devnet.'
      : `The whitelist server refused this buy (${err.code}).`
  }
  if (err instanceof SendTransactionError) {
    return describeChainError(err.transactionError.message, err.transactionError.logs)
  }
  if (err instanceof TransactionExpiredBlockheightExceededError) {
    return "Devnet didn't confirm it in time. Check the link before you try again."
  }
  // confirmTransaction rejects with the bare on-chain error when a sent transaction fails.
  if (!(err instanceof Error)) return describeChainError(err)
  const { message } = err
  if (/\b429\b|too many requests|failed to fetch|networkerror/i.test(message)) {
    return "Solana devnet didn't answer. Try again in a moment."
  }
  if (/signature verification failed/i.test(message)) return "The wallet didn't sign the transaction."
  return message.length > 160 ? `${message.slice(0, 160)}…` : message
}

export function isWalletDecline(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return /reject|declin|cancel|denied/i.test(message)
}
