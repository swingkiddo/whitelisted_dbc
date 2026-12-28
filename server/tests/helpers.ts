import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { IX_STAMP_BUY_PASS } from '../src/constants.js'

function encodeShortVec(n: number): number[] {
  const out: number[] = []
  let val = n
  while (true) {
    const byte = val & 0x7f
    val >>= 7
    if (val === 0) {
      out.push(byte)
      return out
    }
    out.push(byte | 0x80)
  }
}

export function makePubkey(seedByte: number): string {
  const kp = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(seedByte))
  return bs58.encode(kp.publicKey)
}

export function makeStampData(wallet: string): Uint8Array {
  const buf = new Uint8Array(33)
  buf[0] = IX_STAMP_BUY_PASS
  buf.set(bs58.decode(wallet), 1)
  return buf
}

export function buildUnsignedLegacyTx(params: {
  signers: string[]
  instructions: Array<{ programId: string; accounts: string[]; data: Uint8Array }>
}): string {
  const keySet = [...params.signers]
  const addKey = (k: string) => {
    if (!keySet.includes(k)) keySet.push(k)
  }
  for (const ix of params.instructions) {
    addKey(ix.programId)
    for (const a of ix.accounts) addKey(a)
  }

  const parts: number[] = []
  parts.push(...encodeShortVec(params.signers.length))
  for (let i = 0; i < params.signers.length; i++) {
    parts.push(...new Array<number>(64).fill(0))
  }
  parts.push(params.signers.length, 0, 0)
  parts.push(...encodeShortVec(keySet.length))
  for (const k of keySet) parts.push(...bs58.decode(k))
  parts.push(...new Array<number>(32).fill(7)) // recentBlockhash
  parts.push(...encodeShortVec(params.instructions.length))
  for (const ix of params.instructions) {
    parts.push(keySet.indexOf(ix.programId))
    parts.push(...encodeShortVec(ix.accounts.length))
    for (const a of ix.accounts) parts.push(keySet.indexOf(a))
    parts.push(...encodeShortVec(ix.data.length))
    parts.push(...ix.data)
  }
  return Buffer.from(parts).toString('base64')
}
