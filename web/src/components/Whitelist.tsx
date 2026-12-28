import { PublicKey } from '@solana/web3.js'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { ServerUnreachableError } from '../lib/api'
import { RowMotion } from './RowMotion'
import { textButton } from './styles'
import { WalletAddress } from './WalletAddress'

/**
 * Keeps your row in view while a long list scrolls behind it. The row takes the 8px gaps on both
 * sides with it, so the rows passing behind never touch it.
 */
const PINNED =
  'bg-paper lg:sticky lg:top-0 lg:bottom-0 lg:z-10 lg:not-first:-top-2 lg:not-last:-bottom-2 lg:not-last:-mb-2 lg:not-last:pb-2'

interface WhitelistProps {
  wallets: readonly string[] | null
  you: string | null
  serverDown: boolean
  editable: boolean
  onAdd: (wallet: string) => Promise<void>
  onRemove: (wallet: string) => Promise<void>
}

export function Whitelist({ wallets, you, serverDown, editable, ...actions }: WhitelistProps) {
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLDivElement>(null)

  const count = wallets?.length ?? 0
  const previousCount = useRef(count)
  useEffect(() => {
    // New wallets go to the end of the list, so bring the end into view.
    if (count > previousCount.current && previousCount.current > 0) {
      list.current?.scrollTo({ top: list.current.scrollHeight })
    }
    previousCount.current = count
  }, [count])

  const save = async (edit: (wallet: string) => Promise<void>, wallet: string) => {
    setSaving(true)
    setProblem(null)
    try {
      await edit(wallet)
      return true
    } catch (err) {
      if (!(err instanceof ServerUnreachableError)) setProblem("The list didn't change. Try again.")
      return false
    } finally {
      setSaving(false)
      // The button that was pressed may be gone now. Keep keyboard focus near the list.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) heading.current?.focus()
      })
    }
  }

  const addDraft = async (event: FormEvent) => {
    event.preventDefault()
    const wallet = draft.trim()
    if (!isAddress(wallet)) setProblem("That isn't a Solana address.")
    else if (wallets?.includes(wallet)) setProblem('That wallet is already on the list.')
    else if (await save(actions.onAdd, wallet)) setDraft('')
  }

  const canEdit = editable && !serverDown
  const youAreOutside = you !== null && wallets !== null && !wallets.includes(you)

  return (
    <section
      aria-labelledby="whitelist-title"
      className="mt-10 lg:mt-0 lg:min-h-0 lg:pt-7 lg:pb-8 short:lg:pt-3"
    >
      <RowMotion wallets={wallets} className="@container relative flex h-full flex-col">
        <div className="flex items-baseline gap-3.5">
          <h2
            id="whitelist-title"
            ref={heading}
            tabIndex={-1}
            className="text-[34px] leading-[1.2] font-bold tracking-[-0.02em]"
          >
            Whitelist
          </h2>
          <p aria-live="polite" className="text-xl font-bold text-muted">
            {!serverDown && wallets ? `${count} ${count === 1 ? 'wallet' : 'wallets'}` : '\u00a0'}
          </p>
        </div>

        {serverDown ? (
          <p role="alert" className="mt-5 text-[19px]">
            The whitelist server isn't running. Start it with{' '}
            <code className="font-mono text-[17px]">npm run dev:server</code>.
          </p>
        ) : (
          wallets && (
            <>
              {count === 0 ? (
                <p className="mt-5 text-[19px] text-muted">Nobody is on the list yet.</p>
              ) : (
                // The scrollbar sits in the page gutter and rows are as wide as the column (100cqw),
                // so a long list keeps the same right edge.
                <div
                  ref={list}
                  className="mt-5 [scrollbar-color:var(--color-muted)_transparent] [scrollbar-width:thin] lg:-mr-7 lg:min-h-0 lg:overflow-y-auto short:lg:mt-3"
                >
                  {/* Clipped, so rows sliding into place don't make the scrollbar flash. */}
                  <ul aria-labelledby="whitelist-title" className="overflow-clip">
                    {wallets.map((wallet) => (
                      <li
                        key={wallet}
                        className={`not-first:pt-2 lg:w-[100cqw] ${wallet === you ? PINNED : ''}`}
                      >
                        <div
                          data-wallet={wallet}
                          data-listed=""
                          className={`flex min-h-15 items-center gap-3.5 rounded-[30px] py-1 pr-6.5 pl-7 max-lg:py-2 short:lg:min-h-13 ${
                            wallet === you
                              ? 'bg-ink text-on-ink selection:bg-on-ink selection:text-ink'
                              : 'bg-bar'
                          }`}
                        >
                          <span className="min-w-0 font-bold">
                            <WalletAddress address={wallet} />
                          </span>
                          {wallet === you && (
                            <span className="font-bold @min-[600px]:text-xl">you</span>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={`Remove ${wallet}`}
                              disabled={saving}
                              onClick={() => void save(actions.onRemove, wallet)}
                              className={`${textButton} ml-auto font-medium focus-visible:outline-current`}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {youAreOutside && (
                <div className="mt-8 shrink-0 short:lg:mt-5">
                  <div
                    data-wallet={you}
                    className="flex min-h-15 flex-wrap items-center rounded-[30px] border-2 border-ink bg-paper text-muted short:lg:min-h-13"
                  >
                    <span className="min-w-0 grow-[99] py-1.5 pr-3 pl-6.5 font-medium lg:py-0">
                      <WalletAddress address={you} />
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void save(actions.onAdd, you)}
                        className="m-1 h-12 grow rounded-full bg-ink px-5.5 font-bold text-on-ink hover:bg-ink/85 focus-visible:-outline-offset-5 focus-visible:outline-on-ink @min-[600px]:grow-0 short:lg:h-10"
                      >
                        Add to whitelist
                      </button>
                    )}
                  </div>
                  <p className="mt-2 ml-7 text-muted short:lg:mt-1">not on the whitelist</p>
                </div>
              )}

              {canEdit && (
                <form
                  onSubmit={addDraft}
                  noValidate
                  className="relative mt-auto shrink-0 pt-8 short:lg:pt-4"
                >
                  <label htmlFor="other-wallet" className="text-muted">
                    Add another wallet by address
                  </label>
                  <div className="flex items-end gap-4">
                    <input
                      id="other-wallet"
                      value={draft}
                      onChange={(event) => {
                        setDraft(event.target.value)
                        setProblem(null)
                      }}
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={problem !== null}
                      aria-describedby="list-problem"
                      className="h-11 w-full min-w-0 border-b-2 border-ink font-mono outline-none focus:border-b-4"
                    />
                    <button
                      type="submit"
                      disabled={saving}
                      className="min-h-11 rounded-full border-2 border-ink px-5.5 font-bold hover:bg-ink hover:text-on-ink"
                    >
                      Add
                    </button>
                  </div>
                  {/* Sits in the space below the form, so nothing moves when it appears. */}
                  <p id="list-problem" aria-live="polite" className="absolute top-full mt-1">
                    {problem}
                  </p>
                </form>
              )}
            </>
          )
        )}
      </RowMotion>
    </section>
  )
}

function isAddress(value: string): boolean {
  try {
    return new PublicKey(value).toBase58() === value
  } catch {
    return false
  }
}
