//! Byte-exact validation of Meteora DBC `VirtualPool` / `TransferHookPool` accounts.
//!
//! Layout of Meteora DBC `PoolState` (after the 8-byte Anchor account discriminator):
//! - `0..8`     : Anchor discriminator (`VirtualPool` or `TransferHookPool`)
//! - `8..72`    : `volatility_tracker` (64 bytes)
//! - `72..104`  : `config` pubkey
//! - `104..136` : `creator` pubkey
//! - `136..168` : `base_mint` pubkey
//! - `168..200` : `base_vault` pubkey

use pinocchio::{AccountView, Address, ProgramResult};

use crate::{constants::METEORA_DBC_PROGRAM_ID, error::WhitelistGuardError};

const DBC_POOL_MIN_LEN: usize = 424;
const VIRTUAL_POOL_DISC: [u8; 8] = [213, 224, 5, 209, 98, 69, 119, 92];
const TRANSFER_HOOK_POOL_DISC: [u8; 8] = [237, 219, 184, 23, 42, 189, 169, 35];

const OFFSET_CREATOR: usize = 104;
const OFFSET_BASE_MINT: usize = 136;
const OFFSET_BASE_VAULT: usize = 168;

/// Verifies that `dbc_pool` is a real Meteora DBC pool matching `(mint, base_vault)`
/// AND that `expected_creator` is the pool's recorded creator (preventing front-run initialization).
pub fn verify_dbc_pool_creator(
    dbc_pool: &AccountView,
    expected_creator: &Address,
    expected_mint: &Address,
    expected_base_vault: &Address,
) -> ProgramResult {
    if !dbc_pool.owned_by(&METEORA_DBC_PROGRAM_ID) {
        return Err(WhitelistGuardError::InvalidDbcPool.into());
    }

    let data = dbc_pool.try_borrow()?;
    if data.len() < DBC_POOL_MIN_LEN {
        return Err(WhitelistGuardError::InvalidDbcPool.into());
    }

    let disc = &data[0..8];
    if disc != VIRTUAL_POOL_DISC && disc != TRANSFER_HOOK_POOL_DISC {
        return Err(WhitelistGuardError::InvalidDbcPool.into());
    }

    let base_mint = &data[OFFSET_BASE_MINT..OFFSET_BASE_MINT + 32];
    let base_vault = &data[OFFSET_BASE_VAULT..OFFSET_BASE_VAULT + 32];
    if base_mint != expected_mint.as_ref() || base_vault != expected_base_vault.as_ref() {
        return Err(WhitelistGuardError::InvalidDbcPool.into());
    }

    let creator = &data[OFFSET_CREATOR..OFFSET_CREATOR + 32];
    if creator != expected_creator.as_ref() {
        return Err(WhitelistGuardError::UnauthorizedPoolCreator.into());
    }

    Ok(())
}
