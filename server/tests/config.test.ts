import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyEnvFiles, loadServerConfig } from '../src/config.js'
import { makePubkey } from './helpers.js'

describe('settings from the root .env and the launch file', () => {
  const launchWallet = makePubkey(1)
  const walletA = makePubkey(2)
  const walletB = makePubkey(3)
  const pool = makePubkey(4)
  const launchLines = [`DBC_POOL=${pool}`, `WHITELIST_WALLETS=${launchWallet}`, 'DEMO_MODE=true']
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wldbc-config-'))
  })
  afterEach(() => {
    vi.restoreAllMocks()
    fs.rmSync(dir, { recursive: true })
  })

  /** `root` is null when there is no .env at the repo root. */
  const load = (root: string[] | null, launch = launchLines, env: NodeJS.ProcessEnv = {}) => {
    const rootFile = path.join(dir, 'root.env')
    const launchFile = path.join(dir, 'server.env')
    if (root) fs.writeFileSync(rootFile, root.join('\n'))
    fs.writeFileSync(launchFile, launch.join('\n'))
    applyEnvFiles({ rootFile, launchFile, env })
    return loadServerConfig(env)
  }

  it('uses the launch file alone when there is no .env', () => {
    const config = load(null)
    expect(config).toMatchObject({ dbcPool: pool, initialWhitelist: [launchWallet], demoMode: true })
    expect(config.tokenSymbol).toBeNull()
  })

  it('uses the launch file when .env leaves both settings out', () => {
    expect(load(['TOKEN_NAME=My Token', 'DEMO_MODE='])).toMatchObject({
      initialWhitelist: [launchWallet],
      demoMode: true,
    })
  })

  it('takes the list and the demo mode from .env over the launch file', () => {
    const config = load([`WHITELIST_WALLETS=${walletA}, ${walletB},`, 'DEMO_MODE=false'])
    expect(config).toMatchObject({ initialWhitelist: [walletA, walletB], demoMode: false })
  })

  it('treats an empty WHITELIST_WALLETS as nobody', () => {
    expect(load(['WHITELIST_WALLETS=']).initialWhitelist).toEqual([])
  })

  it('lets real environment variables win over both files', () => {
    const env = { WHITELIST_WALLETS: walletB, DEMO_MODE: 'true' }
    const config = load([`WHITELIST_WALLETS=${walletA}`, 'DEMO_MODE=false'], launchLines, env)
    expect(config).toMatchObject({ initialWhitelist: [walletB], demoMode: true })
  })

  it('keeps an empty DEMO_MODE in the launch file off, as before', () => {
    expect(load(null, ['DEMO_MODE=']).demoMode).toBe(false)
  })

  it('takes the symbol of the launched token, not one edited in .env later', () => {
    const config = load(['TOKEN_SYMBOL=NEW'], [...launchLines, "TOKEN_SYMBOL='$MY #1'"])
    expect(config.tokenSymbol).toBe('$MY #1')
  })

  it('skips an invalid wallet and says which one', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(load([`WHITELIST_WALLETS=oops,${walletA}`]).initialWhitelist).toEqual([walletA])
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0][0]).toContain('"oops"')
  })
})
