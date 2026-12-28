import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import type { ServerConfig } from '../src/config.js'
import { PROTOCOL_IDS } from '../src/constants.js'
import { loadVerifierSigner } from '../src/solana/verifier.js'
import { InMemoryWhitelistStore } from '../src/whitelist.js'
import { buildUnsignedLegacyTx, makePubkey, makeStampData } from './helpers.js'

describe('HTTP API routes', () => {
  const verifierKp = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(99))
  const verifier = loadVerifierSigner(bs58.encode(verifierKp.secretKey))
  const hookProgramId = '5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX'
  const dbcPool = makePubkey(5)
  const baseMint = makePubkey(6)
  const buyer = makePubkey(7)

  const makeConfig = (demoMode = true, tokenSymbol: string | null = null): ServerConfig => ({
    port: 4381,
    rpcUrl: 'https://api.devnet.solana.com',
    hookProgramId,
    dbcPool,
    baseMint,
    tokenSymbol,
    verifier,
    initialWhitelist: [],
    demoMode,
  })

  const addWallet = (app: ReturnType<typeof createApp>, body: string) =>
    app.request('/api/whitelist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })

  const removeWallet = (app: ReturnType<typeof createApp>, wallet: string) =>
    app.request(`/api/whitelist/${wallet}`, { method: 'DELETE' })

  const listWallets = async (app: ReturnType<typeof createApp>) =>
    (await app.request('/api/whitelist')).json()

  it.each(['MYT', null])('returns the token symbol from /api/config (%s)', async (tokenSymbol) => {
    const app = createApp({
      config: makeConfig(true, tokenSymbol),
      whitelist: new InMemoryWhitelistStore(),
    })
    const body = await (await app.request('/api/config')).json()
    expect(body).toMatchObject({ tokenSymbol, dbcPool, baseMint, demoMode: true })
  })

  it('rejects non-whitelisted buyer with 403, then co-signs once the wallet is added', async () => {
    const app = createApp({
      config: makeConfig(true),
      whitelist: new InMemoryWhitelistStore(),
    })

    const serializedTxBase64 = buildUnsignedLegacyTx({
      signers: [buyer, verifier.publicKey],
      instructions: [
        { programId: hookProgramId, accounts: [verifier.publicKey], data: makeStampData(buyer) },
        { programId: PROTOCOL_IDS.meteoraDbc, accounts: [dbcPool, buyer], data: new Uint8Array([1]) },
      ],
    })

    // 1. Not whitelisted -> HTTP 403
    const denied = await app.request('/api/buy-pass', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet: buyer, serializedTxBase64 }),
    })
    expect(denied.status).toBe(403)
    expect(await denied.json()).toEqual({
      error: 'wallet_not_whitelisted',
      message: 'This wallet is not on the whitelist.',
    })

    // 2. Add -> whitelisted: true
    const added = await addWallet(app, JSON.stringify({ wallet: buyer }))
    expect(added.status).toBe(200)
    expect(await added.json()).toEqual({ wallet: buyer, whitelisted: true, total: 1 })

    // 3. Now whitelisted -> HTTP 200 with co-signed transaction
    const approved = await app.request('/api/buy-pass', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet: buyer, serializedTxBase64 }),
    })
    expect(approved.status).toBe(200)
    const body = (await approved.json()) as { signedTxBase64: string; verifier: string }
    expect(body.verifier).toBe(verifier.publicKey)
    expect(body.signedTxBase64.length).toBeGreaterThan(0)
  })

  it('adds wallets in insertion order, and adding a listed wallet changes nothing', async () => {
    const app = createApp({
      config: makeConfig(true),
      whitelist: new InMemoryWhitelistStore(),
    })
    const wallets = [makePubkey(12), makePubkey(10), makePubkey(11)]

    for (const [i, wallet] of wallets.entries()) {
      const res = await addWallet(app, JSON.stringify({ wallet }))
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ wallet, whitelisted: true, total: i + 1 })
    }
    expect(await listWallets(app)).toEqual({ wallets })

    const again = await addWallet(app, JSON.stringify({ wallet: wallets[0] }))
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual({ wallet: wallets[0], whitelisted: true, total: 3 })
    expect(await listWallets(app)).toEqual({ wallets })
  })

  it('removes a listed wallet, and removing an absent wallet changes nothing', async () => {
    const other = makePubkey(8)
    const app = createApp({
      config: makeConfig(true),
      whitelist: new InMemoryWhitelistStore([buyer, other]),
    })

    // Second pass removes a wallet that is no longer listed
    for (let i = 0; i < 2; i++) {
      const res = await removeWallet(app, buyer)
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ wallet: buyer, whitelisted: false, total: 1 })
      expect(await listWallets(app)).toEqual({ wallets: [other] })
    }

    const status = await app.request(`/api/whitelist/${buyer}`)
    expect(await status.json()).toEqual({ wallet: buyer, whitelisted: false })
  })

  it('rejects a missing or malformed wallet with 400 on add and remove', async () => {
    const app = createApp({
      config: makeConfig(true),
      whitelist: new InMemoryWhitelistStore([buyer]),
    })

    const badBodies = ['', 'not json', 'null', '{}', '{"wallet":123}', '{"wallet":"not-a-wallet"}']
    for (const body of badBodies) {
      const res = await addWallet(app, body)
      expect(res.status, body).toBe(400)
      expect(await res.json()).toEqual({ error: 'invalid_wallet' })
    }

    const res = await removeWallet(app, 'not-a-wallet')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'invalid_wallet' })

    expect(await listWallets(app)).toEqual({ wallets: [buyer] })
  })

  it('disables add and remove when DEMO_MODE=false, before validating the wallet', async () => {
    const app = createApp({
      config: makeConfig(false),
      whitelist: new InMemoryWhitelistStore([buyer]),
    })

    const responses = [
      await addWallet(app, JSON.stringify({ wallet: makePubkey(8) })),
      await addWallet(app, '{}'),
      await removeWallet(app, buyer),
      await removeWallet(app, 'not-a-wallet'),
    ]
    for (const res of responses) {
      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ error: 'demo_mode_disabled' })
    }
    expect(await listWallets(app)).toEqual({ wallets: [buyer] })
  })
})
