//! # Payee registry
//!
//! One payee book per smart account. A payee proposed by a low-trust key waits
//! out a hold before it can be paid; the account owner (the guardian) can
//! cancel it, approve it early, or switch the book to approval mode, where only
//! the guardian releases a payee.
//!
//! The registry has no admin and no upgrade path. Every function that changes a
//! book needs that account's own authorization; which of the account's keys may
//! give it is decided by the account's context rules (see `payee-cooloff`).
//!
//! ## Payee states
//!
//! ```text
//!              propose_payee                 hold passes (nothing is written)
//!   Absent ───────────────────▶ Pending ───────────────────────────▶ payable
//!     │                          │   │                                  │
//!     │ add_payee                │   └── approve_payee ──▶ Active ◀─────┤
//!     └──────────▶ Active        │                            │         │
//!                                └──── cancel_payee ◀─────────┴─────────┘
//!                                            │
//!                                            ▼
//!                                  Cancelled (cannot be proposed again
//!                                  until the cooldown passes)
//! ```
#![no_std]

mod storage;
#[cfg(test)]
mod test;

use payee_book_interface::PayeeStatus;
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, Vec,
};
use storage::{Book, Entry};

/// Ledgers per day at the 5-second target close time.
pub const DAY_IN_LEDGERS: u32 = 17_280;
/// Longest hold or cooldown. Kept well under [`storage::TTL_EXTEND_TO`], so an
/// entry always outlives the wait it records.
pub const MAX_WAIT_LEDGERS: u32 = 30 * DAY_IN_LEDGERS;
/// Most payees that may be waiting at once. `clear_pending` and switching
/// approval mode off write one entry per waiting payee, so this also bounds
/// their transaction size.
pub const MAX_PENDING_LIMIT: u32 = 32;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum RegistryError {
    /// The account has no payee book.
    BookNotInitialised = 4100,
    /// The account already has a payee book.
    AlreadyInitialised = 4101,
    /// The hold must be between 1 and [`MAX_WAIT_LEDGERS`] ledgers.
    DelayOutOfRange = 4102,
    /// The pending limit must be between 1 and [`MAX_PENDING_LIMIT`].
    MaxPendingOutOfRange = 4103,
    /// The cooldown must be between 1 and [`MAX_WAIT_LEDGERS`] ledgers.
    CooldownOutOfRange = 4104,
    /// An account cannot be its own payee.
    PayeeIsAccount = 4105,
    /// The payee is already active or already waiting.
    AlreadyListed = 4106,
    /// The payee was cancelled and its cooldown has not passed.
    InCooldown = 4107,
    /// Too many payees are waiting.
    TooManyPending = 4108,
    /// The payee is neither active nor waiting.
    NotListed = 4109,
    /// The payee was not proposed, or the guardian has already decided on it.
    NotPending = 4110,
}

/// A payee that is not payable yet.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingPayee {
    pub payee: Address,
    pub activates_at: u32,
}

#[contractevent]
pub struct BookInitialised {
    #[topic]
    pub account: Address,
    pub delay_ledgers: u32,
    pub max_pending: u32,
    pub cooldown_ledgers: u32,
    pub veto: bool,
}

#[contractevent]
pub struct PayeeProposed {
    #[topic]
    pub account: Address,
    #[topic]
    pub payee: Address,
    pub activates_at: u32,
}

/// A waiting payee's hold was started again, by switching approval mode off.
#[contractevent]
pub struct HoldRestarted {
    #[topic]
    pub account: Address,
    #[topic]
    pub payee: Address,
    pub activates_at: u32,
}

#[contractevent]
pub struct PayeeAdded {
    #[topic]
    pub account: Address,
    #[topic]
    pub payee: Address,
}

#[contractevent]
pub struct PayeeApproved {
    #[topic]
    pub account: Address,
    #[topic]
    pub payee: Address,
}

#[contractevent]
pub struct PayeeCancelled {
    #[topic]
    pub account: Address,
    #[topic]
    pub payee: Address,
    pub cooldown_until: u32,
}

#[contractevent]
pub struct PendingCleared {
    #[topic]
    pub account: Address,
    pub cancelled: u32,
}

#[contractevent]
pub struct DelaySet {
    #[topic]
    pub account: Address,
    pub delay_ledgers: u32,
}

#[contractevent]
pub struct VetoSet {
    #[topic]
    pub account: Address,
    pub on: bool,
}

#[contract]
pub struct PayeeRegistry;

#[contractimpl]
impl PayeeRegistry {
    // ---- The guardian ----

    /// Creates the account's payee book.
    ///
    /// `veto: true` starts it in approval mode. There is no default: whoever
    /// sets up the account has to choose.
    pub fn init_book(
        e: Env,
        account: Address,
        delay_ledgers: u32,
        max_pending: u32,
        cooldown_ledgers: u32,
        veto: bool,
    ) {
        account.require_auth();
        if storage::has_book(&e, &account) {
            panic_with_error!(&e, RegistryError::AlreadyInitialised)
        }
        require_wait(&e, delay_ledgers, RegistryError::DelayOutOfRange);
        require_wait(&e, cooldown_ledgers, RegistryError::CooldownOutOfRange);
        if max_pending == 0 || max_pending > MAX_PENDING_LIMIT {
            panic_with_error!(&e, RegistryError::MaxPendingOutOfRange)
        }

        let veto_since = veto.then(|| e.ledger().sequence());
        let book = Book { delay_ledgers, max_pending, cooldown_ledgers, veto_since };
        storage::set_book(&e, &account, &book);
        BookInitialised { account, delay_ledgers, max_pending, cooldown_ledgers, veto }.publish(&e);
    }

    /// Makes a payee payable at once, whatever state it was in.
    pub fn add_payee(e: Env, account: Address, payee: Address) {
        account.require_auth();
        storage::get_book(&e, &account);
        require_not_self(&e, &account, &payee);

        storage::remove_from_index(&e, &account, &payee);
        storage::set_entry(&e, &account, &payee, &Entry::Active);
        PayeeAdded { account, payee }.publish(&e);
    }

    /// Releases a waiting payee early. In approval mode, the only way to
    /// release one. Approving a payee the clock already released is allowed and
    /// changes nothing a payer can see.
    pub fn approve_payee(e: Env, account: Address, payee: Address) {
        account.require_auth();
        storage::get_book(&e, &account);
        let Some(Entry::Pending(_)) = storage::get_entry(&e, &account, &payee) else {
            panic_with_error!(&e, RegistryError::NotPending)
        };

        storage::remove_from_index(&e, &account, &payee);
        storage::set_entry(&e, &account, &payee, &Entry::Active);
        PayeeApproved { account, payee }.publish(&e);
    }

    /// Removes an active or waiting payee and leaves a tombstone, so the same
    /// address cannot be proposed again until the cooldown passes.
    pub fn cancel_payee(e: Env, account: Address, payee: Address) {
        account.require_auth();
        let book = storage::get_book(&e, &account);
        let Some(Entry::Pending(_) | Entry::Active) = storage::get_entry(&e, &account, &payee)
        else {
            panic_with_error!(&e, RegistryError::NotListed)
        };

        storage::remove_from_index(&e, &account, &payee);
        let cooldown_until = e.ledger().sequence() + book.cooldown_ledgers;
        storage::set_entry(&e, &account, &payee, &Entry::Cancelled(cooldown_until));
        PayeeCancelled { account, payee, cooldown_until }.publish(&e);
    }

    /// Cancels every payee that is still waiting. Payees whose hold has already
    /// passed stay payable. Returns how many were cancelled.
    pub fn clear_pending(e: Env, account: Address) -> u32 {
        account.require_auth();
        let book = storage::get_book(&e, &account);
        let cooldown_until = e.ledger().sequence() + book.cooldown_ledgers;

        let waiting = still_waiting(&e, &account, &book);
        for PendingPayee { payee, .. } in waiting.iter() {
            storage::set_entry(&e, &account, &payee, &Entry::Cancelled(cooldown_until));
        }
        storage::set_index(&e, &account, &Vec::new(&e));

        let cancelled = waiting.len();
        PendingCleared { account, cancelled }.publish(&e);
        cancelled
    }

    /// Changes the hold for payees proposed from now on. Payees already waiting
    /// keep the ledger they were given, unless `set_veto` later moves it back.
    pub fn set_delay(e: Env, account: Address, delay_ledgers: u32) {
        account.require_auth();
        let mut book = storage::get_book(&e, &account);
        require_wait(&e, delay_ledgers, RegistryError::DelayOutOfRange);

        book.delay_ledgers = delay_ledgers;
        storage::set_book(&e, &account, &book);
        DelaySet { account, delay_ledgers }.publish(&e);
    }

    /// Switches approval mode.
    ///
    /// On: every payee still inside its hold now waits for the guardian, and so
    /// does every later proposal. A payee whose hold had already passed stays
    /// payable. Switching it on twice changes nothing.
    ///
    /// Off: the clock decides again, and every waiting payee starts a full hold
    /// from now. Without that, proposals the guardian ignored because they
    /// could not go anywhere would all become payable at the switch.
    pub fn set_veto(e: Env, account: Address, on: bool) {
        account.require_auth();
        let mut book = storage::get_book(&e, &account);
        if on == book.veto_since.is_some() {
            // Moving `veto_since` forward would release payees it is holding.
            return;
        }

        if on {
            book.veto_since = Some(e.ledger().sequence());
        } else {
            restart_holds(&e, &account, &book);
            book.veto_since = None;
        }
        storage::set_book(&e, &account, &book);
        VetoSet { account, on }.publish(&e);
    }

    // ---- The low-trust key ----

    /// Asks for a new payee. It becomes payable when the hold passes, unless
    /// the guardian cancels it first. Returns the ledger at which it does.
    pub fn propose_payee(e: Env, account: Address, payee: Address) -> u32 {
        account.require_auth();
        let book = storage::get_book(&e, &account);
        require_not_self(&e, &account, &payee);

        let now = e.ledger().sequence();
        match storage::get_entry(&e, &account, &payee) {
            Some(Entry::Active | Entry::Pending(_)) => {
                panic_with_error!(&e, RegistryError::AlreadyListed)
            }
            Some(Entry::Cancelled(cooldown_until)) if now < cooldown_until => {
                panic_with_error!(&e, RegistryError::InCooldown)
            }
            Some(Entry::Cancelled(_)) | None => {}
        }

        let mut index = still_waiting(&e, &account, &book);
        if index.len() >= book.max_pending {
            panic_with_error!(&e, RegistryError::TooManyPending)
        }

        let activates_at = now + book.delay_ledgers;
        index.push_back(PendingPayee { payee: payee.clone(), activates_at });
        storage::set_index(&e, &account, &index);
        storage::set_entry(&e, &account, &payee, &Entry::Pending(activates_at));
        PayeeProposed { account, payee, activates_at }.publish(&e);
        activates_at
    }

    // ---- Anyone ----

    /// The one definition of whether a payee is payable. `payee-cooloff` calls
    /// this on every payment.
    ///
    /// Takes no authorization: it runs inside the account's `__check_auth`.
    pub fn payee_status(e: Env, account: Address, payee: Address) -> PayeeStatus {
        let book = storage::get_book(&e, &account);
        match storage::get_entry(&e, &account, &payee) {
            None => PayeeStatus::Absent,
            Some(Entry::Active) => PayeeStatus::Active,
            Some(Entry::Cancelled(cooldown_until)) => PayeeStatus::Cancelled(cooldown_until),
            Some(Entry::Pending(activates_at)) => pending_status(&e, &book, activates_at),
        }
    }

    /// `payee_status == Active`.
    pub fn is_active(e: Env, account: Address, payee: Address) -> bool {
        Self::payee_status(e, account, payee) == PayeeStatus::Active
    }

    /// Every payee that is still waiting, for the guardian to review.
    ///
    /// A payee the clock released is no longer listed here and can still be
    /// cancelled by address. `PayeeProposed` events are the record of those.
    pub fn get_pending(e: Env, account: Address) -> Vec<PendingPayee> {
        let book = storage::get_book(&e, &account);
        still_waiting(&e, &account, &book)
    }

    /// The account's settings.
    pub fn get_book(e: Env, account: Address) -> Book {
        storage::get_book(&e, &account)
    }
}

/// Approval mode wins over the clock: a payee it holds stays held after its
/// hold has passed.
fn pending_status(e: &Env, book: &Book, activates_at: u32) -> PayeeStatus {
    let held_by_guardian = book.veto_since.is_some_and(|since| activates_at > since);
    if held_by_guardian {
        PayeeStatus::AwaitingApproval
    } else if e.ledger().sequence() < activates_at {
        PayeeStatus::Holding(activates_at)
    } else {
        PayeeStatus::Active
    }
}

/// The pending index without the payees the clock has released since it was
/// last written.
fn still_waiting(e: &Env, account: &Address, book: &Book) -> Vec<PendingPayee> {
    let mut waiting = Vec::new(e);
    for item in storage::get_index(e, account).iter() {
        // The payee's own entry decides, not the copy in the index.
        if let Some(Entry::Pending(at)) = storage::get_entry(e, account, &item.payee) {
            if pending_status(e, book, at) != PayeeStatus::Active {
                waiting.push_back(item);
            }
        }
    }
    waiting
}

/// Gives every waiting payee a full hold from this ledger. Never shortens one.
fn restart_holds(e: &Env, account: &Address, book: &Book) {
    let from_now = e.ledger().sequence() + book.delay_ledgers;
    let mut index = Vec::new(e);
    for PendingPayee { payee, activates_at } in still_waiting(e, account, book).iter() {
        let activates_at = activates_at.max(from_now);
        storage::set_entry(e, account, &payee, &Entry::Pending(activates_at));
        index.push_back(PendingPayee { payee: payee.clone(), activates_at });
        HoldRestarted { account: account.clone(), payee, activates_at }.publish(e);
    }
    storage::set_index(e, account, &index);
}

fn require_wait(e: &Env, ledgers: u32, error: RegistryError) {
    if ledgers == 0 || ledgers > MAX_WAIT_LEDGERS {
        panic_with_error!(e, error)
    }
}

fn require_not_self(e: &Env, account: &Address, payee: &Address) {
    if account == payee {
        panic_with_error!(e, RegistryError::PayeeIsAccount)
    }
}
