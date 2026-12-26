/** A fresh account to try things on. Every key is made here and belongs to nobody. */
import { Keypair } from "@stellar/stellar-sdk";
import { Chain, type Receipt } from "./chain.ts";
import { type Contracts, Line, openLine } from "./line.ts";
import { STROOPS_PER_XLM } from "./network.ts";

export const SANDBOX = {
  /** About a minute. A real account would use a day: 17,280 ledgers. */
  holdLedgers: 12,
  cooldownLedgers: 500,
  maxPending: 8,
  /** Per day. */
  capXlm: 20,
  depositXlm: 100,
} as const;

export interface SandboxSettings {
  /** Only the guardian releases a new payee. Otherwise time does. */
  approvalMode: boolean;
  holdLedgers?: number;
  /** Addresses that must exist, so that they can be paid. */
  people: readonly string[];
  /** The ones the guardian has already added. */
  known: readonly string[];
}

export interface Sandbox {
  line: Line;
  phone: Keypair;
  guardian: Keypair;
  /** Every transaction that set it up, in order. */
  setup: { what: string; receipt: Receipt }[];
}

export async function openSandbox(
  contracts: Contracts,
  { approvalMode, holdLedgers = SANDBOX.holdLedgers, people, known }: SandboxSettings,
  onStep: (what: string, receipt?: Receipt) => void = () => {},
): Promise<Sandbox> {
  const chain = await Chain.open();
  // Four transactions can share one ledger while the account is opened.
  for (let more = 0; more < 3; more++) void chain.addPayer();
  onStep("fund a fee payer");
  const createPeople = async () => {
    const exist = await Promise.all(people.map((who) => chain.exists(who)));
    const missing = people.filter((_, i) => !exist[i]);
    if (missing.length) await chain.createAccounts(missing);
    onStep("create the people to pay");
  };

  const [guardian, phone] = [Keypair.random(), Keypair.random()];
  const setup: Sandbox["setup"] = [];
  const settings = {
    owner: guardian,
    phone,
    holdLedgers,
    maxPending: SANDBOX.maxPending,
    cooldownLedgers: SANDBOX.cooldownLedgers,
    approvalMode,
    cap: BigInt(SANDBOX.capXlm) * STROOPS_PER_XLM,
    capWindowLedgers: 17_280,
    payees: known,
    deposit: BigInt(SANDBOX.depositXlm) * STROOPS_PER_XLM,
  };
  const opening = openLine(chain, contracts, settings, (what, receipt) => {
    setup.push({ what, receipt });
    onStep(what, receipt);
  });
  const [line] = await Promise.all([opening, createPeople()]);
  return { line, phone, guardian, setup };
}
