/**
 * Checks evidence/testnet-proof.json against the network. For every step it
 * fetches the transaction and compares what it did (contract, function,
 * arguments, account, rule, signers), its ledger, and how it ended.
 *
 * Needs no keys and sends nothing.
 */
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { xdr } from "@stellar/stellar-sdk";
import { findRefusal, readTransaction, type Refusal, server } from "@dialtone/core/chain";
import type { Diagnostics, Proof, Step } from "./prove.ts";

const HORIZON = "https://horizon-testnet.stellar.org";
const load = (file: string) =>
  JSON.parse(readFileSync(new URL(`../evidence/${file}`, import.meta.url), "utf8"));
const proof: Proof = load("testnet-proof.json");
const recorded: Diagnostics = load("testnet-diagnostics.json");
const rpc = server();

interface Found {
  envelope: string;
  ledger: number;
  successful: boolean;
  /** Missing once the RPC has dropped the transaction. */
  refusal: Refusal | undefined;
}

/** The RPC names the error but keeps a week. Horizon keeps everything else for longer. */
async function find(hash: string): Promise<Found> {
  const recent = await rpc.getTransaction(hash);
  if (recent.status !== "NOT_FOUND") {
    return {
      envelope: recent.envelopeXdr.toXdr("base64"),
      ledger: recent.ledger,
      successful: recent.status === "SUCCESS",
      refusal: findRefusal(recent.diagnosticEventsXdr ?? []),
    };
  }
  const reply = await fetch(`${HORIZON}/transactions/${hash}`);
  if (!reply.ok) throw new Error(`Horizon answered ${reply.status}`);
  const { envelope_xdr, ledger, successful } = (await reply.json()) as {
    envelope_xdr: string;
    ledger: number;
    successful: boolean;
  };
  return { envelope: envelope_xdr, ledger, successful, refusal: undefined };
}

let namedByRecord = 0;

/** Every way the network disagrees with this step. */
async function problemsWith(step: Step): Promise<string[]> {
  const found = await find(step.tx);
  const actual = readTransaction(found.envelope);
  const problems: string[] = [];
  if (actual.hash !== step.tx) problems.push("this is another transaction");
  if (!isDeepStrictEqual(actual.call, step.call)) {
    problems.push(`it called ${JSON.stringify(actual.call)}`);
  }
  if (found.ledger !== step.ledger) problems.push(`it is in ledger ${found.ledger}`);
  if (found.successful !== (step.outcome === "accepted")) {
    problems.push(found.successful ? "it succeeded" : "it failed");
  }
  if (step.refusal) {
    let { refusal } = found;
    if (!refusal) {
      const events = (recorded[step.tx] ?? []).map((e) => xdr.DiagnosticEvent.fromXdr(e, "base64"));
      refusal = findRefusal(events);
      namedByRecord++;
    }
    const { error, code, raisedBy } = step.refusal;
    if (refusal?.name !== error || refusal.code !== code || refusal.contract !== raisedBy) {
      problems.push(`the error is ${refusal?.name} from ${refusal?.contract}`);
    }
  }
  return problems;
}

let wrong = 0;
for (const step of proof.steps) {
  const problems = await problemsWith(step).catch((error: Error) => [error.message]);
  if (problems.length) wrong++;
  const result = step.refusal ? `refused, ${step.refusal.error}` : "accepted";
  console.log(`${problems.length ? "WRONG" : "ok   "} ${step.tx.slice(0, 8)}  ${step.what}: ${result}`);
  for (const problem of problems) console.log(`      ${problem}`);
}

const total = proof.steps.length;
console.log(`\n${total - wrong} of ${total} transactions did what the record says.`);
if (namedByRecord) {
  console.log(
    `${namedByRecord} refusals are too old for the network to name the error. Their names come from\n` +
      "the diagnostic events saved in evidence/testnet-diagnostics.json when they ran.",
  );
}
process.exitCode = wrong || !total ? 1 : 0;
