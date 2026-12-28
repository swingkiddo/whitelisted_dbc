import { useState } from 'react'
import { shortAddress } from '../lib/format'

/** The full address where it fits on one line, else a short one that opens to the full value. */
export function WalletAddress({ address }: { address: string }) {
  const [open, setOpen] = useState(false)

  return (
    // 44 characters are 26.4em wide. 228px is what the fullest row needs next to them.
    <span className="flex font-mono @min-[600px]:text-[min(20px,calc((100cqw-228px)/26.4))]">
      <span className="hidden @min-[600px]:inline">{address}</span>
      <button
        type="button"
        aria-expanded={open}
        aria-label={`Wallet ${address}`}
        onClick={() => setOpen(!open)}
        className="min-h-11 text-left break-all lg:min-h-0 focus-visible:outline-current @min-[600px]:hidden"
      >
        {open ? address : shortAddress(address)}
      </button>
    </span>
  )
}
