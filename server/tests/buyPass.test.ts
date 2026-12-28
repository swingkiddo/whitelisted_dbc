import bs58 from 'bs58'
import nacl from 'tweetnacl'
import { describe, expect, it } from 'vitest'
import { PROTOCOL_IDS, SYSTEM_IX_TRANSFER } from '../src/constants.js'
import { validateAndCosignBuyTx } from '../src/solana/cosigner.js'
import { loadVerifierSigner } from '../src/solana/verifier.js'
import { buildUnsignedLegacyTx, makePubkey, makeStampData } from './helpers.js'

describe('validateAndCosignBuyTx', () => {
  const verifierKp = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(42))
  const signer = loadVerifierSigner(bs58.encode(verifierKp.secretKey))
  const hookProgramId = '5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX'
  const buyer = makePubkey(1)
  const otherWallet = makePubkey(2)
  const pool = makePubkey(3)
  const arbitraryProgram = makePubkey(9)

  it('co-signs a valid Meteora DBC buy tx with StampBuyPass immediately preceding swap', () => {
    const serializedTxBase64 = buildUnsignedLegacyTx({
      signers: [buyer, signer.publicKey],
      instructions: [
        { programId: PROTOCOL_IDS.computeBudget, accounts: [], data: new Uint8Array([2, 0, 0, 0, 0]) },
        { programId: hookProgramId, accounts: [signer.publicKey], data: makeStampData(buyer) },
        { programId: PROTOCOL_IDS.meteoraDbc, accounts: [pool, buyer], data: new Uint8Array([1, 2, 3, 4]) },
      ],
    })

    const res = validateAndCosignBuyTx({
      wallet: buyer,
      serializedTxBase64,
      signer,
      hookProgramId,
      expectedDbcPool: pool,
    })

    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.verifier).toBe(signer.publicKey)
      const raw = new Uint8Array(Buffer.from(res.signedTxBase64, 'base64'))
      const sigSlot1 = raw.subarray(1 + 64, 1 + 128)
      const message = raw.subarray(1 + 128)
      expect(nacl.sign.detached.verify(message, sigSlot1, signer.publicKeyBytes)).toBe(true)
    }
  })

  it('rejects if verifier is smuggled into another instruction (e.g. System::Transfer)', () => {
    const transferData = new Uint8Array(12)
    transferData[0] = SYSTEM_IX_TRANSFER
    const serializedTxBase64 = buildUnsignedLegacyTx({
      signers: [buyer, signer.publicKey],
      instructions: [
        { programId: PROTOCOL_IDS.system, accounts: [signer.publicKey, buyer], data: transferData },
        { programId: hookProgramId, accounts: [signer.publicKey], data: makeStampData(buyer) },
        { programId: PROTOCOL_IDS.meteoraDbc, accounts: [pool, buyer], data: new Uint8Array([1]) },
      ],
    })

    expect(
      validateAndCosignBuyTx({
        wallet: buyer,
        serializedTxBase64,
        signer,
        hookProgramId,
        expectedDbcPool: pool,
      }),
    ).toEqual({ ok: false, error: 'verifier_used_outside_stamp' })
  })

  it('rejects if StampBuyPass targets a different buyer wallet than the authenticated fee payer', () => {
    const serializedTxBase64 = buildUnsignedLegacyTx({
      signers: [buyer, signer.publicKey],
      instructions: [
        { programId: hookProgramId, accounts: [signer.publicKey], data: makeStampData(otherWallet) },
        { programId: PROTOCOL_IDS.meteoraDbc, accounts: [pool, buyer], data: new Uint8Array([1]) },
      ],
    })

    expect(
      validateAndCosignBuyTx({
        wallet: buyer,
        serializedTxBase64,
        signer,
        hookProgramId,
        expectedDbcPool: pool,
      }),
    ).toEqual({ ok: false, error: 'stamp_wallet_mismatch' })
  })

  it('rejects disallowed arbitrary program calls bundled into the transaction', () => {
    const serializedTxBase64 = buildUnsignedLegacyTx({
      signers: [buyer, signer.publicKey],
      instructions: [
        { programId: arbitraryProgram, accounts: [buyer], data: new Uint8Array([0]) },
        { programId: hookProgramId, accounts: [signer.publicKey], data: makeStampData(buyer) },
        { programId: PROTOCOL_IDS.meteoraDbc, accounts: [pool, buyer], data: new Uint8Array([1]) },
      ],
    })

    expect(
      validateAndCosignBuyTx({
        wallet: buyer,
        serializedTxBase64,
        signer,
        hookProgramId,
        expectedDbcPool: pool,
      }),
    ).toEqual({ ok: false, error: 'disallowed_program' })
  })

  it('rejects if StampBuyPass is not immediately before the DBC swap', () => {
    const serializedTxBase64 = buildUnsignedLegacyTx({
      signers: [buyer, signer.publicKey],
      instructions: [
        { programId: hookProgramId, accounts: [signer.publicKey], data: makeStampData(buyer) },
        { programId: PROTOCOL_IDS.computeBudget, accounts: [], data: new Uint8Array([2, 0, 0, 0, 0]) },
        { programId: PROTOCOL_IDS.meteoraDbc, accounts: [pool, buyer], data: new Uint8Array([1]) },
      ],
    })

    expect(
      validateAndCosignBuyTx({
        wallet: buyer,
        serializedTxBase64,
        signer,
        hookProgramId,
        expectedDbcPool: pool,
      }),
    ).toEqual({ ok: false, error: 'stamp_must_precede_swap' })
  })
})
