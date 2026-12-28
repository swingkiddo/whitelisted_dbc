use pinocchio::{
    error::ProgramError,
    sysvars::instructions::{Instructions, INSTRUCTIONS_ID},
    AccountView, Address, ProgramResult,
};

use crate::{
    constants::{GUARD_STATE_SEED, IX_STAMP_BUY_PASS},
    error::WhitelistGuardError,
    state::GuardState,
    token2022::{read_transfer_account, verify_canonical_ata},
};

/// SPL Transfer Hook `execute(amount: u64)` payload size.
const EXECUTE_AMOUNT_LEN: usize = 8;

/// Serialized `StampBuyPass` instruction data size: `discriminator (1 B) + buyer_owner (32 B)`.
const STAMP_IX_DATA_LEN: usize = 33;

/// Token-2022 Transfer Hook `execute(amount: u64)`.
///
/// Enforces three crisp rules while the Meteora DBC bonding curve is live:
/// - **BUY** (`base_vault -> buyer`): requires canonical ATA + preceding `StampBuyPass(buyer)` + optional cap.
/// - **SELL** (`buyer -> base_vault`): always allowed (`0%` honeypot, zero backend dependency).
/// - **P2P** (`walletA -> walletB`): blocked until Meteora DBC graduates and auto-revokes this hook.
pub fn process(program_id: &Address, accounts: &[AccountView], data: &[u8]) -> ProgramResult {
    if data.len() != EXECUTE_AMOUNT_LEN {
        return Err(ProgramError::InvalidInstructionData);
    }

    let [source, mint, destination, _owner, _extra_metas, guard_state, sysvar_ixs, ..] = accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };

    // 1. Anti-spoof: confirm we are inside a genuine Token-2022 transfer CPI
    let src_info = read_transfer_account(source, mint.address())?;
    let dest_info = read_transfer_account(destination, mint.address())?;
    if !src_info.is_transferring || !dest_info.is_transferring {
        return Err(WhitelistGuardError::NotTransferring.into());
    }

    // 2. Load and authenticate the per-mint GuardState PDA
    let guard = load_verified_guard(program_id, guard_state, mint.address())?;

    // 3. Classify transfer direction against Meteora DBC's `base_vault`
    let is_from_vault = source.address().as_ref() == guard.base_vault.as_slice();
    let is_to_vault = destination.address().as_ref() == guard.base_vault.as_slice();

    match (is_from_vault, is_to_vault) {
        (true, false) => {
            // === BUY: DBC base_vault -> buyer ===
            verify_canonical_ata(destination, &dest_info.owner, mint.address())?;
            verify_preceding_buy_pass(program_id, sysvar_ixs, &guard.verifier, &dest_info.owner)?;

            if guard.max_wallet_balance > 0 && dest_info.balance > guard.max_wallet_balance {
                return Err(WhitelistGuardError::MaxBalanceExceeded.into());
            }
            Ok(())
        }
        (false, true) => {
            // === SELL: buyer -> DBC base_vault ===
            // 100% permissionless — works even if your backend is permanently offline!
            Ok(())
        }
        _ => {
            // === P2P transfer while curve is live ===
            Err(WhitelistGuardError::P2PDisabledOnCurve.into())
        }
    }
}

fn load_verified_guard(
    program_id: &Address,
    guard_state: &AccountView,
    mint: &Address,
) -> Result<GuardState, ProgramError> {
    if !guard_state.owned_by(program_id) {
        return Err(WhitelistGuardError::InvalidGuardAccount.into());
    }

    let bytes = guard_state.try_borrow()?;
    let guard = GuardState::unpack(&bytes)?;
    if guard.mint.as_slice() != mint.as_ref() {
        return Err(WhitelistGuardError::InvalidGuardAccount.into());
    }

    let expected_pda = Address::create_program_address(
        &[GUARD_STATE_SEED, mint.as_ref(), &[guard.bump]],
        program_id,
    )
    .map_err(|_| WhitelistGuardError::InvalidGuardAccount)?;

    if guard_state.address() != &expected_pda {
        return Err(WhitelistGuardError::InvalidGuardAccount.into());
    }
    Ok(guard)
}

/// Inspects `Sysvar1nstructions[curr_idx - 1]` and proves our backend co-signed
/// `StampBuyPass(expected_buyer)` right before this Meteora DBC swap.
fn verify_preceding_buy_pass(
    program_id: &Address,
    sysvar_ixs: &AccountView,
    expected_verifier: &[u8; 32],
    expected_buyer: &[u8; 32],
) -> ProgramResult {
    if sysvar_ixs.address() != &INSTRUCTIONS_ID {
        return Err(WhitelistGuardError::InvalidSysvarInstructions.into());
    }

    let ixs = Instructions::try_from(sysvar_ixs)
        .map_err(|_| WhitelistGuardError::InvalidSysvarInstructions)?;
    let curr_idx = ixs.load_current_index();
    if curr_idx == 0 {
        return Err(WhitelistGuardError::MissingBuyPass.into());
    }

    let prev_ix = ixs
        .load_instruction_at((curr_idx - 1) as usize)
        .map_err(|_| WhitelistGuardError::MissingBuyPass)?;
    let prev_data = prev_ix.get_instruction_data();

    if prev_ix.get_program_id() != program_id || prev_data.first() != Some(&IX_STAMP_BUY_PASS) {
        return Err(WhitelistGuardError::MissingBuyPass.into());
    }
    if prev_data.len() != STAMP_IX_DATA_LEN || &prev_data[1..33] != expected_buyer.as_slice() {
        return Err(WhitelistGuardError::InvalidBuyPass.into());
    }

    let verifier_meta = prev_ix
        .get_instruction_account_at(0)
        .map_err(|_| WhitelistGuardError::InvalidBuyPass)?;
    if !verifier_meta.is_signer() || verifier_meta.key.as_ref() != expected_verifier.as_slice() {
        return Err(WhitelistGuardError::InvalidBuyPass.into());
    }

    Ok(())
}
