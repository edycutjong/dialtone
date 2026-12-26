/** What a thief with the phone key would try. Used by `pnpm attack` and by the web page. */
import type { Keypair, xdr } from "@stellar/stellar-sdk";
import { type Call, signerOf } from "./keys.ts";
import { type Line, RULE } from "./line.ts";
import { STROOPS_PER_XLM } from "./network.ts";
import { SANDBOX } from "./sandbox.ts";
import * as sc from "./scval.ts";

export type AttackId =
  | "pay held"
  | "pay stranger"
  | "over limit"
  | "approve"
  | "shorten hold"
  | "allowance"
  | "become owner"
  | "drop check";

export interface Attack {
  id: AttackId;
  what: string;
  /** The rule the thief claims to act under. The phone key is only on two of the three. */
  rule: keyof typeof RULE;
  call: Call;
  /** The error that has to stop it. */
  error: string;
}

export interface Targets {
  phone: Keypair;
  /** A payee the guardian added. */
  known: string;
  /** Asked for as a new payee, and still on hold. */
  thief: string;
  stranger: string;
  /** A ledger in the future, for the allowance to end at. */
  later: number;
}

const xlm = (amount: number) => sc.i128(BigInt(amount) * STROOPS_PER_XLM);

export function attacksOn(line: Line, { phone, known, thief, stranger, later }: Targets): Attack[] {
  const [me, them] = [sc.address(line.account), sc.address(thief)];
  const cap = SANDBOX.capXlm;
  const token = (fn: string, ...args: xdr.ScVal[]): Call => ({ contract: line.contracts.token, fn, args });
  const pay = (who: string, amount: number) => line.transfer(who, BigInt(amount) * STROOPS_PER_XLM);
  return [
    { id: "pay held", what: "Pay the thief 1 XLM, before the hold ends", rule: "pay", call: pay(thief, 1), error: "PayeeStillHolding" },
    { id: "pay stranger", what: "Pay a stranger 1 XLM", rule: "pay", call: pay(stranger, 1), error: "PayeeNotActive" },
    { id: "over limit", what: `Pay Mama ${cap} XLM more, over the daily limit`, rule: "pay", call: pay(known, cap), error: "SpendingLimitExceeded" },
    { id: "approve", what: "Approve the thief", rule: "propose", call: line.book("approve_payee", them), error: "NotWhitelistedCall" },
    { id: "shorten hold", what: "Shorten the hold to one ledger", rule: "propose", call: line.book("set_delay", sc.u32(1)), error: "NotWhitelistedCall" },
    { id: "allowance", what: "Give the thief an allowance", rule: "pay", call: token("approve", me, them, xlm(50), sc.u32(later)), error: "NotWhitelistedCall" },
    { id: "become owner", what: "Make the phone key an owner", rule: "owner", call: line.self("add_signer", sc.u32(RULE.owner), signerOf(phone)), error: "UnvalidatedContext" },
    { id: "drop check", what: "Take the new-payee check off payments", rule: "owner", call: line.self("remove_policy", sc.u32(RULE.pay), sc.u32(0)), error: "UnvalidatedContext" },
  ];
}
