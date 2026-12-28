import { solscan } from '../lib/format'
import type { AppConfig } from '../types'
import { textButton } from './styles'

export function Footer({ config }: { config: AppConfig | null }) {
  const links = [
    ['Pool', config?.dbcPool && solscan.account(config.dbcPool)],
    ['Token', config?.baseMint && solscan.token(config.baseMint)],
    ['Hook program', config?.hookProgramId && solscan.account(config.hookProgramId)],
  ] as const

  return (
    <footer className="mt-6 flex items-center gap-6 px-5 pb-4 text-[15px] text-muted lg:mt-0 lg:px-10 lg:pt-1 lg:pb-5 short:lg:pb-3">
      {links.map(
        ([label, href]) =>
          href && (
            <a
              key={label}
              href={href}
              target="_blank"
              rel="noreferrer"
              className={`${textButton} -mx-2 px-2 lg:min-h-0`}
            >
              {label}
            </a>
          ),
      )}
    </footer>
  )
}
