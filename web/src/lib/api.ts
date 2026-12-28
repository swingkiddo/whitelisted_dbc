import type { AppConfig } from '../types'

/** The whitelist server did not answer, or something else answered in its place. */
export class ServerUnreachableError extends Error {
  constructor() {
    super("The whitelist server isn't running. Start it with npm run dev:server.")
  }
}

/** The whitelist server answered with an error code such as `wallet_not_whitelisted`. */
export class ApiError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.code = code
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init).catch(() => null)
  // With the server down, the dev proxy and nginx answer with a plain 5xx page instead of JSON.
  if (!res?.headers.get('content-type')?.includes('application/json')) {
    throw new ServerUnreachableError()
  }
  const body = (await res.json()) as T & { error?: string }
  if (!res.ok) throw new ApiError(body.error ?? `http_${res.status}`)
  return body
}

function postJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function fetchConfig(): Promise<AppConfig> {
  return request<AppConfig>('/api/config')
}

export async function fetchWhitelist(): Promise<string[]> {
  const { wallets } = await request<{ wallets: string[] }>('/api/whitelist')
  return wallets
}

export async function addToWhitelist(wallet: string): Promise<void> {
  await postJson('/api/whitelist', { wallet })
}

export async function removeFromWhitelist(wallet: string): Promise<void> {
  await request(`/api/whitelist/${encodeURIComponent(wallet)}`, { method: 'DELETE' })
}

/** Asks the server to sign the buy. It answers `wallet_not_whitelisted` for unlisted wallets. */
export async function requestBuyPass(wallet: string, serializedTxBase64: string): Promise<string> {
  const { signedTxBase64 } = await postJson<{ signedTxBase64: string }>('/api/buy-pass', {
    wallet,
    serializedTxBase64,
  })
  return signedTxBase64
}
