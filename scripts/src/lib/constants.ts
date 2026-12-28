import { PublicKey } from '@solana/web3.js'
import path from 'path'

export const ROOT_DIR = path.resolve(__dirname, '../../..')

/**
 * Runtime state directory:
 * - In Docker Compose (`RUNTIME_DIR=/workspace/.runtime`), all generated keys, `deployment.json`,
 *   and `server.env` live cleanly in one shared bind-mounted directory.
 * - Locally (unset), falls back to the classic `.keys/`, `deployment.json`, `server/.env`, `web/.env`.
 */
export const RUNTIME_DIR = process.env.RUNTIME_DIR?.trim() || null
export const KEYS_DIR = RUNTIME_DIR ? path.join(RUNTIME_DIR, 'keys') : path.join(ROOT_DIR, '.keys')
export const DEPLOYMENT_FILE = RUNTIME_DIR
  ? path.join(RUNTIME_DIR, 'deployment.json')
  : path.join(ROOT_DIR, 'deployment.json')
export const SERVER_ENV_FILE = RUNTIME_DIR
  ? path.join(RUNTIME_DIR, 'server.env')
  : path.join(ROOT_DIR, 'server/.env')

/** Where Docker serves the page. */
export const PAGE_URL = `http://localhost:${process.env.WEB_PORT?.trim() || '4380'}`

export const DEVNET_RPC = process.env.RPC_URL?.trim() || 'https://api.devnet.solana.com'
export const WSOL_MINT = new PublicKey('So11111111111111111111111111111111111111112')

/**
 * Fallback pre-deployed public Devnet `whitelisted-dbc-hook` program ID.
 * When deploying your own program via `docker compose run --rm deployer` (or `cargo-build-sbf`),
 * `HOOK_PROGRAM_ID` is automatically set to YOUR freshly deployed Program ID.
 */
export const DEFAULT_HOOK_PROGRAM_ID = new PublicKey(
  process.env.HOOK_PROGRAM_ID?.trim() || '5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX',
)

export const IX_INITIALIZE = 0
export const IX_STAMP_BUY_PASS = 1

export const GUARD_STATE_SEED = Buffer.from('whitelist-guard')
export const EXTRA_ACCOUNT_METAS_SEED = Buffer.from('extra-account-metas')

export const TOTAL_SUPPLY_UI = 1_000_000_000
export const TOKEN_DECIMALS = 6
export const TOTAL_SUPPLY_RAW = 1_000_000_000_000_000n // 1B * 10^6
