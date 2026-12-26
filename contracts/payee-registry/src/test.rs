extern crate std;

use payee_book_interface::BOOK_NOT_INITIALISED;
use proptest::prelude::*;
use soroban_sdk::{
    testutils::{
        storage::Persistent as _, Address as _, AuthorizedFunction, Events as _, Ledger as _,
    },
    Error, Event as _, IntoVal, InvokeError, Symbol,
};
use std::vec::Vec as StdVec;

use super::*;

const DELAY: u32 = 10;
const COOLDOWN: u32 = 100;
const MAX_PENDING: u32 = 3;
const START: u32 = 1_000;

struct Fixture {
    e: Env,
    book: PayeeRegistryClient<'static>,
    account: Address,
    mama: Address,
    kevin: Address,
}

fn setup(veto: bool) -> Fixture {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_sequence_number(START);
    let book = PayeeRegistryClient::new(&e, &e.register(PayeeRegistry, ()));
    let [account, mama, kevin] = core::array::from_fn(|_| Address::generate(&e));
    book.init_book(&account, &DELAY, &MAX_PENDING, &COOLDOWN, &veto);
    Fixture { e, book, account, mama, kevin }
}

impl Fixture {
    fn status(&self, payee: &Address) -> PayeeStatus {
        self.book.payee_status(&self.account, payee)
    }
    fn pass(&self, ledgers: u32) {
        self.e.ledger().with_mut(|l| l.sequence_number += ledgers);
    }
}

fn code<T: core::fmt::Debug, C: core::fmt::Debug>(
    result: Result<Result<T, C>, Result<Error, InvokeError>>,
) -> u32 {
    result.unwrap_err().expect("a typed contract error").get_code()
}

// ---- The hold ----

#[test]
fn a_new_payee_is_held_until_the_exact_ledger_its_hold_ends() {
    let f = setup(false);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Absent);

    let activates_at = f.book.propose_payee(&f.account, &f.kevin);
    assert_eq!(activates_at, START + DELAY);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Holding(activates_at));

    f.pass(DELAY - 1);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Holding(activates_at));
    assert!(!f.book.is_active(&f.account, &f.kevin));

    f.pass(1);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Active);
    assert!(f.book.is_active(&f.account, &f.kevin));
}

#[test]
fn proposing_again_does_not_restart_or_shorten_the_hold() {
    let f = setup(false);
    let activates_at = f.book.propose_payee(&f.account, &f.kevin);
    f.pass(4);
    assert_eq!(
        code(f.book.try_propose_payee(&f.account, &f.kevin)),
        RegistryError::AlreadyListed as u32
    );
    assert_eq!(f.status(&f.kevin), PayeeStatus::Holding(activates_at));
}

#[test]
fn a_shorter_delay_does_not_release_a_payee_already_waiting() {
    let f = setup(false);
    let activates_at = f.book.propose_payee(&f.account, &f.kevin);
    f.book.set_delay(&f.account, &1);
    f.pass(5);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Holding(activates_at));
    assert_eq!(f.book.propose_payee(&f.account, &f.mama), START + 5 + 1);
}

#[test]
fn the_guardian_can_add_a_payee_with_no_hold() {
    let f = setup(false);
    f.book.add_payee(&f.account, &f.mama);
    assert_eq!(f.status(&f.mama), PayeeStatus::Active);
}

#[test]
fn adding_a_waiting_payee_frees_its_pending_slot() {
    let f = setup(false);
    f.book.propose_payee(&f.account, &f.kevin);
    f.book.add_payee(&f.account, &f.kevin);
    assert!(f.book.get_pending(&f.account).is_empty());
    assert_eq!(f.book.clear_pending(&f.account), 0);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Active);
}

// ---- Cancel ----

#[test]
fn a_cancelled_payee_stays_out_after_its_hold_would_have_ended() {
    let f = setup(false);
    f.book.propose_payee(&f.account, &f.kevin);
    f.book.cancel_payee(&f.account, &f.kevin);
    f.pass(DELAY);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Cancelled(START + COOLDOWN));
}

#[test]
fn a_cancelled_payee_cannot_be_proposed_until_the_cooldown_ends() {
    let f = setup(false);
    f.book.propose_payee(&f.account, &f.kevin);
    f.book.cancel_payee(&f.account, &f.kevin);

    f.pass(COOLDOWN - 1);
    assert_eq!(
        code(f.book.try_propose_payee(&f.account, &f.kevin)),
        RegistryError::InCooldown as u32
    );
    f.pass(1);
    let activates_at = f.book.propose_payee(&f.account, &f.kevin);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Holding(activates_at));
}

#[test]
fn the_guardian_can_overrule_a_cooldown() {
    let f = setup(false);
    f.book.propose_payee(&f.account, &f.kevin);
    f.book.cancel_payee(&f.account, &f.kevin);
    f.book.add_payee(&f.account, &f.kevin);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Active);
}

#[test]
fn an_active_payee_can_be_cancelled_and_only_a_listed_one() {
    let f = setup(false);
    f.book.add_payee(&f.account, &f.mama);
    f.book.cancel_payee(&f.account, &f.mama);
    assert_eq!(f.status(&f.mama), PayeeStatus::Cancelled(START + COOLDOWN));

    let not_listed = RegistryError::NotListed as u32;
    assert_eq!(code(f.book.try_cancel_payee(&f.account, &f.mama)), not_listed);
    assert_eq!(code(f.book.try_cancel_payee(&f.account, &f.kevin)), not_listed);
}

// ---- Approval mode ----

#[test]
fn in_approval_mode_time_releases_nobody() {
    let f = setup(true);
    f.book.propose_payee(&f.account, &f.kevin);
    assert_eq!(f.status(&f.kevin), PayeeStatus::AwaitingApproval);
    f.pass(DELAY * 5);
    assert_eq!(f.status(&f.kevin), PayeeStatus::AwaitingApproval);

    f.book.approve_payee(&f.account, &f.kevin);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Active);
    assert!(f.book.get_pending(&f.account).is_empty());
}

#[test]
fn switching_approval_on_holds_waiting_payees_and_not_released_ones() {
    let f = setup(false);
    f.book.propose_payee(&f.account, &f.mama);
    f.pass(DELAY);
    f.book.propose_payee(&f.account, &f.kevin);

    f.book.set_veto(&f.account, &true);
    f.pass(DELAY * 2);
    assert_eq!(f.status(&f.mama), PayeeStatus::Active);
    assert_eq!(f.status(&f.kevin), PayeeStatus::AwaitingApproval);

    let waiting: StdVec<_> = f.book.get_pending(&f.account).iter().map(|p| p.payee).collect();
    assert_eq!(waiting, core::slice::from_ref(&f.kevin));
}

#[test]
fn a_payee_released_on_the_switch_ledger_stays_released() {
    let f = setup(false);
    let activates_at = f.book.propose_payee(&f.account, &f.kevin);
    f.pass(DELAY);
    assert_eq!(f.e.ledger().sequence(), activates_at);
    f.book.set_veto(&f.account, &true);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Active);
}

#[test]
fn switching_approval_on_twice_releases_nobody() {
    let f = setup(false);
    f.book.propose_payee(&f.account, &f.kevin);
    f.book.set_veto(&f.account, &true);
    f.pass(DELAY * 2);
    f.book.set_veto(&f.account, &true);
    assert_eq!(f.status(&f.kevin), PayeeStatus::AwaitingApproval);
}

#[test]
fn switching_approval_off_starts_a_full_hold_and_releases_nobody_at_once() {
    let f = setup(true);
    f.book.propose_payee(&f.account, &f.kevin);
    f.pass(DELAY * 50);

    f.book.set_veto(&f.account, &false);
    let activates_at = f.e.ledger().sequence() + DELAY;
    assert_eq!(f.status(&f.kevin), PayeeStatus::Holding(activates_at));
    f.book.set_veto(&f.account, &true);
    f.book.set_veto(&f.account, &false);
    let restarted =
        HoldRestarted { account: f.account.clone(), payee: f.kevin.clone(), activates_at };
    let switched = VetoSet { account: f.account.clone(), on: false };
    let id = &f.book.address;
    assert_eq!(f.e.events().all(), [restarted.to_xdr(&f.e, id), switched.to_xdr(&f.e, id)]);

    // Off and on again on one ledger does not slip anyone through either.
    f.book.set_veto(&f.account, &true);
    assert_eq!(f.status(&f.kevin), PayeeStatus::AwaitingApproval);
    f.book.set_veto(&f.account, &false);

    f.pass(DELAY);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Active);
    f.book.set_veto(&f.account, &true);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Active);
}

#[test]
fn switching_approval_off_never_shortens_a_hold() {
    let f = setup(true);
    let activates_at = f.book.propose_payee(&f.account, &f.kevin);
    f.book.set_delay(&f.account, &1);
    f.book.set_veto(&f.account, &false);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Holding(activates_at));
}

#[test]
fn only_a_waiting_payee_can_be_approved() {
    let f = setup(true);
    let not_pending = RegistryError::NotPending as u32;
    assert_eq!(code(f.book.try_approve_payee(&f.account, &f.kevin)), not_pending);
    f.book.add_payee(&f.account, &f.kevin);
    assert_eq!(code(f.book.try_approve_payee(&f.account, &f.kevin)), not_pending);
    f.book.cancel_payee(&f.account, &f.kevin);
    assert_eq!(code(f.book.try_approve_payee(&f.account, &f.kevin)), not_pending);
}

// ---- The pending limit ----

#[test]
fn proposals_stop_at_the_limit_until_a_slot_frees() {
    let f = setup(false);
    for _ in 0..MAX_PENDING {
        f.book.propose_payee(&f.account, &Address::generate(&f.e));
    }
    assert_eq!(
        code(f.book.try_propose_payee(&f.account, &f.kevin)),
        RegistryError::TooManyPending as u32
    );
    // The clock frees slots: released payees no longer count as waiting.
    f.pass(DELAY);
    f.book.propose_payee(&f.account, &f.kevin);
    assert_eq!(f.book.get_pending(&f.account).len(), 1);
}

#[test]
fn clearing_cancels_waiting_payees_and_leaves_released_ones() {
    let f = setup(false);
    f.book.propose_payee(&f.account, &f.mama);
    f.pass(DELAY);
    f.book.propose_payee(&f.account, &f.kevin);

    assert_eq!(f.book.clear_pending(&f.account), 1);
    assert_eq!(f.status(&f.mama), PayeeStatus::Active);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Cancelled(START + DELAY + COOLDOWN));
    assert_eq!(
        code(f.book.try_propose_payee(&f.account, &f.kevin)),
        RegistryError::InCooldown as u32
    );
}

#[test]
fn a_full_book_can_be_switched_and_cleared_in_one_transaction_each() {
    let f = setup(false);
    let big = Address::generate(&f.e);
    f.book.init_book(&big, &DELAY, &MAX_PENDING_LIMIT, &COOLDOWN, &true);
    for _ in 0..MAX_PENDING_LIMIT {
        f.book.propose_payee(&big, &Address::generate(&f.e));
    }
    // The network allows 200 writes, 132,096 written bytes and 16,384 bytes of
    // events per transaction.
    // Beyond one entry per payee and the index, `other` counts the book, where
    // it changes, and the test's own auth nonce.
    let fits = |other: u32| {
        let used = f.e.cost_estimate().resources();
        assert_eq!(used.write_entries, MAX_PENDING_LIMIT + 1 + other);
        assert!(used.write_bytes < 132_096 / 4, "{} bytes", used.write_bytes);
        let events = used.contract_events_size_bytes;
        assert!(events < 16_384 / 2, "{events} bytes of events");
    };
    f.book.set_veto(&big, &false);
    fits(2);
    assert_eq!(f.book.clear_pending(&big), MAX_PENDING_LIMIT);
    fits(1);
}

// ---- Setup and limits ----

#[test]
fn without_a_book_every_function_refuses() {
    let f = setup(false);
    let nobody = Address::generate(&f.e);
    let missing = RegistryError::BookNotInitialised as u32;
    assert_eq!(missing, BOOK_NOT_INITIALISED);
    assert_eq!(code(f.book.try_propose_payee(&nobody, &f.kevin)), missing);
    assert_eq!(code(f.book.try_add_payee(&nobody, &f.kevin)), missing);
    assert_eq!(code(f.book.try_approve_payee(&nobody, &f.kevin)), missing);
    assert_eq!(code(f.book.try_cancel_payee(&nobody, &f.kevin)), missing);
    assert_eq!(code(f.book.try_clear_pending(&nobody)), missing);
    assert_eq!(code(f.book.try_set_delay(&nobody, &5)), missing);
    assert_eq!(code(f.book.try_set_veto(&nobody, &true)), missing);
    assert_eq!(code(f.book.try_payee_status(&nobody, &f.kevin)), missing);
    assert_eq!(code(f.book.try_is_active(&nobody, &f.kevin)), missing);
    assert_eq!(code(f.book.try_get_pending(&nobody)), missing);
    assert_eq!(code(f.book.try_get_book(&nobody)), missing);
}

#[test]
fn a_book_cannot_be_created_twice() {
    let f = setup(true);
    assert_eq!(
        code(f.book.try_init_book(&f.account, &1, &1, &1, &false)),
        RegistryError::AlreadyInitialised as u32
    );
    assert_eq!(f.book.get_book(&f.account).delay_ledgers, DELAY);
}

#[test]
fn settings_out_of_range_are_refused() {
    let f = setup(false);
    let new = Address::generate(&f.e);
    let over = MAX_WAIT_LEDGERS + 1;
    let init = |delay: u32, max: u32, cooldown: u32| {
        code(f.book.try_init_book(&new, &delay, &max, &cooldown, &false))
    };
    assert_eq!(init(0, 1, 1), RegistryError::DelayOutOfRange as u32);
    assert_eq!(init(over, 1, 1), RegistryError::DelayOutOfRange as u32);
    assert_eq!(init(1, 0, 1), RegistryError::MaxPendingOutOfRange as u32);
    assert_eq!(init(1, MAX_PENDING_LIMIT + 1, 1), RegistryError::MaxPendingOutOfRange as u32);
    assert_eq!(init(1, 1, 0), RegistryError::CooldownOutOfRange as u32);
    assert_eq!(init(1, 1, over), RegistryError::CooldownOutOfRange as u32);
    assert_eq!(code(f.book.try_set_delay(&f.account, &0)), RegistryError::DelayOutOfRange as u32);
    f.book.init_book(&new, &MAX_WAIT_LEDGERS, &MAX_PENDING_LIMIT, &MAX_WAIT_LEDGERS, &false);
}

#[test]
fn an_account_cannot_be_its_own_payee() {
    let f = setup(false);
    let own = RegistryError::PayeeIsAccount as u32;
    assert_eq!(code(f.book.try_propose_payee(&f.account, &f.account)), own);
    assert_eq!(code(f.book.try_add_payee(&f.account, &f.account)), own);
}

#[test]
fn books_are_separate() {
    let f = setup(false);
    let other = Address::generate(&f.e);
    f.book.init_book(&other, &DELAY, &MAX_PENDING, &COOLDOWN, &false);
    f.book.add_payee(&f.account, &f.mama);
    assert_eq!(f.book.payee_status(&other, &f.mama), PayeeStatus::Absent);
}

// ---- Authorization ----

#[test]
fn every_change_needs_the_accounts_authorization_and_no_view_does() {
    let f = setup(false);
    let (a, k) = (&f.account, &f.kevin);
    let check = |fn_name: &str| {
        let auths = f.e.auths();
        assert_eq!(auths.len(), 1, "{fn_name}");
        assert_eq!(auths[0].0, f.account, "{fn_name}");
        let AuthorizedFunction::Contract((contract, name, _)) = &auths[0].1.function else {
            panic!("{fn_name}")
        };
        assert_eq!((contract, name), (&f.book.address, &Symbol::new(&f.e, fn_name)));
    };

    // First, as `setup` left it: the call that created the book.
    check("init_book");
    f.book.propose_payee(a, k);
    check("propose_payee");
    f.book.approve_payee(a, k);
    check("approve_payee");
    f.book.cancel_payee(a, k);
    check("cancel_payee");
    f.book.add_payee(a, k);
    check("add_payee");
    f.book.clear_pending(a);
    check("clear_pending");
    f.book.set_delay(a, &5);
    check("set_delay");
    f.book.set_veto(a, &true);
    check("set_veto");

    f.book.payee_status(a, k);
    assert!(f.e.auths().is_empty());
    f.book.is_active(a, k);
    assert!(f.e.auths().is_empty());
    f.book.get_pending(a);
    assert!(f.e.auths().is_empty());
}

#[test]
fn without_authorization_nothing_changes() {
    let f = setup(false);
    f.e.set_auths(&[]);
    let new = Address::generate(&f.e);
    assert!(f.book.try_init_book(&new, &1, &1, &1, &false).is_err());
    assert!(f.book.try_get_book(&new).is_err());
    assert!(f.book.try_propose_payee(&f.account, &f.kevin).is_err());
    assert!(f.book.try_add_payee(&f.account, &f.kevin).is_err());
    assert!(f.book.try_set_veto(&f.account, &true).is_err());
    assert_eq!(f.status(&f.kevin), PayeeStatus::Absent);
}

// ---- Events and storage ----

#[test]
fn a_proposal_announces_itself() {
    let f = setup(false);
    f.book.propose_payee(&f.account, &f.kevin);
    let expected = PayeeProposed {
        account: f.account.clone(),
        payee: f.kevin.clone(),
        activates_at: START + DELAY,
    };
    assert_eq!(f.e.events().all(), [expected.to_xdr(&f.e, &f.book.address)]);
}

#[test]
fn reading_a_payee_keeps_it_alive_and_reading_a_stranger_writes_nothing() {
    let f = setup(false);
    f.book.add_payee(&f.account, &f.mama);
    let ttl = |payee: &Address| {
        f.e.as_contract(&f.book.address, || {
            let key: soroban_sdk::Val =
                (Symbol::new(&f.e, "Payee"), f.account.clone(), payee.clone()).into_val(&f.e);
            let storage = f.e.storage().persistent();
            storage.has(&key).then(|| storage.get_ttl(&key))
        })
    };
    assert_eq!(ttl(&f.mama), Some(storage::TTL_EXTEND_TO));

    f.pass(DAY_IN_LEDGERS * 2);
    assert!(ttl(&f.mama).unwrap() < storage::TTL_EXTEND_TO);
    f.status(&f.mama);
    assert_eq!(ttl(&f.mama), Some(storage::TTL_EXTEND_TO));

    f.status(&f.kevin);
    assert_eq!(ttl(&f.kevin), None);
}

#[test]
fn a_tombstone_survives_its_storage_lifetime() {
    let f = setup(false);
    f.book.add_payee(&f.account, &f.mama);
    f.book.propose_payee(&f.account, &f.kevin);
    f.book.cancel_payee(&f.account, &f.kevin);
    // Long past the lifetime: the entries are archived, and come back as they
    // were. An archived tombstone never reads as "never listed".
    f.pass(storage::TTL_EXTEND_TO * 2);
    assert_eq!(f.status(&f.kevin), PayeeStatus::Cancelled(START + COOLDOWN));
    assert_eq!(f.status(&f.mama), PayeeStatus::Active);
}

// ---- Random histories against an independent model ----

/// The payee rules told as a story instead of a formula: every ledger, a
/// waiting payee nobody is holding is released once its time has come, and a
/// released payee stays released.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Told {
    Absent,
    Waiting { at: u32, held: bool },
    Payable { by_guardian: bool },
    Cancelled { until: u32 },
}

struct Model {
    now: u32,
    delay: u32,
    approval_mode: bool,
    payees: [Told; 5],
}

impl Model {
    fn release(&mut self) {
        for p in &mut self.payees {
            if let Told::Waiting { at, held: false } = *p {
                if self.now >= at {
                    *p = Told::Payable { by_guardian: false };
                }
            }
        }
    }
    fn waiting(&self) -> StdVec<usize> {
        (0..self.payees.len()).filter(|i| matches!(self.payees[*i], Told::Waiting { .. })).collect()
    }
    fn status(&self, i: usize) -> PayeeStatus {
        match self.payees[i] {
            Told::Absent => PayeeStatus::Absent,
            Told::Waiting { held: true, .. } => PayeeStatus::AwaitingApproval,
            Told::Waiting { at, held: false } => PayeeStatus::Holding(at),
            Told::Payable { .. } => PayeeStatus::Active,
            Told::Cancelled { until } => PayeeStatus::Cancelled(until),
        }
    }
}

#[derive(Clone, Debug)]
enum Op {
    Propose(usize),
    Add(usize),
    Approve(usize),
    Cancel(usize),
    Clear,
    Veto(bool),
    Delay(u32),
    Pass(u32),
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        4 => (0..5usize).prop_map(Op::Propose),
        1 => (0..5usize).prop_map(Op::Add),
        2 => (0..5usize).prop_map(Op::Approve),
        2 => (0..5usize).prop_map(Op::Cancel),
        1 => Just(Op::Clear),
        3 => any::<bool>().prop_map(Op::Veto),
        1 => (1..12u32).prop_map(Op::Delay),
        4 => (1..15u32).prop_map(Op::Pass),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { failure_persistence: None, ..ProptestConfig::with_cases(256) })]

    #[test]
    fn any_history_matches_the_model(veto in any::<bool>(), ops in prop::collection::vec(op(), 1..50)) {
        const COOL: u32 = 20;
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().set_sequence_number(START);
        let book = PayeeRegistryClient::new(&e, &e.register(PayeeRegistry, ()));
        let account = Address::generate(&e);
        let who: [Address; 5] = core::array::from_fn(|_| Address::generate(&e));
        book.init_book(&account, &DELAY, &MAX_PENDING, &COOL, &veto);
        let mut m = Model { now: START, delay: DELAY, approval_mode: veto, payees: [Told::Absent; 5] };

        for op in ops {
            match op {
                Op::Propose(i) => {
                    let expected = match m.payees[i] {
                        Told::Waiting { .. } | Told::Payable { .. } => Err(RegistryError::AlreadyListed),
                        Told::Cancelled { until } if m.now < until => Err(RegistryError::InCooldown),
                        _ if m.waiting().len() as u32 >= MAX_PENDING => Err(RegistryError::TooManyPending),
                        _ => Ok(m.now + m.delay),
                    };
                    let got = book.try_propose_payee(&account, &who[i]);
                    match expected {
                        Ok(at) => {
                            prop_assert_eq!(got.unwrap().unwrap(), at);
                            m.payees[i] = Told::Waiting { at, held: m.approval_mode };
                        }
                        Err(error) => prop_assert_eq!(code(got), error as u32),
                    }
                }
                Op::Add(i) => {
                    book.add_payee(&account, &who[i]);
                    m.payees[i] = Told::Payable { by_guardian: true };
                }
                Op::Approve(i) => {
                    let got = book.try_approve_payee(&account, &who[i]);
                    match m.payees[i] {
                        // Approving a payee the clock already released makes it
                        // permanent and changes nothing a payer can see.
                        Told::Waiting { .. } | Told::Payable { by_guardian: false } => {
                            prop_assert!(got.is_ok());
                            m.payees[i] = Told::Payable { by_guardian: true };
                        }
                        _ => prop_assert_eq!(code(got), RegistryError::NotPending as u32),
                    }
                }
                Op::Cancel(i) => {
                    let got = book.try_cancel_payee(&account, &who[i]);
                    match m.payees[i] {
                        Told::Waiting { .. } | Told::Payable { .. } => {
                            prop_assert!(got.is_ok());
                            m.payees[i] = Told::Cancelled { until: m.now + COOL };
                        }
                        _ => prop_assert_eq!(code(got), RegistryError::NotListed as u32),
                    }
                }
                Op::Clear => {
                    let waiting = m.waiting();
                    prop_assert_eq!(book.clear_pending(&account), waiting.len() as u32);
                    for i in waiting {
                        m.payees[i] = Told::Cancelled { until: m.now + COOL };
                    }
                }
                Op::Veto(on) => {
                    book.set_veto(&account, &on);
                    m.approval_mode = on;
                    for p in &mut m.payees {
                        if let Told::Waiting { at, held } = p {
                            if *held && !on {
                                *at = (*at).max(m.now + m.delay);
                            }
                            *held = on;
                        }
                    }
                }
                Op::Delay(n) => {
                    book.set_delay(&account, &n);
                    m.delay = n;
                }
                Op::Pass(n) => {
                    for _ in 0..n {
                        m.now += 1;
                        m.release();
                    }
                    e.ledger().set_sequence_number(m.now);
                }
            }
            m.release();

            for (i, payee) in who.iter().enumerate() {
                prop_assert_eq!(book.payee_status(&account, payee), m.status(i), "payee {}", i);
            }
            let mut listed: StdVec<(usize, u32)> = book
                .get_pending(&account)
                .iter()
                .map(|p| (who.iter().position(|w| *w == p.payee).unwrap(), p.activates_at))
                .collect();
            listed.sort();
            let expected: StdVec<(usize, u32)> = (0..m.payees.len())
                .filter_map(|i| match m.payees[i] {
                    Told::Waiting { at, .. } => Some((i, at)),
                    _ => None,
                })
                .collect();
            prop_assert_eq!(listed, expected);
        }
    }
}
