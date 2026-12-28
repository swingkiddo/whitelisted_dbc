use pinocchio::error::ProgramError;

/// Custom program errors returned by the Whitelisted DBC Transfer Hook (`7001..=7012`).
#[repr(u32)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum WhitelistGuardError {
    /// Mint is not a Token-2022 mint with a TransferHook extension pointing to this program.
    InvalidMintTransferHook = 7001,
    /// Invalid parameters passed to `Initialize` (e.g., all-zero verifier key).
    InvalidInitParams = 7002,
    /// Anti-spoof check failed: `execute()` was invoked outside an active Token-2022 transfer CPI.
    NotTransferring = 7003,
    /// `guard_state` account is not a valid PDA owned by this program for this mint.
    InvalidGuardAccount = 7004,
    /// Sysvar Instructions account key does not match `Sysvar1nstructions1111111111111111111111111`.
    InvalidSysvarInstructions = 7005,
    /// Buyer destination is not the canonical Associated Token Account for `(dest_owner, mint)`.
    NonCanonicalAta = 7006,
    /// No `StampBuyPass` instruction immediately preceded the Meteora DBC swap (blocks RPC bots).
    MissingBuyPass = 7007,
    /// Preceding `StampBuyPass` was signed by the wrong verifier or targeted a different buyer.
    InvalidBuyPass = 7008,
    /// Buyer's post-swap balance exceeds the configured `max_wallet_balance` cap.
    MaxBalanceExceeded = 7009,
    /// Direct wallet-to-wallet (P2P) transfers are disabled while the bonding curve is live.
    P2PDisabledOnCurve = 7010,
    /// Only the Meteora DBC `pool.creator` may initialize the guard for their pool.
    UnauthorizedPoolCreator = 7011,
    /// Provided DBC pool account is not a valid Meteora DBC pool matching `(mint, base_vault)`.
    InvalidDbcPool = 7012,
}

impl From<WhitelistGuardError> for ProgramError {
    #[inline(always)]
    fn from(err: WhitelistGuardError) -> Self {
        ProgramError::Custom(err as u32)
    }
}
