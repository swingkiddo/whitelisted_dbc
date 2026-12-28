# AGENTS.md — AI Agent Guide for Whitelisted Meteora DBC

This guide gives coding agents everything needed to **launch, customize, integrate, test, and graduate** a Whitelisted Bonding Curve on Meteora DBC wired to this repository's Token-2022 Transfer Hook (`whitelisted-dbc-hook`).

---

## 1. Architecture & Protocol Facts (Do Not Hallucinate APIs)

- **Meteora DBC Program ID (mainnet + devnet):** `dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`
- **Pinned SDK:** `@meteora-ag/dynamic-bonding-curve-sdk@1.5.11` (uses `@solana/web3.js` v1 — **never** pass `@solana/kit` / web3.js v2 types).
- **Transfer Hook Program (`program/`):** 18 KB `no_std` Pinocchio binary, zero `unsafe`, zero hardcoded Program IDs (uses runtime `program_id` for all PDA derivations & ownership checks).
- **Pre-deployed Public Devnet Hook (optional fast-start):** `5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX`
  - Safe to reuse for Devnet testing because `Initialize` creates per-mint PDAs and verifies `dbc_pool.creator == payer`.
  - For custom hook rules or **Mainnet**, always compile & deploy a dedicated Program ID.
- **How gating works:**
  - **BUY (`base_vault -> buyer`):** Requires canonical Token-2022 ATA + immediately preceding `StampBuyPass(buyer)` at `Sysvar1nstructions[curr_idx - 1]` signed by `guard.verifier` + optional `max_wallet_balance` (`0` = disabled).
  - **SELL (`buyer -> base_vault`):** Always returns `Ok(())` with **zero backend dependency** (0% honeypot).
  - **P2P (`walletA -> walletB`):** Rejected (`Custom(7010)`) while the curve is live.
  - **Curve filled:** The `Swap2WithTransferHook` buy that fills the curve also clears `TransferHook.programId` to `11111111111111111111111111111111` (`None`) and sets the hook authority to `None`, so nobody can put the hook back. P2P transfers work from then on.
  - **Migration (`migrateToDammV2`):** A later, separate transaction that moves the liquidity to DAMM v2. It does not touch the hook.

---

## 2. Quickstart Playbook (Docker — Preferred Path)

When asked to **deploy a fresh curve + hook on Devnet** in this repo, prefer Docker Compose so host Rust/Agave versions never cause build issues:

```bash
# 1. Compile program/src/ -> deploy YOUR own Hook Program ID -> launch DBC pool -> write ./.runtime/
docker compose run --rm deployer

# 2. Start 0-SOL backend co-signer (:4381) + Playground UI (:4380)
docker compose up -d

# 3. Fill the active curve (the last buy clears the Transfer Hook), then migrate it to Meteora DAMM v2
docker compose run --rm deployer graduate

# 4. Run full automated Devnet E2E assertions (7007, 7008, 7009, 7010, buy, sell, migrate, P2P)
docker compose run --rm deployer demo-e2e
```

**Useful env overrides for `deployer`:**
- `SKIP_PROGRAM_DEPLOY=true` — skip `cargo-build-sbf` + `solana program deploy` and launch against `HOOK_PROGRAM_ID` (defaults to `5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX`).
- `MAX_WALLET_CAP_PCT=0` — disable optional per-wallet allocation cap (default `5` = 5% of supply).
- `RPC_URL=<url>` — override Devnet RPC (recommended if public Devnet rate-limits with HTTP 429).
- **Faucet note:** If Devnet public airdrop fails, place a funded Devnet keypair at `./.runtime/keys/payer-keypair.json` (or fund the printed pubkey via `https://faucet.solana.com`) and re-run.

**Verification after any code edit:**
```bash
npm run check:all   # Runs server Vitest + server tsc + scripts typecheck + web build
```

---

## 3. Programmatic Playbook: Launching a Custom Curve Wired to This Hook

Follow these exact 6 steps when integrating this Transfer Hook into a new script, launchpad, or custom curve configuration.

### Step 1 — Generate a Dedicated 0-SOL Verifier Keypair
- Generate an Ed25519 keypair (`verifier`) solely for co-signing `StampBuyPass`.
- **Never** fund `verifier` with SOL. **Never** expose `VERIFIER_SECRET_KEY` to the frontend or commit it to git.

### Step 2 — Build a Token-2022 Meteora DBC Curve Config
Required settings for Transfer Hook compatibility:
- `token.tokenType: TokenType.Token2022` (SPL Token v1 does NOT support Transfer Hooks).
- `fee.collectFeeMode: CollectFeeMode.QuoteToken` (keeps base token transfers strictly `base_vault <-> trader`).
- `migration.migrationOption: MigrationOption.MET_DAMM_V2`.
- Use SDK `1.5.11` nested builder groups (`token`, `fee`, `migration`, `liquidityDistribution`, `lockedVesting`). Reference implementation: `scripts/src/lib/dbc.ts`.

### Step 3 — Create `ConfigWithTransferHook`
```ts
const configKp = Keypair.generate()
const configTx = await client.partner.createConfigWithTransferHook({
  config: configKp.publicKey,
  feeClaimer,
  leftoverReceiver,
  payer: payer.publicKey,
  quoteMint: WSOL_MINT,
  transferHookProgram: hookProgramId,
  ...curveConfig,
})
// Both `payer` AND `configKp` must sign!
```

### Step 4 — Atomically Create `PoolWithTransferHook` + `Initialize(hook)`
**MUST be in the same transaction** (or signed by the exact `poolCreator` who matches `dbc_pool` bytes `104..136`):

```ts
const baseMintKp = Keypair.generate()
const poolAddress = deriveDbcPoolAddress(WSOL_MINT, baseMintKp.publicKey, configKp.publicKey)
const baseVault = deriveDbcTokenVaultAddress(poolAddress, baseMintKp.publicKey)

const poolTx = await client.creator.createPoolWithTransferHook({
  name,
  symbol,
  uri,
  payer: payer.publicKey,
  poolCreator: payer.publicKey, // MUST equal payer for `Initialize` creator check!
  config: configKp.publicKey,
  baseMint: baseMintKp.publicKey,
  transferHookProgram: hookProgramId,
})

poolTx.add(
  buildInitializeHookIx({
    payer: payer.publicKey,
    mint: baseMintKp.publicKey,
    dbcPool: poolAddress,
    baseVault,
    verifier: verifier.publicKey,
    maxWalletBalanceRaw: 0n, // 0n = unlimited; or e.g. 5% of raw supply
    programId: hookProgramId,
  }),
)
// Both `payer` AND `baseMintKp` must sign!
```

### Step 5 — Execute Whitelisted Buys (Client + Backend Co-Signer)
1. **Always** use `client.pool.swap2WithTransferHook(...)` (it resolves `ExtraAccountMetaList` automatically).
2. Splice `StampBuyPass(buyer)` **immediately before** the `DYNAMIC_BONDING_CURVE_PROGRAM_ID` instruction (`swapIdx`). No instruction may appear between `StampBuyPass` and the DBC swap!
3. Serialize the unsigned legacy transaction (`requireAllSignatures: false`) and send to your backend (`POST /api/buy-pass`).
4. Backend checks off-chain eligibility (`server/src/whitelist.ts` — swap `InMemoryWhitelistStore` for DB / X / Discord / POH / KYC), validates **every** instruction byte-by-byte (`server/src/solana/cosigner.ts`), and co-signs **only** the `verifier` signature slot.
5. Buyer wallet signs fee-payer slot `0` and broadcasts.

### Step 6 — Execute Permissionless Sells & Graduation
- **Sell:** Call `client.pool.swap2WithTransferHook({ swapBaseForQuote: true, ... })` directly from the client. Do **not** attach `StampBuyPass` and do **not** call `/api/buy-pass`.
- **Graduation:** Use `SwapMode.PartialFill` if buying up to 100% curve progress so the final swap doesn't revert with `InsufficientLiquidity` (6033). The buy that fills the curve clears the Transfer Hook. Then call `client.migration.migrateToDammV2({ pool, dammConfig, payer })`.
  - **Gotcha:** `migrateToDammV2` already includes `ComputeBudgetProgram` instructions — check before unshifting extra ComputeBudget instructions or Solana will reject with `duplicate instruction`.
  - **Signers:** `[payer, firstPositionNftKeypair]` plus `secondPositionNftKeypair` if present as a signer in the returned tx.
  - **Verify the hook is gone** (true as soon as the curve is full, before migration): `getTransferHook(await getMint(connection, baseMint, 'confirmed', TOKEN_2022_PROGRAM_ID))?.programId` must equal `PublicKey.default` (`11111111111111111111111111111111`).

---

## 4. On-Chain Wire Specification (Exact Bytes & PDAs)

### PDAs (derived against `hookProgramId`)
| PDA | Seeds | Size | Writable in `execute()`? |
| :--- | :--- | :---: | :---: |
| `ExtraAccountMetaList` | `["extra-account-metas", mint]` | 86 B | No (`read-only`) |
| `GuardState` | `["whitelist-guard", mint]` | 112 B | No (`read-only`) |

### Instructions (`program/src/instructions/`)
| Instruction | Data Layout | Accounts |
| :--- | :--- | :--- |
| `Initialize` | `[0u8] \|\| verifier(32 B) \|\| max_wallet_balance(u64 LE)` (41 B) | `0:[s,w] payer (= dbc_pool.creator)`, `1:[] mint`, `2:[] dbc_pool`, `3:[] base_vault`, `4:[w] extra_metas`, `5:[w] guard_state`, `6:[] system_program` |
| `StampBuyPass` | `[1u8] \|\| buyer_owner(32 B)` (33 B) | `0:[s] verifier` |
| `Execute` (Token-2022 CPI) | `[105,37,101,197,75,251,102,26] \|\| amount(u64 LE)` (16 B) | `[source, mint, destination, owner, extra_metas, guard_state, Sysvar1nstructions]` |

### Error Code Troubleshooting (`program/src/error.rs`)
| Code | Hex | Name | Cause & Fix |
| :---: | :---: | :--- | :--- |
| `7001` | `0x1b59` | `InvalidMintTransferHook` | Mint is not Token-2022 or its Transfer Hook doesn't match `hookProgramId`. Ensure `createPoolWithTransferHook` was used with the same program ID. |
| `7003` | `0x1b5b` | `NotTransferring` | `execute()` was invoked outside a Token-2022 transfer CPI. |
| `7006` | `0x1b5e` | `NonCanonicalAta` | Buyer destination is not `getAssociatedTokenAddressSync(mint, owner, false, TOKEN_2022_PROGRAM_ID)`. |
| `7007` | `0x1b5f` | `MissingBuyPass` | No `StampBuyPass` immediately preceded the DBC swap (`ix[curr - 1]`). Splice `StampBuyPass` directly before the DBC instruction. |
| `7008` | `0x1b60` | `InvalidBuyPass` | `StampBuyPass` was signed by the wrong `verifier` key (mismatch with `GuardState.verifier`) or encoded a different buyer pubkey than `dest_owner`. |
| `7009` | `0x1b61` | `MaxBalanceExceeded` | Post-buy balance exceeds `GuardState.max_wallet_balance`. Lower buy amount or re-launch with `MAX_WALLET_CAP_PCT=0` (or higher cap). |
| `7010` | `0x1b62` | `P2PDisabledOnCurve` | Wallet-to-wallet transfer attempted while bonding curve is live. Wait until the curve fills: the buy that fills it clears the hook. |
| `7011` | `0x1b63` | `UnauthorizedPoolCreator` | `Initialize` payer does not match `dbc_pool.creator` (offset `104..136`). Sign `Initialize` with the pool creator keypair. |
| `7012` | `0x1b64` | `InvalidDbcPool` | `dbc_pool` is not owned by Meteora DBC or does not match `(mint, base_vault)`. |

---

## 5. Safety Guardrails for Agents

1. **Devnet first, always.** Never deploy or send transactions on Mainnet without explicit user confirmation.
2. **Zero secret leaks.** Never log, print, or commit `VERIFIER_SECRET_KEY`, `.runtime/`, `.keys/`, or `.env`.
3. **Never weaken the backend co-signer.** Keep `server/src/solana/cosigner.ts` strict: reject versioned v0 txs, reject if `verifier` appears in any instruction outside `StampBuyPass`, reject arbitrary programs, and enforce `dbcSwapIndex === stampIndex + 1`.
4. **Never gate sells.** `is_to_vault && !is_from_vault` in `program/src/instructions/execute.rs` must stay unconditionally `Ok(())`.
