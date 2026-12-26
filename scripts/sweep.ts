/**
 * Tries every function that could change something in the payee registry, the
 * two policies and the account, and the token calls a holder can sign, with
 * the stolen phone key. Says which ones it can use.
 *
 * The list of functions comes from the contracts' own WASM, so one that is
 * missing here stops the sweep. Each call is simulated, not sent, under each of
 * the account's three rules. It is then simulated with the guardian's key: if
 * that is allowed, the call was a good one and the key was the problem.
 */
import { readFileSync } from "node:fs";
import { contract as sdk, Keypair, type xdr } from "@stellar/stellar-sdk";
import { type Call, OPENZEPPELIN, RULE, type Sandbox, sc, signerOf, STROOPS_PER_XLM } from "@dialtone/core/chain";
import { deployment } from "./deployment.ts";

export interface Tried {
  contract: string;
  fn: string;
  /** Why the phone key was refused, or that it was not. */
  phone: "allowed" | "no reason given" | (string & {});
  guardian: "allowed" | (string & {});
}
export interface Sweep {
  tried: Tried[];
  /** Functions that change nothing, or that only the network may call. */
  skipped: string[];
}

const AT_ONCE = 6;
const RULES = Object.keys(RULE) as (keyof typeof RULE)[];

/**
 * Functions with nothing to steal: views, and entry points the network keeps
 * to itself. Our policy's `enforce` is a view too: it checks a call and writes
 * nothing. The spending limit's `enforce` counts what is spent, so it is tried.
 */
const HARMLESS: Record<string, string[]> = {
  "payee registry": ["get_book", "is_active", "get_pending", "payee_status"],
  "cooling-off policy": ["installed", "enforce"],
  "spending limit": ["get_spending_limit_data"],
  "smart account": [
    "auth_digest", "get_policy_id", "get_signer_id", "get_context_rule", "get_context_rules_count",
    "__check_auth", "__constructor",
  ],
};

export async function sweep({ line, phone, guardian }: Sandbox, mama: string, held: string): Promise<Sweep> {
  const { chain, account, contracts } = line;
  const stranger = Keypair.random().publicKey();
  const [me, them, mum] = [account, stranger, mama].map(sc.address) as [xdr.ScVal, xdr.ScVal, xdr.ScVal];
  const some = sc.i128(STROOPS_PER_XLM);
  const later = sc.u32((await chain.ledger()) + 1_000);
  const thief = signerOf(Keypair.random());
  const id = sc.u32(RULE.pay);
  const rule = await chain.read({ contract: account, fn: "get_context_rule", args: [id] });

  const cooloff = sc.struct({ mode: sc.variant("Pay"), registry: sc.address(contracts.registry) });
  const biggerCap = sc.struct({ period_ledgers: sc.u32(17_280), spending_limit: sc.i128(10n ** 15n) });
  const payment = sc.struct({
    args: sc.vec(me, mum, some),
    contract: sc.address(contracts.token),
    fn_name: sc.symbol("transfer"),
  });
  const wasmHash = sc.bytes(Buffer.from(deployment.contracts.payeeCooloff.wasmHash, "hex"));

  const targets: Record<string, { id: string; wasm?: string; calls: Record<string, xdr.ScVal[]> }> = {
    "payee registry": {
      id: contracts.registry,
      wasm: "payee_registry",
      calls: {
        init_book: [me, sc.u32(1), sc.u32(8), sc.u32(1), sc.bool(false)],
        add_payee: [me, them],
        approve_payee: [me, sc.address(held)],
        cancel_payee: [me, mum],
        clear_pending: [me],
        set_delay: [me, sc.u32(1_000)],
        set_veto: [me, sc.bool(true)],
        propose_payee: [me, them],
      },
    },
    "cooling-off policy": {
      id: contracts.cooloff,
      wasm: "payee_cooloff",
      calls: { install: [cooloff, rule, me], uninstall: [rule, me] },
    },
    "spending limit": {
      id: OPENZEPPELIN.spendingLimit,
      wasm: "openzeppelin/spending_limit",
      calls: {
        enforce: [sc.variant("Contract", payment), sc.vec(signerOf(phone)), rule, me],
        install: [biggerCap, rule, me],
        uninstall: [rule, me],
        set_spending_limit: [sc.i128(10n ** 15n), rule, me],
      },
    },
    "smart account": {
      id: account,
      wasm: "openzeppelin/smart_account",
      calls: {
        execute: [sc.address(contracts.token), sc.symbol("transfer"), sc.vec(me, mum, some)],
        upgrade: [wasmHash, me],
        add_policy: [sc.u32(RULE.propose), sc.address(OPENZEPPELIN.spendingLimit), biggerCap],
        add_signer: [id, thief],
        batch_add_signer: [id, sc.vec(thief)],
        remove_policy: [id, sc.u32(0)],
        remove_signer: [id, sc.u32(1)],
        add_context_rule: [sc.variant("Default"), sc.string("mine"), sc.none(), sc.vec(thief), sc.map([])],
        remove_context_rule: [id],
        update_context_rule_name: [id, sc.string("mine")],
        update_context_rule_valid_until: [id, later],
      },
    },
    // Native XLM is built into the network and has no WASM to read. These are
    // the token functions a holder can authorize.
    "XLM token": {
      id: contracts.token,
      calls: {
        transfer: [me, them, some],
        transfer_from: [me, mum, them, some],
        approve: [me, them, some, later],
        burn: [me, some],
        burn_from: [me, mum, some],
      },
    },
  };

  const work: { contract: string; call: Call; note?: string }[] = [];
  const skipped: string[] = [];
  for (const [contract, { id, wasm, calls }] of Object.entries(targets)) {
    for (const fn of wasm ? await functionsIn(wasm) : Object.keys(calls)) {
      if (calls[fn]) work.push({ contract, call: { contract: id, fn, args: calls[fn] } });
      else if (HARMLESS[contract]?.includes(fn)) skipped.push(`${contract}: ${fn}`);
      else throw new Error(`The sweep does not know ${fn} in the ${contract}`);
    }
  }

  // What the phone key is for. If this were refused, the refusals above would prove nothing.
  work.push({ contract: "XLM token", call: line.transfer(mama, 1n), note: " to Mama" });

  const tried = await inBatches(work, async ({ contract, call, note = "" }): Promise<Tried> => {
    const answers = await Promise.all(RULES.map((name) => chain.ask(call, line.asPhone(name))));
    // The rule made for this contract gives the reason that matters.
    const own = contract === "XLM token" ? "pay" : contract === "payee registry" ? "propose" : "owner";
    const reason = answers[RULES.indexOf(own)]!.refusal?.name ?? "no reason given";
    const asGuardian = await chain.ask(call, { ...line.asOwner, keys: [guardian] });
    return {
      contract,
      fn: call.fn + note,
      phone: answers.some(({ allowed }) => allowed) ? "allowed" : reason,
      guardian: asGuardian.allowed ? "allowed" : (asGuardian.refusal?.name ?? "no reason given"),
    };
  });
  return { tried, skipped };
}

async function functionsIn(wasm: string): Promise<string[]> {
  const spec = sdk.Spec.fromWasm(readFileSync(new URL(`../contracts/wasm/${wasm}.wasm`, import.meta.url)));
  return (await spec).funcs().map((fn) => fn.name.toString());
}

async function inBatches<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) {
    results.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(work))));
  }
  return results;
}
