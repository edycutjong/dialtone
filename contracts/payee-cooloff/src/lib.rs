//! # Payee cooling-off policy
//!
//! An OpenZeppelin smart-account [`Policy`] for a key that is easy to steal: a
//! phone, a voice line, an agent. With this policy on its rules, the key can
//! pay the payees its owner knows and ask for new ones. It cannot pay a new
//! one until the hold has passed.
//!
//! Install one instance on two context rules, both signed by the same key:
//!
//! | Rule | Mode | What the key can do |
//! |---|---|---|
//! | `CallContract(token)` | [`Mode::Pay`] | `transfer` from the account to a payee whose status is `Active` |
//! | `CallContract(registry)` | [`Mode::Propose`] | `propose_payee` for the account |
//!
//! Every other call on those two contracts is refused. The payee state lives in
//! a separate registry because Soroban refuses re-entry: `propose_payee` asks
//! the account for authorization, and the account asks this policy, while the
//! registry is still on the call stack.
//!
//! ## What it does not do
//!
//! It limits who is paid, not how much. Put a `spending_limit` policy on the
//! same `Pay` rule for that.
#![no_std]

#[cfg(test)]
mod test;

use payee_book_interface::{PayeeBookClient, PayeeStatus, BOOK_NOT_INITIALISED};
use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, Error, Symbol, TryFromVal, Val, Vec,
};
use stellar_accounts::{
    policies::Policy,
    smart_account::{ContextRule, ContextRuleType, Signer},
};

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_EXTEND_TO: u32 = 60 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_EXTEND_TO - DAY_IN_LEDGERS;

/// Most rules one account may put this policy on: one `Propose` rule and up to
/// seven tokens. Keeps the per-account list to one small entry.
pub const MAX_INSTALLS: u32 = 8;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum CooloffError {
    /// The payee is new and its hold has not passed.
    PayeeStillHolding = 4150,
    /// The payee is new and the guardian has not approved it.
    PayeeAwaitingApproval = 4151,
    /// The payee was never listed, or was cancelled.
    PayeeNotActive = 4152,
    /// The rule allows one function on this contract, and this is another.
    NotWhitelistedCall = 4153,
    /// The right function with arguments this policy does not accept.
    BadArgs = 4154,
    /// None of the rule's signers signed.
    NoSigner = 4155,
    /// The policy is not installed on this rule.
    NotInstalled = 4156,
    /// The policy is already installed on this rule.
    AlreadyInstalled = 4157,
    /// The account has reached [`MAX_INSTALLS`].
    TooManyInstalls = 4158,
    /// The mode does not fit the contract this rule covers.
    BadParams = 4159,
    /// The account has no payee book, so no payee is known.
    BookNotInitialised = 4160,
    /// The registry did not give a usable answer.
    RegistryUnavailable = 4161,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Mode {
    Pay,
    Propose,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CooloffParams {
    pub mode: Mode,
    /// The payee registry that holds the account's book.
    pub registry: Address,
}

/// One rule this policy is installed on.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Install {
    pub rule_id: u32,
    pub mode: Mode,
    pub registry: Address,
    /// The contract the rule covers: the token in `Pay` mode, the registry in
    /// `Propose` mode.
    pub target: Address,
}

#[contractevent]
pub struct CooloffInstalled {
    #[topic]
    pub smart_account: Address,
    pub rule_id: u32,
    pub mode: Mode,
    pub registry: Address,
    pub target: Address,
}

#[contractevent]
pub struct CooloffUninstalled {
    #[topic]
    pub smart_account: Address,
    pub rule_id: u32,
}

#[contracttype]
enum Key {
    Installs(Address),
}

#[contract]
pub struct PayeeCooloff;

#[contractimpl]
impl Policy for PayeeCooloff {
    type AccountParams = CooloffParams;

    /// Panics unless the call is the one thing this rule allows. Changes no
    /// state: storage lifetimes are the only thing it touches.
    fn enforce(
        e: &Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        // The account leaves this check to its policies. On a rule that has
        // policies it accepts a call nobody signed, unless a policy objects.
        if authenticated_signers.is_empty() {
            panic_with_error!(e, CooloffError::NoSigner)
        }

        let install = find(&installs(e, &smart_account), context_rule.id)
            .unwrap_or_else(|| panic_with_error!(e, CooloffError::NotInstalled));

        let Context::Contract(call) = context else {
            panic_with_error!(e, CooloffError::NotWhitelistedCall)
        };
        if call.contract != install.target {
            panic_with_error!(e, CooloffError::NotWhitelistedCall)
        }

        match install.mode {
            Mode::Pay => enforce_pay(e, &call, &install.registry, &smart_account),
            Mode::Propose => enforce_propose(e, &call, &smart_account),
        }
    }

    fn install(
        e: &Env,
        install_params: CooloffParams,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();

        let CooloffParams { mode, registry } = install_params;
        let ContextRuleType::CallContract(target) = context_rule.context_type else {
            panic_with_error!(e, CooloffError::BadParams)
        };
        if (mode == Mode::Propose) != (target == registry) {
            panic_with_error!(e, CooloffError::BadParams)
        }

        let mut list = installs(e, &smart_account);
        if find(&list, context_rule.id).is_some() {
            panic_with_error!(e, CooloffError::AlreadyInstalled)
        }
        if list.len() >= MAX_INSTALLS {
            panic_with_error!(e, CooloffError::TooManyInstalls)
        }

        let rule_id = context_rule.id;
        list.push_back(Install {
            rule_id,
            mode,
            registry: registry.clone(),
            target: target.clone(),
        });
        set_installs(e, &smart_account, &list);
        CooloffInstalled { smart_account, rule_id, mode, registry, target }.publish(e);
    }

    fn uninstall(e: &Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();

        let mut list = installs(e, &smart_account);
        let Some(i) = list.iter().position(|install| install.rule_id == context_rule.id) else {
            panic_with_error!(e, CooloffError::NotInstalled)
        };
        list.remove(i as u32);
        set_installs(e, &smart_account, &list);
        CooloffUninstalled { smart_account, rule_id: context_rule.id }.publish(e);
    }
}

#[contractimpl]
impl PayeeCooloff {
    /// Every rule of this account that the policy guards, so anyone can check
    /// what the account's keys are limited to.
    pub fn installed(e: Env, account: Address) -> Vec<Install> {
        installs(&e, &account)
    }
}

/// Allows `transfer(from = the account, to = an active payee, amount)`.
fn enforce_pay(e: &Env, call: &ContractContext, registry: &Address, account: &Address) {
    if call.fn_name != Symbol::new(e, "transfer") {
        panic_with_error!(e, CooloffError::NotWhitelistedCall)
    }
    if call.args.len() != 3 || address_arg(e, call, 0) != *account {
        panic_with_error!(e, CooloffError::BadArgs)
    }
    // A muxed `to` is not an `Address`, so it stops here: one payee cannot
    // appear under a second name the guardian never saw.
    let payee = address_arg(e, call, 1);

    let error = match PayeeBookClient::new(e, registry).try_payee_status(account, &payee) {
        Ok(Ok(PayeeStatus::Active)) => return,
        Ok(Ok(PayeeStatus::Holding(_))) => CooloffError::PayeeStillHolding,
        Ok(Ok(PayeeStatus::AwaitingApproval)) => CooloffError::PayeeAwaitingApproval,
        Ok(Ok(PayeeStatus::Absent | PayeeStatus::Cancelled(_))) => CooloffError::PayeeNotActive,
        Err(Ok(err)) if err == Error::from_contract_error(BOOK_NOT_INITIALISED) => {
            CooloffError::BookNotInitialised
        }
        _ => CooloffError::RegistryUnavailable,
    };
    panic_with_error!(e, error)
}

/// Allows `propose_payee(account, payee)`. This is the only thing between the
/// key and the registry's guardian functions, which match the same rule.
///
/// Does not read the registry: it is on the call stack and cannot be entered
/// again. The registry makes its own checks once the call is authorized.
fn enforce_propose(e: &Env, call: &ContractContext, account: &Address) {
    if call.fn_name != Symbol::new(e, "propose_payee") {
        panic_with_error!(e, CooloffError::NotWhitelistedCall)
    }
    if call.args.len() != 2
        || address_arg(e, call, 0) != *account
        || address_arg(e, call, 1) == *account
    {
        panic_with_error!(e, CooloffError::BadArgs)
    }
}

fn address_arg(e: &Env, call: &ContractContext, i: u32) -> Address {
    let arg: Option<Val> = call.args.get(i);
    arg.and_then(|val| Address::try_from_val(e, &val).ok())
        .unwrap_or_else(|| panic_with_error!(e, CooloffError::BadArgs))
}

fn find(list: &Vec<Install>, rule_id: u32) -> Option<Install> {
    list.iter().find(|install| install.rule_id == rule_id)
}

fn installs(e: &Env, account: &Address) -> Vec<Install> {
    let key = Key::Installs(account.clone());
    let Some(list) = e.storage().persistent().get(&key) else { return Vec::new(e) };
    e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
    list
}

fn set_installs(e: &Env, account: &Address, list: &Vec<Install>) {
    let key = Key::Installs(account.clone());
    if list.is_empty() {
        e.storage().persistent().remove(&key);
        return;
    }
    e.storage().persistent().set(&key, list);
    e.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}
