---
name: whitelisted-dbc
description: "Launch, customize, test, or integrate a Whitelisted Bonding Curve on Meteora DBC using this repository's Pinocchio Token-2022 Transfer Hook and 0-SOL Co-Signed Buy Pass backend. Use when asked to launch a whitelisted curve, wire a Meteora DBC pool to this transfer hook, deploy a custom hook rule on Devnet, graduate to DAMM v2, or debug error codes 7001-7012."
---

# Whitelisted Meteora DBC Skill

Read [`AGENTS.md`](../../../AGENTS.md) at the repository root for the full wire specification, SDK recipes, and error code table.

## Fast Decision Tree

1. **User wants to spin up their own hook + whitelisted curve on Devnet (fastest, zero local toolchain setup):**
   ```bash
   docker compose run --rm deployer
   docker compose up -d
   # UI: http://localhost:4380 | Backend API: http://localhost:4381
   ```
2. **User wants to skip Rust compilation on Devnet and reuse the public demo hook (`5ZLjpVHNyzMZCX7mLyaaQq6BTEAQ6dSSBkYsQKQcTVMX`):**
   ```bash
   SKIP_PROGRAM_DEPLOY=true docker compose run --rm deployer
   docker compose up -d
   ```
3. **User wants to fill their curve, prove that the last buy clears the Transfer Hook, and migrate to DAMM v2:**
   ```bash
   docker compose run --rm deployer graduate
   ```
4. **User wants to wire a custom Meteora DBC curve to this hook in TypeScript:**
   - Follow Section 3 of `AGENTS.md` and reference `scripts/src/lib/dbc.ts` + `scripts/src/lib/hook.ts` + `web/src/lib/dbcTx.ts`.
   - Critical invariants:
     - `TokenType.Token2022` + `CollectFeeMode.QuoteToken` + `MigrationOption.MET_DAMM_V2`
     - `createPoolWithTransferHook` + `buildInitializeHookIx` **atomically** in one tx with `payer == poolCreator`
     - `swap2WithTransferHook` with `StampBuyPass(buyer)` spliced **immediately before** the DBC swap instruction
     - Co-sign ONLY through `server/src/solana/cosigner.ts` using a **0-SOL** `verifier` keypair
     - Never gate sells (`swapBaseForQuote: true` calls `swap2WithTransferHook` directly with zero backend calls)
     - Never duplicate `ComputeBudgetProgram` on `migrateToDammV2`
5. **User wants to customize eligibility rules (X, Discord, Postgres, POH, KYC):**
   - Implement the `WhitelistStore` interface in `server/src/whitelist.ts` and inject it into `createApp` in `server/src/index.ts`.
   - Verify with `npm run check:all`.
