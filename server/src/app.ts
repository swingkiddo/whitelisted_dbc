import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { ServerConfig } from './config.js'
import { validateAndCosignBuyTx } from './solana/cosigner.js'
import { isValidSolanaPubkey } from './solana/verifier.js'
import type { WhitelistStore } from './whitelist.js'

export interface AppDeps {
  readonly config: ServerConfig
  readonly whitelist: WhitelistStore
}

/** Pure, testable Hono app factory decoupled from process env and TCP socket binding. */
export function createApp({ config, whitelist }: AppDeps): Hono {
  const app = new Hono()
  app.use('*', cors())

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      verifier: config.verifier?.publicKey ?? null,
      hookProgramId: config.hookProgramId,
      dbcPool: config.dbcPool,
      baseMint: config.baseMint,
      whitelistCount: whitelist.size(),
      demoMode: config.demoMode,
    }),
  )

  app.get('/api/config', (c) =>
    c.json({
      rpcUrl: config.rpcUrl,
      verifier: config.verifier?.publicKey ?? null,
      hookProgramId: config.hookProgramId,
      dbcPool: config.dbcPool,
      baseMint: config.baseMint,
      tokenSymbol: config.tokenSymbol,
      demoMode: config.demoMode,
    }),
  )

  app.get('/api/whitelist', (c) => c.json({ wallets: whitelist.list() }))

  app.get('/api/whitelist/:wallet', (c) => {
    const wallet = c.req.param('wallet')
    if (!isValidSolanaPubkey(wallet)) {
      return c.json({ error: 'invalid_wallet' }, 400)
    }
    return c.json({ wallet, whitelisted: whitelist.has(wallet) })
  })

  app.post('/api/whitelist', async (c) => {
    if (!config.demoMode) {
      return c.json({ error: 'demo_mode_disabled' }, 403)
    }
    const body = (await c.req.json().catch(() => null)) as { wallet?: unknown } | null
    const wallet = typeof body?.wallet === 'string' ? body.wallet.trim() : ''
    if (!isValidSolanaPubkey(wallet)) {
      return c.json({ error: 'invalid_wallet' }, 400)
    }
    whitelist.add(wallet)
    return c.json({ wallet, whitelisted: true, total: whitelist.size() })
  })

  app.delete('/api/whitelist/:wallet', (c) => {
    if (!config.demoMode) {
      return c.json({ error: 'demo_mode_disabled' }, 403)
    }
    const wallet = c.req.param('wallet').trim()
    if (!isValidSolanaPubkey(wallet)) {
      return c.json({ error: 'invalid_wallet' }, 400)
    }
    whitelist.remove(wallet)
    return c.json({ wallet, whitelisted: false, total: whitelist.size() })
  })

  app.post('/api/buy-pass', async (c) => {
    if (!config.verifier || !config.hookProgramId) {
      return c.json(
        { error: 'server_not_configured', hint: 'Run `npm run launch:devnet` first.' },
        503,
      )
    }

    // Sent by the page, so nothing in it is trusted yet.
    type Body = { wallet?: unknown; serializedTxBase64?: unknown } | null
    const body = (await c.req.json().catch(() => null)) as Body

    const wallet = typeof body?.wallet === 'string' ? body.wallet.trim() : ''
    const serializedTxBase64 =
      typeof body?.serializedTxBase64 === 'string' ? body.serializedTxBase64.trim() : ''

    if (!isValidSolanaPubkey(wallet) || serializedTxBase64.length === 0) {
      return c.json({ error: 'invalid_request' }, 400)
    }

    if (!whitelist.has(wallet)) {
      return c.json(
        {
          error: 'wallet_not_whitelisted',
          message: 'This wallet is not on the whitelist.',
        },
        403,
      )
    }

    const result = validateAndCosignBuyTx({
      wallet,
      serializedTxBase64,
      signer: config.verifier,
      hookProgramId: config.hookProgramId,
      expectedDbcPool: config.dbcPool,
    })

    if (!result.ok) {
      return c.json({ error: result.error }, 400)
    }

    return c.json({
      signedTxBase64: result.signedTxBase64,
      verifier: result.verifier,
    })
  })

  return app
}
