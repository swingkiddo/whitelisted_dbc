import { useWallet } from '@solana/wallet-adapter-react'
import { useCallback } from 'react'
import { BuyPanel } from './components/BuyPanel'
import { Footer } from './components/Footer'
import { Header } from './components/Header'
import { WalletCap } from './components/WalletCap'
import { Whitelist } from './components/Whitelist'
import { useBuy } from './hooks/useBuy'
import { usePool } from './hooks/usePool'
import { useWhitelistServer } from './hooks/useWhitelistServer'
import { DEFAULT_TOKEN_SYMBOL, HOOK_ERROR } from './lib/constants'

export default function App() {
  const wallet = useWallet().publicKey?.toBase58() ?? null
  const server = useWhitelistServer()
  const { pool, status, refresh: refreshPool } = usePool(server.config)
  const tokenSymbol = server.config?.tokenSymbol || DEFAULT_TOKEN_SYMBOL

  const refreshAll = useCallback(() => {
    void refreshPool()
    void server.refresh()
  }, [refreshPool, server.refresh])
  const { phase, result, buy, clearResult } = useBuy(server.config, refreshAll)

  // Adding or removing your own wallet makes the last result out of date.
  const editList = (edit: (wallet: string) => Promise<void>) => async (target: string) => {
    await edit(target)
    if (target === wallet) clearResult()
  }

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:min-h-[640px]">
      <Header />
      <main className="flex-1 px-5 lg:grid lg:min-h-0 lg:grid-cols-[minmax(0,49fr)_minmax(0,80fr)] lg:grid-rows-[minmax(0,1fr)_auto] lg:gap-x-10 lg:px-10 xl:gap-x-18">
        <BuyPanel
          serverDown={server.down}
          poolStatus={status}
          curveFilled={pool?.hookActive === false}
          walletCap={pool?.walletCap ?? 0}
          tokenSymbol={tokenSymbol}
          phase={phase}
          result={result}
          onBuy={buy}
          onAmountChange={clearResult}
        />
        <Whitelist
          wallets={server.wallets}
          you={wallet}
          serverDown={server.down}
          editable={server.config?.demoMode ?? false}
          onAdd={editList(server.add)}
          onRemove={editList(server.remove)}
        />
        <WalletCap
          pool={pool}
          tokenSymbol={tokenSymbol}
          connected={wallet !== null}
          exceeded={result?.kind === 'rejected' && result.code === HOOK_ERROR.maxBalanceExceeded}
        />
      </main>
      <Footer config={server.config} />
    </div>
  )
}
