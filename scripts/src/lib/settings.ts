import { PublicKey } from '@solana/web3.js'

/** A problem the user can fix. `exitWithError` prints it without a stack trace. */
export class UserError extends Error {}

export function exitWithError(err: unknown): never {
  console.error(err instanceof UserError ? `\n${err.message}\n` : err)
  process.exit(1)
}

export interface LaunchSettings {
  readonly name: string
  readonly symbol: string
}

/**
 * Reads the launch settings from the environment and throws one `UserError` that lists every problem.
 * Call it before creating a wallet or asking for SOL.
 */
export function loadLaunchSettings(): LaunchSettings {
  const problems: string[] = []

  const readText = (key: string, fallback: string, maxBytes: number): string => {
    const value = (process.env[key] ?? fallback).trim()
    const bytes = Buffer.byteLength(value)
    if (bytes === 0) {
      problems.push(`${key} is empty. Write a value after the =. If it has a $ in it, put it in single quotes.`)
    } else if (bytes > maxBytes) {
      problems.push(
        `${key} can be up to ${maxBytes} bytes, but "${value}" is ${bytes}. A plain letter is 1 byte, an emoji is 4 or more.`,
      )
    }
    return value
  }

  const name = readText('TOKEN_NAME', 'Whitelisted DBC Demo', 32)
  const symbol = readText('TOKEN_SYMBOL', 'WLDBC', 10)
  // The symbol is written to server.env in single quotes.
  if (/['"`\r\n]/.test(symbol)) problems.push("TOKEN_SYMBOL can't contain quotes or line breaks.")

  // Two decimals at most: the cap is stored in hundredths of a percent, and 0.001 would round to 0, "no cap".
  const cap = process.env.MAX_WALLET_CAP_PCT?.trim() || '5'
  if (!/^\d+(\.\d{1,2})?$/.test(cap) || Number(cap) > 100) {
    problems.push(
      `MAX_WALLET_CAP_PCT must be a number from 0 to 100 with up to two decimals, like 5 or 2.5, but it is "${cap}".`,
    )
  }
  // launch-devnet.ts reads the cap from here, and there an empty value would mean "no cap".
  process.env.MAX_WALLET_CAP_PCT = cap

  for (const entry of (process.env.WHITELIST_WALLETS ?? '').split(',')) {
    const wallet = entry.trim()
    if (wallet && !isWalletAddress(wallet)) {
      problems.push(`WHITELIST_WALLETS has "${wallet}", which isn't a Solana wallet address.`)
    }
  }

  const rpcUrl = process.env.RPC_URL?.trim()
  if (rpcUrl && !/^https?:\/\//.test(rpcUrl)) {
    problems.push('RPC_URL must start with https:// or http://.')
  }

  if (problems.length > 0) {
    throw new UserError(
      ['Nothing was launched. Fix this in .env and run the command again:', ...problems].join('\n  - '),
    )
  }
  return { name, symbol }
}

function isWalletAddress(value: string): boolean {
  try {
    return Boolean(new PublicKey(value))
  } catch {
    return false
  }
}
