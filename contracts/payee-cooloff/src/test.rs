//! These tests run the real OpenZeppelin v0.8.0 smart account, Ed25519
//! verifier and spending limit (the WASM deployed on testnet, see
//! `contracts/wasm/README.md`), with real signatures checked by the account's
//! own `__check_auth`. Only guardian setup steps use mocked authorization.
//!
//! The story tests run twice: with our two contracts from source, and with the
//! compiled ones in `contracts/wasm`. The rest run from source.
extern crate std;

use ed25519_dalek::{Signer as _, SigningKey};
use payee_registry::{PayeeRegistry, PayeeRegistryClient, RegistryError};
use soroban_sdk::{
    contract, contractimpl,
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::{
        self, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs, Limits,
        ScAddress, ScErrorCode, ScErrorType, ScVal, SorobanAddressCredentials,
        SorobanAuthorizationEntry, SorobanAuthorizedFunction, SorobanAuthorizedInvocation,
        SorobanCredentials, WriteXdr,
    },
    Bytes, BytesN, IntoVal, Map, String, TryIntoVal,
};
use std::{cell::Cell, vec::Vec as StdVec};
use stellar_accounts::{
    policies::spending_limit::{SpendingLimitAccountParams, SpendingLimitError},
    smart_account::{AuthDigestPreimage, AuthPayload, SmartAccountClient, SmartAccountError},
};

use super::*;

mod wasm {
    pub const ACCOUNT: &[u8] = include_bytes!("../../wasm/openzeppelin/smart_account.wasm");
    pub const VERIFIER: &[u8] = include_bytes!("../../wasm/openzeppelin/ed25519_verifier.wasm");
    pub const SPENDING_LIMIT: &[u8] = include_bytes!("../../wasm/openzeppelin/spending_limit.wasm");
    pub const COOLOFF: &[u8] = include_bytes!("../../wasm/payee_cooloff.wasm");
    pub const REGISTRY: &[u8] = include_bytes!("../../wasm/payee_registry.wasm");
}

const XLM: i128 = 10_000_000;
const CAP: i128 = 20 * XLM;
const DELAY: u32 = 10;
const COOLDOWN: u32 = 100;
const START: u32 = 1_000;

const OWNER: u32 = 0;
const PAY: u32 = 1;
const PROPOSE: u32 = 2;

struct Line {
    e: Env,
    account: Address,
    token: Address,
    registry: Address,
    cooloff: Address,
    verifier: Address,
    owner: SigningKey,
    phone: SigningKey,
    mama: Address,
    kevin: Address,
    nonce: Cell<i64>,
}

#[derive(Clone, Copy, PartialEq)]
enum Build {
    Source,
    Compiled,
}

/// An account as Dialtone sets it up: a guardian who owns it, a phone key with
/// two rules, a hold and a cap. Mama is a known payee; Kevin is a stranger.
/// `veto: None` leaves out the payee book.
fn line_with(build: Build, veto: Option<bool>) -> Line {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().set_sequence_number(START);

    let owner = SigningKey::from_bytes(&[1; 32]);
    let phone = SigningKey::from_bytes(&[2; 32]);
    let verifier = e.register(wasm::VERIFIER, ());
    let registry = match build {
        Build::Source => e.register(PayeeRegistry, ()),
        Build::Compiled => e.register(wasm::REGISTRY, ()),
    };
    let token = e.register_stellar_asset_contract_v2(Address::generate(&e)).address();

    // The account runs a rule's policies in address order. Whichever runs
    // first names the refusal, so the payee check gets the lower address.
    let (a, b) = (Address::generate(&e), Address::generate(&e));
    let (cooloff, spending_limit) = if a < b { (a, b) } else { (b, a) };
    match build {
        Build::Source => e.register_at(&cooloff, PayeeCooloff, ()),
        Build::Compiled => e.register_at(&cooloff, wasm::COOLOFF, ()),
    };
    e.register_at(&spending_limit, wasm::SPENDING_LIMIT, ());

    let no_policies: Map<Address, Val> = Map::new(&e);
    let account = e.register(wasm::ACCOUNT, (vec![&e, signer(&e, &verifier, &owner)], no_policies));

    let line = Line {
        mama: Address::generate(&e),
        kevin: Address::generate(&e),
        e,
        account,
        token,
        registry,
        cooloff,
        verifier,
        owner,
        phone,
        nonce: Cell::new(0),
    };
    let e = &line.e;
    if let Some(veto) = veto {
        line.book().init_book(&line.account, &DELAY, &8, &COOLDOWN, &veto);
        line.book().add_payee(&line.account, &line.mama);
    }

    let phone_signer = vec![e, signer(e, &line.verifier, &line.phone)];
    let pay = CooloffParams { mode: Mode::Pay, registry: line.registry.clone() };
    let cap = SpendingLimitAccountParams { spending_limit: CAP, period_ledgers: DAY_IN_LEDGERS };
    let rule = line.account().add_context_rule(
        &ContextRuleType::CallContract(line.token.clone()),
        &String::from_str(e, "pay"),
        &None,
        &phone_signer,
        &Map::from_array(
            e,
            [(line.cooloff.clone(), pay.into_val(e)), (spending_limit, cap.into_val(e))],
        ),
    );
    assert_eq!(rule.id, PAY);

    let propose = CooloffParams { mode: Mode::Propose, registry: line.registry.clone() };
    let rule = line.account().add_context_rule(
        &ContextRuleType::CallContract(line.registry.clone()),
        &String::from_str(e, "propose"),
        &None,
        &phone_signer,
        &Map::from_array(e, [(line.cooloff.clone(), propose.into_val(e))]),
    );
    assert_eq!(rule.id, PROPOSE);

    StellarAssetClient::new(e, &line.token).mint(&line.account, &(1_000 * XLM));
    line
}

fn line() -> Line {
    line_with(Build::Source, Some(false))
}

/// The same account on our source and on our compiled contracts.
fn both_builds(veto: bool) -> [Line; 2] {
    [Build::Source, Build::Compiled].map(|build| line_with(build, Some(veto)))
}

fn signer(e: &Env, verifier: &Address, key: &SigningKey) -> Signer {
    Signer::External(verifier.clone(), Bytes::from_array(e, &key.verifying_key().to_bytes()))
}

/// The contract error code a call was refused with.
type Refusal = u32;

impl Line {
    fn book(&self) -> PayeeRegistryClient<'_> {
        PayeeRegistryClient::new(&self.e, &self.registry)
    }
    fn account(&self) -> SmartAccountClient<'_> {
        SmartAccountClient::new(&self.e, &self.account)
    }
    fn policy(&self) -> PayeeCooloffClient<'_> {
        PayeeCooloffClient::new(&self.e, &self.cooloff)
    }
    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.e, &self.token).balance(who)
    }
    fn pass(&self, ledgers: u32) {
        self.e.ledger().with_mut(|l| l.sequence_number += ledgers);
    }

    /// Calls a contract with the account's authorization signed by `keys`
    /// under rule `rule_id`. Nothing is mocked.
    fn call(
        &self,
        keys: &[&SigningKey],
        rule_id: u32,
        contract: &Address,
        fn_name: &str,
        args: Vec<Val>,
    ) -> Result<(), Refusal> {
        let e = &self.e;
        let nonce = self.nonce.replace(self.nonce.get() + 1);
        let expiration = e.ledger().sequence() + 100;
        let invocation = SorobanAuthorizedInvocation {
            function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
                contract_address: contract.into(),
                function_name: fn_name.try_into().unwrap(),
                args: args
                    .iter()
                    .map(|val| ScVal::try_from_val(e, &val).unwrap())
                    .collect::<StdVec<_>>()
                    .try_into()
                    .unwrap(),
            }),
            sub_invocations: Default::default(),
        };
        let payload = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
            network_id: xdr::Hash(e.ledger().network_id().to_array()),
            nonce,
            signature_expiration_ledger: expiration,
            invocation: invocation.clone(),
        });
        let payload = Bytes::from_slice(e, &payload.to_xdr(Limits::none()).unwrap());
        let context_rule_ids = vec![e, rule_id];
        let digest = AuthDigestPreimage {
            account: self.account.clone(),
            signature_payload: e.crypto().sha256(&payload).to_bytes(),
            context_rule_ids: context_rule_ids.clone(),
        }
        .digest(e)
        .to_array();

        let mut signers = Map::new(e);
        for key in keys {
            let signature = Bytes::from_array(e, &key.sign(&digest).to_bytes());
            signers.set(signer(e, &self.verifier, key), signature);
        }
        let signature: Val = AuthPayload { signers, context_rule_ids }.into_val(e);

        e.set_auths(&[SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: (&self.account).into(),
                nonce,
                signature_expiration_ledger: expiration,
                signature: ScVal::try_from_val(e, &signature).unwrap(),
            }),
            root_invocation: invocation,
        }]);
        let result = e.try_invoke_contract::<Val, Error>(contract, &Symbol::new(e, fn_name), args);
        let refusal = result.err().map(|_| self.first_contract_error());
        e.mock_all_auths();
        refusal.map_or(Ok(()), Err)
    }

    /// The host reports any failed `__check_auth` as `Error(Auth,
    /// InvalidAction)`. The contract error behind it is in the diagnostics,
    /// which is also where a client finds it on the network.
    fn first_contract_error(&self) -> Refusal {
        let events = self.e.host().get_diagnostic_events().unwrap().0;
        let mut codes = events.iter().filter_map(|event| {
            let xdr::ContractEventBody::V0(body) = &event.event.body;
            body.topics.iter().find_map(|topic| match topic {
                ScVal::Error(xdr::ScError::Contract(code)) => Some(*code),
                _ => None,
            })
        });
        codes.next().expect("a typed contract error")
    }

    fn pay(&self, payee: &Address, amount: i128) -> Result<(), Refusal> {
        self.pay_signed_by(&[&self.phone], payee, amount)
    }
    fn pay_signed_by(
        &self,
        keys: &[&SigningKey],
        payee: &Address,
        amount: i128,
    ) -> Result<(), Refusal> {
        let args = (self.account.clone(), payee.clone(), amount).into_val(&self.e);
        self.call(keys, PAY, &self.token, "transfer", args)
    }
    fn propose(&self, payee: &Address) -> Result<(), Refusal> {
        let args = (self.account.clone(), payee.clone()).into_val(&self.e);
        self.call(&[&self.phone], PROPOSE, &self.registry, "propose_payee", args)
    }

    fn rule(&self, id: u32) -> ContextRule {
        self.account().get_context_rule(&id)
    }
    /// Asks the policy directly, for calls the network could not be made to
    /// deliver through the account.
    fn enforce(&self, rule_id: u32, target: &Address, fn_name: &str, args: Vec<Val>) -> u32 {
        let rule = self.rule(rule_id);
        let context = Context::Contract(ContractContext {
            contract: target.clone(),
            fn_name: Symbol::new(&self.e, fn_name),
            args,
        });
        match self.policy().try_enforce(&context, &rule.signers, &rule, &self.account) {
            Ok(_) => 0,
            Err(err) => err.unwrap().get_code(),
        }
    }
}

// ---- The story ----

#[test]
fn the_phone_key_pays_a_known_payee() {
    for l in both_builds(false) {
        assert_eq!(l.pay(&l.mama, 5 * XLM), Ok(()));
        assert_eq!(l.balance(&l.mama), 5 * XLM);
    }
}

#[test]
fn a_new_payee_is_refused_during_the_hold_and_paid_after() {
    for l in both_builds(false) {
        assert_eq!(l.propose(&l.kevin), Ok(()));

        assert_eq!(l.pay(&l.kevin, XLM), Err(CooloffError::PayeeStillHolding as u32));
        l.pass(DELAY - 1);
        assert_eq!(l.pay(&l.kevin, XLM), Err(CooloffError::PayeeStillHolding as u32));
        assert_eq!(l.balance(&l.kevin), 0);

        l.pass(1);
        assert_eq!(l.pay(&l.kevin, XLM), Ok(()));
        assert_eq!(l.balance(&l.kevin), XLM);
    }
}

#[test]
fn the_guardian_cancels_a_payee_and_the_hold_ending_does_not_help_it() {
    for l in both_builds(false) {
        assert_eq!(l.propose(&l.kevin), Ok(()));
        let args: Vec<Val> = (l.account.clone(), l.kevin.clone()).into_val(&l.e);
        assert_eq!(l.call(&[&l.owner], OWNER, &l.registry, "cancel_payee", args), Ok(()));

        l.pass(DELAY);
        assert_eq!(l.pay(&l.kevin, XLM), Err(CooloffError::PayeeNotActive as u32));
        assert_eq!(l.propose(&l.kevin), Err(RegistryError::InCooldown as u32));
        assert_eq!(l.balance(&l.kevin), 0);
    }
}

#[test]
fn in_approval_mode_only_the_guardian_releases_a_payee() {
    for l in both_builds(true) {
        assert_eq!(l.propose(&l.kevin), Ok(()));
        assert_eq!(l.pay(&l.kevin, XLM), Err(CooloffError::PayeeAwaitingApproval as u32));
        l.pass(DELAY * 3);
        assert_eq!(l.pay(&l.kevin, XLM), Err(CooloffError::PayeeAwaitingApproval as u32));

        let args: Vec<Val> = (l.account.clone(), l.kevin.clone()).into_val(&l.e);
        assert_eq!(l.call(&[&l.owner], OWNER, &l.registry, "approve_payee", args), Ok(()));
        assert_eq!(l.pay(&l.kevin, XLM), Ok(()));
    }
}

#[test]
fn a_known_payee_can_still_not_be_paid_past_the_cap() {
    for l in both_builds(false) {
        let over = SpendingLimitError::SpendingLimitExceeded as u32;
        assert_eq!(l.pay(&l.mama, CAP + 1), Err(over));
        assert_eq!(l.pay(&l.mama, CAP), Ok(()));
        l.pass(1);
        assert_eq!(l.pay(&l.mama, 1), Err(over));
    }
}

// ---- What a stolen phone key can try ----

#[test]
fn a_payee_nobody_listed_is_refused() {
    let l = line();
    assert_eq!(l.pay(&l.kevin, 1), Err(CooloffError::PayeeNotActive as u32));
}

#[test]
fn a_stranger_is_refused_as_a_stranger_even_past_the_cap() {
    let l = line();
    assert_eq!(l.pay(&l.kevin, CAP * 2), Err(CooloffError::PayeeNotActive as u32));
}

#[test]
fn the_phone_key_cannot_grant_an_allowance() {
    let l = line();
    let e = &l.e;
    let args = (l.account.clone(), l.kevin.clone(), 5 * XLM, START + 500_u32).into_val(e);
    assert_eq!(
        l.call(&[&l.phone], PAY, &l.token, "approve", args),
        Err(CooloffError::NotWhitelistedCall as u32)
    );
    let args = (l.account.clone(), 5 * XLM).into_val(e);
    assert_eq!(
        l.call(&[&l.phone], PAY, &l.token, "burn", args),
        Err(CooloffError::NotWhitelistedCall as u32)
    );
}

#[test]
fn the_phone_key_cannot_do_the_guardians_job_under_any_rule() {
    let l = line();
    assert_eq!(l.propose(&l.kevin), Ok(()));
    let payee: Vec<Val> = (l.account.clone(), l.kevin.clone()).into_val(&l.e);
    let calls: [(&str, Vec<Val>); 6] = [
        ("add_payee", payee.clone()),
        ("approve_payee", payee.clone()),
        ("cancel_payee", payee),
        ("clear_pending", (l.account.clone(),).into_val(&l.e)),
        ("set_delay", (l.account.clone(), 1_u32).into_val(&l.e)),
        ("set_veto", (l.account.clone(), false).into_val(&l.e)),
    ];
    let wrong_rule = SmartAccountError::UnvalidatedContext as u32;
    for (fn_name, args) in calls {
        let attempt = |rule| l.call(&[&l.phone], rule, &l.registry, fn_name, args.clone());
        assert_eq!(attempt(PROPOSE), Err(CooloffError::NotWhitelistedCall as u32), "{fn_name}");
        assert_eq!(attempt(PAY), Err(wrong_rule), "{fn_name}");
        assert_eq!(attempt(OWNER), Err(wrong_rule), "{fn_name}");
    }
    assert_eq!(l.book().get_pending(&l.account).len(), 1);
}

/// Reads the function list out of the compiled registry, so a function added
/// later is covered once the WASM is rebuilt.
#[test]
fn the_propose_rule_refuses_every_other_registry_function() {
    let l = line();
    let args: Vec<Val> = (l.account.clone(), l.kevin.clone()).into_val(&l.e);
    let mut refused = 0;
    for entry in soroban_spec::read::from_wasm(wasm::REGISTRY).unwrap() {
        let xdr::ScSpecEntry::FunctionV0(function) = entry else { continue };
        let fn_name = function.name.to_utf8_string_lossy();
        let code = l.enforce(PROPOSE, &l.registry, &fn_name, args.clone());
        if fn_name == "propose_payee" {
            assert_eq!(code, 0);
        } else {
            assert_eq!(code, CooloffError::NotWhitelistedCall as u32, "{fn_name}");
            refused += 1;
        }
    }
    assert_eq!(refused, 11);
}

#[test]
fn the_phone_key_cannot_change_the_account() {
    let l = line();
    let e = &l.e;
    let phone_signer = signer(e, &l.verifier, &l.phone);
    let calls: [(&str, Vec<Val>); 4] = [
        ("add_signer", (OWNER, phone_signer).into_val(e)),
        ("remove_policy", (PAY, 0_u32).into_val(e)),
        ("remove_context_rule", (PAY,).into_val(e)),
        ("upgrade", (BytesN::from_array(e, &[0; 32]), l.account.clone()).into_val(e)),
    ];
    for (fn_name, args) in calls {
        for rule in [OWNER, PAY, PROPOSE] {
            assert_eq!(
                l.call(&[&l.phone], rule, &l.account, fn_name, args.clone()),
                Err(SmartAccountError::UnvalidatedContext as u32),
                "{fn_name} under rule {rule}"
            );
        }
    }
}

/// OpenZeppelin's account leaves signature presence to the policies: on a rule
/// with policies, an authorization nobody signed reaches `enforce`.
#[test]
fn a_call_nobody_signed_is_refused() {
    let l = line();
    let no_signer = CooloffError::NoSigner as u32;
    assert_eq!(l.pay_signed_by(&[], &l.mama, XLM), Err(no_signer));

    let args = (l.account.clone(), l.kevin.clone()).into_val(&l.e);
    assert_eq!(l.call(&[], PROPOSE, &l.registry, "propose_payee", args), Err(no_signer));
    assert_eq!(l.book().payee_status(&l.account, &l.kevin), PayeeStatus::Absent);
}

#[test]
fn another_key_is_refused() {
    let l = line();
    let thief = SigningKey::from_bytes(&[9; 32]);
    let unauthorized = SmartAccountError::UnauthorizedSigner as u32;
    assert_eq!(l.pay_signed_by(&[&thief], &l.mama, XLM), Err(unauthorized));
    assert_eq!(l.pay_signed_by(&[&l.phone, &thief], &l.mama, XLM), Err(unauthorized));
}

#[test]
fn a_known_payee_under_a_muxed_address_is_refused() {
    let l = line();
    let e = &l.e;
    let id = [7; 32];
    let plain =
        ScAddress::Account(xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(id))));
    let plain: Address = ScVal::Address(plain).try_into_val(e).unwrap();
    l.book().add_payee(&l.account, &plain);

    let muxed =
        ScAddress::MuxedAccount(xdr::MuxedEd25519Account { id: 42, ed25519: xdr::Uint256(id) });
    let muxed: Val = ScVal::Address(muxed).try_into_val(e).unwrap();
    let args = vec![e, l.account.to_val(), muxed, XLM.into_val(e)];
    assert_eq!(
        l.call(&[&l.phone], PAY, &l.token, "transfer", args),
        Err(CooloffError::BadArgs as u32)
    );
}

#[test]
fn malformed_calls_are_refused() {
    let l = line();
    let e = &l.e;
    let bad = CooloffError::BadArgs as u32;
    let (a, k, m) = (l.account.clone(), l.kevin.clone(), l.mama.clone());

    // Someone else's money, too few and too many arguments, not an address.
    assert_eq!(l.enforce(PAY, &l.token, "transfer", (&k, &m, XLM).into_val(e)), bad);
    assert_eq!(l.enforce(PAY, &l.token, "transfer", (&a, &m).into_val(e)), bad);
    assert_eq!(l.enforce(PAY, &l.token, "transfer", (&a, &m, XLM, 1_u32).into_val(e)), bad);
    assert_eq!(l.enforce(PAY, &l.token, "transfer", (&a, 7_u32, XLM).into_val(e)), bad);
    assert_eq!(l.enforce(PAY, &l.token, "transfer", vec![e]), bad);

    assert_eq!(l.enforce(PROPOSE, &l.registry, "propose_payee", (&k, &m).into_val(e)), bad);
    assert_eq!(l.enforce(PROPOSE, &l.registry, "propose_payee", (&a, &a).into_val(e)), bad);
    assert_eq!(l.enforce(PROPOSE, &l.registry, "propose_payee", (&a,).into_val(e)), bad);

    // The right call on a contract the rule does not cover.
    let elsewhere = CooloffError::NotWhitelistedCall as u32;
    assert_eq!(l.enforce(PAY, &l.registry, "transfer", (&a, &m, XLM).into_val(e)), elsewhere);
}

// ---- When the registry has no good answer ----

#[test]
fn an_account_without_a_book_can_pay_nobody() {
    let l = line_with(Build::Source, None);
    // The registry raises it first, and the policy turns it into its own.
    let missing = RegistryError::BookNotInitialised as u32;
    assert_eq!(l.pay(&l.mama, XLM), Err(missing));
    let args = (l.account.clone(), l.mama.clone(), XLM).into_val(&l.e);
    let code = l.enforce(PAY, &l.token, "transfer", args);
    assert_eq!(code, CooloffError::BookNotInitialised as u32);
    assert_eq!(l.propose(&l.kevin), Err(missing));
}

#[contract]
struct BrokenRegistry;

#[contractimpl]
impl BrokenRegistry {
    pub fn payee_status(_e: Env, _account: Address, _payee: Address) -> bool {
        true
    }
}

#[test]
fn a_registry_that_answers_nonsense_is_a_refusal() {
    let l = line();
    l.e.register_at(&l.registry, BrokenRegistry, ());
    assert_eq!(l.pay(&l.mama, XLM), Err(CooloffError::RegistryUnavailable as u32));
}

// ---- Installing ----

#[test]
fn installs_are_public_and_removing_the_rules_ends_the_phone_key() {
    let l = line();
    let pay = Install {
        rule_id: PAY,
        mode: Mode::Pay,
        registry: l.registry.clone(),
        target: l.token.clone(),
    };
    let propose = Install {
        rule_id: PROPOSE,
        mode: Mode::Propose,
        registry: l.registry.clone(),
        target: l.registry.clone(),
    };
    assert_eq!(l.policy().installed(&l.account), vec![&l.e, pay, propose.clone()]);

    let remove = |rule: u32| {
        let args = (rule,).into_val(&l.e);
        l.call(&[&l.owner], OWNER, &l.account, "remove_context_rule", args)
    };
    assert_eq!(remove(PAY), Ok(()));
    assert_eq!(l.policy().installed(&l.account), vec![&l.e, propose]);
    assert_eq!(remove(PROPOSE), Ok(()));
    assert!(l.policy().installed(&l.account).is_empty());

    let gone = SmartAccountError::ContextRuleNotFound as u32;
    assert_eq!(l.pay(&l.mama, XLM), Err(gone));
    assert_eq!(l.propose(&l.kevin), Err(gone));
}

#[test]
fn a_mode_that_does_not_fit_the_rule_is_refused() {
    let l = line();
    let e = &l.e;
    let try_install = |context_type, mode, registry: &Address| {
        let rule = ContextRule { id: 9, context_type, ..l.rule(PAY) };
        let params = CooloffParams { mode, registry: registry.clone() };
        l.policy().try_install(&params, &rule, &l.account).unwrap_err().unwrap().get_code()
    };
    let on = |target: &Address| ContextRuleType::CallContract(target.clone());
    let bad = CooloffError::BadParams as u32;
    assert_eq!(try_install(on(&l.token), Mode::Propose, &l.registry), bad);
    assert_eq!(try_install(on(&l.registry), Mode::Pay, &l.registry), bad);
    assert_eq!(try_install(ContextRuleType::Default, Mode::Pay, &l.registry), bad);
    assert_eq!(
        try_install(
            ContextRuleType::CreateContract(BytesN::from_array(e, &[0; 32])),
            Mode::Pay,
            &l.registry
        ),
        bad
    );
}

#[test]
fn a_rule_takes_the_policy_once_and_an_account_eight_times() {
    let l = line();
    let install = |id: u32| {
        let rule = ContextRule { id, ..l.rule(PAY) };
        let params = CooloffParams { mode: Mode::Pay, registry: l.registry.clone() };
        l.policy().try_install(&params, &rule, &l.account)
    };
    let code = |id| install(id).unwrap_err().unwrap().get_code();
    assert_eq!(code(PAY), CooloffError::AlreadyInstalled as u32);
    for id in 3..=MAX_INSTALLS {
        assert!(install(id).is_ok());
    }
    assert_eq!(code(99), CooloffError::TooManyInstalls as u32);
}

#[test]
fn only_the_account_can_install_or_remove_the_policy() {
    let l = line();
    let rule = l.rule(PAY);
    let params = CooloffParams { mode: Mode::Pay, registry: l.registry.clone() };
    l.e.set_auths(&[]);
    let denied = Error::from_type_and_code(ScErrorType::Context, ScErrorCode::InvalidAction);
    let new_rule = ContextRule { id: 9, ..rule.clone() };
    let install = l.policy().try_install(&params, &new_rule, &l.account);
    assert_eq!(install.unwrap_err().unwrap(), denied);
    let uninstall = l.policy().try_uninstall(&rule, &l.account);
    assert_eq!(uninstall.unwrap_err().unwrap(), denied);
    assert_eq!(l.policy().installed(&l.account).len(), 2);
}

#[test]
fn a_rule_the_policy_is_not_on_is_refused() {
    let l = line();
    let rule = ContextRule { id: 9, ..l.rule(PAY) };
    let context = Context::Contract(ContractContext {
        contract: l.token.clone(),
        fn_name: Symbol::new(&l.e, "transfer"),
        args: (&l.account, &l.mama, XLM).into_val(&l.e),
    });
    let refused = l.policy().try_enforce(&context, &rule.signers, &rule, &l.account);
    let not_installed = CooloffError::NotInstalled as u32;
    assert_eq!(refused.unwrap_err().unwrap().get_code(), not_installed);
    let removed = l.policy().try_uninstall(&rule, &l.account);
    assert_eq!(removed.unwrap_err().unwrap().get_code(), not_installed);
}
