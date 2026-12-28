import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyEnvFiles, loadServerConfig } from '../src/config.js'
import { makePubkey } from './helpers.js'

describe('settings from the root .env and the launch file', () => {
  const pool = makePubkey(4)
  const launchLines = [`DBC_POOL=${pool}`, 'DEMO_MODE=true']
  let dir: string

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wldbc-config-'))
  })
  afterEach(() => {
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
    expect(config).toMatchObject({ dbcPool: pool, demoMode: true })
    expect(config.tokenSymbol).toBeNull()
  })

  it('uses the launch file when .env leaves DEMO_MODE empty', () => {
    expect(load(['TOKEN_NAME=My Token', 'DEMO_MODE=']).demoMode).toBe(true)
  })

  it('takes the demo mode from .env over the launch file', () => {
    expect(load(['DEMO_MODE=false']).demoMode).toBe(false)
  })

  it('lets real environment variables win over both files', () => {
    expect(load(['DEMO_MODE=false'], launchLines, { DEMO_MODE: 'true' }).demoMode).toBe(true)
  })

  it('keeps an empty DEMO_MODE in the launch file off, as before', () => {
    expect(load(null, ['DEMO_MODE=']).demoMode).toBe(false)
  })

  it('takes the symbol of the launched token, not one edited in .env later', () => {
    const config = load(['TOKEN_SYMBOL=NEW'], [...launchLines, "TOKEN_SYMBOL='$MY #1'"])
    expect(config.tokenSymbol).toBe('$MY #1')
  })

  it('ignores a WHITELIST_WALLETS line left by an older launch', () => {
    const leftover = `WHITELIST_WALLETS=${makePubkey(1)}`
    const config = load([leftover], [...launchLines, leftover])
    expect(config).toEqual(load([]))
    expect(config).toMatchObject({ dbcPool: pool, demoMode: true })
    expect(Object.keys(config).filter((key) => /whitelist/i.test(key))).toEqual([])
  })
})
