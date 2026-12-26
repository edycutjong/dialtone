//! The seam between `payee-cooloff` (which refuses payments) and
//! `payee-registry` (which knows the payees). Any contract that answers
//! `payee_status` can stand behind the policy.
#![no_std]

use soroban_sdk::{contractclient, contracttype, Address, Env};

/// What the book says about one payee, right now.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum PayeeStatus {
    /// Never listed.
    Absent,
    /// Cancelled by the guardian. Cannot be proposed again before this ledger.
    Cancelled(u32),
    /// Proposed, still inside the hold. Becomes payable at this ledger.
    Holding(u32),
    /// Proposed, and only the guardian's approval can release it.
    AwaitingApproval,
    /// Payable.
    Active,
}

/// The contract error every book function raises when the account has no book.
/// A policy must treat it as a refusal: no book means no payee is known.
pub const BOOK_NOT_INITIALISED: u32 = 4100;

#[contractclient(name = "PayeeBookClient")]
pub trait PayeeBook {
    /// Must not call `account.require_auth()`: the policy asks this from inside
    /// the account's own `__check_auth`, where the account cannot be re-entered.
    fn payee_status(e: Env, account: Address, payee: Address) -> PayeeStatus;
}
