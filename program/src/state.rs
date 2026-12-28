use pinocchio::{error::ProgramError, Address};

use crate::{constants::TRANSFER_HOOK_EXECUTE_DISC, error::WhitelistGuardError};

const STATE_DISCRIMINATOR: u8 = 1;
const STATE_VERSION: u8 = 1;

/// Fixed byte size of `GuardState` (112 bytes, 8-byte aligned).
///
/// Layout:
/// - `0`        : discriminator (`1`)
/// - `1`        : version (`1`)
/// - `2`        : guard_state PDA bump
/// - `3`        : extra_account_metas PDA bump
/// - `4..8`     : reserved padding
/// - `8..40`    : Token-2022 mint pubkey
/// - `40..72`   : Meteora DBC `base_vault` pubkey
/// - `72..104`  : Off-chain 0-SOL `verifier` pubkey
/// - `104..112` : Optional `max_wallet_balance` u64 LE (`0` = unlimited)
pub const GUARD_STATE_LEN: usize = 112;

/// Fixed byte size of our `ExtraAccountMetaList`:
/// - `0..8`   : SPL Transfer Hook `execute` discriminator
/// - `8..12`  : POD slice byte length (`4 + 2 * 35 = 74`)
/// - `12..16` : Account count (`2`)
/// - `16..51` : ExtraAccountMeta #0 (`guard_state`, read-only)
/// - `51..86` : ExtraAccountMeta #1 (`Sysvar1nstructions`, read-only)
pub const EXTRA_METAS_LEN: usize = 86;

const EXTRA_META_ENTRY_LEN: usize = 35;
const EXTRA_META_COUNT: u32 = 2;
const EXTRA_META_DISC_LITERAL_PUBKEY: u8 = 0;

/// Immutable per-mint configuration stored in the `["whitelist-guard", mint]` PDA.
/// Has zero admin/upgrade keys after initialization.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct GuardState {
    pub bump: u8,
    pub extra_metas_bump: u8,
    pub mint: [u8; 32],
    pub base_vault: [u8; 32],
    pub verifier: [u8; 32],
    pub max_wallet_balance: u64,
}

impl GuardState {
    /// Safely deserializes `GuardState` from account bytes without `unsafe`.
    pub fn unpack(data: &[u8]) -> Result<Self, ProgramError> {
        if data.len() != GUARD_STATE_LEN {
            return Err(WhitelistGuardError::InvalidGuardAccount.into());
        }
        if data[0] != STATE_DISCRIMINATOR || data[1] != STATE_VERSION {
            return Err(WhitelistGuardError::InvalidGuardAccount.into());
        }

        Ok(Self {
            bump: data[2],
            extra_metas_bump: data[3],
            mint: read_pubkey_bytes(data, 8)?,
            base_vault: read_pubkey_bytes(data, 40)?,
            verifier: read_pubkey_bytes(data, 72)?,
            max_wallet_balance: read_u64_le(data, 104)?,
        })
    }

    /// Safely serializes `GuardState` into a zeroed 112-byte account buffer without `unsafe`.
    pub fn pack(&self, dst: &mut [u8]) -> Result<(), ProgramError> {
        if dst.len() != GUARD_STATE_LEN {
            return Err(ProgramError::AccountDataTooSmall);
        }
        dst.fill(0);
        dst[0] = STATE_DISCRIMINATOR;
        dst[1] = STATE_VERSION;
        dst[2] = self.bump;
        dst[3] = self.extra_metas_bump;
        dst[8..40].copy_from_slice(&self.mint);
        dst[40..72].copy_from_slice(&self.base_vault);
        dst[72..104].copy_from_slice(&self.verifier);
        dst[104..112].copy_from_slice(&self.max_wallet_balance.to_le_bytes());
        Ok(())
    }
}

/// Writes the SPL Transfer Hook `ExtraAccountMetaList` TLV header and 2 read-only literal accounts.
/// Keeping both accounts read-only guarantees zero write-lock contention across concurrent buyers.
pub fn write_extra_account_metas(
    dst: &mut [u8],
    guard_state: &Address,
    sysvar_instructions: &Address,
) -> Result<(), ProgramError> {
    if dst.len() != EXTRA_METAS_LEN {
        return Err(ProgramError::AccountDataTooSmall);
    }

    let pod_slice_len = (4 + (EXTRA_META_COUNT as usize) * EXTRA_META_ENTRY_LEN) as u32;

    dst[0..8].copy_from_slice(&TRANSFER_HOOK_EXECUTE_DISC);
    dst[8..12].copy_from_slice(&pod_slice_len.to_le_bytes());
    dst[12..16].copy_from_slice(&EXTRA_META_COUNT.to_le_bytes());

    write_readonly_meta(&mut dst[16..51], guard_state);
    write_readonly_meta(&mut dst[51..86], sysvar_instructions);
    Ok(())
}

/// Encodes one 35-byte `spl_tlv_account_resolution::account::ExtraAccountMeta`
/// for a static, non-signer, read-only public key.
fn write_readonly_meta(slot: &mut [u8], address: &Address) {
    slot[0] = EXTRA_META_DISC_LITERAL_PUBKEY;
    slot[1..33].copy_from_slice(address.as_ref());
    slot[33] = 0; // is_signer = false
    slot[34] = 0; // is_writable = false
}

pub fn read_pubkey_bytes(data: &[u8], offset: usize) -> Result<[u8; 32], ProgramError> {
    data.get(offset..offset + 32)
        .and_then(|slice| slice.try_into().ok())
        .ok_or(ProgramError::InvalidAccountData)
}

pub fn read_u64_le(data: &[u8], offset: usize) -> Result<u64, ProgramError> {
    let bytes: [u8; 8] = data
        .get(offset..offset + 8)
        .and_then(|slice| slice.try_into().ok())
        .ok_or(ProgramError::InvalidAccountData)?;
    Ok(u64::from_le_bytes(bytes))
}
