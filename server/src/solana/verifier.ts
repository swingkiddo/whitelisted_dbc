import bs58 from 'bs58'
import nacl from 'tweetnacl'

export interface VerifierSigner {
  readonly publicKey: string
  readonly publicKeyBytes: Uint8Array
  readonly secretKey: Uint8Array
}

export function isValidSolanaPubkey(value: string): boolean {
  try {
    return bs58.decode(value).length === 32
  } catch {
    return false
  }
}

/**
 * Loads the 0-SOL Ed25519 backend verifier from either a base58 secret key
 * or a Solana CLI JSON byte array (`[12, 34, ...]`).
 */
export function loadVerifierSigner(secretKeyRaw: string): VerifierSigner {
  const trimmed = secretKeyRaw.trim()
  const bytes = trimmed.startsWith('[')
    ? Uint8Array.from(JSON.parse(trimmed) as number[])
    : bs58.decode(trimmed)

  if (bytes.length !== 64) {
    throw new Error(`VERIFIER_SECRET_KEY must be 64 bytes, got ${bytes.length}`)
  }

  const kp = nacl.sign.keyPair.fromSecretKey(bytes)
  return {
    publicKey: bs58.encode(kp.publicKey),
    publicKeyBytes: kp.publicKey,
    secretKey: kp.secretKey,
  }
}

export function signMessageBytes(message: Uint8Array, signer: VerifierSigner): Uint8Array {
  return nacl.sign.detached(message, signer.secretKey)
}
