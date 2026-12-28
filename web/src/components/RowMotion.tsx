import { Component, createRef, type ReactNode } from 'react'

const ENTER_MS = 240
const LEAVE_MS = 160
const EASE_OUT = 'cubic-bezier(0.2, 0.9, 0.25, 1)'

interface RowMotionProps {
  wallets: readonly string[] | null
  className?: string
  children: ReactNode
}

type Positions = Map<string, { top: number; listed: boolean }>

/**
 * Slides wallet rows from where they were to where they are now (FLIP) when the list changes.
 * Rows opt in with `data-wallet`, and `data-listed` when they are inside the list.
 *
 * A class because only getSnapshotBeforeUpdate can measure rows before React moves them.
 */
export class RowMotion extends Component<RowMotionProps> {
  private readonly root = createRef<HTMLDivElement>()

  override getSnapshotBeforeUpdate(prev: RowMotionProps): Positions | null {
    return prev.wallets === this.props.wallets ? null : this.measure()
  }

  override componentDidUpdate(prev: RowMotionProps, _state: unknown, before: Positions | null) {
    if (!before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const leaving = (this.props.wallets?.length ?? 0) < (prev.wallets?.length ?? 0)
    const timing = { duration: leaving ? LEAVE_MS : ENTER_MS, easing: EASE_OUT }
    const after = this.measure()

    for (const row of this.rows()) {
      const from = before.get(row.dataset.wallet!)
      const to = after.get(row.dataset.wallet!)
      if (!from || !to || Math.abs(from.top - to.top) < 1) continue

      const slide = [{ transform: `translateY(${from.top - to.top}px)` }, { transform: 'none' }]
      if (from.listed === to.listed) row.animate(slide, timing)
      else this.carryAcross(row, slide, timing)
    }
  }

  /** The list clips its overflow, so a row crossing its edge travels as a copy on top of it. */
  private carryAcross(row: HTMLElement, slide: Keyframe[], timing: KeyframeAnimationOptions) {
    const root = this.root.current!
    const rootBox = root.getBoundingClientRect()
    const rowBox = row.getBoundingClientRect()

    const copy = row.cloneNode(true) as HTMLElement
    copy.inert = true
    copy.removeAttribute('data-wallet')
    Object.assign(copy.style, {
      position: 'absolute',
      top: `${rowBox.top - rootBox.top}px`,
      left: `${rowBox.left - rootBox.left}px`,
      width: `${rowBox.width}px`,
      margin: '0',
      // Above your own row, which is pinned with a z-index.
      zIndex: '20',
    })
    root.append(copy)

    row.animate([{ opacity: 0 }, { opacity: 0 }], timing)
    const done = () => copy.remove()
    copy.animate(slide, timing).finished.then(done, done)
  }

  private rows(): NodeListOf<HTMLElement> {
    return this.root.current!.querySelectorAll<HTMLElement>('[data-wallet]')
  }

  private measure(): Positions {
    const rootTop = this.root.current!.getBoundingClientRect().top
    const positions: Positions = new Map()
    for (const row of this.rows()) {
      positions.set(row.dataset.wallet!, {
        top: row.getBoundingClientRect().top - rootTop,
        listed: 'listed' in row.dataset,
      })
    }
    return positions
  }

  override render() {
    return (
      <div ref={this.root} className={this.props.className}>
        {this.props.children}
      </div>
    )
  }
}
