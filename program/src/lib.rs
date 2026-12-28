#![cfg_attr(any(target_os = "solana", target_arch = "bpf"), no_std)]

//! Minimal Pinocchio Token-2022 Transfer Hook for Whitelisted Meteora DBC Curves.
//!
//! Modules:
//! - [`constants`]    — Program IDs, discriminators, and PDA seeds
//! - [`error`]        — Explicit error enum (`7001..=7012`)
//! - [`state`]        — Safe, zero-`unsafe` `GuardState` & `ExtraAccountMetaList` codecs
//! - [`token2022`]    — Token-2022 TLV inspection (`TransferHook`, `transferring`, canonical ATA)
//! - [`meteora_dbc`]  — Meteora DBC pool ownership & creator verification
//! - [`instructions`] — `initialize`, `stamp_buy_pass`, and `execute`

pub mod constants;
pub mod error;
pub mod instructions;
pub mod meteora_dbc;
pub mod state;
pub mod token2022;

use pinocchio::{error::ProgramError, AccountView, Address, ProgramResult};

use crate::constants::{IX_INITIALIZE, IX_STAMP_BUY_PASS, TRANSFER_HOOK_EXECUTE_DISC};

#[cfg(all(
    feature = "bpf-entrypoint",
    any(target_os = "solana", target_arch = "bpf")
))]
mod entrypoint {
    use pinocchio::{no_allocator, nostd_panic_handler, program_entrypoint};

    program_entrypoint!(super::process_instruction);
    no_allocator!();
    nostd_panic_handler!();
}

pub fn process_instruction(
    program_id: &Address,
    accounts: &mut [AccountView],
    data: &[u8],
) -> ProgramResult {
    // SPL Token-2022 invokes `execute(amount)` with an 8-byte SHA-256 discriminator
    if let Some(amount_bytes) = data.strip_prefix(&TRANSFER_HOOK_EXECUTE_DISC) {
        return instructions::execute::process(program_id, accounts, amount_bytes);
    }

    match data.split_first() {
        Some((&IX_INITIALIZE, payload)) => {
            instructions::initialize::process(program_id, accounts, payload)
        }
        Some((&IX_STAMP_BUY_PASS, payload)) => {
            instructions::stamp_buy_pass::process(accounts, payload)
        }
        _ => Err(ProgramError::InvalidInstructionData),
    }
}
