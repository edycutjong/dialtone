/**
 * Runs every payment and every refusal on testnet and records the
 * transactions in evidence/ and docs/PROOF.md.
 *
 * Both accounts and all keys are made for this run and thrown away.
 */
import { writeFileSync } from "node:fs";
import { Keypair, type xdr } from "@stellar/stellar-sdk";
import {
  type Call,
  type CallRecord,
  Chain,
  explorer,
  type Line,
  openLine,
  OPENZEPPELIN,
  type Receipt,
  recordCall,
  sc,
  type SignAs,
  STROOPS_PER_XLM,
} from "@dialtone/core/chain";
import { contracts, deployment } from "./deployment.ts";
import { renderProof } from "./render-proof.ts";

const HOLD_LEDGERS = 24;
const COOLDOWN_LEDGERS = 500;
const CAP_XLM = 20n;
const xlm = (n: bigint) => n * STROOPS_PER_XLM;

export type AccountName = "timed hold" | "approval mode";

export interface Step {
  account: AccountName;
  what: string;
  signedBy: "phone key" | "guardian" | "nobody" | "another key";
  /** The call as planned. `pnpm verify` compares it with the transaction. */
  call: CallRecord;
  outcome: "accepted" | "refused";
  refusal?: { error: string; code: number; raisedBy: string };
  ledger: number;
  tx: string;
}

export interface Proof {
  ranAt: string;
  holdLedgers: number;
  cooldownLedgers: number;
  capXlm: number;
  accounts: Record<AccountName, { address: string; guardianKey: string; phoneKey: string }>;
  setup: { account: AccountName; what: string; ledger: number; tx: string }[];
  steps: Step[];
  balances: { who: string; beforeXlm: number; afterXlm: number }[];
}

/** Diagnostic events of each refused transaction. The network drops them after a week. */
export type Diagnostics = Record<string, string[]>;

const accounts = {} as Proof["accounts"];
const setup: Proof["setup"] = [];
const steps: Step[] = [];
const diagnostics: Diagnostics = {};

interface Attempt {
  what: string;
  signedBy?: Step["signedBy"];
  call: Call;
  as: SignAs;
  error: string;
  raisedBy: string;
  /** An allowed call under the same rule. */
  like: Receipt;
  /** Payees the registry looks up for this call. */
  payees?: string[];
}

class Recorder {
  readonly line: Line;
  private readonly account: AccountName;
  constructor(line: Line, account: AccountName) {
    this.line = line;
    this.account = account;
  }

  async phone(what: string, rule: "pay" | "propose", call: Call): Promise<Receipt> {
    return this.accepted(what, "phone key", call, this.line.asPhone(rule));
  }
  async guardian(what: string, call: Call): Promise<Receipt> {
    return this.accepted(what, "guardian", call, this.line.asOwner);
  }

  private async accepted(what: string, signedBy: Step["signedBy"], call: Call, as: SignAs) {
    const receipt = await this.line.chain.call(call, as);
    const { ledger, hash } = receipt;
    this.add({ what, signedBy, call: recordCall(call, as), outcome: "accepted", ledger, tx: hash });
    return receipt;
  }

  /** Makes a call that must be refused, by this contract and for this reason. */
  async refused(attempt: Attempt): Promise<number> {
    const { what, call, as, error, raisedBy, like, payees = [] } = attempt;
    const entries = payees.map((payee) => this.line.payeeEntry(payee));
    const refusal = await this.line.chain.attempt(call, as, like, entries);
    if (refusal.name !== error || refusal.contract !== raisedBy) {
      throw new Error(`${what}: expected ${error}, got ${refusal.name} from ${refusal.contract}`);
    }
    diagnostics[refusal.hash] = refusal.diagnostics.map((event) => event.toXdr("base64"));
    this.add({
      what,
      signedBy: attempt.signedBy ?? "phone key",
      call: recordCall(call, as),
      outcome: "refused",
      refusal: { error, code: refusal.code, raisedBy },
      ledger: refusal.ledger,
      tx: refusal.hash,
    });
    return refusal.ledger;
  }

  private add(step: Omit<Step, "account">) {
    steps.push({ account: this.account, ...step });
    const result = step.refusal ? `REFUSED ${step.refusal.error}` : "accepted";
    console.log(`[${this.account}] ${step.what}: ${result}\n    ${explorer.tx(step.tx)}`);
  }
}

async function open(account: AccountName, people: string[], mama: string): Promise<Recorder> {
  const chain = await Chain.open();
  await chain.createAccounts(people);
  const settings = {
    owner: Keypair.random(),
    phone: Keypair.random(),
    holdLedgers: HOLD_LEDGERS,
    maxPending: 8,
    cooldownLedgers: COOLDOWN_LEDGERS,
    approvalMode: account === "approval mode",
    cap: xlm(CAP_XLM),
    capWindowLedgers: 17_280,
    payees: [mama],
  };
  const line = await openLine(chain, contracts, settings, (what, { ledger, hash }) =>
    setup.push({ account, what, ledger, tx: hash }),
  );
  const args = [sc.address(chain.payer.publicKey()), sc.address(line.account), sc.i128(xlm(100n))];
  const { ledger, hash } = await chain.call({ contract: contracts.token, fn: "transfer", args });
  setup.push({ account, what: "put 100 test XLM in", ledger, tx: hash });
  accounts[account] = {
    address: line.account,
    guardianKey: settings.owner.publicKey(),
    phoneKey: settings.phone.publicKey(),
  };
  return new Recorder(line, account);
}

const person = () => Keypair.random().publicKey();

async function timedHold() {
  const [mama, kevin, eve, stranger] = [person(), person(), person(), person()];
  const people = { Mama: mama, Kevin: kevin, Eve: eve, "A stranger": stranger };
  const r = await open("timed hold", Object.values(people), mama);
  const { line } = r;
  const { cooloff, registry, token } = contracts;
  const pay = (payee: string, amount: bigint) => line.transfer(payee, xlm(amount));
  const ask = (payee: string) => line.book("propose_payee", sc.address(payee));
  const before = await balances(line, people);

  const paid = await r.phone("Pay Mama 5 XLM", "pay", pay(mama, 5n));
  await r.refused({
    what: `Pay Mama 16 XLM more (cap: ${CAP_XLM} XLM)`,
    call: pay(mama, 16n),
    as: line.asPhone("pay"),
    error: "SpendingLimitExceeded",
    raisedBy: OPENZEPPELIN.spendingLimit,
    like: paid,
  });
  await r.refused({
    what: "Pay a stranger 1 XLM",
    call: pay(stranger, 1n),
    as: line.asPhone("pay"),
    error: "PayeeNotActive",
    raisedBy: cooloff,
    like: paid,
    payees: [stranger],
  });

  // A new payee, during the hold.
  const asked = await r.phone("Ask for a new payee: Kevin", "propose", ask(kevin));
  const activatesAt = asked.ledger + HOLD_LEDGERS;
  const status = await line.status(kevin);
  if (status.state !== "Holding" || status.until !== activatesAt) {
    throw new Error(`Kevin should hold until ${activatesAt}: ${JSON.stringify(status)}`);
  }
  const refusedAt = await r.refused({
    what: `Pay Kevin 1 XLM during the hold (ends at ledger ${activatesAt})`,
    call: pay(kevin, 1n),
    as: line.asPhone("pay"),
    error: "PayeeStillHolding",
    raisedBy: cooloff,
    like: paid,
    payees: [kevin],
  });
  if (refusedAt >= activatesAt) throw new Error("The hold ended before the refusal landed");

  await r.phone("Ask for a new payee: Eve", "propose", ask(eve));
  const cancelled = await r.guardian("Cancel Eve", line.book("cancel_payee", sc.address(eve)));

  // What else a stolen phone key can try.
  await r.refused({
    what: "Approve Kevin with the phone key",
    call: line.book("approve_payee", sc.address(kevin)),
    as: line.asPhone("propose"),
    error: "NotWhitelistedCall",
    raisedBy: cooloff,
    like: asked,
    payees: [kevin],
  });
  const until = (await line.chain.ledger()) + 1_000;
  const allowance = [line.account, stranger].map(sc.address);
  await r.refused({
    what: "Give a stranger an allowance instead",
    call: { contract: token, fn: "approve", args: [...allowance, sc.i128(xlm(5n)), sc.u32(until)] },
    as: line.asPhone("pay"),
    error: "NotWhitelistedCall",
    raisedBy: cooloff,
    like: paid,
  });
  await r.refused({
    what: "Remove the phone key's payment rule",
    call: { contract: line.account, fn: "remove_context_rule", args: [sc.u32(1)] },
    as: line.asPhone("owner"),
    error: "UnvalidatedContext",
    raisedBy: line.account,
    like: cancelled,
  });
  await r.refused({
    what: "Ask for a payee with no signature at all",
    signedBy: "nobody",
    call: ask(stranger),
    as: { ...line.asPhone("propose"), keys: [] },
    error: "NoSigner",
    raisedBy: cooloff,
    like: asked,
    payees: [stranger],
  });
  await r.refused({
    what: "Pay Mama 1 XLM with a different key",
    signedBy: "another key",
    call: pay(mama, 1n),
    as: { ...line.asPhone("pay"), keys: [Keypair.random()] },
    error: "UnauthorizedSigner",
    raisedBy: line.account,
    like: paid,
  });

  await line.chain.waitForLedger(activatesAt);
  await r.phone("Pay Kevin 1 XLM after the hold", "pay", pay(kevin, 1n));
  await line.chain.waitForLedger(cancelled.ledger + HOLD_LEDGERS);
  await r.refused({
    what: "Pay Eve 1 XLM after her hold would have ended",
    call: pay(eve, 1n),
    as: line.asPhone("pay"),
    error: "PayeeNotActive",
    raisedBy: cooloff,
    like: paid,
    payees: [eve],
  });
  await r.refused({
    what: "Ask for Eve again",
    call: ask(eve),
    as: line.asPhone("propose"),
    error: "InCooldown",
    raisedBy: registry,
    like: asked,
    payees: [eve],
  });
  return compare(line, people, before);
}

async function approvalMode() {
  const [mama, kevin, eve] = [person(), person(), person()];
  const r = await open("approval mode", [mama, kevin, eve], mama);
  const { line } = r;
  const pay = (payee: string, amount: bigint) => line.transfer(payee, xlm(amount));
  const ask = (payee: string) => line.book("propose_payee", sc.address(payee));

  const paid = await r.phone("Pay Mama 5 XLM", "pay", pay(mama, 5n));
  await r.phone("Ask for a new payee: Kevin", "propose", ask(kevin));
  const asked = await r.phone("Ask for a new payee: Eve", "propose", ask(eve));
  const refusePayment = (what: string, payee: string, error: string) =>
    r.refused({
      what,
      call: pay(payee, 1n),
      as: line.asPhone("pay"),
      error,
      raisedBy: contracts.cooloff,
      like: paid,
      payees: [payee],
    });

  await refusePayment("Pay Kevin 1 XLM before approval", kevin, "PayeeAwaitingApproval");
  await line.chain.waitForLedger(asked.ledger + HOLD_LEDGERS);
  await refusePayment(
    "Pay Kevin 1 XLM after the hold, still not approved",
    kevin,
    "PayeeAwaitingApproval",
  );
  await r.guardian("Approve Kevin", line.book("approve_payee", sc.address(kevin)));
  await r.phone("Pay Kevin 1 XLM", "pay", pay(kevin, 1n));

  await r.guardian("Switch approval mode off", line.book("set_veto", sc.bool(false)));
  await refusePayment(
    "Pay Eve 1 XLM: switching off started a new hold for her",
    eve,
    "PayeeStillHolding",
  );
}

async function balances(line: Line, people: Record<string, string>) {
  const read = async ([name, id]: [string, string]) => [name, await line.balanceOf(id)] as const;
  return Object.fromEntries(await Promise.all(Object.entries(people).map(read)));
}

async function compare(line: Line, people: Record<string, string>, before: Record<string, bigint>) {
  const after = await balances(line, people);
  const expected: Record<string, bigint> = { Mama: xlm(5n), Kevin: xlm(1n) };
  const inXlm = (stroops: bigint) => Number(stroops) / Number(STROOPS_PER_XLM);
  return Object.keys(people).map((who) => {
    const [was, is] = [before[who]!, after[who]!];
    if (is - was !== (expected[who] ?? 0n)) throw new Error(`${who} received ${is - was} stroops`);
    return { who, beforeXlm: inXlm(was), afterXlm: inXlm(is) };
  });
}

function save(path: string, content: string) {
  writeFileSync(new URL(`../${path}`, import.meta.url), content);
}

const ranAt = new Date().toISOString();
const [received] = await Promise.all([timedHold(), approvalMode()]);
const proof: Proof = {
  ranAt,
  holdLedgers: HOLD_LEDGERS,
  cooldownLedgers: COOLDOWN_LEDGERS,
  capXlm: Number(CAP_XLM),
  accounts,
  setup,
  steps,
  balances: received,
};
save("evidence/testnet-proof.json", `${JSON.stringify(proof, null, 2)}\n`);
save("evidence/testnet-diagnostics.json", `${JSON.stringify(diagnostics, null, 2)}\n`);
save("docs/PROOF.md", renderProof(proof, deployment));
console.log(`\n${steps.length} steps written to docs/PROOF.md`);
