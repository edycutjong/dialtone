/** How the demo and the attack look in a terminal. */
import { styleText } from "node:util";
import { errorName, explorer } from "@dialtone/core/chain";

type Style = Parameters<typeof styleText>[0];
const paint = (style: Style, text: string) => styleText(style, text);
export const bold = (text: string) => paint("bold", text);
export const dim = (text: string) => paint("dim", text);

export const print = (text = "") => console.log(text);
export const heading = (text: string) => print(`\n${bold(text)}`);

export type Stamp = "CLEARED" | "HOLDING" | "REFUSED" | "CANCELLED" | "APPROVED";
const INK: Record<Stamp, Style> = {
  CLEARED: ["bold", "green"],
  APPROVED: ["bold", "green"],
  HOLDING: ["bold", "yellow"],
  CANCELLED: ["bold", "yellow"],
  REFUSED: ["bold", "red"],
};

/** One request and what became of it, like a stamped message slip. */
export function slip(what: string, stamp: Stamp, note: string, tx?: { hash?: string; ledger?: number }): void {
  print(`  ${paint(INK[stamp], `[${stamp}]`.padEnd(11))} ${bold(what)}${note && `  ${note}`}`);
  if (tx?.hash) print(dim(`              ledger ${tx.ledger}  ${explorer.tx(tx.hash)}`));
  else if (tx) print(dim("              refused in simulation, so there is no transaction"));
}

const MEANING: Record<string, string> = {
  PayeeStillHolding: "a new payee, still on hold",
  PayeeAwaitingApproval: "a new payee, not approved yet",
  PayeeNotActive: "not on the account's list",
  InCooldown: "cancelled a short while ago",
  SpendingLimitExceeded: "over the daily limit",
  NotWhitelistedCall: "this key may only pay, and ask for payees",
  UnvalidatedContext: "no rule of the account lets this key do that",
};

/** The contract's error, its code, and what it means. */
export function typed(code: number): string {
  const name = errorName(code) ?? "error";
  return `${name} (${code})${MEANING[name] ? `: ${MEANING[name]}` : ""}`;
}

/** A line that rewrites itself on a terminal, and prints now and then in a log. */
export class Progress {
  private readonly live = process.stdout.isTTY === true;
  private last = "";

  show(text: string, always = false): void {
    if (text === this.last) return;
    this.last = text;
    if (this.live) process.stdout.write(`\r\u001b[2K  ${dim(text)}`);
    else if (always) print(`  ${text}`);
  }
  clear(): void {
    if (this.live) process.stdout.write("\r\u001b[2K");
  }
}

export class Stopwatch {
  private readonly started = Date.now();
  get seconds(): number {
    return Math.round((Date.now() - this.started) / 1_000);
  }
}

/** Counts down to a ledger. */
export async function countDown(
  wait: (target: number, onLedger: (current: number) => void) => Promise<void>,
  target: number,
  until: string,
): Promise<void> {
  const progress = new Progress();
  await wait(target, (current) => {
    const left = target - current;
    if (left > 0) progress.show(`Ledger ${current}. ${left} to go until ${until}.`, left % 3 === 0);
  });
  progress.clear();
}

/** Ends the run with a sentence, not a stack trace. */
export function giveUp(error: unknown): never {
  console.error(`\n${paint(["bold", "red"], "Stopped.")} ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}
