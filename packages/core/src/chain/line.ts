/** A Dialtone account: a guardian who owns it, and a phone key with limits. */
import {
  Address,
  hash,
  type Keypair,
  Operation,
  scValToNative,
  StrKey,
  xdr,
} from "@stellar/stellar-sdk";
import { type Chain, contractDataKey, type Receipt } from "./chain.ts";
import { type Call, type SignAs, signerOf } from "./keys.ts";
import { OPENZEPPELIN, PASSPHRASE, STROOPS_PER_XLM } from "./network.ts";
import * as sc from "./scval.ts";

/** The account's context rules, numbered in the order {@link openLine} adds them. */
export const RULE = { owner: 0, pay: 1, propose: 2 } as const;

export interface Contracts {
  registry: string;
  cooloff: string;
  token: string;
}

export interface LineSettings {
  owner: Keypair;
  phone: Keypair;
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

export class Line {
  readonly chain: Chain;
  readonly contracts: Contracts;
  readonly account: string;
  private readonly owner: Keypair;
  private readonly phone: Keypair;

  constructor(chain: Chain, contracts: Contracts, account: string, owner: Keypair, phone: Keypair) {
    this.chain = chain;
    this.contracts = contracts;
    this.account = account;
    this.owner = owner;
    this.phone = phone;
  }

  /** The guardian's signature. */
  get asOwner(): SignAs {
    return { account: this.account, ruleId: RULE.owner, keys: [this.owner] };
  }
  /** The phone key's signature, under the rule that covers what it wants to do. */
  asPhone(rule: "pay" | "propose" | "owner"): SignAs {
    return { account: this.account, ruleId: RULE[rule], keys: [this.phone] };
  }

  transfer(payee: string, amount: bigint): Call {
    const args = [sc.address(this.account), sc.address(payee), sc.i128(amount)];
    return { contract: this.contracts.token, fn: "transfer", args };
  }
  book(fn: string, ...args: xdr.ScVal[]): Call {
    return { contract: this.contracts.registry, fn, args: [sc.address(this.account), ...args] };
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
    return this.chain.call(this.book("cancel_payee", sc.address(payee)), this.asOwner);
  }
  setApprovalMode(on: boolean): Promise<Receipt> {
    return this.chain.call(this.book("set_veto", sc.bool(on)), this.asOwner);
  }
  approve(payee: string): Promise<Receipt> {
    return this.chain.call(this.book("approve_payee", sc.address(payee)), this.asOwner);
  }

  async status(payee: string): Promise<PayeeStatus> {
    const value = await this.chain.read(this.book("payee_status", sc.address(payee)));
    const [state, until] = scValToNative(value) as [PayeeStatus["state"], number | undefined];
    return (until === undefined ? { state } : { state, until }) as PayeeStatus;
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

  const line = new Line(chain, contracts, deployed.contract, owner, phone);
  const step = async (name: string, call: Call) => onStep(name, await chain.call(call, line.asOwner));

  // The book comes first: until the phone rules exist, only the guardian can
  // do anything with this account.
  await step(
    "create the payee book",
    line.book(
      "init_book",
      sc.u32(settings.holdLedgers),
      sc.u32(settings.maxPending),
      sc.u32(settings.cooldownLedgers),
      sc.bool(settings.approvalMode),
    ),
  );
  for (const payee of settings.payees) {
    await step("add a known payee", line.book("add_payee", sc.address(payee)));
  }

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
  const addRule = (name: string, target: string, policies: [xdr.ScVal, xdr.ScVal][]): Call => ({
    contract: line.account,
    fn: "add_context_rule",
    args: [
      sc.variant("CallContract", sc.address(target)),
      sc.string(name),
      sc.none(),
      sc.vec(signerOf(phone)),
      sc.map(policies),
    ],
  });
  await step("let the phone key pay", addRule("pay", contracts.token, [cooloff("Pay"), cap]));
  await step("let the phone key propose", addRule("propose", contracts.registry, [cooloff("Propose")]));
  if (settings.deposit) {
    const args = [sc.address(chain.payer.publicKey()), sc.address(line.account), sc.i128(settings.deposit)];
    const put = await chain.call({ contract: contracts.token, fn: "transfer", args });
    onStep(`put ${settings.deposit / STROOPS_PER_XLM} test XLM in`, put);
  }
  return line;
}

const randomSalt = () => crypto.getRandomValues(new Uint8Array(32));

export async function uploadWasm(chain: Chain, wasm: Uint8Array): Promise<Receipt> {
  return chain.submit("upload", Operation.uploadContractWasm({ wasm }));
}

export async function deployContract(
  chain: Chain,
  wasmHash: string,
  constructorArgs: xdr.ScVal[] = [],
  salt: Uint8Array = randomSalt(),
): Promise<Receipt & { contract: string }> {
  const receipt = await chain.submit(
    "deploy",
    Operation.createCustomContract({
      address: new Address(chain.payer.publicKey()),
      wasmHash: Buffer.from(wasmHash, "hex"),
      salt,
      constructorArgs,
    }),
  );
  return { ...receipt, contract: contractIdFor(chain.payer.publicKey(), salt) };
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
