const CLUSTER = '?cluster=devnet'

export const solscan = {
  tx: (signature: string) => `https://solscan.io/tx/${signature}${CLUSTER}`,
  account: (address: string) => `https://solscan.io/account/${address}${CLUSTER}`,
  token: (mint: string) => `https://solscan.io/token/${mint}${CLUSTER}`,
}

export function shortAddress(address: string, chars = 4): string {
  return `${address.slice(0, chars)}…${address.slice(-chars)}`
}

/** 16_412_345 -> "16.4M" */
export function formatTokens(value: number): string {
  for (const [size, unit] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']] as const) {
    if (value >= size) return `${Number((value / size).toFixed(1))}${unit}`
  }
  return String(Number(value.toFixed(2)))
}

/** Cuts instead of rounding, so the page never shows more SOL than the wallet has. */
export function formatSol(value: number): string {
  if (value > 0 && value < 0.0001) return 'less than 0.0001 SOL'
  return `${Math.floor(value * 1e4) / 1e4} SOL`
}

export function formatPercent(part: number, whole: number): string {
  return `${Number(((part / whole) * 100).toFixed(2))}%`
}
