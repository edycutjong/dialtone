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
import { FRIENDBOT_URL, PASSPHRASE, server } from "./network.ts";
import { findRefusal, type Refusal } from "./refusal.ts";

const INCLUSION_FEE = "10000";
const SIGNATURE_LEDGERS = 60;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface Receipt {
  hash: string;
  ledger: number;
  value: xdr.ScVal | undefined;
  /** What the call read, wrote and cost: a template for {@link Chain.attempt}. */
  resources: xdr.SorobanTransactionData;
}

/** A refused call that landed: a failed transaction anyone can look up. */
export interface Refused extends Refusal {
  ledger: number;
  hash: string;
  diagnostics: xdr.DiagnosticEvent[];
}

export class CallRefused extends Error {
  readonly refusal: Refusal | undefined;
  constructor(call: string, refusal: Refusal | undefined, detail: string) {
    super(`${call} refused: ${refusal ? `${refusal.name} (${refusal.code})` : detail}`);
    this.refusal = refusal;
  }
}

export class Chain {
  readonly rpc = server();
  /** Pays the fees. It has no say over any account. */
  readonly payer: Keypair;

  private constructor(payer: Keypair) {
    this.payer = payer;
  }

  /** Funds a fee payer with test XLM if it has none. */
  static async open(payer = Keypair.random()): Promise<Chain> {
    const chain = new Chain(payer);
    const funded = await chain.rpc.getAccountEntry(payer.publicKey()).catch(() => undefined);
    if (!funded) await chain.friendbot(payer.publicKey());
    return chain;
  }

  private async friendbot(address: string): Promise<void> {
    for (let wait = 1_000; ; wait *= 2) {
      const reply = await fetch(`${FRIENDBOT_URL}/?addr=${address}`).catch(() => undefined);
      if (reply?.ok) return;
      if (wait > 16_000) throw new Error(`Friendbot did not fund the fee payer (${reply?.status})`);
      await sleep(wait + Math.random() * 500);
    }
  }

  /** Creates accounts with a little test XLM each, so they can be paid. */
  async createAccounts(addresses: readonly string[]): Promise<void> {
    const source = await this.rpc.getAccount(this.payer.publicKey());
    const operations = addresses.map((destination) =>
      Operation.createAccount({ destination, startingBalance: "2" }),
    );
    const { hash, result } = await this.land(this.build(source, operations));
    if (result.status === "FAILED") throw new Error(`Could not create accounts: ${hash}`);
  }

  async ledger(): Promise<number> {
    return (await this.rpc.getLatestLedger()).sequence;
  }

  async waitForLedger(target: number): Promise<void> {
    while ((await this.ledger()) < target) await sleep(1_000);
  }

  /** Reads a view. Nothing is submitted. */
  async read(call: Call): Promise<xdr.ScVal> {
    const source = new Account(this.payer.publicKey(), "0");
    const result = await this.rpc.simulateTransaction(this.build(source, invoke(call)));
    if (rpc.Api.isSimulationError(result)) throw refusedBySimulation(call.fn, result);
    if (!result.result) throw new Error(`${call.fn} returned nothing`);
    return result.result.retval;
  }

  /** Makes a call, signed for an account if `as` is given, and waits for its ledger. */
  async call(call: Call, as?: SignAs): Promise<Receipt> {
    const auth = as && [authorize(call, as, (await this.ledger()) + SIGNATURE_LEDGERS)];
    return this.submit(call.fn, invoke(call, auth));
  }

  async submit(name: string, operation: xdr.Operation): Promise<Receipt> {
    const source = await this.rpc.getAccount(this.payer.publicKey());
    const draft = this.build(source, operation);
    const simulated = await this.rpc.simulateTransaction(draft);
    if (rpc.Api.isSimulationError(simulated)) throw refusedBySimulation(name, simulated);

    const tx = rpc.assembleTransaction(draft, simulated).build();
    const { hash, result } = await this.land(tx);
    if (result.status === "FAILED") {
      throw new CallRefused(name, findRefusal(result.diagnosticEventsXdr ?? []), `failed in ${hash}`);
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
   * there is no list of what the transaction will read. `like` supplies it: a
   * receipt for an allowed call under the same rule. `touches` adds the entries
   * only this call uses.
   */
  async attempt(call: Call, as: SignAs, like: Receipt, touches: xdr.LedgerKey[] = []): Promise<Refused> {
    const at = await this.ledger();
    const auth = authorize(call, as, at + SIGNATURE_LEDGERS);
    const source = await this.rpc.getAccount(this.payer.publicKey());
    const [recorded, simulated] = await Promise.all([
      this.rpc.simulateTransaction(this.build(source, invoke(call))),
      this.rpc.simulateTransaction(this.build(source, invoke(call, [auth]))),
    ]);
    if (!rpc.Api.isSimulationError(simulated)) {
      throw new Error(`${call.fn} was expected to be refused, and simulation allowed it`);
    }
    const expected = findRefusal(simulated.events);

    const footprints = [like.resources.resources.footprint];
    if (!rpc.Api.isSimulationError(recorded)) {
      footprints.push(recorded.transactionData.build().resources.footprint);
    }
    const data = widen(like.resources, footprints, [nonceKey(auth), ...touches]);
    const tx = this.build(source, invoke(call, [auth]), data);
    const { hash, result } = await this.land(tx);
    if (result.status !== "FAILED") throw new Error(`${call.fn} was expected to be refused: ${hash}`);

    const diagnostics = result.diagnosticEventsXdr ?? [];
    const refusal = findRefusal(diagnostics);
    if (!refusal || refusal.code !== expected?.code) {
      const got = refusal?.name ?? "no contract error";
      throw new Error(`${call.fn}: simulation said ${expected?.name}, the ledger said ${got} in ${hash}`);
    }
    return { ...refusal, hash, ledger: result.ledger, diagnostics };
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

  private async land(tx: Transaction) {
    tx.sign(this.payer);
    for (let tries = 0; ; tries++) {
      const sent = await this.rpc.sendTransaction(tx);
      if (sent.status === "PENDING" || sent.status === "DUPLICATE") break;
      if (sent.status === "ERROR" || tries === 5) {
        throw new Error(`The network did not take ${sent.hash}: ${sent.errorResult?.result.type ?? sent.status}`);
      }
      await sleep(1_000 * (tries + 1));
    }
    const hash = Buffer.from(tx.hash()).toString("hex");
    const result = await this.rpc.pollTransaction(hash, { attempts: 60, sleepStrategy: () => 1_000 });
    if (result.status === "NOT_FOUND") throw new Error(`${hash} did not land within a minute`);
    return { hash, result };
  }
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
