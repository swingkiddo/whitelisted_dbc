import '../lib/env'
import { DynamicBondingCurveClient } from '@meteora-ag/dynamic-bonding-curve-sdk'
import { getMint, getTransferHook, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token'
import { Connection, PublicKey } from '@solana/web3.js'
import fs from 'fs'
import path from 'path'
import {
  DEFAULT_HOOK_PROGRAM_ID,
  DEPLOYMENT_FILE,
  DEVNET_RPC,
  KEYS_DIR,
} from '../lib/constants'
import { fillCurveWithVerifiedBuyers, graduatePoolToDammV2 } from '../lib/dbc'
import { exitWithError } from '../lib/settings'
import { loadOrCreateKeypair, loadPayerKeypair, solscanTxUrl } from '../lib/solana'

async function main() {
  if (!fs.existsSync(DEPLOYMENT_FILE)) {
    throw new Error(`${DEPLOYMENT_FILE} not found — run deploy/launch first.`)
  }
  const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_FILE, 'utf-8')) as {
    poolAddress: string
    baseMint: string
    hookProgramId: string
  }

  const connection = new Connection(DEVNET_RPC, 'confirmed')
  const client = new DynamicBondingCurveClient(connection, 'confirmed')
  // A fresh curve takes 27 buyers at 0.02305 SOL each, plus about 0.012 for the migration: 0.635 SOL
  const payer = await loadPayerKeypair(connection, 0.7, 0.66)
  const { keypair: verifier } = loadOrCreateKeypair(path.join(KEYS_DIR, 'verifier-keypair.json'))

  const pool = new PublicKey(deployment.poolAddress)
  const baseMint = new PublicKey(deployment.baseMint)
  const hookProgramId = new PublicKey(deployment.hookProgramId || DEFAULT_HOOK_PROGRAM_ID)

  const mintBefore = await getMint(connection, baseMint, 'confirmed', TOKEN_2022_PROGRAM_ID)
  console.log('\n=== Graduate Active Devnet Curve -> Meteora DAMM v2 ===')
  console.log(`DBC Pool    : ${pool.toBase58()}`)
  console.log(`Base Mint   : ${baseMint.toBase58()}`)
  console.log(`Hook BEFORE : ${getTransferHook(mintBefore)?.programId.toBase58() ?? 'none'}\n`)

  await fillCurveWithVerifiedBuyers({
    connection,
    client,
    funder: payer,
    verifier,
    pool,
    swapLamportsPerBuyer: 15_000_000, // at most 47.7M tokens, under the default 5% cap (50M)
    fundLamportsPerBuyer: 23_000_000, // the swap plus rent and fees; what is left over is lost
    hookProgramId,
  })

  const graduated = await graduatePoolToDammV2({ connection, client, payer, pool, baseMint })
  console.log('\n✓ Graduated to Meteora DAMM v2!')
  console.log(`  DAMM v2 Pool : ${graduated.dammPool.toBase58()}`)
  console.log(`  Hook AFTER   : ${graduated.hookProgramAfter} (cleared by the buy that filled the curve)`)
  console.log(`  Solscan Tx   : ${solscanTxUrl(graduated.signature)}\n`)
}

main().catch(exitWithError)
