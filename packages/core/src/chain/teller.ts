/** The phone key at work: signs what the caller confirmed and reports what the account said. */
import { Keypair, scValToNative } from "@stellar/stellar-sdk";
import type { Outcome, Teller } from "../voice/call.ts";
import { CallRefused, NotRefused, type Template } from "./chain.ts";
import type { Call } from "./keys.ts";
import type { Line, RULE } from "./line.ts";

type Rule = keyof typeof RULE;

export class PhoneTeller implements Teller {
  readonly line: Line;
  /** The last allowed call under each rule. See `Chain.attempt`. */
  private readonly allowed: Partial<Record<Rule, Template>>;
  private readonly known: string | undefined;

  /** `known` is a payee the guardian added: a payment to them can be rehearsed. */
  constructor(line: Line, { known, allowed = {} }: { known?: string; allowed?: Partial<Record<Rule, Template>> } = {}) {
    this.line = line;
    this.known = known;
    this.allowed = { ...allowed };
  }

  /** Remembers an allowed call that somebody else signed. */
  learn(rule: Rule, template: Template): void {
    this.allowed[rule] = template;
  }

  balance(): Promise<bigint> {
    return this.line.balanceOf(this.line.account);
  }
  pay(payee: string, amount: bigint): Promise<Outcome> {
    return this.send("pay", this.line.transfer(payee, amount), [payee]);
  }
  propose(payee: string): Promise<Outcome> {
    return this.send("propose", this.line.proposal(payee), [payee]);
  }

  /** Signs any call with the phone key, and gets the account's answer onto the ledger. */
  async send(rule: Rule, call: Call, payees: string[]): Promise<Outcome> {
    const { chain } = this.line;
    try {
      const receipt = await chain.call(call, this.line.asPhone(rule));
      this.allowed[rule] = receipt;
      const { hash, ledger, value } = receipt;
      const until = call.fn === "propose_payee" && value ? { until: scValToNative(value) as number } : {};
      return { accepted: true, hash, ledger, ...until };
    } catch (error) {
      if (!(error instanceof CallRefused) || !error.refusal) throw error;
      const { name, code } = error.refusal;
      const refused = { accepted: false, error: name, code } as const;
      if (error.landed) return { ...refused, ...error.landed };
      const like = (this.allowed[rule] ??= await this.rehearse(rule));
      return like ? this.putOnRecord(rule, call, payees, like, refused) : refused;
    }
  }

  /** An allowed call under the same rule, simulated. */
  private async rehearse(rule: Rule): Promise<Template | undefined> {
    const { chain } = this.line;
    const call = {
      pay: () => this.known && this.line.transfer(this.known, 1n),
      propose: () => this.line.proposal(Keypair.random().publicKey()),
      owner: () => undefined,
    }[rule]();
    return call ? chain.rehearse(call, this.line.asPhone(rule)) : undefined;
  }

  /**
   * Simulation already refused the call, and a wallet would stop there. This
   * sends it anyway, so that the refusal is a transaction anyone can look up.
   */
  private async putOnRecord(
    rule: Rule,
    call: Call,
    payees: string[],
    like: Template,
    refused: Outcome,
  ): Promise<Outcome> {
    try {
      const entries = payees.map((payee) => this.line.payeeEntry(payee));
      const { name, code, hash, ledger } = await this.line.chain.attempt(call, this.line.asPhone(rule), like, entries);
      return { accepted: false, error: name, code, hash, ledger };
    } catch (error) {
      if (!(error instanceof NotRefused)) throw error;
      // The hold ended in between. If the payment landed, say so.
      return error.landed ? { accepted: true, ...error.landed } : refused;
    }
  }
}
