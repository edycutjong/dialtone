/** Everything the pages claim, from the records in this repository. */
import deployment from "../../../deployments/testnet.json";
import attack from "../../../evidence/fresh-clone.json";
import proof from "../../../evidence/testnet-proof.json";
import type { Slip } from "./session/record.ts";

export const explorer = {
  tx: (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`,
  contract: (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`,
  /** Stellar Lab shows a failed transaction's call trace, with the contract's error. */
  why: (hash: string) =>
    `https://lab.stellar.org/transaction/dashboard?$=network$id=testnet&label=Testnet` +
    `&horizonUrl=https:////horizon-testnet.stellar.org&rpcUrl=https:////soroban-testnet.stellar.org` +
    `&passphrase=Test%20SDF%20Network%20/;%20September%202015;&txDashboard$transactionHash=${hash};;`,
};
/** Testnet's public RPC, which Lab reads, forgets a transaction after about this long. */
export const RPC_KEEPS_MS = 6 * 86_400_000;
export const SOURCE = "https://github.com/edycutjong/dialtone";
export const HORIZON = "https://horizon-testnet.stellar.org";
export const SECONDS_PER_LEDGER = 5;
/** `SANDBOX.capXlm`, without loading the Stellar code that it lives in. */
export const DAILY_LIMIT = 20;
export { deployment };

export const provedAt = Date.parse(proof.ranAt);
export const provedOn = new Date(proof.ranAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

function step(what: string) {
  const found = proof.steps.find((one) => one.account === "timed hold" && one.what.startsWith(what));
  if (!found) throw new Error(`No recorded step: ${what}`);
  return { hash: found.tx, ledger: found.ledger };
}

/** The recorded run, as slips. Each is a transaction on testnet. */
export const recorded = {
  mama: { id: "mama", by: "phone", did: "pay", title: "Pay Mama 5 XLM", stamp: "CLEARED", ...step("Pay Mama 5 XLM") },
  asked: { id: "asked", by: "phone", did: "add", title: "New payee: Kevin", stamp: "HOLDING", note: "until ledger 6,454,198", ...step("Ask for a new payee: Kevin") },
  held: { id: "held", by: "phone", did: "pay", title: "Pay Kevin 1 XLM", stamp: "REFUSED", error: "PayeeStillHolding", code: 4150, ...step("Pay Kevin 1 XLM during the hold") },
  cancelled: { id: "cancelled", by: "guardian", did: "decide", title: "Cancel Eve", stamp: "CANCELLED", ...step("Cancel Eve") },
  never: { id: "never", by: "phone", did: "pay", title: "Pay Eve 1 XLM", stamp: "REFUSED", error: "PayeeNotActive", code: 4152, ...step("Pay Eve 1 XLM after her hold") },
} satisfies Record<string, Slip>;

const { tried } = attack.attack.sweep;
export const sweep = {
  tried: tried.length,
  refused: tried.filter(({ phone }) => phone !== "allowed").length,
  allowed: tried.filter(({ phone }) => phone === "allowed").length,
};
