//! Minimal, zero-dependency Token-2022 TLV inspection helpers.
//!
//! Token-2022 accounts store base SPL data in bytes `0..165`, an `AccountType` tag at byte `165`
//! (`1 = Mint`, `2 = Account`), and a sequence of `(type: u16 LE, len: u16 LE, value: [u8; len])`
//! TLV extension records starting at byte `166`.

use pinocchio::{error::ProgramError, AccountView, Address, ProgramResult};

use crate::{
    constants::{ATA_PROGRAM_ID, TOKEN_2022_PROGRAM_ID},
    error::WhitelistGuardError,
    state::{read_pubkey_bytes, read_u64_le},
};

const BASE_ACCOUNT_LEN: usize = 165;
const ACCOUNT_TYPE_OFFSET: usize = 165;
const TLV_START_OFFSET: usize = 166;

const ACCOUNT_TYPE_MINT: u8 = 1;
const ACCOUNT_TYPE_TOKEN_ACCOUNT: u8 = 2;

const MINT_IS_INITIALIZED_OFFSET: usize = 45;
const TOKEN_ACCOUNT_MINT_OFFSET: usize = 0;
const TOKEN_ACCOUNT_OWNER_OFFSET: usize = 32;
const TOKEN_ACCOUNT_AMOUNT_OFFSET: usize = 64;
const TOKEN_ACCOUNT_STATE_OFFSET: usize = 108;
const TOKEN_ACCOUNT_STATE_INITIALIZED: u8 = 1;

/// Token-2022 `ExtensionType::TransferHook` (`authority: 32 B || program_id: 32 B`).
const EXT_TRANSFER_HOOK: u16 = 14;
const EXT_TRANSFER_HOOK_LEN: usize = 64;
const EXT_TRANSFER_HOOK_PROGRAM_OFFSET: usize = 32;

/// Token-2022 `ExtensionType::TransferHookAccount` (`transferring: u8`, `1` only during CPI).
const EXT_TRANSFER_HOOK_ACCOUNT: u16 = 15;
const EXT_TRANSFER_HOOK_ACCOUNT_LEN: usize = 1;

/// Parsed fields needed from a Token-2022 token account during `execute()`.
pub struct TransferAccountInfo {
    pub owner: [u8; 32],
    pub balance: u64,
    pub is_transferring: bool,
}

/// Scans a Token-2022 TLV buffer for `target_ext` and returns its raw value slice.
fn find_tlv_extension(tlv: &[u8], target_ext: u16) -> Result<Option<&[u8]>, ProgramError> {
    let mut cursor = 0usize;
    while cursor.saturating_add(4) <= tlv.len() {
        let ext_type = u16::from_le_bytes([tlv[cursor], tlv[cursor + 1]]);
        let ext_len = u16::from_le_bytes([tlv[cursor + 2], tlv[cursor + 3]]) as usize;
        if ext_type == 0 {
            break; // Uninitialized padding terminates the TLV list
        }
        let val_start = cursor + 4;
        let val_end = val_start
            .checked_add(ext_len)
            .ok_or(ProgramError::InvalidAccountData)?;
        if val_end > tlv.len() {
            return Err(ProgramError::InvalidAccountData);
        }
        if ext_type == target_ext {
            return Ok(Some(&tlv[val_start..val_end]));
        }
        cursor = val_end;
    }
    Ok(None)
}

/// Verifies `mint` is an initialized Token-2022 Mint whose TransferHook points to `hook_program`.
pub fn verify_mint_transfer_hook(mint: &AccountView, hook_program: &Address) -> ProgramResult {
    if !mint.owned_by(&TOKEN_2022_PROGRAM_ID) {
        return Err(ProgramError::InvalidAccountOwner);
    }

    let data = mint.try_borrow()?;
    if data.len() <= TLV_START_OFFSET
        || data[MINT_IS_INITIALIZED_OFFSET] != 1
        || data[ACCOUNT_TYPE_OFFSET] != ACCOUNT_TYPE_MINT
    {
        return Err(WhitelistGuardError::InvalidMintTransferHook.into());
    }

    let Some(ext) = find_tlv_extension(&data[TLV_START_OFFSET..], EXT_TRANSFER_HOOK)? else {
        return Err(WhitelistGuardError::InvalidMintTransferHook.into());
    };
    if ext.len() != EXT_TRANSFER_HOOK_LEN
        || &ext[EXT_TRANSFER_HOOK_PROGRAM_OFFSET..] != hook_program.as_ref()
    {
        return Err(WhitelistGuardError::InvalidMintTransferHook.into());
    }
    Ok(())
}

/// Verifies `token_account` is an initialized Token-2022 account belonging to `expected_mint`.
pub fn verify_initialized_token_account(
    token_account: &AccountView,
    expected_mint: &Address,
) -> ProgramResult {
    if !token_account.owned_by(&TOKEN_2022_PROGRAM_ID) {
        return Err(ProgramError::InvalidAccountOwner);
    }
    let data = token_account.try_borrow()?;
    let mint_bytes = data.get(TOKEN_ACCOUNT_MINT_OFFSET..TOKEN_ACCOUNT_MINT_OFFSET + 32);
    if data.len() < BASE_ACCOUNT_LEN
        || mint_bytes != Some(expected_mint.as_ref())
        || data[TOKEN_ACCOUNT_STATE_OFFSET] != TOKEN_ACCOUNT_STATE_INITIALIZED
    {
        return Err(ProgramError::InvalidAccountData);
    }
    Ok(())
}

/// Reads `(owner, balance, is_transferring)` from a Token-2022 token account.
/// `is_transferring` is `true` ONLY while SPL Token-2022 is actively executing a transfer CPI.
pub fn read_transfer_account(
    token_account: &AccountView,
    expected_mint: &Address,
) -> Result<TransferAccountInfo, ProgramError> {
    if !token_account.owned_by(&TOKEN_2022_PROGRAM_ID) {
        return Err(WhitelistGuardError::NotTransferring.into());
    }

    let data = token_account.try_borrow()?;
    if data.len() <= TLV_START_OFFSET
        || &data[TOKEN_ACCOUNT_MINT_OFFSET..TOKEN_ACCOUNT_MINT_OFFSET + 32]
            != expected_mint.as_ref()
        || data[TOKEN_ACCOUNT_STATE_OFFSET] != TOKEN_ACCOUNT_STATE_INITIALIZED
        || data[ACCOUNT_TYPE_OFFSET] != ACCOUNT_TYPE_TOKEN_ACCOUNT
    {
        return Err(WhitelistGuardError::NotTransferring.into());
    }

    let owner = read_pubkey_bytes(&data, TOKEN_ACCOUNT_OWNER_OFFSET)?;
    let balance = read_u64_le(&data, TOKEN_ACCOUNT_AMOUNT_OFFSET)?;
    let is_transferring = match find_tlv_extension(
        &data[TLV_START_OFFSET..],
        EXT_TRANSFER_HOOK_ACCOUNT,
    )? {
        Some(ext) if ext.len() == EXT_TRANSFER_HOOK_ACCOUNT_LEN => ext[0] == 1,
        _ => false,
    };

    Ok(TransferAccountInfo {
        owner,
        balance,
        is_transferring,
    })
}

/// Enforces that `destination` is the canonical Associated Token Account for `(owner, mint)`.
/// Prevents buyers from splitting holdings across auxiliary token accounts to bypass wallet caps.
pub fn verify_canonical_ata(
    destination: &AccountView,
    owner: &[u8; 32],
    mint: &Address,
) -> ProgramResult {
    let (expected_ata, _) = Address::find_program_address(
        &[owner, TOKEN_2022_PROGRAM_ID.as_ref(), mint.as_ref()],
        &ATA_PROGRAM_ID,
    );
    if destination.address() != &expected_ata {
        return Err(WhitelistGuardError::NonCanonicalAta.into());
    }
    Ok(())
}
