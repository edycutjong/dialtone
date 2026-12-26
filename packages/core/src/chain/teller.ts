/** The phone key at work: signs what the caller confirmed and reports what the account said. */
import { scValToNative } from "@stellar/stellar-sdk";
import type { Outcome, Teller } from "../voice/call.ts";
import { CallRefused, NotRefused, type Receipt } from "./chain.ts";
import type { Call } from "./keys.ts";
import type { Line } from "./line.ts";

export class PhoneTeller implements Teller {
  readonly line: Line;
  /** The last allowed call under each rule. See {@link Line} and `Chain.attempt`. */
  private readonly allowed: { pay?: Receipt; propose?: Receipt } = {};

  constructor(line: Line) {
    this.line = line;
  }

  balance(): Promise<bigint> {
    return this.line.balanceOf(this.line.account);
  }
  pay(payee: string, amount: bigint): Promise<Outcome> {
    return this.send("pay", this.line.transfer(payee, amount), payee);
  }
  propose(payee: string): Promise<Outcome> {
    return this.send("propose", this.line.proposal(payee), payee);
  }

  private async send(rule: "pay" | "propose", call: Call, payee: string): Promise<Outcome> {
    const { chain } = this.line;
    try {
      const receipt = await chain.call(call, this.line.asPhone(rule));
      this.allowed[rule] = receipt;
      const { hash, ledger, value } = receipt;
      const until = rule === "propose" && value ? { until: scValToNative(value) as number } : {};
      return { accepted: true, hash, ledger, ...until };
    } catch (error) {
      if (!(error instanceof CallRefused) || !error.refusal) throw error;
      const { name, code } = error.refusal;
      const refused = { accepted: false, error: name, code } as const;
      const like = this.allowed[rule];
      if (error.landed || !like) return { ...refused, ...error.landed };
      return this.putOnRecord(rule, call, payee, like, refused);
    }
  }

  /**
   * Simulation already refused the call, and a wallet would stop there. This
   * sends it anyway, so that the refusal is a transaction anyone can look up.
   */
  private async putOnRecord(
    rule: "pay" | "propose",
    call: Call,
    payee: string,
    like: Receipt,
    refused: Outcome,
  ): Promise<Outcome> {
    try {
      const { name, code, hash, ledger } = await this.line.chain.attempt(call, this.line.asPhone(rule), like, [
        this.line.payeeEntry(payee),
      ]);
      return { accepted: false, error: name, code, hash, ledger };
    } catch (error) {
      if (!(error instanceof NotRefused)) throw error;
      // The hold ended in between. If the payment landed, say so.
      return error.landed ? { accepted: true, ...error.landed } : refused;
    }
  }
}
