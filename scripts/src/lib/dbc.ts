import {
  ActivationType,
  BaseFeeMode,
  buildCurveWithMarketCap,
  CollectFeeMode,
  DAMM_V2_MIGRATION_FEE_ADDRESS,
  DammV2DynamicFeeMode,
  deriveDammV2PoolAddress,
  deriveDbcPoolAddress,
  deriveDbcTokenVaultAddress,
  type DynamicBondingCurveClient,
  MigratedCollectFeeMode,
  MigrationFeeOption,
  MigrationOption,
  SwapMode,
  TokenAuthorityOption,
  TokenDecimal,
  TokenType,
} from '@meteora-ag/dynamic-bonding-curve-sdk'
import { getMint, getTransferHook, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token'
import {
  type Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
} from '@solana/web3.js'
import BN from 'bn.js'
import { DEFAULT_HOOK_PROGRAM_ID, TOTAL_SUPPLY_UI, WSOL_MINT } from './constants'
import {
  buildInitializeHookIx,
  deriveExtraMetasPda,
  deriveGuardStatePda,
  insertStampBeforeDbcSwap,
} from './hook'
import { sendTx, sleep } from './solana'

/** Compact 4x Token-2022 bonding curve graduating to Meteora DAMM v2 (fast & cheap on Devnet). */
export function buildDemoCurveConfig(initialMarketCap = 0.3, migrationMarketCap = 1.2) {
  return buildCurveWithMarketCap({
    token: {
      tokenType: TokenType.Token2022,
      tokenBaseDecimal: TokenDecimal.SIX,
      tokenQuoteDecimal: TokenDecimal.NINE,
      tokenAuthorityOption: TokenAuthorityOption.Immutable,
      totalTokenSupply: TOTAL_SUPPLY_UI,
      leftover: 0,
    },
    fee: {
      baseFeeParams: {
        baseFeeMode: BaseFeeMode.FeeSchedulerExponential,
        feeSchedulerParam: {
          startingFeeBps: 100,
          endingFeeBps: 100,
          numberOfPeriod: 0,
          totalDuration: 0,
        },
      },
      dynamicFeeEnabled: true,
      collectFeeMode: CollectFeeMode.QuoteToken,
      creatorTradingFeePercentage: 50,
      poolCreationFee: 0,
      enableFirstSwapWithMinFee: false,
    },
    migration: {
      migrationOption: MigrationOption.MET_DAMM_V2,
      migrationFeeOption: MigrationFeeOption.Customizable,
      migrationFee: { feePercentage: 0, creatorFeePercentage: 0 },
      migratedPoolFee: {
        collectFeeMode: MigratedCollectFeeMode.QuoteToken,
        dynamicFee: DammV2DynamicFeeMode.Enabled,
        poolFeeBps: 100,
      },
    },
    liquidityDistribution: {
      partnerPermanentLockedLiquidityPercentage: 50,
      partnerLiquidityPercentage: 0,
      creatorPermanentLockedLiquidityPercentage: 50,
      creatorLiquidityPercentage: 0,
    },
    lockedVesting: {
      totalLockedVestingAmount: 0,
      numberOfVestingPeriod: 0,
      cliffUnlockAmount: 0,
      totalVestingDuration: 0,
      cliffDurationFromMigrationTime: 0,
    },
    activationType: ActivationType.Timestamp,
    initialMarketCap,
    migrationMarketCap,
  })
}

export interface CreatedWhitelistedPool {
  configAddress: PublicKey
  poolAddress: PublicKey
  baseMint: PublicKey
  baseVault: PublicKey
  guardStatePda: PublicKey
  extraMetasPda: PublicKey
  migrationQuoteThresholdLamports: bigint
  createConfigSig: string
  createPoolAndHookSig: string
}

/**
 * Shared 2-tx deployer:
 *   1. `createConfigWithTransferHook`
 *   2. Atomic `createPoolWithTransferHook` + `Initialize(whitelisted-dbc-hook)`
 */
export async function createWhitelistedDbcPool(params: {
  connection: Connection
  client: DynamicBondingCurveClient
  payer: Keypair
  verifierPubkey: PublicKey
  name: string
  symbol: string
  uri: string
  initialMarketCap: number
  migrationMarketCap: number
  maxWalletBalanceRaw: bigint
  hookProgramId?: PublicKey
}): Promise<CreatedWhitelistedPool> {
  const hookProgramId = params.hookProgramId ?? DEFAULT_HOOK_PROGRAM_ID
  const curveConfig = buildDemoCurveConfig(params.initialMarketCap, params.migrationMarketCap)
  const thresholdLamports = BigInt(curveConfig.migrationQuoteThreshold.toString())

  const configKp = Keypair.generate()
  const configTx = await params.client.partner.createConfigWithTransferHook({
    config: configKp.publicKey,
    feeClaimer: params.payer.publicKey,
    leftoverReceiver: params.payer.publicKey,
    payer: params.payer.publicKey,
    quoteMint: WSOL_MINT,
    transferHookProgram: hookProgramId,
    ...curveConfig,
  })
  const createConfigSig = await sendTx(params.connection, configTx, [params.payer, configKp])

  const baseMintKp = Keypair.generate()
  const poolAddress = deriveDbcPoolAddress(WSOL_MINT, baseMintKp.publicKey, configKp.publicKey)
  const baseVault = deriveDbcTokenVaultAddress(poolAddress, baseMintKp.publicKey)

  const poolTx = await params.client.creator.createPoolWithTransferHook({
    name: params.name,
    symbol: params.symbol,
    uri: params.uri,
    payer: params.payer.publicKey,
    poolCreator: params.payer.publicKey,
    config: configKp.publicKey,
    baseMint: baseMintKp.publicKey,
    transferHookProgram: hookProgramId,
  })
  poolTx.add(
    buildInitializeHookIx({
      payer: params.payer.publicKey,
      mint: baseMintKp.publicKey,
      dbcPool: poolAddress,
      baseVault,
      verifier: params.verifierPubkey,
      maxWalletBalanceRaw: params.maxWalletBalanceRaw,
      programId: hookProgramId,
    }),
  )
  const createPoolAndHookSig = await sendTx(
    params.connection,
    poolTx,
    [params.payer, baseMintKp],
    550_000,
  )

  return {
    configAddress: configKp.publicKey,
    poolAddress,
    baseMint: baseMintKp.publicKey,
    baseVault,
    guardStatePda: deriveGuardStatePda(baseMintKp.publicKey, hookProgramId),
    extraMetasPda: deriveExtraMetasPda(baseMintKp.publicKey, hookProgramId),
    migrationQuoteThresholdLamports: thresholdLamports,
    createConfigSig,
    createPoolAndHookSig,
  }
}

/** Completes a Devnet bonding curve to 100% using fresh stamped buyers under the wallet cap. */
export async function fillCurveWithVerifiedBuyers(params: {
  connection: Connection
  client: DynamicBondingCurveClient
  funder: Keypair
  verifier: Keypair
  pool: PublicKey
  swapLamportsPerBuyer: number
  fundLamportsPerBuyer: number
  maxRounds?: number
  hookProgramId?: PublicKey
}): Promise<number> {
  const maxRounds = params.maxRounds ?? 35
  const hookProgramId = params.hookProgramId ?? DEFAULT_HOOK_PROGRAM_ID
  let round = 0

  while (true) {
    await sleep(1200)
    const progress = await params.client.state.getPoolQuoteTokenCurveProgress(params.pool)
    if (progress >= 1) return round

    round++
    if (round > maxRounds) {
      throw new Error(`Safety stop: exceeded ${maxRounds} curve fill rounds`)
    }

    const buyer = Keypair.generate()
    await sendTx(
      params.connection,
      new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: params.funder.publicKey,
          toPubkey: buyer.publicKey,
          lamports: params.fundLamportsPerBuyer,
        }),
      ),
      [params.funder],
    )

    await sleep(1000)
    const buyTx = await params.client.pool.swap2WithTransferHook({
      owner: buyer.publicKey,
      pool: params.pool,
      swapBaseForQuote: false,
      swapMode: SwapMode.PartialFill,
      amountIn: new BN(params.swapLamportsPerBuyer),
      minimumAmountOut: new BN(0),
      referralTokenAccount: null,
    })
    insertStampBeforeDbcSwap(buyTx, params.verifier.publicKey, buyer.publicKey, hookProgramId)
    await sendTx(params.connection, buyTx, [buyer, params.verifier])

    await sleep(1000)
    const updated = await params.client.state.getPoolQuoteTokenCurveProgress(params.pool)
    console.log(`  buy #${round}: curve progress = ${(Math.min(1, updated) * 100).toFixed(1)}%`)
  }
}

/** Migrates a full DBC curve to Meteora DAMM v2 and checks that the last buy cleared the Transfer Hook. */
export async function graduatePoolToDammV2(params: {
  connection: Connection
  client: DynamicBondingCurveClient
  payer: Keypair
  pool: PublicKey
  baseMint: PublicKey
}): Promise<{
  signature: string
  dammPool: PublicKey
  hookProgramAfter: string
}> {
  const dammConfig = DAMM_V2_MIGRATION_FEE_ADDRESS[MigrationFeeOption.Customizable]
  const { transaction, firstPositionNftKeypair, secondPositionNftKeypair } =
    await params.client.migration.migrateToDammV2({
      pool: params.pool,
      dammConfig,
      payer: params.payer.publicKey,
    })

  const signers = [params.payer, firstPositionNftKeypair]
  const needsSecondPosition = transaction.instructions.some((ix) =>
    ix.keys.some((key) => key.isSigner && key.pubkey.equals(secondPositionNftKeypair.publicKey)),
  )
  if (needsSecondPosition) signers.push(secondPositionNftKeypair)

  const signature = await sendTx(params.connection, transaction, signers, 600_000)

  const mintAfter = await getMint(
    params.connection,
    params.baseMint,
    'confirmed',
    TOKEN_2022_PROGRAM_ID,
  )
  const hookAfter = getTransferHook(mintAfter)
  const hookProgramAfter = hookAfter?.programId.toBase58() ?? 'null'
  if (hookAfter && !hookAfter.programId.equals(PublicKey.default)) {
    throw new Error(`Expected the Transfer Hook to be cleared by now, got ${hookProgramAfter}`)
  }

  return {
    signature,
    dammPool: deriveDammV2PoolAddress(dammConfig, params.baseMint, WSOL_MINT),
    hookProgramAfter,
  }
}
