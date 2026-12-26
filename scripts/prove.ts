/**
 * Runs every payment and every refusal on testnet and writes the transactions
 * to evidence/testnet-proof.json and docs/PROOF.md.
 *
 * Both accounts and all keys are made for this run and thrown away.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { Keypair, type xdr } from "@stellar/stellar-sdk";
import {
  type Call,
  Chain,
  type Contracts,
  explorer,
  Line,
  type LineSettings,
  openLine,
  type Receipt,
  sc,
  type SignAs,
  STROOPS_PER_XLM,
} from "@dialtone/core/chain";
import { renderProof } from "./render-proof.ts";

const HOLD_LEDGERS = 24;
const CAP_XLM = 20n;
const xlm = (n: bigint) => n * STROOPS_PER_XLM;

export interface Step {
  account: "timed hold" | "approval mode";
  what: string;
  signedBy: string;
  outcome: "accepted" | "refused";
  error?: string;
  code?: number;
  raisedBy?: string;
  ledger: number;
  tx: string;
}
export interface Proof {
  ranAt: string;
  holdLedgers: number;
  capXlm: number;
  accounts: Record<Step["account"], string>;
  setup: { account: Step["account"]; what: string; ledger: number; tx: string }[];
  steps: Step[];
  balances: { who: string; beforeXlm: string; afterXlm: string }[];
}

const deployment = JSON.parse(
  readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"),
);
const contracts: Contracts = {
  registry: deployment.contracts.payeeRegistry.id,
  cooloff: deployment.contracts.payeeCooloff.id,
  token: deployment.token.id,
};
const contractNames: Record<string, string> = {
  [contracts.registry]: "payee-registry",
  [contracts.cooloff]: "payee-cooloff",
  [deployment.openzeppelin.spendingLimit]: "OpenZeppelin spending limit",
};

const setup: Proof["setup"] = [];
const steps: Step[] = [];

class Recorder {
  readonly chain: Chain;
  readonly line: Line;
  readonly account: Step["account"];
  constructor(line: Line, account: Step["account"]) {
    this.chain = line.chain;
    this.line = line;
    this.account = account;
  }

  accepted(what: string, signedBy: string, receipt: Receipt): Receipt {
    this.add({ what, signedBy, outcome: "accepted", ledger: receipt.ledger, tx: receipt.hash });
    return receipt;
  }

  async refused(
    what: string,
    signedBy: string,
    error: string,
    call: Call,
    as: SignAs,
    like: Receipt,
    reads: xdr.LedgerKey[] = [],
  ): Promise<number> {
    const refusal = await this.chain.attempt(call, as, like, reads);
    if (refusal.name !== error) throw new Error(`${what}: expected ${error}, got ${refusal.name}`);
    const { contract, ledger, code, hash } = refusal;
    const raisedBy =
      contract === this.line.account ? "smart account" : (contractNames[contract ?? ""] ?? contract);
    this.add({
      what,
      signedBy,
      outcome: "refused",
      error,
      code,
      ...(raisedBy && { raisedBy }),
      ledger,
      tx: hash,
    });
    return ledger;
  }

  private add(step: Omit<Step, "account">) {
    steps.push({ account: this.account, ...step });
    const result = step.outcome === "accepted" ? "accepted" : `REFUSED ${step.error} ${step.code}`;
    console.log(`[${this.account}] ${step.what}: ${result}\n    ${explorer.tx(step.tx)}`);
  }
}

async function open(account: Step["account"], settings: Partial<LineSettings>, payees: string[]) {
  const chain = await Chain.open();
  await chain.createAccounts(payees);
  const line = await openLine(
    chain,
    contracts,
    {
      owner: Keypair.random(),
      phone: Keypair.random(),
      holdLedgers: HOLD_LEDGERS,
      cooldownLedgers: 500,
      approvalMode: false,
      cap: xlm(CAP_XLM),
      capWindowLedgers: 17_280,
      payees: [],
      ...settings,
    },
    (what, { ledger, hash }) => setup.push({ account, what, ledger, tx: hash }),
  );
  const payer = chain.payer.publicKey();
  const args = [sc.address(payer), sc.address(line.account), sc.i128(xlm(100n))];
  const funded = await chain.call({ contract: contracts.token, fn: "transfer", args });
  setup.push({ account, what: "put 100 test XLM in", ledger: funded.ledger, tx: funded.hash });
  return new Recorder(line, account);
}

const person = () => Keypair.random().publicKey();

async function timedHold() {
  const [mama, kevin, eve, stranger] = [person(), person(), person(), person()];
  const people = { Mama: mama, Kevin: kevin, Eve: eve, "A stranger": stranger };
  const r = await open("timed hold", { payees: [mama] }, Object.values(people));
  const { line } = r;
  const before = await balances(line, people);

  // Payments, and the two ways to be over the line.
  const paid = r.accepted("Pay Mama 5 XLM", "phone key", await line.pay(mama, xlm(5n)));
  await r.refused(
    `Pay Mama 16 XLM more (cap: ${CAP_XLM} XLM)`,
    "phone key",
    "SpendingLimitExceeded",
    line.transfer(mama, xlm(16n)),
    line.asPhone("pay"),
    paid,
  );
  await r.refused(
    "Pay a stranger 1 XLM",
    "phone key",
    "PayeeNotActive",
    line.transfer(stranger, xlm(1n)),
    line.asPhone("pay"),
    paid,
    [line.payeeEntry(stranger)],
  );

  // A new payee, during the hold.
  const proposed = r.accepted("Ask for a new payee: Kevin", "phone key", await line.propose(kevin));
  const activatesAt = proposed.ledger + HOLD_LEDGERS;
  const status = await line.status(kevin);
  if (status.state !== "Holding" || status.until !== activatesAt) {
    throw new Error(`Kevin should hold until ${activatesAt}: ${JSON.stringify(status)}`);
  }
  const payKevin = line.transfer(kevin, xlm(1n));
  const refusedAt = await r.refused(
    `Pay Kevin 1 XLM during the hold (ends at ledger ${activatesAt})`,
    "phone key",
    "PayeeStillHolding",
    payKevin,
    line.asPhone("pay"),
    paid,
    [line.payeeEntry(kevin)],
  );
  if (refusedAt >= activatesAt) throw new Error("The hold ended before the refusal landed");

  // The guardian cancels one.
  r.accepted("Ask for a new payee: Eve", "phone key", await line.propose(eve));
  const cancelled = r.accepted("Cancel Eve", "guardian", await line.cancel(eve));

  // What else a stolen phone key can try.
  await r.refused(
    "Approve Kevin with the phone key",
    "phone key",
    "NotWhitelistedCall",
    line.book("approve_payee", sc.address(kevin)),
    line.asPhone("propose"),
    proposed,
    [line.payeeEntry(kevin)],
  );
  const allowance = [sc.address(line.account), sc.address(stranger), sc.i128(xlm(5n))];
  await r.refused(
    "Give a stranger an allowance instead",
    "phone key",
    "NotWhitelistedCall",
    {
      contract: contracts.token,
      fn: "approve",
      args: [...allowance, sc.u32((await line.chain.ledger()) + 1_000)],
    },
    line.asPhone("pay"),
    paid,
  );
  await r.refused(
    "Remove the phone key's payment rule",
    "phone key",
    "UnvalidatedContext",
    { contract: line.account, fn: "remove_context_rule", args: [sc.u32(1)] },
    line.asPhone("owner"),
    cancelled,
  );
  await r.refused(
    "Ask for a payee with no signature at all",
    "nobody",
    "NoSigner",
    line.book("propose_payee", sc.address(stranger)),
    { ...line.asPhone("propose"), keys: [] },
    proposed,
    [line.payeeEntry(stranger)],
  );
  await r.refused(
    "Pay Mama 1 XLM with a different key",
    "another key",
    "UnauthorizedSigner",
    line.transfer(mama, xlm(1n)),
    { ...line.asPhone("pay"), keys: [Keypair.random()] },
    paid,
  );

  // After the hold.
  await line.chain.waitForLedger(activatesAt);
  r.accepted("Pay Kevin 1 XLM after the hold", "phone key", await line.pay(kevin, xlm(1n)));
  await line.chain.waitForLedger(cancelled.ledger + HOLD_LEDGERS);
  await r.refused(
    "Pay Eve 1 XLM after her hold would have ended",
    "phone key",
    "PayeeNotActive",
    line.transfer(eve, xlm(1n)),
    line.asPhone("pay"),
    paid,
    [line.payeeEntry(eve)],
  );
  await r.refused(
    "Ask for Eve again",
    "phone key",
    "InCooldown",
    line.book("propose_payee", sc.address(eve)),
    line.asPhone("propose"),
    proposed,
    [line.payeeEntry(eve)],
  );
  return { line, balances: await compare(line, people, before) };
}

async function approvalMode() {
  const [mama, kevin] = [person(), person()];
  const r = await open("approval mode", { approvalMode: true, payees: [mama] }, [mama, kevin]);
  const { line } = r;
  const paid = r.accepted("Pay Mama 5 XLM", "phone key", await line.pay(mama, xlm(5n)));
  const proposed = r.accepted("Ask for a new payee: Kevin", "phone key", await line.propose(kevin));
  const payKevin = (what: string) =>
    r.refused(
      what,
      "phone key",
      "PayeeAwaitingApproval",
      line.transfer(kevin, xlm(1n)),
      line.asPhone("pay"),
      paid,
      [line.payeeEntry(kevin)],
    );
  await payKevin("Pay Kevin 1 XLM before approval");
  await line.chain.waitForLedger(proposed.ledger + HOLD_LEDGERS);
  await payKevin("Pay Kevin 1 XLM after the hold, still not approved");
  r.accepted("Approve Kevin", "guardian", await line.approve(kevin));
  r.accepted("Pay Kevin 1 XLM", "phone key", await line.pay(kevin, xlm(1n)));
  return { line };
}

async function balances(line: Line, people: Record<string, string>) {
  const read = async ([name, id]: [string, string]) => [name, await line.balanceOf(id)] as const;
  return Object.fromEntries(await Promise.all(Object.entries(people).map(read)));
}

async function compare(line: Line, people: Record<string, string>, before: Record<string, bigint>) {
  const after = await balances(line, people);
  const expected: Record<string, bigint> = { Mama: xlm(5n), Kevin: xlm(1n), Eve: 0n, "A stranger": 0n };
  return Object.keys(people).map((who) => {
    const [was, is] = [before[who] ?? 0n, after[who] ?? 0n];
    if (is - was !== expected[who]) throw new Error(`${who} received ${is - was} stroops`);
    return { who, beforeXlm: inXlm(was), afterXlm: inXlm(is) };
  });
}
const inXlm = (stroops: bigint) => (Number(stroops) / Number(STROOPS_PER_XLM)).toString();

const ranAt = new Date().toISOString();
const [timed, approval] = await Promise.all([timedHold(), approvalMode()]);
const proof: Proof = {
  ranAt,
  holdLedgers: HOLD_LEDGERS,
  capXlm: Number(CAP_XLM),
  accounts: { "timed hold": timed.line.account, "approval mode": approval.line.account },
  setup,
  steps,
  balances: timed.balances,
};
writeFileSync(
  new URL("../evidence/testnet-proof.json", import.meta.url),
  `${JSON.stringify(proof, null, 2)}\n`,
);
writeFileSync(new URL("../docs/PROOF.md", import.meta.url), renderProof(proof, deployment));
console.log(`\n${steps.length} steps written to docs/PROOF.md`);
