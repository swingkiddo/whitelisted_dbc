import '../lib/env'
import fs from 'fs'
import { DEPLOYMENT_FILE, PAGE_URL, SERVER_ENV_FILE } from '../lib/constants'
import { exitWithError, UserError } from '../lib/settings'
import { launch, NEXT_STEP_DOCKER } from './launch-devnet'

interface FinishedLaunch {
  readonly poolAddress: string
  readonly tokenName?: string
  readonly tokenSymbol?: string
}

/** A launch that wrote both of its files. The `deployer` service writes the same two. */
function findFinishedLaunch(): FinishedLaunch | null {
  try {
    const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_FILE, 'utf-8')) as FinishedLaunch
    const serverEnv = fs.readFileSync(SERVER_ENV_FILE, 'utf-8')
    const matches =
      Boolean(deployment.poolAddress) && serverEnv.includes(`DBC_POOL=${deployment.poolAddress}`)
    return matches ? deployment : null
  } catch {
    return null
  }
}

/**
 * Entrypoint of the `launch` service. It runs on every `docker compose up`, so it launches only when
 * there is no pool yet. `--new` launches another one.
 */
async function main() {
  const args = process.argv.slice(2)
  if (args.some((arg) => arg !== '--new')) {
    throw new UserError('Usage: docker compose run --rm launch --new')
  }

  if (args.includes('--new')) {
    await launch()
    console.log(`\n${NEXT_STEP_DOCKER}\n`)
    return
  }

  const finished = findFinishedLaunch()
  if (finished) {
    const { poolAddress, tokenName, tokenSymbol } = finished
    console.log('\nYour token is already launched, so nothing was sent to Solana.')
    if (tokenName && tokenSymbol) console.log(`  Token : ${tokenName} (${tokenSymbol})`)
    console.log(`  Pool  : ${poolAddress}`)
    console.log('\nThe name, symbol and wallet cap are fixed at launch. To launch a new token with')
    console.log('the current .env: docker compose run --rm launch --new')
  } else {
    await launch()
  }
  console.log(`\nOpen ${PAGE_URL} in a few seconds.\n`)
}

main().catch(exitWithError)
