pub mod execute;
pub mod initialize;
pub mod stamp_buy_pass;

use pinocchio::{
    cpi::Signer,
    error::ProgramError,
    sysvars::{rent::Rent, Sysvar},
    AccountView, Address, ProgramResult,
};
use pinocchio_system::instructions::{Allocate, Assign, CreateAccount, Transfer};

/// Creates and assigns a rent-exempt PDA owned by `program_id`.
/// Safely handles pre-funded PDAs (anti-DoS if someone sent lamports to the PDA beforehand).
pub fn create_pda_account(
    program_id: &Address,
    payer: &AccountView,
    pda: &AccountView,
    space: usize,
    signers: &[Signer],
) -> ProgramResult {
    if !pda.is_writable() {
        return Err(ProgramError::InvalidAccountData);
    }
    if !pda.owned_by(&pinocchio_system::ID) || pda.data_len() != 0 {
        return Err(ProgramError::AccountAlreadyInitialized);
    }

    if pda.lamports() == 0 {
        CreateAccount::with_minimum_balance(payer, pda, space as u64, program_id, None)?
            .invoke_signed(signers)?;
        return Ok(());
    }

    let required_lamports = Rent::get()?.try_minimum_balance(space)?;
    let shortfall = required_lamports.saturating_sub(pda.lamports());
    if shortfall > 0 {
        Transfer {
            from: payer,
            to: pda,
            lamports: shortfall,
        }
        .invoke()?;
    }
    Allocate {
        account: pda,
        space: space as u64,
    }
    .invoke_signed(signers)?;
    Assign {
        account: pda,
        owner: program_id,
    }
    .invoke_signed(signers)?;
    Ok(())
}
