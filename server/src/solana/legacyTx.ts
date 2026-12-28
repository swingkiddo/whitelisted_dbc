import bs58 from 'bs58'

export interface ParsedInstruction {
  readonly programId: string
  readonly accounts: readonly string[]
  readonly data: Uint8Array
}

export interface ParsedLegacyTransaction {
  readonly numRequiredSignatures: number
  readonly signatureOffset: number
  readonly messageOffset: number
  readonly accountKeys: readonly string[]
  readonly instructions: readonly ParsedInstruction[]
}

/** Cursor-based reader for Solana's legacy wire transaction format. */
class WireReader {
  private offset = 0

  constructor(private readonly buf: Uint8Array) {}

  get position(): number {
    return this.offset
  }

  get remaining(): number {
    return this.buf.length - this.offset
  }

  readU8(label: string): number {
    if (this.offset >= this.buf.length) throw new Error(`truncated_${label}`)
    return this.buf[this.offset++]
  }

  readBytes(length: number, label: string): Uint8Array {
    if (this.offset + length > this.buf.length) throw new Error(`truncated_${label}`)
    const slice = this.buf.subarray(this.offset, this.offset + length)
    this.offset += length
    return slice
  }

  skip(length: number, label: string): void {
    if (this.offset + length > this.buf.length) throw new Error(`truncated_${label}`)
    this.offset += length
  }

  readShortVec(): number {
    let value = 0
    let shift = 0
    while (true) {
      const byte = this.readU8('shortvec')
      value |= (byte & 0x7f) << shift
      if ((byte & 0x80) === 0) return value
      shift += 7
      if (shift > 21) throw new Error('invalid_shortvec')
    }
  }
}

/**
 * Decodes a serialized Solana legacy transaction without trusting external metadata.
 * Rejects versioned (v0) transactions, truncated buffers, out-of-bounds indices, and trailing bytes.
 */
export function parseLegacyTransaction(raw: Uint8Array): ParsedLegacyTransaction {
  const reader = new WireReader(raw)

  const signatureCount = reader.readShortVec()
  const signatureOffset = reader.position
  reader.skip(signatureCount * 64, 'signatures')

  const messageOffset = reader.position
  const numRequiredSignatures = reader.readU8('header')
  // High bit set denotes a versioned (v0) transaction message
  if ((numRequiredSignatures & 0x80) !== 0) {
    throw new Error('versioned_tx_unsupported')
  }
  if (numRequiredSignatures !== signatureCount) {
    throw new Error('signature_count_mismatch')
  }
  reader.skip(2, 'header') // readonlySignedCount + readonlyUnsignedCount

  const keyCount = reader.readShortVec()
  const accountKeys: string[] = []
  for (let i = 0; i < keyCount; i++) {
    accountKeys.push(bs58.encode(reader.readBytes(32, 'account_keys')))
  }
  reader.skip(32, 'recent_blockhash')

  const instructionCount = reader.readShortVec()
  const instructions: ParsedInstruction[] = []
  for (let i = 0; i < instructionCount; i++) {
    const programIdIndex = reader.readU8('instruction_program')
    if (programIdIndex >= accountKeys.length) throw new Error('invalid_program_index')

    const accountCount = reader.readShortVec()
    const accounts: string[] = []
    for (let j = 0; j < accountCount; j++) {
      const idx = reader.readU8('instruction_accounts')
      if (idx >= accountKeys.length) throw new Error('invalid_account_index')
      accounts.push(accountKeys[idx])
    }

    const dataLen = reader.readShortVec()
    const data = reader.readBytes(dataLen, 'instruction_data')

    instructions.push({
      programId: accountKeys[programIdIndex],
      accounts,
      data,
    })
  }

  if (reader.remaining !== 0) {
    throw new Error('trailing_bytes_in_tx')
  }

  return {
    numRequiredSignatures,
    signatureOffset,
    messageOffset,
    accountKeys,
    instructions,
  }
}
