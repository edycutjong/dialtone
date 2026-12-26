/**
 * Looks up every transaction in evidence/testnet-proof.json and checks that
 * the network agrees: accepted ones succeeded, refused ones failed with the
 * recorded error. Needs no keys and sends nothing.
 */
import { readFileSync } from "node:fs";
import { findRefusal, server } from "@dialtone/core/chain";
import type { Proof } from "./prove.ts";

const HORIZON = "https://horizon-testnet.stellar.org";
const proof: Proof = JSON.parse(
  readFileSync(new URL("../evidence/testnet-proof.json", import.meta.url), "utf8"),
);
const rpc = server();

/** What the network says: an error name, "accepted", or only "failed" once the RPC has let go of the details. */
async function outcomeOf(hash: string): Promise<string> {
  const found = await rpc.getTransaction(hash);
  if (found.status === "SUCCESS") return "accepted";
  if (found.status === "FAILED") return findRefusal(found.diagnosticEventsXdr ?? [])?.name ?? "failed";
  const reply = await fetch(`${HORIZON}/transactions/${hash}`);
  if (!reply.ok) return "not found";
  const { successful } = (await reply.json()) as { successful: boolean };
  return successful ? "accepted" : "failed";
}

let wrong = 0;
let nameless = 0;
for (const step of [...proof.setup.map((s) => ({ ...s, error: undefined })), ...proof.steps]) {
  const expected = ("error" in step && step.error) || "accepted";
  const actual = await outcomeOf(step.tx);
  const agrees = actual === expected || (actual === "failed" && expected !== "accepted");
  if (!agrees) wrong++;
  if (agrees && actual === "failed") nameless++;
  console.log(`${agrees ? "ok   " : "WRONG"} ${step.tx.slice(0, 8)}  ${step.what}: ${actual}`);
}
const total = proof.setup.length + proof.steps.length;
console.log(`\n${total - wrong} of ${total} transactions match the record.`);
if (nameless) console.log(`${nameless} failed as recorded, but are too old for the RPC to name the error.`);
process.exitCode = wrong ? 1 : 0;
