import { serve } from '@hono/node-server'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import { applyEnvFiles, loadServerConfig } from './config.js'
import { InMemoryWhitelistStore } from './whitelist.js'

applyEnvFiles({
  rootFile: fileURLToPath(new URL('../../.env', import.meta.url)),
  launchFile: process.env.ENV_FILE?.trim() || '.env',
})

const config = loadServerConfig()
const whitelist = new InMemoryWhitelistStore(config.initialWhitelist)
const app = createApp({ config, whitelist })

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`\n[whitelisted-dbc-server] listening on http://localhost:${info.port}`)
  console.log(`  Hook Program : ${config.hookProgramId ?? '(not set)'}`)
  console.log(`  DBC Pool     : ${config.dbcPool ?? '(not set)'}`)
  console.log(`  Verifier Key : ${config.verifier?.publicKey ?? '(not set)'} (0 SOL hot signer)`)
  console.log(`  Whitelist    : ${whitelist.size()} wallet(s)`)
  console.log(`  Demo mode    : ${config.demoMode ? 'ENABLED' : 'disabled'}\n`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
  })
}
