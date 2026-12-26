/**
 * `pnpm demo`: the whole story on Stellar testnet, with nothing to set up.
 *
 * Two accounts are opened for this run. On the first, a new payee has to wait
 * about a minute. On the second, a new payee has to wait for the guardian.
 * The same phone calls are made to both.
 *
 *   --hold <ledgers>   how long a new payee waits (12, about a minute)
 *   --record <file>    save the run as JSON
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Keypair } from "@stellar/stellar-sdk";
import {
  explorer,
  openSandbox,
  PhoneTeller,
  type Receipt,
  SANDBOX,
  type Sandbox,
  STROOPS_PER_XLM,
} from "@dialtone/core/chain";
import { Directory, type Done, Labels, PhoneCall, type Reply } from "@dialtone/core/voice";
import { contracts } from "./deployment.ts";
import { bold, countDown, dim, giveUp, heading, print, Progress, slip, type Stamp, Stopwatch, typed } from "./terminal.ts";

const { values: options } = parseArgs({
  options: { hold: { type: "string", default: String(SANDBOX.holdLedgers) }, record: { type: "string" } },
});
const HOLD = Number(options.hold);
const PIN = "2468";
const inXlm = (stroops: bigint) => Number(stroops) / Number(STROOPS_PER_XLM);

interface Step {
  account: string;
  what: string;
  stamp: Stamp;
  error?: string;
  ledger: number;
  tx: string;
}
const steps: Step[] = [];
const phases: Record<string, number> = {};
const total = new Stopwatch();

/** One account, the caller who uses it, and the people they pay. */
class Household {
  readonly title: string;
  readonly people = { Mama: address(), Kevin: address(), Eve: address() };
  readonly directory = new Directory();
  sandbox!: Sandbox;
  private phone!: PhoneCall;
  private transcript: string[] = [];

  constructor(title: string) {
    this.title = title;
  }

  async open(approvalMode: boolean, onStep: () => void): Promise<void> {
    const { Mama, Kevin, Eve } = this.people;
    const settings = { approvalMode, holdLedgers: HOLD, people: [Mama, Kevin, Eve], known: [Mama] };
    this.sandbox = await openSandbox(contracts, settings, onStep);
    this.phone = new PhoneCall({
      teller: new PhoneTeller(this.sandbox.line),
      labels: new Labels({ Mama }),
      directory: this.directory,
      pin: PIN,
    });
  }

  async say(sentence: string) {
    return this.note(`Caller  "${sentence}"`, await this.phone.say(sentence));
  }
  async press(keys: string, shown = keys) {
    return this.note(`Caller  presses ${shown}`, await this.phone.press(keys));
  }
  private note(caller: string, reply: Reply): Reply {
    this.transcript.push(dim(caller), `Line    ${reply.line}`);
    if (reply.failure) throw reply.failure;
    return reply;
  }

  /** Says a sentence that needs a PIN, and returns what the account decided. */
  async confirm(sentence: string): Promise<Done> {
    await this.say(sentence);
    return this.enterPin();
  }
  async add(name: "Kevin" | "Eve"): Promise<Done> {
    await this.say(`Add ${name}`);
    await this.press(this.directory.issue(this.people[name], name));
    return this.enterPin();
  }
  private async enterPin(): Promise<Done> {
    const { done } = await this.press(PIN, "****");
    if (!done) throw new Error(`The call went wrong:\n${this.transcript.join("\n")}`);
    return done;
  }

  /** Prints the call since the last time, then the slip. Stops the run if the result is not the expected one. */
  show({ did, payee, amount, outcome }: Done, expected: Stamp, error?: string): void {
    const what = did === "add" ? `New payee: ${payee.name}` : `Pay ${payee.name} ${inXlm(amount!)} XLM`;
    const stamp: Stamp = !outcome.accepted ? "REFUSED" : did === "add" ? "HOLDING" : "CLEARED";
    const got = outcome.accepted ? undefined : outcome.error;
    const waiting = this.title === APPROVAL ? "until the guardian says yes" : `until ledger ${"until" in outcome && outcome.until}`;
    this.flush();
    slip(what, stamp, outcome.accepted ? (did === "add" ? waiting : "") : typed(outcome.code), outcome);
    if (stamp !== expected || got !== error) {
      const slow = error === "PayeeStillHolding" && stamp === "CLEARED";
      const hint = slow ? ` The network was slower than the hold. Try: pnpm demo --hold ${HOLD * 2}` : "";
      throw new Error(`${what} should be ${expected} ${error ?? ""} and was ${stamp} ${got ?? ""}.${hint}`);
    }
    if (!outcome.hash || !outcome.ledger) throw new Error(`${what}: there is no transaction to show`);
    this.keep(what, stamp, { hash: outcome.hash, ledger: outcome.ledger }, error);
  }
  guardian(what: string, stamp: Stamp, receipt: Receipt): void {
    slip(what, stamp, "signed by the guardian's key", receipt);
    this.keep(what, stamp, receipt);
  }
  private keep(what: string, stamp: Stamp, { hash, ledger }: { hash: string; ledger: number }, error?: string) {
    steps.push({ account: this.title, what, stamp, ...(error && { error }), ledger, tx: hash });
  }
  private flush() {
    for (const line of this.transcript) print(`    ${line}`);
    this.hush();
  }
  /** Leaves the call so far out of the output. */
  hush(): void {
    this.transcript = [];
  }
}

function address(): string {
  return Keypair.random().publicKey();
}

const TIMED = "Account 1, timed hold";
const APPROVAL = "Account 2, guardian approves";
const timed = new Household(TIMED);
const approval = new Household(APPROVAL);
const both = [timed, approval] as const;

/** Makes the same call to both accounts at once, and shows one after the other. */
async function onBoth(call: (home: Household) => Promise<Done>, expected: Stamp, errors?: [string, string]) {
  const [first, second] = await Promise.all(both.map(call));
  print(`  ${dim(timed.title)}`);
  timed.show(first!, expected, errors?.[0]);
  const sameWords = !errors;
  if (sameWords) approval.hush();
  print(`  ${dim(approval.title + (sameWords ? ": the same call" : ""))}`);
  approval.show(second!, expected, errors?.[1]);
}

async function openAccounts() {
  const progress = new Progress();
  const setupSteps = 8;
  const opened = [0, 0];
  const show = () => progress.show(`Opening two accounts on testnet: ${opened[0]! + opened[1]!} of ${setupSteps * 2} steps`);
  progress.show("Opening two accounts on testnet. This takes about 40 seconds.", true);
  await Promise.all(both.map((home, i) => home.open(i === 1, () => void (opened[i]!++, show()))));
  progress.clear();
}

async function phase(name: string, title: string, work: () => Promise<unknown>) {
  const watch = new Stopwatch();
  heading(title);
  await work();
  phases[name] = watch.seconds;
}

async function run() {
  print(bold("DIALTONE: pay by phone, on Stellar testnet"));
  print("An elderly parent pays by phone. Anyone who tricks them, or steals the phone's key, wants to be paid too.");
  print("Watch what happens to a new name: it cannot be paid at once, and the guardian can stop it.\n");
  print(dim("Every transaction is real, on testnet, and sent now. The families are made up, and so are their keys."));
  print(dim("The words are typed here, not spoken, and the guardian signs with a plain key, not a passkey."));

  await phase("open", "Two families open an account", openAccounts);
  print(`  Each has ${SANDBOX.depositXlm} test XLM and may send ${SANDBOX.capXlm} a day. The guardian has added Mama.`);
  print(`  On account 1 a new payee waits ${HOLD} ledgers, about ${HOLD * 5} seconds. A real account would use about a day.`);
  print("  On account 2 a new payee waits until the guardian says yes.");

  await phase("known payee", "1. Pay someone the guardian knows", () =>
    onBoth((home) => home.confirm("Send five lumens to Mama"), "CLEARED"),
  );

  let released = 0;
  await phase("new payee", "2. Add someone new, and try to pay them at once", async () => {
    await onBoth(async (home) => {
      const done = await home.add("Kevin");
      if (done.outcome.accepted) released = Math.max(released, done.outcome.until ?? 0);
      return done;
    }, "HOLDING");
    await onBoth((home) => home.confirm("Pay Kevin five lumens"), "REFUSED", [
      "PayeeStillHolding",
      "PayeeAwaitingApproval",
    ]);
  });

  await phase("cancel", "3. The guardian sees a name they do not like", async () => {
    const asked = await timed.add("Eve");
    print(`  ${dim(timed.title)}`);
    timed.show(asked, "HOLDING");
    if (asked.outcome.accepted) released = Math.max(released, asked.outcome.until ?? 0);
    timed.guardian("Cancel Eve", "CANCELLED", await timed.sandbox.line.cancel(timed.people.Eve));
  });

  await phase("wait", "4. Everyone waits", async () => {
    const { chain } = timed.sandbox.line;
    await countDown((target, onLedger) => chain.waitForLedger(target, onLedger), released, "every hold is over");
    print(`  Ledger ${released}. Every hold is over.`);
  });

  await phase("after the hold", "5. The same payments again", async () => {
    const [first, second] = await Promise.all(both.map((home) => home.confirm("Pay Kevin one lumen")));
    print(`  ${dim(timed.title)}`);
    timed.show(first!, "CLEARED");
    const eve = await timed.confirm("Pay Eve one lumen");
    timed.show(eve, "REFUSED", "PayeeNotActive");
    timed.show(await timed.add("Eve"), "REFUSED", "InCooldown");

    print(`  ${dim(approval.title)}`);
    approval.show(second!, "REFUSED", "PayeeAwaitingApproval");
    approval.guardian("Approve Kevin", "APPROVED", await approval.sandbox.line.approve(approval.people.Kevin));
    approval.show(await approval.confirm("Pay Kevin one lumen"), "CLEARED");
  });

  heading("What everyone received, read from the ledger");
  const balances = await received();
  const count = (stamp: Stamp) => steps.filter((step) => step.stamp === stamp).length;
  heading(`${count("CLEARED")} payments cleared and ${count("REFUSED")} requests refused in ${total.seconds} seconds.`);
  print("The new name could not be paid until the hold ended, or until the guardian said yes. The cancelled one never was.");
  print("Contracts on testnet refused each request, not this program. Every refusal is a failed transaction you can open.");
  print(dim("To see why one failed, open https://lab.stellar.org/transaction/dashboard, choose Testnet, and paste its hash."));
  for (const home of both) print(dim(`${home.title}: ${explorer.contract(home.sandbox.line.account)}`));
  print(`Next: ${bold("pnpm attack")} hands you the phone key, and tries to steal with it.`);
  return balances;
}

const STARTED_WITH = 2n * STROOPS_PER_XLM;
async function received() {
  const expected = { Mama: 5, Kevin: 1, Eve: 0 };
  const all = [];
  for (const home of both) {
    const { line } = home.sandbox;
    const got: Record<string, number> = {};
    for (const [name, xlm] of Object.entries(expected)) {
      got[name] = inXlm((await line.balanceOf(home.people[name as keyof typeof expected])) - STARTED_WITH);
      if (got[name] !== xlm) throw new Error(`${name} received ${got[name]} XLM, not ${xlm}`);
    }
    const left = inXlm(await line.balanceOf(line.account));
    if (left !== SANDBOX.depositXlm - 6) throw new Error(`${home.title} has ${left} XLM left`);
    print(`  ${home.title}: Mama ${got.Mama} XLM, Kevin ${got.Kevin}, Eve ${got.Eve}. ${left} XLM left.`);
    all.push({ account: home.title, address: line.account, received: got, left });
  }
  return all;
}

try {
  if (!Number.isInteger(HOLD) || HOLD < 1) throw new Error("--hold takes a whole number of ledgers");
  const ranAt = new Date().toISOString();
  const balances = await run();
  if (options.record) {
    const record = { ranAt, holdLedgers: HOLD, seconds: total.seconds, phases, steps, balances };
    writeFileSync(options.record, `${JSON.stringify(record, null, 2)}\n`);
  }
} catch (error) {
  giveUp(error);
}
