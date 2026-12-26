/**
 * One phone call: listen, read back, take the PIN, act.
 *
 * Nothing is signed until the caller has heard it and entered the PIN. This
 * runs on the caller's side, so it protects against mistakes. A thief who has
 * the phone key does not use it at all; the account's own policy is what stops
 * them.
 */
import { type Directory, isWellFormed } from "./directory.ts";
import { type Amount, type Heard, type Intent, isNo, isSpokenPin, parse, readMoney, readName, toWords } from "./grammar.ts";
import type { Label, Labels } from "./labels.ts";
import { readBackPayment, readBackRequest, say, sayRefusal } from "./phrases.ts";

/** What became of a signed request. */
export type Outcome =
  | { accepted: true; hash: string; ledger: number; until?: number }
  | { accepted: false; error: string; code: number; hash?: string; ledger?: number };

/** Signs with the phone key and sends. The account decides. */
export interface Teller {
  balance(): Promise<bigint>;
  pay(address: string, amount: bigint): Promise<Outcome>;
  propose(address: string): Promise<Outcome>;
}

/** Thrown by a teller when a request was sent and its result is unknown. */
export class Unconfirmed extends Error {
  readonly hash: string;
  constructor(hash: string, cause?: unknown) {
    super(`${hash} was sent, and its result is unknown`, { cause });
    this.hash = hash;
  }
}

export interface Done {
  did: "pay" | "add";
  payee: Label;
  amount?: bigint;
  outcome: Outcome;
}

export interface Reply {
  line: string;
  /** What the line waits for next. */
  next: "speech" | "code" | "pin" | "nothing";
  heard?: Heard;
  done?: Done;
  /** Why the network could not be used. */
  failure?: Error;
}

type Waiting =
  | { for: "request" }
  | { for: "payee"; amount: Amount }
  | { for: "amount"; payee: string }
  | { for: "name" }
  | { for: "code"; name: string }
  | { for: "pin"; readBack: string; act: () => Promise<Reply> }
  | { for: "nothing" };

const TRIES = 3;

export class PhoneCall {
  private waiting: Waiting = { for: "request" };
  private unclear = 0;
  private wrongPins = 0;
  private readonly teller: Teller;
  private readonly labels: Labels;
  private readonly directory: Directory;
  private readonly pin: string;

  constructor(parts: { teller: Teller; labels: Labels; directory: Directory; pin: string }) {
    this.teller = parts.teller;
    this.labels = parts.labels;
    this.directory = parts.directory;
    this.pin = parts.pin;
  }

  /** The caller said something. */
  async say(sentence: string): Promise<Reply> {
    const { waiting } = this;
    if (waiting.for === "nothing") return this.ask(say.ended, waiting);
    const words = toWords(sentence);
    if (waiting.for !== "request" && isNo(words)) return this.ask(say.stopped, { for: "request" });
    if (waiting.for === "pin" && isSpokenPin(words)) {
      return this.ask(`${say.useKeypad} ${waiting.readBack}`, waiting);
    }

    const heard = this.complete(waiting, words) ?? parse(sentence);
    if (waiting.for === "pin") {
      // Whatever else they say, they did not agree. The payment is off.
      this.waiting = { for: "request" };
      if ("unclear" in heard) return { ...this.ask(say.stopped, this.waiting), heard };
    }
    if ("unclear" in heard) return { ...this.notUnderstood(heard.unclear), heard };
    this.unclear = 0;
    return { ...(await this.follow(heard)), heard };
  }

  /** The caller pressed keys: a payee code or the PIN. */
  async press(keys: string): Promise<Reply> {
    const { waiting } = this;
    if (waiting.for === "nothing") return this.ask(say.ended, waiting);
    if (waiting.for === "code") return this.takeCode(waiting.name, keys);
    if (waiting.for !== "pin") return this.notUnderstood("words");
    if (keys !== this.pin) {
      if (++this.wrongPins >= TRIES) return this.ask(say.locked, { for: "nothing" });
      return this.ask(say.wrongPin, waiting);
    }
    this.wrongPins = 0;
    // Forgotten before it is used, so pressing twice cannot pay twice.
    this.waiting = { for: "request" };
    return this.guarded(waiting.act);
  }

  /** The answer to a question, joined with what the caller said before it. */
  private complete(waiting: Waiting, words: string[]): Intent | undefined {
    if (waiting.for === "amount") {
      const amount = readMoney(words);
      return amount ? { do: "pay", payee: waiting.payee, amount } : undefined;
    }
    const payee = readName(words[0] === "to" ? words.slice(1) : words);
    if (waiting.for === "payee") return payee ? { do: "pay", payee, amount: waiting.amount } : undefined;
    if (waiting.for === "name") return payee ? { do: "add", payee } : undefined;
    return undefined;
  }

  private async follow(intent: Intent): Promise<Reply> {
    const back: Waiting = { for: "request" };
    switch (intent.do) {
      case "balance":
        return this.guarded(async () => this.ask(say.balance(await this.teller.balance()), back));
      case "remove":
        return this.ask(say.onlyGuardian(intent.payee), back);
      case "add": {
        const { payee: name } = intent;
        if (!name) return this.ask(say.whoToAdd, { for: "name" });
        if (this.labels.find(name)) return this.ask(say.alreadyKnown(name), back);
        return this.ask(say.askCode(name), { for: "code", name });
      }
      case "pay": {
        const { payee: name, amount } = intent;
        if (!name) return this.ask(say.whoToPay(amount!), { for: "payee", amount: amount! });
        const payee = this.labels.find(name);
        if (!payee) return this.ask(say.unknownPayee(name), back);
        if (!amount) return this.ask(say.howMuch(payee.name), { for: "amount", payee: name });
        return this.guarded(() => this.confirmPayment(payee, amount));
      }
    }
  }

  private async confirmPayment(payee: Label, asked: Amount): Promise<Reply> {
    const everything = asked === "everything";
    const amount = everything ? await this.teller.balance() : asked;
    if (!amount) return this.ask(say.nothingToSend, { for: "request" });
    const readBack = readBackPayment(payee, amount, everything);
    return this.ask(readBack, {
      for: "pin",
      readBack,
      act: async () => {
        const outcome = await this.teller.pay(payee.address, amount);
        if (outcome.accepted) payee.unproven = false;
        // The account does not know this name any more, so neither do we.
        else if (outcome.error === "PayeeNotActive") this.labels.forget(payee.name);
        const line = outcome.accepted ? say.paid(payee.name, amount, outcome.hash) : sayRefusal("pay", outcome.error, payee.name);
        return { ...this.ask(line, { for: "request" }), done: { did: "pay", payee, amount, outcome } };
      },
    });
  }

  private takeCode(name: string, code: string): Reply {
    const listing = isWellFormed(code) ? this.directory.find(code) : undefined;
    if (!listing) return this.ask(isWellFormed(code) ? say.noSuchCode : say.badCode, { for: "code", name });
    const payee: Label = { name, address: listing.address, unproven: true };
    const readBack = readBackRequest(name);
    return this.ask(readBack, {
      for: "pin",
      readBack,
      act: async () => {
        const outcome = await this.teller.propose(payee.address);
        if (outcome.accepted) this.labels.add(payee);
        const line = outcome.accepted ? say.held(name) : sayRefusal("add", outcome.error, name);
        return { ...this.ask(line, { for: "request" }), done: { did: "add", payee, outcome } };
      },
    });
  }

  private notUnderstood(why: "words" | "two meanings" | "other money"): Reply {
    if (++this.unclear >= TRIES) return this.ask(say.askGuardian, { for: "nothing" });
    const line = { words: say.unclear, "two meanings": say.twoMeanings, "other money": say.otherMoney }[why];
    return this.ask(line, this.waiting);
  }

  private async guarded(work: () => Promise<Reply>): Promise<Reply> {
    try {
      return await work();
    } catch (error) {
      const line = error instanceof Unconfirmed ? say.unconfirmed : say.offline;
      return { ...this.ask(line, { for: "request" }), failure: error as Error };
    }
  }

  private ask(line: string, waiting: Waiting): Reply {
    this.waiting = waiting;
    const speech = waiting.for !== "code" && waiting.for !== "pin" && waiting.for !== "nothing";
    return { line, next: speech ? "speech" : (waiting.for as "code" | "pin" | "nothing") };
  }
}
