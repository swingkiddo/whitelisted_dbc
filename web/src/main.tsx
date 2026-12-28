import '@solana/wallet-adapter-react-ui/styles.css'
import './index.css'

import type { Adapter } from '@solana/wallet-adapter-base'
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react'
import { WalletModalProvider } from '@solana/wallet-adapter-react-ui'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

const RPC_URL = import.meta.env.VITE_RPC_URL || 'https://api.devnet.solana.com'

/** Empty on purpose: browser wallets announce themselves through the Wallet Standard. */
const WALLETS: Adapter[] = []

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={WALLETS} autoConnect>
        <WalletModalProvider>
          <App />
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  </StrictMode>,
)
