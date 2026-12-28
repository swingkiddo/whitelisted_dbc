import { useCallback, useEffect, useRef, useState } from 'react'
import { addToWhitelist, fetchConfig, fetchWhitelist, removeFromWhitelist } from '../lib/api'
import type { AppConfig } from '../types'

const POLL_MS = 5_000

/** Written by `npm run launch:devnet`. Lets the page show the cap while the server is down. */
const env = import.meta.env
const ENV_CONFIG: AppConfig = {
  verifier: null,
  hookProgramId: env.VITE_HOOK_PROGRAM_ID || null,
  dbcPool: env.VITE_DBC_POOL?.startsWith('REPLACE_') ? null : env.VITE_DBC_POOL || null,
  baseMint: env.VITE_BASE_MINT?.startsWith('REPLACE_') ? null : env.VITE_BASE_MINT || null,
  tokenSymbol: env.VITE_TOKEN_SYMBOL || null,
  demoMode: false,
}

/** Keeps the previous object when nothing changed, so polling does not re-render the page. */
function keepIfEqual<T>(next: T) {
  return (prev: T | null) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next)
}

/** The whitelist and the pool addresses, both held by the server in `server/`. */
export function useWhitelistServer() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [wallets, setWallets] = useState<readonly string[] | null>(null)
  const [down, setDown] = useState(false)
  const edits = useRef(0)

  const refresh = useCallback(async () => {
    const editsBefore = edits.current
    try {
      const [nextConfig, nextWallets] = await Promise.all([fetchConfig(), fetchWhitelist()])
      setDown(false)
      setConfig(keepIfEqual<AppConfig>(nextConfig))
      // Drop a list that was read before an add or remove finished.
      if (edits.current === editsBefore) setWallets(keepIfEqual<readonly string[]>(nextWallets))
    } catch {
      setDown(true)
      setConfig((prev) => prev ?? ENV_CONFIG)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])

  const edit = useCallback(async (request: Promise<void>) => {
    try {
      await request
    } finally {
      edits.current++
      await refresh()
    }
  }, [refresh])

  const add = useCallback((wallet: string) => edit(addToWhitelist(wallet)), [edit])
  const remove = useCallback((wallet: string) => edit(removeFromWhitelist(wallet)), [edit])

  return { config, wallets, down, add, remove, refresh }
}
