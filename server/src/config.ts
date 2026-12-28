import dotenv from 'dotenv'
import { isValidSolanaPubkey, loadVerifierSigner, type VerifierSigner } from './solana/verifier.js'

export interface ServerConfig {
  readonly port: number
  readonly rpcUrl: string
  readonly hookProgramId: string | null
  readonly dbcPool: string | null
  readonly baseMint: string | null
  /** Symbol of the launched token. Null for launches made before it was stored. */
  readonly tokenSymbol: string | null
  readonly verifier: VerifierSigner | null
  readonly initialWhitelist: readonly string[]
  readonly demoMode: boolean
}

/**
 * Fills `env` from two files, without replacing anything that is already set:
 * - `rootFile`, the `.env` at the repo root. Only WHITELIST_WALLETS and DEMO_MODE are taken from it,
 *   because everything else was fixed when the pool was launched.
 * - `launchFile`, written by the launch.
 */
export function applyEnvFiles(params: {
  rootFile: string
  launchFile: string
  env?: NodeJS.ProcessEnv
}): void {
  const { rootFile, launchFile, env = process.env } = params
  const root = dotenv.config({ path: rootFile, processEnv: {} }).parsed ?? {}

  // Empty is a real value here: nobody is on the list.
  if (env.WHITELIST_WALLETS === undefined && root.WHITELIST_WALLETS !== undefined) {
    env.WHITELIST_WALLETS = root.WHITELIST_WALLETS
  }
  // Empty means "not set" here.
  if (!env.DEMO_MODE?.trim()) {
    if (root.DEMO_MODE?.trim()) env.DEMO_MODE = root.DEMO_MODE
    else delete env.DEMO_MODE
  }

  dotenv.config({ path: launchFile, processEnv: env as Record<string, string> })
}

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const secretKey = env.VERIFIER_SECRET_KEY?.trim()
  const initialWhitelist = (env.WHITELIST_WALLETS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .filter((entry) => {
      const valid = isValidSolanaPubkey(entry)
      if (!valid) console.warn(`WHITELIST_WALLETS: skipped "${entry}", it isn't a Solana wallet address.`)
      return valid
    })

  return {
    port: Number(env.PORT ?? 4381),
    rpcUrl: env.RPC_URL?.trim() || 'https://api.devnet.solana.com',
    hookProgramId: env.HOOK_PROGRAM_ID?.trim() || null,
    dbcPool: env.DBC_POOL?.trim() || null,
    baseMint: env.BASE_MINT?.trim() || null,
    tokenSymbol: env.TOKEN_SYMBOL?.trim() || null,
    verifier: secretKey ? loadVerifierSigner(secretKey) : null,
    initialWhitelist,
    demoMode: (env.DEMO_MODE ?? 'true').trim().toLowerCase() === 'true',
  }
}
