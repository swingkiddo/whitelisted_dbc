use pinocchio::{
    cpi::{Seed, Signer},
    error::ProgramError,
    sysvars::instructions::INSTRUCTIONS_ID,
    AccountView, Address, ProgramResult,
};

use crate::{
    constants::{EXTRA_ACCOUNT_METAS_SEED, GUARD_STATE_SEED},
    error::WhitelistGuardError,
    instructions::create_pda_account,
    meteora_dbc::verify_dbc_pool_creator,
    state::{
        read_pubkey_bytes, read_u64_le, write_extra_account_metas, GuardState, EXTRA_METAS_LEN,
        GUARD_STATE_LEN,
    },
    token2022::{verify_initialized_token_account, verify_mint_transfer_hook},
};

/// Instruction payload size: `verifier (32 B) + max_wallet_balance (8 B u64 LE)`.
const INITIALIZE_PAYLOAD_LEN: usize = 40;

/// Initializes both per-mint PDAs (`ExtraAccountMetaList` + `GuardState`).
/// Call atomically in the same transaction as Meteora DBC's `createPoolWithTransferHook`.
///
/// Accounts:
///   0. `[signer, writable]` payer (must equal `dbc_pool.creator`)
///   1. `[]` mint (Token-2022 mint pointing to this Transfer Hook program)
///   2. `[]` dbc_pool (Meteora DBC VirtualPool / TransferHookPool)
///   3. `[]` base_vault (Meteora DBC pool base Token-2022 vault)
///   4. `[writable]` extra_metas PDA (`["extra-account-metas", mint]`)
///   5. `[writable]` guard_state PDA (`["whitelist-guard", mint]`)
///   6. `[]` system_program
pub fn process(program_id: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    if data.len() != INITIALIZE_PAYLOAD_LEN {
        return Err(ProgramError::InvalidInstructionData);
    }

    let [payer, mint, dbc_pool, base_vault, extra_metas, guard_state, system_program, ..] =
        accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };

    if !payer.is_signer() || !payer.is_writable() {
        return Err(ProgramError::MissingRequiredSignature);
    }
    if system_program.address() != &pinocchio_system::ID {
        return Err(ProgramError::IncorrectProgramId);
    }

    // 1. Verify mint, Meteora DBC pool ownership/creator, and base vault consistency
    verify_mint_transfer_hook(mint, program_id)?;
    verify_dbc_pool_creator(dbc_pool, payer.address(), mint.address(), base_vault.address())?;
    verify_initialized_token_account(base_vault, mint.address())?;

    // 2. Parse instruction parameters
    let verifier = read_pubkey_bytes(data, 0)?;
    let max_wallet_balance = read_u64_le(data, 32)?;
    if verifier == [0u8; 32] {
        return Err(WhitelistGuardError::InvalidInitParams.into());
    }

    // 3. Verify both per-mint PDAs
    let (expected_extra, extra_bump) =
        Address::find_program_address(&[EXTRA_ACCOUNT_METAS_SEED, mint.address().as_ref()], program_id);
    if extra_metas.address() != &expected_extra {
        return Err(ProgramError::InvalidSeeds);
    }

    let (expected_guard, guard_bump) =
        Address::find_program_address(&[GUARD_STATE_SEED, mint.address().as_ref()], program_id);
    if guard_state.address() != &expected_guard {
        return Err(ProgramError::InvalidSeeds);
    }

    let mint_bytes = mint.address().to_bytes();
    let base_vault_bytes = base_vault.address().to_bytes();

    // 4. Create ExtraAccountMetaList (2 strictly read-only accounts -> zero write-lock contention)
    let extra_bump_seed = [extra_bump];
    let extra_seeds = [
        Seed::from(EXTRA_ACCOUNT_METAS_SEED),
        Seed::from(mint_bytes.as_slice()),
        Seed::from(extra_bump_seed.as_slice()),
    ];
    create_pda_account(
        program_id,
        payer,
        extra_metas,
        EXTRA_METAS_LEN,
        &[Signer::from(&extra_seeds)],
    )?;
    {
        let mut buf = extra_metas.try_borrow_mut()?;
        write_extra_account_metas(&mut buf, &expected_guard, &INSTRUCTIONS_ID)?;
    }

    // 5. Create immutable GuardState PDA
    let guard_bump_seed = [guard_bump];
    let guard_seeds = [
        Seed::from(GUARD_STATE_SEED),
        Seed::from(mint_bytes.as_slice()),
        Seed::from(guard_bump_seed.as_slice()),
    ];
    create_pda_account(
        program_id,
        payer,
        guard_state,
        GUARD_STATE_LEN,
        &[Signer::from(&guard_seeds)],
    )?;
    {
        let state = GuardState {
            bump: guard_bump,
            extra_metas_bump: extra_bump,
            mint: mint_bytes,
            base_vault: base_vault_bytes,
            verifier,
            max_wallet_balance,
        };
        let mut buf = guard_state.try_borrow_mut()?;
        state.pack(&mut buf)?;
    }

    Ok(())
}
