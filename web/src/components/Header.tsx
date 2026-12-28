import { useWallet } from '@solana/wallet-adapter-react'
import { useWalletModal } from '@solana/wallet-adapter-react-ui'
import { shortAddress } from '../lib/format'
import { textLink } from './styles'

export function Header() {
  const { publicKey, connecting, disconnect } = useWallet()
  const { setVisible } = useWalletModal()
  const address = publicKey?.toBase58()

  return (
    <header className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 px-5 py-1.5 text-base whitespace-nowrap sm:text-[17px] lg:min-h-21 lg:px-10 short:lg:min-h-16">
      <p className="leading-tight">
        <span className="block font-bold sm:mr-3 sm:inline">Whitelisted DBC</span>
        <span className="text-muted">Solana devnet</span>
      </p>
      {address ? (
        <p className="flex items-baseline gap-3 sm:gap-5">
          <span className="font-mono text-[14px] sm:text-[15px]" title={address}>
            {shortAddress(address)}
          </span>
          <button
            type="button"
            className={`${textLink} min-h-11`}
            onClick={() => void disconnect()}
          >
            Disconnect
          </button>
        </p>
      ) : (
        <button
          type="button"
          className={`${textLink} min-h-11 disabled:text-muted`}
          disabled={connecting}
          onClick={() => setVisible(true)}
        >
          {connecting ? 'Connecting…' : 'Connect wallet'}
        </button>
      )}
    </header>
  )
}
