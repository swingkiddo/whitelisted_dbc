import '../lib/env'
import { Connection } from '@solana/web3.js'
import path from 'path'
import { DEVNET_RPC, KEYS_DIR } from '../lib/constants'
import { exitWithError, loadLaunchSettings } from '../lib/settings'
import { loadOrCreateKeypair, readBalances, waitForSol } from '../lib/solana'

/**
 * Used by docker/deploy-entrypoint.sh as `prepare-deployer.ts <SOL needed> [--launch]`. Creates the
 * payer wallet if there is none and waits until it holds enough SOL. `--launch` checks the token
 * settings first.
 */
async function main() {
  const [solArg, flag] = process.argv.slice(2)
  const solNeeded = Number(solArg)
  if (flag === '--launch') loadLaunchSettings()

  const connection = new Connection(DEVNET_RPC, 'confirmed')
  const payerFile = process.env.PAYER_KEYPAIR_PATH || path.join(KEYS_DIR, 'payer-keypair.json')
  const { keypair, created } = loadOrCreateKeypair(payerFile)
  const [sol] = created ? [0] : await readBalances(connection, [keypair.publicKey])
  if (sol < solNeeded) await waitForSol(connection, keypair.publicKey, solNeeded)
}

main().catch(exitWithError)
