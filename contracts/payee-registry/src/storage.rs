//! Storage layout.
//!
//! Every key starts with the account, so no account can grow or slow down
//! another's book. Payees are separate entries: a payment reads one, however
//! many payees the book has. Everything is Persistent. A Temporary entry would
//! be deleted when it expired, and a deleted tombstone would let a cancelled
//! payee straight back in.

use soroban_sdk::{contracttype, panic_with_error, Address, Env, IntoVal, TryFromVal, Val, Vec};

use crate::{PendingPayee, RegistryError, DAY_IN_LEDGERS};

/// Twice the longest hold or cooldown (`MAX_WAIT_LEDGERS`).
pub const TTL_EXTEND_TO: u32 = 60 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Book {
    /// Hold given to a newly proposed payee.
    pub delay_ledgers: u32,
    /// Most payees that may wait at once.
    pub max_pending: u32,
    /// How long a cancelled payee cannot be proposed again.
    pub cooldown_ledgers: u32,
    /// Approval mode: the ledger it was switched on, or `None` when it is off.
    pub veto_since: Option<u32>,
}

/// What is stored about a payee. Whether a `Pending` one is payable depends on
/// the ledger and the book, so it is worked out on read, never written.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Entry {
    /// Payable from this ledger, unless approval mode holds it.
    Pending(u32),
    Active,
    /// Cannot be proposed again before this ledger.
    Cancelled(u32),
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Book(Address),
    Payee(Address, Address),
    Index(Address),
}

fn read<V: TryFromVal<Env, Val>>(e: &Env, key: &Key) -> Option<V> {
    let value = e.storage().persistent().get(key)?;
    e.storage().persistent().extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
    Some(value)
}

fn write<V: IntoVal<Env, Val>>(e: &Env, key: &Key, value: &V) {
    e.storage().persistent().set(key, value);
    e.storage().persistent().extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn has_book(e: &Env, account: &Address) -> bool {
    e.storage().persistent().has(&Key::Book(account.clone()))
}

/// Every registry function except `init_book` goes through here first, so an
/// account without a book is refused by all of them.
pub fn get_book(e: &Env, account: &Address) -> Book {
    read(e, &Key::Book(account.clone()))
        .unwrap_or_else(|| panic_with_error!(e, RegistryError::BookNotInitialised))
}

pub fn set_book(e: &Env, account: &Address, book: &Book) {
    write(e, &Key::Book(account.clone()), book);
}

pub fn get_entry(e: &Env, account: &Address, payee: &Address) -> Option<Entry> {
    read(e, &Key::Payee(account.clone(), payee.clone()))
}

pub fn set_entry(e: &Env, account: &Address, payee: &Address, entry: &Entry) {
    write(e, &Key::Payee(account.clone(), payee.clone()), entry);
}

pub fn get_index(e: &Env, account: &Address) -> Vec<PendingPayee> {
    read(e, &Key::Index(account.clone())).unwrap_or_else(|| Vec::new(e))
}

pub fn set_index(e: &Env, account: &Address, index: &Vec<PendingPayee>) {
    write(e, &Key::Index(account.clone()), index);
}

pub fn remove_from_index(e: &Env, account: &Address, payee: &Address) {
    let mut index = get_index(e, account);
    if let Some(i) = index.iter().position(|item| item.payee == *payee) {
        index.remove(i as u32);
        set_index(e, account, &index);
    }
}
