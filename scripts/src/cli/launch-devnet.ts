import '../lib/env'
import { DynamicBondingCurveClient } from '@meteora-ag/dynamic-bonding-curve-sdk'
import { Connection, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'
import fs from 'fs'
import path from 'path'
import {
  DEFAULT_HOOK_PROGRAM_ID,
  DEPLOYMENT_FILE,
  DEVNET_RPC,
  KEYS_DIR,
  PAGE_URL,
  ROOT_DIR,
  RUNTIME_DIR,
  SERVER_ENV_FILE,
  TOKEN_DECIMALS,
  TOTAL_SUPPLY_RAW,
} from '../lib/constants'
import { createWhitelistedDbcPool } from '../lib/dbc'
import { exitWithError, loadLaunchSettings } from '../lib/settings'
import { loadOrCreateKeypair, loadPayerKeypair, solscanTxUrl } from '../lib/solana'

export async function launch(): Promise<void> {
  const { name, symbol } = loadLaunchSettings()
  const connection = new Connection(DEVNET_RPC, 'confirmed')
  const payer = await loadPayerKeypair(connection)
  // 0-SOL backend verifier keypair (co-signs StampBuyPass only; NEVER holds funds)
  const { keypair: verifier } = loadOrCreateKeypair(path.join(KEYS_DIR, 'verifier-keypair.json'))
  // Default 5% per-wallet cap (50M tokens); set MAX_WALLET_CAP_PCT=0 to disable
  const maxCapPct = Number(process.env.MAX_WALLET_CAP_PCT ?? '5')
  const maxWalletBalanceRaw =
    maxCapPct > 0 ? (TOTAL_SUPPLY_RAW * BigInt(Math.round(maxCapPct * 100))) / 10_000n : 0n

  console.log('\n=== Launch Whitelisted Meteora DBC Curve (Devnet) ===')
  console.log(`Token          : ${name} (${symbol})`)
  console.log(`RPC            : ${DEVNET_RPC}`)
  console.log(`Payer/Creator  : ${payer.publicKey.toBase58()}`)
  console.log(`Hook Program   : ${DEFAULT_HOOK_PROGRAM_ID.toBase58()}`)
  console.log(`0-SOL Verifier : ${verifier.publicKey.toBase58()}`)
  console.log(
    `Max Wallet Cap : ${maxWalletBalanceRaw === 0n ? 'Unlimited' : `${maxCapPct}% (${Number(maxWalletBalanceRaw) / 10 ** TOKEN_DECIMALS} tokens)`}`,
  )

  const launched = await createWhitelistedDbcPool({
    connection,
    client: new DynamicBondingCurveClient(connection, 'confirmed'),
    payer,
    verifierPubkey: verifier.publicKey,
    name,
    symbol,
    uri: 'https://meteora.ag',
    initialMarketCap: 0.3,
    migrationMarketCap: 1.2,
    maxWalletBalanceRaw,
  })

  const deployment = {
    network: 'devnet',
    rpcUrl: DEVNET_RPC,
    deployedAt: new Date().toISOString(),
    tokenName: name,
    tokenSymbol: symbol,
    hookProgramId: DEFAULT_HOOK_PROGRAM_ID.toBase58(),
    verifierPubkey: verifier.publicKey.toBase58(),
    configAddress: launched.configAddress.toBase58(),
    poolAddress: launched.poolAddress.toBase58(),
    baseMint: launched.baseMint.toBase58(),
    baseVault: launched.baseVault.toBase58(),
    guardStatePda: launched.guardStatePda.toBase58(),
    extraMetasPda: launched.extraMetasPda.toBase58(),
    migrationQuoteThresholdLamports: launched.migrationQuoteThresholdLamports.toString(),
    maxWalletBalanceRaw: maxWalletBalanceRaw.toString(),
    transactions: {
      createConfig: launched.createConfigSig,
      createPoolAndHook: launched.createPoolAndHookSig,
    },
  }

  fs.mkdirSync(path.dirname(DEPLOYMENT_FILE), { recursive: true })
  fs.writeFileSync(DEPLOYMENT_FILE, JSON.stringify(deployment, null, 2) + '\n')

  fs.mkdirSync(path.dirname(SERVER_ENV_FILE), { recursive: true })
  fs.writeFileSync(
    SERVER_ENV_FILE,
    [
      'PORT=4381',
      `RPC_URL=${DEVNET_RPC}`,
      `HOOK_PROGRAM_ID=${DEFAULT_HOOK_PROGRAM_ID.toBase58()}`,
      `DBC_POOL=${launched.poolAddress.toBase58()}`,
      `BASE_MINT=${launched.baseMint.toBase58()}`,
      `TOKEN_SYMBOL='${symbol}'`,
      `VERIFIER_SECRET_KEY=${bs58.encode(verifier.secretKey)}`,
      // Used only while the root .env doesn't set these two.
      `WHITELIST_WALLETS=${payer.publicKey.toBase58()}`,
      'DEMO_MODE=true',
      '',
    ].join('\n'),
    { mode: 0o600 },
  )

  // Also write web/.env when running outside Docker (Docker web fetches config live from /api/config)
  if (!RUNTIME_DIR) {
    fs.writeFileSync(
      path.join(ROOT_DIR, 'web/.env'),
      [
        `VITE_RPC_URL=${DEVNET_RPC}`,
        `VITE_HOOK_PROGRAM_ID=${DEFAULT_HOOK_PROGRAM_ID.toBase58()}`,
        `VITE_DBC_POOL=${launched.poolAddress.toBase58()}`,
        `VITE_BASE_MINT=${launched.baseMint.toBase58()}`,
        // Vite reads $ as the start of a variable.
        `VITE_TOKEN_SYMBOL='${symbol.replaceAll('$', '\\$')}'`,
        `VITE_MAX_WALLET_CAP_TOKENS=${Number(maxWalletBalanceRaw) / 10 ** TOKEN_DECIMALS}`,
        '',
      ].join('\n'),
    )
  }

  console.log(
    `\n✓ Graduation At : ${(Number(launched.migrationQuoteThresholdLamports) / LAMPORTS_PER_SOL).toFixed(4)} SOL`,
  )
  console.log(`✓ Pool          : ${launched.poolAddress.toBase58()}`)
  console.log(`✓ Base Mint     : ${launched.baseMint.toBase58()}`)
  console.log(`✓ Config Tx     : ${solscanTxUrl(launched.createConfigSig)}`)
  console.log(`✓ Pool+Hook Tx  : ${solscanTxUrl(launched.createPoolAndHookSig)}`)
  const written = [DEPLOYMENT_FILE, SERVER_ENV_FILE].map((file) => path.relative(ROOT_DIR, file))
  console.log(`\nWrote ${written.join(' and ')}.`)
}

/** For a launch started by hand. A server that is already running reads the new pool only after this. */
export const NEXT_STEP_DOCKER = `Next: run \`docker compose up -d --force-recreate\` and open ${PAGE_URL}`
const NEXT_STEP_NODE =
  'Next: run `npm run dev:server` and `npm run dev:web`, and open http://localhost:4382. If they are already running, restart them.'

if (require.main === module) {
  launch()
    .then(() => console.log(`${RUNTIME_DIR ? NEXT_STEP_DOCKER : NEXT_STEP_NODE}\n`))
    .catch(exitWithError)
}
