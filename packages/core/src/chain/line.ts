/** A Dialtone account: a guardian who owns it, and a phone key with limits. */
import {
  Address,
  hash,
  Operation,
  scValToNative,
  StrKey,
  xdr,
} from "@stellar/stellar-sdk";
import { type Chain, contractDataKey, type Receipt } from "./chain.ts";
import { type AccountKey, type Call, type Passkey, type SignAs, signerOf } from "./keys.ts";
import { OPENZEPPELIN, PASSPHRASE, STROOPS_PER_XLM } from "./network.ts";
import type { Announced, News } from "./news.ts";
import * as sc from "./scval.ts";

/** The account's context rules, numbered in the order {@link openLine} adds them. */
export const RULE = { owner: 0, pay: 1, propose: 2 } as const;

export interface Contracts {
  registry: string;
  cooloff: string;
  token: string;
}

export interface LineSettings {
  owner: AccountKey;
  phone: AccountKey;
  /** Hold for a new payee, in ledgers (about 5 seconds each). */
  holdLedgers: number;
  /** Most new payees that may wait at once. */
  maxPending: number;
  /** How long a cancelled payee cannot be proposed again. */
  cooldownLedgers: number;
  /** Start in approval mode: only the guardian releases a new payee. */
  approvalMode: boolean;
  /** Most the phone key can spend per window, in stroops. */
  cap: bigint;
  capWindowLedgers: number;
  /** Payees the guardian already knows. */
  payees: readonly string[];
  /** What the fee payer puts in the account, in stroops. */
  deposit?: bigint;
}

export type PayeeStatus =
  | { state: "Absent" | "AwaitingApproval" | "Active" }
  | { state: "Holding" | "Cancelled"; until: number };

/** What the guardian decided about new payees. */
export interface Book {
  holdLedgers: number;
  approvalMode: boolean;
}

export class Line {
  readonly chain: Chain;
  readonly contracts: Contracts;
  readonly account: string;
  /** All of them have to sign. More than one only during {@link handOver}. */
  owners: readonly AccountKey[];
  private readonly phone: AccountKey | undefined;
  private news: News | undefined;

  /** Without keys it can only look. */
  constructor(chain: Chain, contracts: Contracts, account: string, owners: readonly AccountKey[] = [], phone?: AccountKey) {
    this.chain = chain;
    this.contracts = contracts;
    this.account = account;
    this.owners = owners;
    this.phone = phone;
  }

  /** What happened to this account since a ledger, oldest first. Waits a second at most, and has the rest the next time. */
  async announced(from: number): Promise<{ feed: Announced[]; complete: boolean; startLost: boolean }> {
    this.news ??= this.chain.news([this.contracts.registry, this.contracts.token], sc.address(this.account), from);
    const feed = await this.news.soon(1_000);
    return { feed, complete: this.news.caughtUp, startLost: this.news.startLost };
  }

  /** The guardian's signature. */
  get asOwner(): SignAs {
    return { account: this.account, ruleId: RULE.owner, keys: this.owners };
  }
  /** The phone key's signature, under the rule that covers what it wants to do. */
  asPhone(rule: "pay" | "propose" | "owner"): SignAs {
    if (!this.phone) throw new Error("The phone key is not here");
    return { account: this.account, ruleId: RULE[rule], keys: [this.phone] };
  }

  transfer(payee: string, amount: bigint): Call {
    const args = [sc.address(this.account), sc.address(payee), sc.i128(amount)];
    return { contract: this.contracts.token, fn: "transfer", args };
  }
  book(fn: string, ...args: xdr.ScVal[]): Call {
    return { contract: this.contracts.registry, fn, args: [sc.address(this.account), ...args] };
  }
  /** A call to the account about itself. */
  self(fn: string, ...args: xdr.ScVal[]): Call {
    return { contract: this.account, fn, args };
  }

  proposal(payee: string): Call {
    return this.book("propose_payee", sc.address(payee));
  }

  pay(payee: string, amount: bigint): Promise<Receipt> {
    return this.chain.call(this.transfer(payee, amount), this.asPhone("pay"));
  }
  /** Asks for a new payee. The receipt's value is the ledger its hold ends at. */
  propose(payee: string): Promise<Receipt> {
    return this.chain.call(this.proposal(payee), this.asPhone("propose"));
  }
  cancel(payee: string): Promise<Receipt> {
    return this.chain.insist(this.book("cancel_payee", sc.address(payee)), this.asOwner);
  }
  /**
   * Cancels every payee whose hold has not ended. A hold can end while the
   * request is on its way, and then the contract leaves that payee alone. So
   * whoever of `shown` got through is cancelled by name.
   */
  async cancelAll(shown: readonly string[] = []): Promise<Receipt> {
    const receipt = await this.chain.insist(this.book("clear_pending"), this.asOwner);
    const states = await Promise.all(shown.map((payee) => this.status(payee)));
    for (const [i, payee] of shown.entries()) if (states[i]!.state === "Active") await this.cancel(payee);
    return receipt;
  }
  setApprovalMode(on: boolean): Promise<Receipt> {
    return this.chain.insist(this.book("set_veto", sc.bool(on)), this.asOwner);
  }
  approve(payee: string): Promise<Receipt> {
    return this.chain.insist(this.book("approve_payee", sc.address(payee)), this.asOwner);
  }

  /** Sets how long payees asked for from now on will wait. */
  setHold(ledgers: number): Promise<Receipt> {
    return this.chain.call(this.book("set_delay", sc.u32(ledgers)), this.asOwner);
  }

  /**
   * Makes a passkey the guardian's only key. The old key adds the passkey, and
   * then both have to sign the old key away. So if the passkey does not work,
   * or the guardian changes their mind, nobody is locked out.
   */
  async handOver(passkey: Passkey, onStep: (step: string, receipt: Receipt) => void = () => {}): Promise<void> {
    const old = this.owners[0]!;
    const rule = sc.u32(RULE.owner);
    if (this.owners.length === 1) {
      const added = await this.chain.call(this.self("add_signer", rule, signerOf(passkey)), this.asOwner);
      this.owners = [old, passkey];
      onStep("add the passkey", added);
    }
    const id = await this.chain.read(this.self("get_signer_id", signerOf(old)));
    const removed = await this.chain.call(this.self("remove_signer", rule, id), this.asOwner);
    this.owners = [passkey];
    onStep("remove the old key", removed);
  }

  async rules(): Promise<Book> {
    const { delay_ledgers, veto_since } = scValToNative(await this.chain.read(this.book("get_book")));
    return { holdLedgers: delay_ledgers, approvalMode: veto_since !== undefined && veto_since !== null };
  }

  /**
   * The passkey that owns the account, read from the account itself. So a
   * device that only knows the address can ask for it. Undefined while another
   * key has a say too.
   */
  async guardianPasskey(): Promise<Uint8Array | undefined> {
    const rule = await this.chain.read(this.self("get_context_rule", sc.u32(RULE.owner)));
    const { signers } = scValToNative(rule) as { signers: [kind: string, verifier: string, key?: Uint8Array][] };
    const [only, another] = signers;
    return !another && only?.[1] === OPENZEPPELIN.webauthnVerifier ? only[2] : undefined;
  }

  /** Those of these keys that the account itself lists as its owner's. */
  async ownersAmong(keys: readonly AccountKey[]): Promise<AccountKey[]> {
    const rule = await this.chain.read(this.self("get_context_rule", sc.u32(RULE.owner)));
    const { signers } = scValToNative(rule) as { signers: [kind: string, verifier: string, key?: Uint8Array][] };
    const nameOf = (verifier: string, key?: Uint8Array) => `${verifier}.${Buffer.from(key ?? []).toString("hex")}`;
    const listed = new Set(signers.map(([, verifier, key]) => nameOf(verifier, key)));
    return keys.filter((key) => {
      const [, verifier, bytes] = scValToNative(signerOf(key)) as [string, string, Uint8Array];
      return listed.has(nameOf(verifier, bytes));
    });
  }

  /** What the phone key has spent in the current window, in stroops. */
  async spent(): Promise<bigint> {
    const args = [sc.u32(RULE.pay), sc.address(this.account)];
    const contract = OPENZEPPELIN.spendingLimit;
    const { cached_total_spent } = scValToNative(await this.chain.read({ contract, fn: "get_spending_limit_data", args }));
    return cached_total_spent;
  }

  async status(payee: string): Promise<PayeeStatus> {
    const value = await this.chain.read(this.book("payee_status", sc.address(payee)));
    const [state, until] = scValToNative(value) as [PayeeStatus["state"], number | undefined];
    return (until === undefined ? { state } : { state, until }) as PayeeStatus;
  }

  /** Every payee that cannot be paid yet, whoever asked for them, and from wherever. */
  async pending(): Promise<string[]> {
    const waiting = scValToNative(await this.chain.read(this.book("get_pending"))) as { payee: string }[];
    return waiting.map(({ payee }) => payee);
  }

  async balanceOf(who: string): Promise<bigint> {
    const args = [sc.address(who)];
    return scValToNative(await this.chain.read({ contract: this.contracts.token, fn: "balance", args }));
  }

  /** Where the registry stores what it knows about a payee. */
  payeeEntry(payee: string): xdr.LedgerKey {
    const key = sc.variant("Payee", sc.address(this.account), sc.address(payee));
    return contractDataKey(this.contracts.registry, key);
  }
}

/** Opens an account and gives the phone key its two rules. The guardian signs every step. */
export async function openLine(
  chain: Chain,
  contracts: Contracts,
  settings: LineSettings,
  onStep: (step: string, receipt: Receipt) => void = () => {},
): Promise<Line> {
  const { owner, phone } = settings;
  const ownerOnly = [sc.vec(signerOf(owner)), sc.map([])];
  const deployed = await deployContract(chain, OPENZEPPELIN.accountWasmHash, ownerOnly);
  onStep("open the account", deployed);

  const line = new Line(chain, contracts, deployed.contract, [owner], phone);
  const step = async (name: string, call: Call) => onStep(name, await chain.call(call, line.asOwner));

  const cooloff = (mode: "Pay" | "Propose"): [xdr.ScVal, xdr.ScVal] => [
    sc.address(contracts.cooloff),
    sc.struct({ mode: sc.variant(mode), registry: sc.address(contracts.registry) }),
  ];
  const cap: [xdr.ScVal, xdr.ScVal] = [
    sc.address(OPENZEPPELIN.spendingLimit),
    sc.struct({
      period_ledgers: sc.u32(settings.capWindowLedgers),
      spending_limit: sc.i128(settings.cap),
    }),
  ];
  const addRule = (name: string, target: string, policies: [xdr.ScVal, xdr.ScVal][]): Call =>
    line.self(
      "add_context_rule",
      sc.variant("CallContract", sc.address(target)),
      sc.string(name),
      sc.none(),
      sc.vec(signerOf(phone)),
      sc.map(policies),
    );
  const { deposit } = settings;
  const putMoneyIn = async () => {
    if (!deposit) return;
    const put = await chain.submit("transfer", (payer) => {
      const args = [sc.address(payer), sc.address(line.account), sc.i128(deposit)];
      return Operation.invokeContractFunction({ contract: contracts.token, function: "transfer", args });
    });
    onStep(`put ${deposit / STROOPS_PER_XLM} test XLM in`, put);
  };
  const startBook = async () => {
    const { holdLedgers, maxPending, cooldownLedgers, approvalMode } = settings;
    const args = [sc.u32(holdLedgers), sc.u32(maxPending), sc.u32(cooldownLedgers), sc.bool(approvalMode)];
    await step("create the payee book", line.book("init_book", ...args));
    await Promise.all(settings.payees.map((payee) => step("add a known payee", line.book("add_payee", sc.address(payee)))));
  };
  const letPhoneIn = async () => {
    await step("let the phone key pay", addRule("pay", contracts.token, [cooloff("Pay"), cap]));
    // One after the other, so that they get the numbers in RULE.
    await step("let the phone key propose", addRule("propose", contracts.registry, [cooloff("Propose")]));
  };
  // Side by side: a payment that arrives before the book is refused, like any other.
  await Promise.all([putMoneyIn(), startBook(), letPhoneIn()]);
  return line;
}

const randomSalt = () => crypto.getRandomValues(new Uint8Array(32));

export async function uploadWasm(chain: Chain, wasm: Uint8Array): Promise<Receipt> {
  return chain.submit("upload", () => Operation.uploadContractWasm({ wasm }));
}

export async function deployContract(
  chain: Chain,
  wasmHash: string,
  constructorArgs: xdr.ScVal[] = [],
  salt: Uint8Array = randomSalt(),
): Promise<Receipt & { contract: string }> {
  let contract = "";
  const receipt = await chain.submit("deploy", (payer) => {
    contract = contractIdFor(payer, salt);
    return Operation.createCustomContract({
      address: new Address(payer),
      wasmHash: Buffer.from(wasmHash, "hex"),
      salt,
      constructorArgs,
    });
  });
  return { ...receipt, contract };
}

/**
 * A salt that gives the policy a lower address than the spending limit.
 *
 * An account runs a rule's policies in address order, and the first to refuse
 * names the error. With the payee check first, a stranger is reported as a
 * stranger whatever the amount. Which calls are refused does not depend on it.
 */
export function saltForRunningFirst(deployer: string): Uint8Array {
  const limit = StrKey.decodeContract(OPENZEPPELIN.spendingLimit);
  for (;;) {
    const salt = randomSalt();
    const id = StrKey.decodeContract(contractIdFor(deployer, salt));
    if (Buffer.compare(id, limit) < 0) return salt;
  }
}

/** The address a deployment gets, known before it happens. */
export function contractIdFor(deployer: string, salt: Uint8Array): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(PASSPHRASE)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}
