use pinocchio::Address;

/// SPL Token-2022 Program ID.
pub const TOKEN_2022_PROGRAM_ID: Address =
    Address::from_str_const("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

/// SPL Associated Token Account Program ID.
pub const ATA_PROGRAM_ID: Address =
    Address::from_str_const("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

/// Meteora Dynamic Bonding Curve (DBC) Program ID (mainnet + devnet).
pub const METEORA_DBC_PROGRAM_ID: Address =
    Address::from_str_const("dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN");

/// SPL Transfer Hook interface discriminator: `sha256("spl-transfer-hook-interface:execute")[0..8]`.
pub const TRANSFER_HOOK_EXECUTE_DISC: [u8; 8] = [105, 37, 101, 197, 75, 251, 102, 26];

/// Custom instruction discriminators for this program.
pub const IX_INITIALIZE: u8 = 0;
pub const IX_STAMP_BUY_PASS: u8 = 1;

/// PDA seeds.
pub const GUARD_STATE_SEED: &[u8] = b"whitelist-guard";
pub const EXTRA_ACCOUNT_METAS_SEED: &[u8] = b"extra-account-metas";
