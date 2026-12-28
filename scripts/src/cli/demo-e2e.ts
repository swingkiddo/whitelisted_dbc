import '../lib/env'
import { DynamicBondingCurveClient, SwapMode } from '@meteora-ag/dynamic-bonding-curve-sdk'
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  createTransferCheckedWithTransferHookInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint,
  getTransferHook,
  TOKEN_2022_PROGRAM_ID,
} from '@solana/spl-token'
import { Connection, Keypair, LAMPORTS_PER_SOL, Transaction } from '@solana/web3.js'
import BN from 'bn.js'
import fs from 'fs'
import path from 'path'
import {
  DEFAULT_HOOK_PROGRAM_ID,
  DEVNET_RPC,
  ROOT_DIR,
  TOKEN_DECIMALS,
  TOTAL_SUPPLY_RAW,
} from '../lib/constants'
import {
  createWhitelistedDbcPool,
  fillCurveWithVerifiedBuyers,
  graduatePoolToDammV2,
} from '../lib/dbc'
import { insertStampBeforeDbcSwap } from '../lib/hook'
import { exitWithError } from '../lib/settings'
import { loadPayerKeypair, sendTx, solscanTxUrl } from '../lib/solana'

async function expectCustomError(
  label: string,
  expectedCode: number,
  fn: () => Promise<string>,
): Promise<{ expectedCode: number; error: string }> {
  try {
    const sig = await fn()
    throw new Error(`Expected "${label}" to fail with Custom(${expectedCode}), got ${sig}`)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.startsWith('Expected "')) throw err
    const hex = `0x${expectedCode.toString(16)}`
    const matched = msg.includes(String(expectedCode)) || msg.toLowerCase().includes(hex)
    if (!matched) {
      throw new Error(`Expected Custom(${expectedCode})/${hex} for "${label}", got: ${msg}`)
    }
    console.log(`  ✓ Blocked as expected (${label}) [Custom(${expectedCode})]`)
    return { expectedCode, error: msg.slice(0, 260) }
  }
}

/**
 * Full Live Devnet E2E Proof against REAL Meteora DBC + REAL Meteora DAMM v2:
 *   1. Atomic `createPoolWithTransferHook` + `Initialize(hook)`
 *   2. Bot Buy without stamp -> Custom(7007) MissingBuyPass
 *   3. Forged stamp (wrong signer) -> Custom(7008) InvalidBuyPass
 *   4. Verified Buy with backend stamp -> Confirmed
 *   5. Oversized Buy > 35% cap -> Custom(7009) MaxBalanceExceeded
 *   6. P2P transfer while curve live -> Custom(7010) P2PDisabledOnCurve
 *   7. Permissionless Sell (zero backend) -> Confirmed (0% honeypot)
 *   8. Last buy fills the curve and clears the hook (`11111...1111`) -> Migrate to DAMM v2 -> Free P2P transfer succeeds!
 */
async function main() {
  const connection = new Connection(DEVNET_RPC, 'confirmed')
  const client = new DynamicBondingCurveClient(connection, 'confirmed')
  const payer = await loadPayerKeypair(connection, 0.35, 0.33)
  const verifier = Keypair.generate()
  const attacker = Keypair.generate()
  const maxWalletBalanceRaw = (TOTAL_SUPPLY_RAW * 35n) / 100n

  console.log('\n=== Whitelisted Meteora DBC — Live Devnet End-to-End Proof ===')
  console.log(`Hook Program   : ${DEFAULT_HOOK_PROGRAM_ID.toBase58()}`)
  console.log(`Payer/Creator  : ${payer.publicKey.toBase58()}`)
  console.log(`0-SOL Verifier : ${verifier.publicKey.toBase58()}`)

  const launched = await createWhitelistedDbcPool({
    connection,
    client,
    payer,
    verifierPubkey: verifier.publicKey,
    name: 'Whitelisted DBC Proof',
    symbol: 'WLDEMO',
    uri: 'https://meteora.ag',
    initialMarketCap: 0.12,
    migrationMarketCap: 0.48,
    maxWalletBalanceRaw,
  })
  const { poolAddress: pool, baseMint } = launched
  const mintBefore = await getMint(connection, baseMint, 'confirmed', TOKEN_2022_PROGRAM_ID)
  const hookBefore = getTransferHook(mintBefore)?.programId.toBase58() ?? null

  console.log(
    `\n[1/6] Launched pool ${pool.toBase58()} (graduates at ${(Number(launched.migrationQuoteThresholdLamports) / LAMPORTS_PER_SOL).toFixed(4)} SOL)`,
  )
  console.log(`  ✓ Hook BEFORE graduation: ${hookBefore}`)

  // 2. Negative buy checks (Bot Bypass + Forged Signer)
  console.log('\n[2/6] Verifying bot & forged-stamp rejections...')
  const botBuyWithoutStamp = await expectCustomError('Bot Buy without Stamp', 7007, async () => {
    const tx = await client.pool.swap2WithTransferHook({
      owner: payer.publicKey,
      pool,
      swapBaseForQuote: false,
      swapMode: SwapMode.ExactIn,
      amountIn: new BN(10_000_000),
      minimumAmountOut: new BN(0),
      referralTokenAccount: null,
    })
    return sendTx(connection, tx, [payer])
  })

  const forgedStampBuy = await expectCustomError('Forged Stamp (wrong signer)', 7008, async () => {
    const tx = await client.pool.swap2WithTransferHook({
      owner: payer.publicKey,
      pool,
      swapBaseForQuote: false,
      swapMode: SwapMode.ExactIn,
      amountIn: new BN(10_000_000),
      minimumAmountOut: new BN(0),
      referralTokenAccount: null,
    })
    insertStampBeforeDbcSwap(tx, attacker.publicKey, payer.publicKey)
    return sendTx(connection, tx, [payer, attacker])
  })

  // 3. Verified Buy + Max-Cap Rejection
  console.log('\n[3/6] Executing verified buy & checking wallet cap...')
  const buyTx = await client.pool.swap2WithTransferHook({
    owner: payer.publicKey,
    pool,
    swapBaseForQuote: false,
    swapMode: SwapMode.ExactIn,
    amountIn: new BN(15_000_000),
    minimumAmountOut: new BN(0),
    referralTokenAccount: null,
  })
  insertStampBeforeDbcSwap(buyTx, verifier.publicKey, payer.publicKey)
  const verifiedBuy = await sendTx(connection, buyTx, [payer, verifier])
  const payerAta = getAssociatedTokenAddressSync(baseMint, payer.publicKey, false, TOKEN_2022_PROGRAM_ID)
  const balAfterBuy = (await getAccount(connection, payerAta, 'confirmed', TOKEN_2022_PROGRAM_ID)).amount
  console.log(`  ✓ Verified Buy confirmed (${solscanTxUrl(verifiedBuy)})`)

  const exceedsCapBuy = await expectCustomError('Buy exceeding 35% cap', 7009, async () => {
    const tx = await client.pool.swap2WithTransferHook({
      owner: payer.publicKey,
      pool,
      swapBaseForQuote: false,
      swapMode: SwapMode.ExactIn,
      amountIn: new BN(120_000_000),
      minimumAmountOut: new BN(0),
      referralTokenAccount: null,
    })
    insertStampBeforeDbcSwap(tx, verifier.publicKey, payer.publicKey)
    return sendTx(connection, tx, [payer, verifier])
  })

  // 4. Live-curve P2P block + Permissionless Sell
  console.log('\n[4/6] Verifying live-curve P2P block & permissionless sell (0% honeypot)...')
  const recipient = Keypair.generate()
  const recipientAta = getAssociatedTokenAddressSync(baseMint, recipient.publicKey, false, TOKEN_2022_PROGRAM_ID)
  await sendTx(
    connection,
    new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(
        payer.publicKey,
        recipientAta,
        recipient.publicKey,
        baseMint,
        TOKEN_2022_PROGRAM_ID,
      ),
    ),
    [payer],
  )
  const p2pWhileCurveLive = await expectCustomError('P2P on live curve', 7010, async () => {
    const transferIx = await createTransferCheckedWithTransferHookInstruction(
      connection,
      payerAta,
      baseMint,
      recipientAta,
      payer.publicKey,
      1_000_000n,
      TOKEN_DECIMALS,
      [],
      'confirmed',
      TOKEN_2022_PROGRAM_ID,
    )
    return sendTx(connection, new Transaction().add(transferIx), [payer])
  })

  const sellTx = await client.pool.swap2WithTransferHook({
    owner: payer.publicKey,
    pool,
    swapBaseForQuote: true,
    swapMode: SwapMode.ExactIn,
    amountIn: new BN((balAfterBuy / 4n).toString()),
    minimumAmountOut: new BN(0),
    referralTokenAccount: null,
  })
  const permissionlessSell = await sendTx(connection, sellTx, [payer])
  console.log(`  ✓ Permissionless Sell confirmed (${solscanTxUrl(permissionlessSell)})`)

  // 5. Fill curve (Meteora DBC clears the Transfer Hook in the last buy) -> migrate -> verify
  console.log('\n[5/6] Filling curve & graduating to Meteora DAMM v2...')
  await fillCurveWithVerifiedBuyers({
    connection,
    client,
    funder: payer,
    verifier,
    pool,
    swapLamportsPerBuyer: 52_000_000,
    fundLamportsPerBuyer: 85_000_000,
    maxRounds: 10,
  })
  const graduated = await graduatePoolToDammV2({ connection, client, payer, pool, baseMint })
  console.log(`  ✓ Graduated! Hook AFTER: ${graduated.hookProgramAfter} (${solscanTxUrl(graduated.signature)})`)

  // 6. Post-graduation plain P2P transfer (zero stamp, zero hook)
  console.log('\n[6/6] Verifying post-graduation P2P transfer succeeds freely...')
  const postGraduationP2P = await sendTx(
    connection,
    new Transaction().add(
      createTransferCheckedInstruction(
        payerAta,
        baseMint,
        recipientAta,
        payer.publicKey,
        1_000_000n,
        TOKEN_DECIMALS,
        [],
        TOKEN_2022_PROGRAM_ID,
      ),
    ),
    [payer],
  )
  console.log(`  ✓ Post-Graduation P2P confirmed (${solscanTxUrl(postGraduationP2P)})`)

  const proof = {
    network: 'devnet',
    verifiedAt: new Date().toISOString(),
    hookProgramId: DEFAULT_HOOK_PROGRAM_ID.toBase58(),
    verifierPubkey: verifier.publicKey.toBase58(),
    configAddress: launched.configAddress.toBase58(),
    dbcPool: pool.toBase58(),
    baseMint: baseMint.toBase58(),
    dammV2Pool: graduated.dammPool.toBase58(),
    guardStatePda: launched.guardStatePda.toBase58(),
    extraMetasPda: launched.extraMetasPda.toBase58(),
    hookBeforeGraduation: hookBefore,
    hookAfterGraduation: graduated.hookProgramAfter,
    transactions: {
      createConfig: launched.createConfigSig,
      createPoolAndHook: launched.createPoolAndHookSig,
      verifiedBuy,
      permissionlessSell,
      migrateToDammV2: graduated.signature,
      postGraduationP2P,
    },
    expectedRejections: {
      botBuyWithoutStamp,
      forgedStampBuy,
      exceedsCapBuy,
      p2pWhileCurveLive,
    },
  }

  const outPath = path.join(ROOT_DIR, 'article/visuals/devnet-proof.json')
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(proof, null, 2) + '\n')
  console.log(`\n✓ ALL LIVE DEVNET PROOFS PASSED! Saved ${outPath}\n`)
}

main().catch(exitWithError)
