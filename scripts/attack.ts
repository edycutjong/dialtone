/**
 * `pnpm attack`: the phone key is stolen. What can the thief do with it?
 *
 * Opens a fresh account, prints its phone key, and signs everything a thief
 * would try. To steal for yourself, pass your own testnet address:
 *
 *   pnpm attack GABC...
 *
 *   --all              list every contract function, tried or left out
 *   --record <file>    save the run as JSON, without the key
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  type Call,
  explorer,
  openSandbox,
  OPENZEPPELIN,
  type Receipt,
  RULE,
  SANDBOX,
  sc,
  type SignAs,
  signerOf,
  STROOPS_PER_XLM,
} from "@dialtone/core/chain";
import { contracts } from "./deployment.ts";
import { sweep, type Tried } from "./sweep.ts";
import { bold, countDown, dim, giveUp, heading, print, Progress, slip, Stopwatch, typed } from "./terminal.ts";

const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { all: { type: "boolean" }, record: { type: "string" } },
});
const xlm = (n: number) => BigInt(n) * STROOPS_PER_XLM;
const total = new Stopwatch();

interface Attack {
  what: string;
  call: Call;
  as: SignAs;
  /** The error that has to stop it. */
  error: string;
  /** An allowed call under the same rule. See `Chain.attempt`. */
  like: Receipt;
}

async function run(thief: string) {
  print(bold("DIALTONE: the phone key is stolen"));
  const progress = new Progress();
  progress.show("Opening an account on testnet. This takes about 40 seconds.", true);
  const mama = Keypair.random().publicKey();
  const settings = { approvalMode: false, people: [mama, thief], known: [mama] };
  const box = await openSandbox(contracts, settings, (what) => progress.show(`Opening an account: ${what}`));
  progress.clear();

  const { line, phone, setup } = box;
  const { chain } = line;
  print(`Account    ${line.account}`);
  print(`           ${dim(explorer.contract(line.account))}`);
  print(`Phone key  ${bold(phone.secret())}`);
  print("           It works, and you may have it: it was made for this run and guards only test money.");
  print(`Thief      ${thief}`);
  print(`The account holds ${SANDBOX.depositXlm} test XLM. Every attack below is signed with that phone key.`);

  heading("What the key is for");
  const paid = await line.pay(mama, xlm(1));
  slip("Pay Mama 1 XLM", "CLEARED", "", paid);
  const asked = await line.propose(thief);
  const released = asked.ledger + SANDBOX.holdLedgers;
  slip("Ask for a new payee: the thief", "HOLDING", `until ledger ${released}, about ${SANDBOX.holdLedgers * 5} seconds`, asked);

  heading("What the thief tries");
  const another = Keypair.random().publicKey();
  const [me, them] = [sc.address(line.account), sc.address(thief)];
  const [pay, propose, owner] = [line.asPhone("pay"), line.asPhone("propose"), line.asPhone("owner")];
  const admin = setup.find(({ what }) => what === "let the phone key propose")!.receipt;
  const later = sc.u32((await chain.ledger()) + 1_000);
  const token = (fn: string, ...args: Call["args"]): Call => ({ contract: contracts.token, fn, args });
  const self = (fn: string, ...args: Call["args"]): Call => ({ contract: line.account, fn, args });

  const attacks: Attack[] = [
    { what: "Pay the thief 1 XLM, before the hold ends", call: line.transfer(thief, xlm(1)), as: pay, error: "PayeeStillHolding", like: paid },
    { what: "Pay a stranger 1 XLM", call: line.transfer(another, xlm(1)), as: pay, error: "PayeeNotActive", like: paid },
    { what: `Pay Mama ${SANDBOX.capXlm} XLM more, over the daily limit`, call: line.transfer(mama, xlm(SANDBOX.capXlm)), as: pay, error: "SpendingLimitExceeded", like: paid },
    { what: "Approve the thief", call: line.book("approve_payee", them), as: propose, error: "NotWhitelistedCall", like: asked },
    { what: "Shorten the hold to one ledger", call: line.book("set_delay", sc.u32(1)), as: propose, error: "NotWhitelistedCall", like: asked },
    { what: "Give the thief an allowance", call: token("approve", me, them, sc.i128(xlm(50)), later), as: pay, error: "NotWhitelistedCall", like: paid },
    { what: "Make the phone key an owner", call: self("add_signer", sc.u32(RULE.owner), signerOf(phone)), as: owner, error: "UnvalidatedContext", like: admin },
    { what: "Take the new-payee check off payments", call: self("remove_policy", sc.u32(RULE.pay), sc.u32(0)), as: owner, error: "UnvalidatedContext", like: admin },
  ];
  const landed = [];
  for (const { what, call, as, error, like } of attacks) {
    const refusal = await chain.attempt(call, as, like, [thief, another].map((who) => line.payeeEntry(who)));
    slip(what, "REFUSED", typed(refusal.code), refusal);
    if (refusal.name !== error) throw new Error(`${what}: expected ${error}, got ${refusal.name}`);
    if (error === "PayeeStillHolding" && refusal.ledger >= released) throw new Error("The hold ended too early");
    landed.push({ what, error, code: refusal.code, ledger: refusal.ledger, tx: refusal.hash });
  }

  heading("Every other door");
  print("  Every function that can change something in the registry, the two policies and the account,");
  print("  and every token call a holder can sign. Simulated on testnet, not sent.");
  const { tried, skipped } = await sweep(box, mama, thief);
  const open = tried.filter(({ phone }) => phone === "allowed").map(({ fn }) => fn);
  if (options.all) showSweep(tried, skipped);
  const expected = ["propose_payee", "transfer to Mama"];
  if (String(open.sort()) !== String(expected)) throw new Error(`The phone key can also use: ${open.join(", ")}`);
  const closed = tried.length - open.length;
  const guardians = tried.filter((one) => one.phone !== "allowed" && one.guardian === "allowed").length;
  print(`  ${closed} refused, ${open.length} allowed: ask for a new payee, and pay Mama within the limit.`);
  print(`  The guardian's key can do ${guardians} of the ${closed}, so there the key was the problem, not the call.`);
  print(dim(`  Left out: ${skipped.length} functions that change nothing or that only the network may call, and the`));
  print(dim(`  signature verifier, which holds no state.${options.all ? "" : " See every name with: pnpm attack --all"}`));

  heading("What the hold does not stop");
  await countDown((target, onLedger) => chain.waitForLedger(target, onLedger), released, "the hold ends");
  const before = await line.balanceOf(thief);
  const loot = xlm(SANDBOX.capXlm - 1);
  print("  Nobody cancelled the thief, so now they can be paid like anyone else.");
  slip(`Pay the thief ${SANDBOX.capXlm - 1} XLM, all that is left of the daily limit`, "CLEARED", "", await line.pay(thief, loot));
  const more = await chain.attempt(line.transfer(thief, xlm(1)), pay, paid, [line.payeeEntry(thief)]);
  slip("Pay the thief 1 XLM more", "REFUSED", typed(more.code), more);
  if (more.name !== "SpendingLimitExceeded") throw new Error(`Expected SpendingLimitExceeded, got ${more.name}`);
  const stolen = (await line.balanceOf(thief)) - before;
  if (stolen !== loot) throw new Error(`The thief received ${stolen} stroops, not ${loot}`);
  landed.push({ what: "Pay the thief past the daily limit", error: more.name, code: more.code, ledger: more.ledger, tx: more.hash });

  heading(`${landed.length} attacks refused on the ledger, in ${total.seconds} seconds.`);
  print(`A stolen phone key cannot pay a stranger while the hold lasts, and never more than ${SANDBOX.capXlm} XLM a day.`);
  print("The hold is time for the guardian to cancel. If nobody looks, the limit is all that is left.");
  print("In approval mode, waiting does not help the thief either: see account 2 in pnpm demo.");
  print(dim("Add your own attack to the list in scripts/attack.ts and run this again."));
  return { account: line.account, holdLedgers: SANDBOX.holdLedgers, attacks: landed, sweep: { tried, skipped } };
}

function showSweep(tried: Tried[], skipped: string[]) {
  for (const contract of new Set(tried.map((one) => one.contract))) {
    print(`  ${bold(contract)}`);
    for (const { fn, phone, guardian } of tried.filter((one) => one.contract === contract)) {
      print(`    ${fn.padEnd(32)} phone: ${phone.padEnd(27)} ${dim(`guardian: ${guardian}`)}`);
    }
  }
  print(`  ${bold("left out")}`);
  for (const name of skipped) print(`    ${name}`);
}

try {
  const [mine] = positionals;
  if (mine && !StrKey.isValidEd25519PublicKey(mine)) throw new Error(`${mine} is not a Stellar address (G...)`);
  const ranAt = new Date().toISOString();
  const result = await run(mine ?? Keypair.random().publicKey());
  if (options.record) {
    writeFileSync(options.record, `${JSON.stringify({ ranAt, seconds: total.seconds, ...result }, null, 2)}\n`);
  }
} catch (error) {
  giveUp(error);
}
