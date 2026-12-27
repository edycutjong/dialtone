/** Everything the web page does on Stellar. The same code runs `pnpm demo`. */
import { Keypair, xdr } from "@stellar/stellar-sdk";
import {
  type AccountKey,
  type Attack,
  type AttackId,
  attacksOn,
  Chain,
  createPasskey,
  DevicePasskey,
  Line,
  openSandbox,
  PhoneTeller,
  type Receipt,
  SANDBOX,
  STROOPS_PER_XLM,
} from "@dialtone/core/chain";
import { Directory, Labels, type Outcome, PhoneCall, type Reply, say, type Teller, Unconfirmed } from "@dialtone/core/voice";
import { contracts } from "./contracts.ts";
import { type AccountRecord, onOtherWindow, PEOPLE, type Person, readRecord, type Slip, UNNAMED, writeRecord } from "./record.ts";
import { getState, setState } from "./store.ts";

export const PIN = "2468";
/** About two minutes: long enough to be refused, and short enough to wait for. */
export const HOLD_LEDGERS = 24;
const TICK_MS = 4_000;
const STARTED_WITH = 2n * STROOPS_PER_XLM;
const PAYER = "dialtone.payer";

const xlm = (amount: number) => BigInt(amount) * STROOPS_PER_XLM;
const inXlm = (stroops: bigint) => String(Number(stroops) / Number(STROOPS_PER_XLM));

export class Session {
  private line: Line | undefined;
  private teller: PhoneTeller | undefined;
  private call: PhoneCall | undefined;
  private labels = new Labels();
  private ticking = false;
  private resuming: Promise<void> | undefined;
  private opening: Promise<void> | undefined;
  /** Who this visitor can pay, while the ledger still opens the account. */
  private early: Pick<AccountRecord, "people" | "codes" | "labels"> | undefined;
  /** Codes live in the record, so that another window knows them too. */
  private readonly directory = new Directory({
    get: (code) => this.known.codes[code],
    set: (code, listing) => {
      if (readRecord()) this.change((record) => void (record.codes[code] = listing));
      else this.known.codes[code] = listing;
    },
  });

  constructor() {
    onOtherWindow(() => void this.follow());
  }

  /**
   * Opens an account for this visitor, in about twenty seconds. The caller can
   * talk in the meantime: only a payment has to wait for it.
   */
  open(): Promise<void> {
    if (getState().record) return Promise.resolve();
    return (this.opening ??= this.openOne().finally(() => {
      this.opening = this.early = undefined;
      setState({ opening: undefined });
    }));
  }

  private async openOne(): Promise<void> {
    const people = Object.fromEntries(PEOPLE.map((name) => [name, Keypair.random().publicKey()])) as Record<Person, string>;
    this.early = { people, codes: {}, labels: [{ name: "Mama", address: people.Mama, unproven: false }] };
    setState({ opening: [] });
    // Two windows of one browser share an account, so only one of them opens it.
    await navigator.locks.request("dialtone.open", async () => {
      if (!readRecord()) await this.openOnLedger(this.early!);
    });
    if (this.line) return;
    const talking = this.call !== undefined;
    setState({ record: readRecord() });
    await this.resume();
    // Another window opened it, with other people in it.
    if (talking) this.greet();
  }

  private async openOnLedger({ people, codes, labels }: NonNullable<Session["early"]>): Promise<void> {
    const steps: AccountRecord["steps"] = [];
    const settings = {
      approvalMode: false,
      holdLedgers: HOLD_LEDGERS,
      people: Object.values(people),
      known: [people.Mama],
    };
    const box = await openSandbox(contracts, settings, (what, receipt) => {
      steps.push({ what, ...(receipt && { hash: receipt.hash, ledger: receipt.ledger }) });
      setState({ opening: [...steps] });
    });
    const template = box.setup.find(({ what }) => what === "let the phone key propose")!.receipt;
    sessionStorage.setItem(PAYER, box.line.chain.payer.secret());
    const record: AccountRecord = {
      version: 1,
      registry: contracts.registry,
      account: box.line.account,
      openedAt: box.setup[0]!.receipt.ledger,
      phoneSecret: box.phone.secret(),
      guardian: { secret: box.guardian.secret() },
      people,
      names: { [people.Mama]: "Mama" },
      labels,
      codes,
      slips: [],
      steps,
      ownerTemplate: template.resources.toXdr("base64"),
    };
    writeRecord(record);
    setState({ record });
    this.use(record, box.line);
    // Nobody has to wait for this. If it fails, `tick` looks again.
    void this.look().catch(() => {});
  }

  /** Picks up the account in the browser's storage. If that fails, {@link tick} tries again. */
  resume(): Promise<void> {
    if (!this.ticking && readRecord()) void this.tick();
    return (this.resuming ??= this.start().finally(() => void (this.resuming = undefined)));
  }
  private async start(): Promise<void> {
    const record = readRecord();
    if (!record || this.line) return;
    if (record.registry !== contracts.registry) return this.forget();
    const secret = sessionStorage.getItem(PAYER);
    const chain = await Chain.open(secret ? Keypair.fromSecret(secret) : undefined);
    sessionStorage.setItem(PAYER, chain.payer.secret());
    const phone = Keypair.fromSecret(record.phoneSecret);
    this.use(record, new Line(chain, contracts, record.account, guardianKeys(record), phone));
    await this.settleOwner();
    await this.look();
  }

  /** Leaves the account behind. It stays on testnet, but nobody has its keys. */
  forget(): void {
    writeRecord(undefined);
    this.line = this.teller = this.call = undefined;
    setState({
      record: undefined, call: undefined, payees: {}, rules: undefined, feed: [], gap: undefined,
      balance: undefined, spent: undefined, stolen: undefined, problem: undefined, busy: undefined,
    });
  }

  private use(record: AccountRecord, line: Line): void {
    this.line = line;
    const owner = { resources: xdr.SorobanTransactionData.fromXdr(record.ownerTemplate, "base64") };
    this.teller = new PhoneTeller(line, { known: record.people.Mama, allowed: { owner } });
    if (!this.ticking) void this.tick();
  }

  /** Another window changed the account. */
  private async follow(): Promise<void> {
    const record = readRecord();
    if (!record) return this.forget();
    if (record.account !== getState().record?.account) {
      this.forget();
      writeRecord(record);
    }
    setState({ record });
    if (!this.line) return this.resume();
    this.line.owners = guardianKeys(record);
    this.teller?.learn("owner", { resources: xdr.SorobanTransactionData.fromXdr(record.ownerTemplate, "base64") });
    await this.look();
  }

  // The phone

  /** Answers at once. If this browser has no account yet, one opens while the caller talks. */
  async pickUp(): Promise<void> {
    const ready = this.ready();
    this.greet();
    try {
      await ready;
    } catch (error) {
      this.hangUp();
      throw error;
    }
  }
  private ready(): Promise<void> {
    return getState().record ? this.resume() : this.open();
  }
  private greet(): void {
    this.labels = new Labels();
    for (const label of this.known.labels) this.labels.add(label);
    const once = async () => {
      await this.ready();
      return this.the.teller;
    };
    const teller: Teller = {
      balance: async () => (await once()).balance(),
      pay: async (address, amount) => (await once()).pay(address, amount),
      propose: async (address) => (await once()).propose(address),
    };
    this.call = new PhoneCall({ teller, labels: this.labels, directory: this.directory, pin: PIN });
    setState({ call: { line: say.greeting, next: "speech", turn: 1 } });
  }
  hangUp(): void {
    this.call = undefined;
    setState({ call: undefined });
  }

  say(sentence: string): Promise<void> {
    return this.turn(`“${sentence}”`, (call) => call.say(sentence));
  }
  press(keys: string): Promise<void> {
    const secret = getState().call?.next === "pin";
    return this.turn(secret ? "pressed the PIN" : `pressed ${keys}`, (call) => call.press(keys), secret);
  }

  private async turn(said: string, take: (call: PhoneCall) => Promise<Reply>, signs = false): Promise<void> {
    const { call } = this;
    const before = getState().call;
    if (!call || !before || getState().busy) return;
    const busy = signs ? "Your account is deciding. That takes one ledger, about five seconds." : "One moment.";
    setState({ busy, call: { ...before, said } });
    const reply = await take(call);
    const understood = reply.heard && "do" in reply.heard ? reply.heard : undefined;
    const heard = understood ?? (reply.next === "pin" || reply.next === "code" ? before.heard : undefined);
    // Until the account is open there is nothing to keep: no request was sent.
    if (readRecord()) this.change((record) => {
      record.labels = this.labels.all();
      if (reply.done) this.keep(record, slipFor(reply.done));
      else if (reply.failure) this.keep(record, { by: "phone", did: "pay", title: said, stamp: reply.failure instanceof Unconfirmed ? "UNCONFIRMED" : "NOT SENT", note: noteFor(reply.failure) });
      if (reply.done?.did === "add") record.names[reply.done.payee.address] = reply.done.payee.name;
    });
    const answer = { said, line: reply.line, next: reply.next, turn: before.turn + 1, ...(heard && { heard }) };
    setState({ busy: undefined, call: this.call === call ? answer : undefined });
    if (reply.done) await this.look();
  }

  /** The six digits this person would read out to the caller. */
  codeFor(person: Person): string {
    const { codes, people } = this.known;
    const known = Object.keys(codes).find((code) => codes[code]!.address === people[person] && this.directory.find(code));
    return known ?? this.directory.issue(people[person], person);
  }

  // The guardian

  cancel(address: string): Promise<void> {
    return this.decide(`Cancel ${this.nameOf(address)}`, "CANCELLED", () => this.the.line.cancel(address));
  }
  cancelAll(): Promise<void> {
    const shown = Object.entries(getState().payees).flatMap(([who, { state }]) => (state === "Holding" || state === "AwaitingApproval" ? [who] : []));
    return this.decide("Cancel everyone who is waiting", "CANCELLED", () => this.the.line.cancelAll(shown));
  }
  approve(address: string): Promise<void> {
    return this.decide(`Let ${this.nameOf(address)} in now`, "APPROVED", () => this.the.line.approve(address));
  }
  setApprovalMode(on: boolean): Promise<void> {
    const title = on ? "New payees wait for my OK" : "New payees clear after the hold";
    return this.decide(title, "APPROVED", () => this.the.line.setApprovalMode(on));
  }
  setHold(ledgers: number): Promise<void> {
    return this.decide(`Hold new payees for ${ledgers} ledgers`, "APPROVED", () => this.the.line.setHold(ledgers));
  }

  /**
   * A connection can drop after a key change went out. Then only the account
   * knows which keys it has now, so ask it, and not this browser's memory.
   */
  private async settleOwner(): Promise<void> {
    const { secret, passkey = this.record.guardian.trying } = this.record.guardian;
    if (!secret || !passkey) return;
    const { line } = this.the;
    const owners = await line.ownersAmong([Keypair.fromSecret(secret), fromBase64(passkey)]);
    const [old, taken] = [owners.some((key) => key instanceof Keypair), owners.some((key) => !(key instanceof Keypair))];
    this.change((record) => {
      record.guardian = { ...(old && { secret }), ...(taken ? { passkey } : { trying: passkey }) };
      line.owners = guardianKeys(record);
    });
  }

  /** Moves the account to a passkey, and forgets the guardian key in this browser. */
  async takePasskey(): Promise<void> {
    const { line, teller } = this.the;
    await this.settleOwner();
    const { guardian } = this.record;
    if (!guardian.secret) return;
    setState({ busy: "Your device will ask twice: once to make the passkey, and once to use it." });
    const made = guardian.passkey ?? guardian.trying;
    const passkey = made ? fromBase64(made) : await createPasskey("Dialtone guardian");
    const keyData = btoa(String.fromCharCode(...passkey.keyData));
    if (!made) this.change((record) => void (record.guardian.trying = keyData));
    await line.handOver(passkey, (what, { hash, ledger, resources }) => {
      const last = what === "remove the old key";
      // The account now looks up another key, so the old template misses it.
      teller.learn("owner", { resources });
      this.change((record) => {
        record.ownerTemplate = resources.toXdr("base64");
        record.guardian = last ? { passkey: keyData } : { secret: guardian.secret!, passkey: keyData };
        const title = last ? "Remove the key in this browser" : "Add the guardian's passkey";
        this.keep(record, { by: "guardian", did: "decide", title, stamp: "APPROVED", hash, ledger });
      });
      if (!last) setState({ busy: "Now use the passkey, to sign the old key away." });
    });
    setState({ busy: undefined });
  }

  private async decide(title: string, stamp: Slip["stamp"], work: () => Promise<Receipt>): Promise<void> {
    const passkey = this.record.guardian.passkey !== undefined;
    setState({ busy: passkey ? "Waiting for your passkey, then for the ledger." : "Waiting for the ledger." });
    try {
      await this.settleOwner();
      const { hash, ledger } = await work();
      this.change((record) => this.keep(record, { by: "guardian", did: "decide", title, stamp, hash, ledger }));
    } finally {
      setState({ busy: undefined });
      await this.look();
    }
  }

  // The thief

  /** Asks for the thief as a new payee, if nobody has yet. */
  private async askForThief(): Promise<void> {
    const { Thief } = this.record.people;
    if (getState().payees[Thief]?.state !== "Absent") return;
    const asked = await this.the.teller.propose(Thief);
    this.change((record) => {
      record.names[Thief] = "the thief";
      this.keep(record, { by: "thief", did: "add", title: "Ask for a new payee: the thief", address: Thief, ...result(asked, "HOLDING") });
    });
  }

  /** The same theft again, on a new account, with the visitor on the other side. */
  async robAgain(): Promise<void> {
    this.forget();
    await this.open();
    await this.look();
    setState({ busy: "The page plays the thief: it asks to be a payee, with the phone’s key." });
    try {
      await this.askForThief();
    } finally {
      setState({ busy: undefined });
      await this.look();
    }
  }

  async attack(id: AttackId): Promise<void> {
    const { line, teller } = this.the;
    const { people } = this.record;
    const stranger = Keypair.random().publicKey();
    setState({ busy: "Signed with the stolen key. The account is deciding." });
    try {
      if (id === "pay held") await this.askForThief();
      const later = getState().ledger + 1_000;
      const phone = Keypair.fromSecret(this.record.phoneSecret);
      const all = attacksOn(line, { phone, known: people.Mama, thief: people.Thief, stranger, later });
      const attack = all.find((one) => one.id === id) as Attack;
      const outcome = await teller.send(attack.rule, attack.call, [people.Mama, people.Thief, stranger]);
      const did = attack.call.fn === "transfer" ? "pay" : "tamper";
      this.change((record) => this.keep(record, { by: "thief", did, title: attack.what, ...result(outcome, "CLEARED") }));
    } finally {
      setState({ busy: undefined });
      await this.look();
    }
  }

  /** What is left of the daily limit, to the thief. Works once the hold has ended. */
  async cashOut(): Promise<void> {
    const left = xlm(SANDBOX.capXlm) - (await this.the.line.spent());
    const amount = left > 0n ? left : STROOPS_PER_XLM;
    setState({ busy: "Signed with the stolen key. The account is deciding." });
    try {
      const outcome = await this.the.teller.pay(this.record.people.Thief, amount);
      const title = `Pay the thief ${inXlm(amount)} XLM`;
      this.change((record) => this.keep(record, { by: "thief", did: "pay", title, ...result(outcome, "CLEARED") }));
    } finally {
      setState({ busy: undefined });
      await this.look();
    }
  }

  // The ledger

  /** Reads everything the pages show. */
  async look(): Promise<void> {
    const { line } = this;
    const { record } = getState();
    if (!line || !record) return;
    const who = [...new Set([...Object.values(record.people), ...Object.keys(record.names)])];
    const [ledger, pending, rules, balance, spent, thief, { feed, complete, startLost }, ...states] = await Promise.all([
      line.chain.ledger(),
      line.pending(),
      line.rules(),
      line.balanceOf(line.account),
      line.spent(),
      line.balanceOf(record.people.Thief),
      // The network forgets events after about a week. The page can do without them.
      line.announced(record.openedAt).catch(() => ({ feed: [], complete: false, startLost: false })),
      ...who.map((address) => line.status(address)),
    ]);
    if (this.line !== line) return;
    // From the ledger, since a stolen key can ask for a payee from anywhere.
    const asked = feed.flatMap(({ name, topics }) => (name === "payee_proposed" && topics[1] ? [topics[1]] : []));
    const strangers = [...pending, ...asked].filter((address) => this.record.names[address] === undefined);
    if (strangers.length) {
      this.change(({ names }) => strangers.forEach((address) => void (names[address] ??= UNNAMED)));
      return this.look();
    }
    const payees = Object.fromEntries(who.map((address, i) => [address, states[i]!]));
    const stolen = thief - STARTED_WITH;
    const gap = !complete ? "reading" : startLost ? "forgotten" : undefined;
    setState({ ledger, ledgerSeenAt: Date.now(), rules, balance, spent, stolen, feed: feed.toReversed(), gap, payees });
  }

  /** Follows the ledger, and notices when somebody starts to wait. */
  private async tick(): Promise<void> {
    this.ticking = true;
    let [lost, away] = [false, false];
    while (getState().record) {
      await new Promise((resolve) => setTimeout(resolve, TICK_MS));
      away ||= document.hidden;
      if (document.hidden || getState().busy) continue;
      const { payees, rules, gap } = getState();
      const waiting = Object.values(payees).some(({ state }) => state === "Holding" || state === "AwaitingApproval");
      try {
        lost ||= !this.line || !rules;
        if (!this.line) await this.resume();
        else if (waiting || away || !rules || gap === "reading" || (await this.line.pending()).length) await this.look();
        else setState({ ledger: await this.line.chain.ledger(), ledgerSeenAt: Date.now() });
        if (lost) setState({ problem: undefined });
        lost = away = false;
      } catch (error) {
        lost = true;
        console.warn("Could not read the ledger", error);
      }
    }
    this.ticking = false;
  }

  private get the(): { line: Line; teller: PhoneTeller } {
    if (!this.line || !this.teller) throw new Error("There is no open account");
    return { line: this.line, teller: this.teller };
  }
  private get record(): AccountRecord {
    const record = readRecord();
    if (!record) throw new Error("There is no open account");
    return record;
  }
  private get known(): Pick<AccountRecord, "people" | "codes" | "labels"> {
    return readRecord() ?? this.early ?? this.record;
  }
  /** Changes the stored record. It is read first, since another window may have changed it. */
  private change(edit: (record: AccountRecord) => void): void {
    const { record } = this;
    edit(record);
    writeRecord(record);
    setState({ record });
  }
  private keep(record: AccountRecord, slip: Omit<Slip, "id">): void {
    record.slips = [{ id: crypto.randomUUID(), ...slip }, ...record.slips].slice(0, 60);
  }
  private nameOf(address: string): string {
    return this.record.names[address] ?? "this payee";
  }
}

function guardianKeys({ guardian }: AccountRecord): AccountKey[] {
  const keys: AccountKey[] = [];
  if (guardian.secret) keys.push(Keypair.fromSecret(guardian.secret));
  if (guardian.passkey) keys.push(fromBase64(guardian.passkey));
  return keys;
}
const fromBase64 = (keyData: string) => new DevicePasskey(Uint8Array.from(atob(keyData), (char) => char.charCodeAt(0)));

/** The part of a slip the account decides. */
function result(outcome: Outcome, accepted: Slip["stamp"]) {
  const { hash, ledger } = outcome;
  const landed = hash && ledger ? { hash, ledger } : {};
  if (!outcome.accepted) return { ...landed, stamp: "REFUSED" as const, error: outcome.error, code: outcome.code };
  return { ...landed, stamp: accepted, ...(outcome.until && { until: outcome.until }) };
}

function slipFor({ did, payee, amount, outcome }: NonNullable<Reply["done"]>): Omit<Slip, "id"> {
  return did === "add"
    ? { by: "phone", did, title: `New payee: ${payee.name}`, address: payee.address, ...result(outcome, "HOLDING") }
    : { by: "phone", did, title: `Pay ${payee.name} ${inXlm(amount!)} XLM`, ...result(outcome, "CLEARED") };
}

const noteFor = (failure: Error) =>
  failure instanceof Unconfirmed ? `Sent, but not confirmed: ${failure.hash}` : "It did not go through.";
