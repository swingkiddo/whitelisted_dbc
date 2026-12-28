import { useWallet } from '@solana/wallet-adapter-react'
import { useWalletModal } from '@solana/wallet-adapter-react-ui'
import { type FormEvent, type ReactNode, useState } from 'react'
import type { PoolStatus } from '../hooks/usePool'
import { HOOK_ERROR } from '../lib/constants'
import { formatSol, formatTokens, solscan } from '../lib/format'
import type { BuyPhase, BuyResult } from '../types'
import { textLink } from './styles'

const AMOUNTS = ['0.005', '0.1'] as const

const BUSY_LABEL: Record<Exclude<BuyPhase, 'idle'>, string> = {
  checking: 'Checking…',
  signing: 'Approve in your wallet',
  confirming: 'Confirming…',
}

interface BuyPanelProps {
  serverDown: boolean
  poolStatus: PoolStatus
  curveFilled: boolean
  walletCap: number
  tokenSymbol: string
  phase: BuyPhase
  result: BuyResult | null
  onBuy: (amountSol: number) => void
  onAmountChange: () => void
}

export function BuyPanel(props: BuyPanelProps) {
  const { serverDown, poolStatus, curveFilled, walletCap, tokenSymbol, phase, result } = props
  const { connected, connecting } = useWallet()
  const { setVisible } = useWalletModal()
  const [amount, setAmount] = useState<string>(AMOUNTS[0])

  const busy = phase !== 'idle'
  const blocked = serverDown || curveFilled || poolStatus === 'missing' || !(Number(amount) > 0)

  const changeAmount = (value: string) => {
    const next = value.replace(',', '.')
    if (busy || !/^\d*\.?\d{0,9}$/.test(next)) return
    setAmount(next)
    props.onAmountChange()
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!connected) setVisible(true)
    else if (!busy && !blocked) props.onBuy(Number(amount))
  }

  return (
    <section
      aria-labelledby="buy-title"
      className="pt-4 lg:pt-7 short:lg:pt-3"
    >
      <h1
        id="buy-title"
        className="text-[min(54px,11.8vw)] leading-[1.02] font-bold tracking-[-0.035em] lg:text-[min(54px,4.5vw)] short:lg:text-[min(48px,4.5vw)]"
      >
        Only listed <br />
        wallets can buy.
      </h1>

      <form onSubmit={submit} className="mt-10 lg:mt-12 short:lg:mt-6">
        <label htmlFor="amount" className="text-muted">
          Amount
        </label>
        <div className="flex items-baseline gap-4 border-b-2 border-ink focus-within:-mb-0.5 focus-within:border-b-4">
          <input
            id="amount"
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(event) => changeAmount(event.target.value)}
            className="w-full min-w-0 pt-1 pb-2 font-mono text-[52px] leading-[1.1] tracking-[-0.03em] tabular-nums outline-none lg:text-[62px] short:lg:pt-0 short:lg:pb-1 short:lg:text-[48px]"
          />
          <span className="text-2xl text-muted">SOL</span>
        </div>
        <div className="flex gap-6 font-mono text-base">
          {AMOUNTS.map((value) => (
            <button
              key={value}
              type="button"
              aria-label={`${value} SOL`}
              aria-pressed={amount === value}
              onClick={() => changeAmount(value)}
              className="min-h-11 min-w-11 text-left text-muted underline-offset-4 hover:text-ink aria-pressed:text-ink aria-pressed:underline"
            >
              {value}
            </button>
          ))}
        </div>

        <button
          type="submit"
          disabled={connected ? blocked : connecting}
          aria-busy={busy}
          className="mt-4 h-16 w-full rounded-full bg-ink text-xl font-bold text-on-ink hover:bg-ink/85 disabled:bg-track disabled:text-muted aria-busy:cursor-progress aria-busy:bg-ink short:lg:mt-2 short:lg:h-14"
        >
          {phase !== 'idle'
            ? BUSY_LABEL[phase]
            : connected
              ? 'Buy'
              : connecting
                ? 'Connecting…'
                : 'Connect wallet'}
        </button>
      </form>

      <div role="status" className="mt-6 min-h-[98px] short:lg:mt-4">
        {result ? (
          <Result result={result} walletCap={walletCap} tokenSymbol={tokenSymbol} />
        ) : curveFilled ? (
          'The curve has filled. The whitelist and cap no longer apply.'
        ) : poolStatus === 'missing' && !serverDown ? (
          'No pool yet. Run npm run launch:devnet.'
        ) : poolStatus === 'unreachable' ? (
          "Solana devnet isn't answering. Trying again."
        ) : null}
      </div>
    </section>
  )
}

interface ResultProps {
  result: BuyResult
  walletCap: number
  tokenSymbol: string
}

function Result({ result, walletCap, tokenSymbol }: ResultProps) {
  switch (result.kind) {
    case 'rejected':
      return (
        <Outcome title="Rejected" tone="text-stop">
          <p>{rejectionReason(result.code, walletCap)}</p>
          <p className="mt-1 text-[17px] text-muted">
            Hook error {result.code}. Nothing was sent, so there's no fee.
          </p>
        </Outcome>
      )
    case 'bought':
      return (
        <Outcome title="Bought" tone="text-go">
          {result.tokens !== null && (
            <p>
              {formatTokens(result.tokens)} {tokenSymbol}
            </p>
          )}
          <TransactionLink signature={result.signature} />
        </Outcome>
      )
    case 'no-sol':
      return (
        <Outcome title="Not enough devnet SOL">
          <p>This wallet has {formatSol(result.balanceSol)}.</p>
          <ExternalLink href="https://faucet.solana.com">Get devnet SOL</ExternalLink>
        </Outcome>
      )
    case 'failed':
      return (
        <Outcome title="Didn't go through">
          <p className="break-words">{result.reason}</p>
          {result.signature && <TransactionLink signature={result.signature} />}
        </Outcome>
      )
  }
}

function rejectionReason(code: number, walletCap: number): string {
  switch (code) {
    case HOOK_ERROR.missingBuyPass:
      return "This wallet isn't on the whitelist."
    case HOOK_ERROR.maxBalanceExceeded:
      return `This would put the wallet over the ${formatTokens(walletCap)} cap.`
    case HOOK_ERROR.invalidBuyPass:
      return "The pool doesn't trust this whitelist server's key."
    default:
      return "The pool's hook refused this buy."
  }
}

function Outcome(props: { title: string; tone?: string; children: ReactNode }) {
  return (
    <>
      <p className={`text-[34px] leading-[1.15] font-bold tracking-[-0.02em] ${props.tone ?? ''}`}>
        {props.title}
      </p>
      <div className="mt-1.5 text-[19px]">{props.children}</div>
    </>
  )
}

function TransactionLink({ signature }: { signature: string }) {
  return <ExternalLink href={solscan.tx(signature)}>View transaction</ExternalLink>
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`${textLink} inline-flex min-h-11 items-center text-[17px] lg:mt-1 lg:min-h-0`}
    >
      {children}
    </a>
  )
}
