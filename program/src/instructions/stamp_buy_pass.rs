use pinocchio::{error::ProgramError, AccountView, ProgramResult};

/// Payload size: `buyer_owner (32 B pubkey)`.
const BUYER_PUBKEY_LEN: usize = 32;

/// Lightweight cryptographic stamp placed immediately before Meteora DBC's `swap2WithTransferHook`.
///
/// Performs zero state writes (~36 compute units on Devnet). Its sole purpose is to record an
/// authenticated `verifier` signature for `buyer_owner` inside `Sysvar1nstructions`, which
/// `execute()` then verifies during the immediately following swap CPI.
///
/// Accounts:
///   0. `[signer]` verifier (your 0-SOL off-chain backend keypair)
pub fn process(accounts: &[AccountView], data: &[u8]) -> ProgramResult {
    if data.len() != BUYER_PUBKEY_LEN {
        return Err(ProgramError::InvalidInstructionData);
    }

    let [verifier, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    if !verifier.is_signer() {
        return Err(ProgramError::MissingRequiredSignature);
    }

    Ok(())
}
