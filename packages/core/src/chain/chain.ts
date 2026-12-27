/** Sends contract calls to testnet and reports what happened to them. */
import {
  Account,
  Address,
  Keypair,
  Operation,
  rpc,
  SorobanDataBuilder,
  type Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { authorize, type Call, type SignAs } from "./keys.ts";
import { FRIENDBOT_URL, PASSPHRASE, RPC_URL, server } from "./network.ts";
import { News } from "./news.ts";
import { findRefusal, type Refusal } from "./refusal.ts";
import { Unconfirmed } from "../voice/call.ts";

const INCLUSION_FEE = "10000";
const SIGNATURE_LEDGERS = 60;
/** What a full waiting list of 32 payees can grow by, in bytes, and a little more. */
const SPARE_WRITE_BYTES = 4_000;
const TRIES = 4;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** What an allowed call reads, writes and costs. {@link Chain.attempt} copies it. */
export interface Template {
  resources: xdr.SorobanTransactionData;
}
export interface Receipt extends Template {
  hash: string;
  ledger: number;
  value: xdr.ScVal | undefined;
}

/** A refused call that landed: a failed transaction anyone can look up. */
export interface Refused extends Refusal {
  ledger: number;
  hash: string;
  diagnostics: xdr.DiagnosticEvent[];
}

export class CallRefused extends Error {
  readonly refusal: Refusal | undefined;
  /** The failed transaction. Missing if simulation refused the call and nothing was sent. */
  readonly landed: { hash: string; ledger: number } | undefined;
  constructor(call: string, refusal: Refusal | undefined, detail: string, landed?: CallRefused["landed"]) {
    super(`${call} refused: ${refusal ? `${refusal.name} (${refusal.code})` : detail}`);
    this.refusal = refusal;
    this.landed = landed;
  }
}

/** Thrown by {@link Chain.attempt} when the network allowed the call after all. */
export class NotRefused extends Error {
  /** Missing if simulation allowed the call and nothing was sent. */
  readonly landed: { hash: string; ledger: number } | undefined;
  constructor(call: string, landed?: NotRefused["landed"]) {
    super(`${call} was expected to be refused, and ${landed ? `succeeded in ${landed.hash}` : "simulation allowed it"}`);
    this.landed = landed;
  }
}

export class Chain {
  private readonly rpc: rpc.Server;
  private seen = { ledger: 0, at: 0 };
  /** Pay the fees. They have no say over any account. */
  readonly payers: Keypair[];
  private readonly idle: Keypair[];
  private readonly queue: ((payer: Keypair) => void)[] = [];

  private constructor(payer: Keypair, network: rpc.Server) {
    this.payers = [payer];
    this.idle = [payer];
    this.rpc = network;
  }

  /** Funds a fee payer with test XLM if it has none. */
  static async open(payer = Keypair.random(), network = server()): Promise<Chain> {
    const chain = new Chain(payer, network);
    if (!(await chain.exists(payer.publicKey()))) await fundWithFriendbot(payer.publicKey());
    return chain;
  }

  /** Looks, and never sends: its fee payer has no money. */
  static readOnly(network = server()): Chain {
    return new Chain(Keypair.random(), network);
  }

  /**
   * An account's transactions land one after another, so another fee payer lets
   * one more land in the same ledger. It only saves time: if the faucet is busy,
   * one will do.
   */
  async addPayer(): Promise<void> {
    const payer = Keypair.random();
    const funded = await fundWithFriendbot(payer.publicKey(), 1).then(() => true, () => false);
    if (!funded) return;
    this.payers.push(payer);
    this.release(payer);
  }

  get payer(): Keypair {
    return this.payers[0]!;
  }

  /** Lends a fee payer to one transaction at a time. */
  private async withPayer<T>(work: (payer: Keypair) => Promise<T>): Promise<T> {
    const payer = this.idle.shift() ?? (await new Promise<Keypair>((resolve) => this.queue.push(resolve)));
    try {
      return await work(payer);
    } finally {
      this.release(payer);
    }
  }
  private release(payer: Keypair): void {
    const next = this.queue.shift();
    if (next) next(payer);
    else this.idle.push(payer);
  }

  async exists(address: string): Promise<boolean> {
    const key = xdr.LedgerKey.account(
      new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrAccountId() }),
    );
    return (await retried(() => this.rpc.getLedgerEntries(key))).entries.length > 0;
  }

  /** The last ledger each entry is live in. Zero if it is not there. */
  async liveUntil(keys: xdr.LedgerKey[]): Promise<number[]> {
    const { entries } = await retried(() => this.rpc.getLedgerEntries(...keys));
    const seen = new Map(entries.map((entry) => [entry.key.toXdr("base64"), entry.liveUntilLedgerSeq]));
    return keys.map((key) => seen.get(key.toXdr("base64")) ?? 0);
  }

  /** The hash of the code a deployed contract runs, in hex. */
  async wasmHashOf(contractId: string): Promise<string> {
    const key = contractDataKey(contractId, xdr.ScVal.scvLedgerKeyContractInstance());
    const { entries } = await retried(() => this.rpc.getLedgerEntries(key));
    const data = entries[0]?.val;
    if (data?.type !== "contractData" || data.contractData.val.type !== "scvContractInstance") {
      throw new Error(`Not on testnet: ${contractId}`);
    }
    const { executable } = data.contractData.val.instance;
    if (executable.type !== "contractExecutableWasm") throw new Error(`No code of its own: ${contractId}`);
    return Buffer.from(executable.wasmHash.toBytes()).toString("hex");
  }

  /** The longest lifetime, in ledgers, the network grants an entry. */
  async maxEntryTtl(): Promise<number> {
    const key = xdr.LedgerKey.configSetting(
      new xdr.LedgerKeyConfigSetting({
        configSettingId: xdr.ConfigSettingId.configSettingStateArchival,
      }),
    );
    const { entries } = await retried(() => this.rpc.getLedgerEntries(key));
    const data = entries[0]?.val;
    if (data?.type !== "configSetting" || data.configSetting.type !== "configSettingStateArchival") {
      throw new Error("The network did not give its archival settings");
    }
    return data.configSetting.stateArchivalSettings.maxEntryTtl;
  }

  /**
   * Keeps entries live for this many ledgers from now. Anyone may pay for that,
   * so it needs no key of the contract's.
   */
  keepAlive(keys: xdr.LedgerKey[], ledgers: number): Promise<{ hash: string; ledger: number }> {
    return this.withPayer(async (payer) => {
      const data = new SorobanDataBuilder().setReadOnly(keys).build();
      const operation = Operation.extendFootprintTtl({ extendTo: ledgers });
      const draft = this.build(await this.source(payer), operation, data);
      const simulated = await this.simulate(draft);
      if (rpc.Api.isSimulationError(simulated)) throw new Error(`Could not extend: ${simulated.error}`);
      const { hash, result } = await this.land(rpc.assembleTransaction(draft, simulated).build(), payer);
      if (result.status === "FAILED") throw new Error(`Could not extend: ${hash}`);
      return { hash, ledger: result.ledger };
    });
  }

  /** Creates accounts with a little test XLM each, so they can be paid. */
  async createAccounts(addresses: readonly string[]): Promise<void> {
    const operations = addresses.map((destination) =>
      Operation.createAccount({ destination, startingBalance: "2" }),
    );
    await this.withPayer(async (payer) => {
      const { hash, result } = await this.land(this.build(await this.source(payer), operations), payer);
      if (result.status === "FAILED") throw new Error(`Could not create accounts: ${hash}`);
    });
  }

  async ledger(): Promise<number> {
    const { sequence } = await retried(() => this.rpc.getLatestLedger());
    this.seen = { ledger: sequence, at: Date.now() };
    return sequence;
  }

  async waitForLedger(target: number, onLedger: (current: number) => void = () => {}): Promise<void> {
    for (;;) {
      const current = await this.ledger();
      onLedger(current);
      if (current >= target) return;
      await sleep(1_000);
    }
  }

  /** Reads a view. Nothing is submitted. */
  async read(call: Call): Promise<xdr.ScVal> {
    const source = new Account(this.payer.publicKey(), "0");
    const result = await this.simulate(this.build(source, invoke(call)));
    if (rpc.Api.isSimulationError(result)) throw refusedBySimulation(call.fn, result);
    if (!result.result) throw new Error(`${call.fn} returned nothing`);
    return result.result.retval;
  }

  /** Asks what a signed call would do. Nothing is submitted. */
  async ask(call: Call, as: SignAs): Promise<{ allowed: boolean; refusal?: Refusal | undefined }> {
    const result = await this.dryRun(call, as);
    if (!rpc.Api.isSimulationError(result)) return { allowed: true };
    return { allowed: false, refusal: findRefusal(result.events) };
  }

  /** Asks the same, and keeps what an allowed call would read, write and cost. */
  async rehearse(call: Call, as: SignAs): Promise<Template | undefined> {
    const result = await this.dryRun(call, as);
    return rpc.Api.isSimulationError(result) ? undefined : { resources: result.transactionData.build() };
  }

  /** What these contracts announce about an address, from a ledger on. */
  news(contracts: string[], about: xdr.ScVal, from: number): News {
    const { rpc } = this;
    return new News({ getEvents: (request) => retried(() => rpc.getEvents(request)), getHealth: () => retried(() => rpc.getHealth()) }, contracts, about, from);
  }

  /** Makes a call, signed for an account if `as` is given, and waits for its ledger. */
  async call(call: Call, as?: SignAs): Promise<Receipt> {
    const auth = as && [await authorize(call, as, await this.expiry())];
    return this.submit(call.fn, () => invoke(call, auth));
  }

  /**
   * Makes a call that somebody may try to get in the way of.
   *
   * A transaction may only touch and write what its simulation did. So whoever
   * changes the same entries first can make it fail. This leaves room for that,
   * and asks again if it still happens. A failed transaction does not use up
   * the signature, so nobody has to sign twice.
   */
  async insist(call: Call, as: SignAs): Promise<Receipt> {
    const auth = [await authorize(call, as, await this.expiry())];
    for (let tries = 1; ; tries++) {
      try {
        return await this.withPayer((payer) => this.submitFrom(payer, call.fn, invoke(call, auth), SPARE_WRITE_BYTES));
      } catch (error) {
        // A contract that says no has a name for it. This is about the ones without.
        const crowdedOut = error instanceof CallRefused && error.landed && !error.refusal;
        if (!crowdedOut || tries === TRIES) throw error;
      }
    }
  }

  /** Sends one operation. It may name the account that pays for it. */
  submit(name: string, operation: (payer: string) => xdr.Operation): Promise<Receipt> {
    return this.withPayer((payer) => this.submitFrom(payer, name, operation(payer.publicKey())));
  }

  private async submitFrom(payer: Keypair, name: string, operation: xdr.Operation, spareBytes = 0): Promise<Receipt> {
    const source = await this.source(payer);
    const draft = this.build(source, operation);
    const simulated = await this.simulate(draft);
    if (rpc.Api.isSimulationError(simulated)) throw refusedBySimulation(name, simulated);

    const tx = spareBytes
      ? this.build(source, operation, roomier(simulated.transactionData.build(), spareBytes))
      : rpc.assembleTransaction(draft, simulated).build();
    const { hash, result } = await this.land(tx, payer);
    if (result.status === "FAILED") {
      const refusal = findRefusal(result.diagnosticEventsXdr ?? []);
      throw new CallRefused(name, refusal, `failed in ${hash}`, { hash, ledger: result.ledger });
    }
    return {
      hash,
      ledger: result.ledger,
      value: result.returnValue,
      resources: simulated.transactionData.build(),
    };
  }

  /**
   * Makes a call that should be refused, and gets the refusal onto the ledger.
   *
   * Simulation stops a refused call before it is sent, and without a simulation
   * there is no list of what the transaction will read. `like` supplies it, from
   * an allowed call under the same rule. `touches` adds the entries
   * only this call uses.
   */
  async attempt(call: Call, as: SignAs, like: Template, touches: xdr.LedgerKey[] = []): Promise<Refused> {
    const auth = await authorize(call, as, await this.expiry());
    return this.withPayer((payer) => this.attemptFrom(payer, call, auth, like, touches));
  }

  private async attemptFrom(
    payer: Keypair,
    call: Call,
    auth: xdr.SorobanAuthorizationEntry,
    like: Template,
    touches: xdr.LedgerKey[],
  ): Promise<Refused> {
    const source = await this.source(payer);
    const [recorded, simulated] = await Promise.all([
      this.simulate(this.build(source, invoke(call))),
      this.simulate(this.build(source, invoke(call, [auth]))),
    ]);
    if (!rpc.Api.isSimulationError(simulated)) throw new NotRefused(call.fn);
    const expected = findRefusal(simulated.events);

    const footprints = [like.resources.resources.footprint];
    if (!rpc.Api.isSimulationError(recorded)) {
      footprints.push(recorded.transactionData.build().resources.footprint);
    }
    const data = widen(like.resources, footprints, [nonceKey(auth), ...touches]);
    const tx = this.build(source, invoke(call, [auth]), data);
    const { hash, result } = await this.land(tx, payer);
    if (result.status !== "FAILED") throw new NotRefused(call.fn, { hash, ledger: result.ledger });

    const diagnostics = result.diagnosticEventsXdr ?? [];
    const refusal = findRefusal(diagnostics);
    if (!refusal || refusal.code !== expected?.code) {
      const got = refusal?.name ?? "no contract error";
      throw new Error(`${call.fn}: simulation said ${expected?.name}, the ledger said ${got} in ${hash}`);
    }
    return { ...refusal, hash, ledger: result.ledger, diagnostics };
  }

  /** The last ledger a new signature is good for: about five minutes away. */
  private async expiry(): Promise<number> {
    if (Date.now() - this.seen.at > 30_000) await this.ledger();
    return this.seen.ledger + SIGNATURE_LEDGERS;
  }
  private source(payer: Keypair): Promise<Account> {
    return retried(() => this.rpc.getAccount(payer.publicKey()));
  }
  private async dryRun(call: Call, as: SignAs): Promise<rpc.Api.SimulateTransactionResponse> {
    const auth = await authorize(call, as, await this.expiry());
    return this.simulate(this.build(new Account(this.payer.publicKey(), "0"), invoke(call, [auth])));
  }
  private simulate(tx: Transaction): Promise<rpc.Api.SimulateTransactionResponse> {
    return retried(() => this.rpc.simulateTransaction(tx));
  }

  private build(
    source: Account,
    operations: xdr.Operation | xdr.Operation[],
    data?: xdr.SorobanTransactionData,
  ): Transaction {
    // `build` moves the sequence number on, so each draft gets its own copy.
    const from = new Account(source.accountId(), source.sequenceNumber());
    const fee = (BigInt(INCLUSION_FEE) + (data?.resourceFee ?? 0n)).toString();
    const builder = new TransactionBuilder(from, { fee, networkPassphrase: PASSPHRASE }).setTimeout(60);
    for (const operation of [operations].flat()) builder.addOperation(operation);
    if (data) builder.setSorobanData(data);
    return builder.build();
  }

  /** Sends a transaction and waits for its ledger. */
  private async land(tx: Transaction, payer: Keypair) {
    tx.sign(payer);
    const hash = Buffer.from(tx.hash()).toString("hex");
    let cause: unknown;
    try {
      await this.send(tx);
      // Longer than the transaction is valid for.
      for (let tries = 0; tries < 70; tries++) {
        const result = await retried(() => this.rpc.getTransaction(hash));
        if (result.status !== "NOT_FOUND") return { hash, result };
        await sleep(1_000);
      }
    } catch (error) {
      if (error instanceof NotTaken) throw error;
      cause = error;
    }
    throw new Unconfirmed(hash, cause);
  }

  /**
   * Returns once the network has the transaction, or may have it. If a reply is
   * lost, the next answer proves nothing: only the ledger can tell.
   */
  private async send(tx: Transaction): Promise<void> {
    let mayBeIn = false;
    let answer = "";
    let reason = "";
    for (let tries = 0; tries < 6 && answer !== "ERROR"; tries++) {
      if (tries) await sleep(1_000 * tries);
      const sent = await retried(() => this.rpc.sendTransaction(tx), () => (mayBeIn = true));
      if (sent.status === "PENDING" || sent.status === "DUPLICATE") return;
      answer = sent.status;
      reason = sent.errorResult?.result.type ?? answer;
    }
    if (!mayBeIn) throw new NotTaken(`The network did not take the transaction (${reason})`);
  }
}

/** The transaction was turned away, so it can never land. */
class NotTaken extends Error {}

/** Asks again when the network, not the answer, is the problem. */
async function retried<T>(ask: () => Promise<T>, onFailure: () => void = () => {}): Promise<T> {
  for (let wait = 500; ; wait *= 2) {
    try {
      return await ask();
    } catch (thrown) {
      const { error, passing } = explain(thrown);
      onFailure();
      if (!passing || wait > 8_000) throw error;
      await sleep(wait + Math.random() * 250);
    }
  }
}

const BAD_REQUEST = [-32_700, -32_600, -32_601, -32_602];

/** Whether trying again could help. The RPC's own errors are thrown as plain objects. */
function explain(thrown: unknown): { error: unknown; passing: boolean } {
  if (!(thrown instanceof Error)) {
    const { code, message } = thrown as { code?: number; message?: string };
    return { error: new Error(`The RPC answered ${code}: ${message}`), passing: !BAD_REQUEST.includes(code!) };
  }
  const { response } = thrown as { response?: { status?: number } };
  const status = response?.status;
  if (status !== undefined) return { error: thrown, passing: status === 429 || status >= 500 };
  if (!("code" in thrown) && !/fetch|network|timeout|socket/i.test(thrown.message)) {
    return { error: thrown, passing: false };
  }
  return { error: new Error(`Could not reach ${RPC_URL} (${thrown.message})`, { cause: thrown }), passing: true };
}

/** Friendbot limits how often one address may ask, so back off when it says no. */
async function fundWithFriendbot(address: string, tries = 6): Promise<void> {
  let answer = "no answer";
  for (let wait = 1_000; tries > 0; tries--, wait *= 2) {
    const reply = await fetch(`${FRIENDBOT_URL}/?addr=${address}`).catch(() => undefined);
    if (reply?.ok) return;
    if (reply) answer = `HTTP ${reply.status}`;
    const asked = Number(reply?.headers.get("retry-after")) * 1_000;
    await sleep(Math.min(asked || wait, 60_000) + Math.random() * 500);
  }
  throw new Error(`Friendbot, the testnet faucet, did not fund the fee payer (${answer}). Try again in a minute.`);
}

const invoke = ({ contract, fn, args }: Call, auth?: xdr.SorobanAuthorizationEntry[]) =>
  Operation.invokeContractFunction({ contract, function: fn, args, ...(auth && { auth }) });

const refusedBySimulation = (name: string, result: rpc.Api.SimulateTransactionErrorResponse) =>
  new CallRefused(name, findRefusal(result.events), result.error);

export const contractDataKey = (
  contract: string,
  key: xdr.ScVal,
  durability = xdr.ContractDataDurability.persistent,
) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: new Address(contract).toScAddress(), key, durability }),
  );

function nonceKey(auth: xdr.SorobanAuthorizationEntry): xdr.LedgerKey {
  if (auth.credentials.type !== "sorobanCredentialsAddress") throw new Error("not an address credential");
  const { address, nonce } = auth.credentials.address;
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: address,
      key: xdr.ScVal.scvLedgerKeyNonce(new xdr.ScNonceKey({ nonce })),
      durability: xdr.ContractDataDurability.temporary,
    }),
  );
}

/** The same resources, with room for entries that grew in the meantime. */
function roomier(data: xdr.SorobanTransactionData, bytes: number): xdr.SorobanTransactionData {
  const { instructions, diskReadBytes, writeBytes } = data.resources;
  return new SorobanDataBuilder(data)
    .setResources(Math.ceil(instructions * 1.5), diskReadBytes + bytes, writeBytes + bytes)
    .setResourceFee(data.resourceFee * 3n)
    .build();
}

/** The union of several footprints, with twice the template's budget. */
function widen(
  like: xdr.SorobanTransactionData,
  footprints: xdr.LedgerFootprint[],
  written: xdr.LedgerKey[],
): xdr.SorobanTransactionData {
  const unique = (keys: xdr.LedgerKey[]) => new Map(keys.map((key) => [key.toXdr("base64"), key]));
  const isNonce = (key: xdr.LedgerKey) =>
    key.type === "contractData" && key.contractData.key.type === "scvLedgerKeyNonce";

  const others = footprints.flatMap((f) => [...f.readWrite]).filter((key) => !isNonce(key));
  const readWrite = unique([...others, ...written]);
  const readOnly = unique(footprints.flatMap((f) => [...f.readOnly]));
  for (const key of readWrite.keys()) readOnly.delete(key);

  const { instructions, diskReadBytes, writeBytes } = like.resources;
  return new SorobanDataBuilder()
    .setFootprint([...readOnly.values()], [...readWrite.values()])
    .setResources(instructions * 2, diskReadBytes * 2 + 1_000, writeBytes * 2 + 1_000)
    .setResourceFee(like.resourceFee * 3n)
    .build();
}
