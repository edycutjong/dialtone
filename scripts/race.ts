/**
 * A thief who watches the network and gets in first, on Stellar testnet: each
 * time the guardian cancels, one more request from the stolen key lands before
 * it. The cancel has to go through anyway. And a hold that ends while "cancel
 * all" is on its way must not leave that payee payable.
 *
 *   node scripts/race.ts
 */
import { Keypair } from "@stellar/stellar-sdk";
import { Chain, Line, openSandbox, server } from "@dialtone/core/chain";
import deployment from "../deployments/testnet.json" with { type: "json" };
const contracts = { registry: deployment.contracts.payeeRegistry.id, cooloff: deployment.contracts.payeeCooloff.id, token: deployment.token.id };
const [mama, kevin, a, b, c] = Array.from({ length: 5 }, () => Keypair.random().publicKey()) as [string, string, string, string, string];
const box = await openSandbox(contracts, { approvalMode: false, holdLedgers: 60, people: [mama, kevin], known: [mama] }, () => {});
const thief = new Line(await Chain.open(), contracts, box.line.account, [], box.phone);
await thief.propose(kevin); await thief.propose(a);
const network = server(); const real = network.sendTransaction.bind(network);
let junk: string | undefined; let sends = 0;
// The thief sees the guardian's transaction, and lands first.
network.sendTransaction = async (tx) => { sends++; if (junk) { const next = junk; junk = undefined; await thief.propose(next); } return real(tx); };
const guardian = new Line(await Chain.open(undefined, network), contracts, box.line.account, [box.guardian]);
let bad = 0;
const tryIt = async (what: string, mine: string, extra: string, work: () => Promise<unknown>) => {
  junk = extra; sends = 0;
  const said = await work().then(() => "landed", (error: Error) => error.message.slice(0, 120));
  const { state } = await guardian.status(mine);
  if (state !== "Cancelled") bad++;
  console.log(`${state === "Cancelled" ? "PASS" : "FAIL"}  ${what}: ${said}; ${sends} sent; now ${state}`);
};
await tryIt("cancel one, while the thief gets in first", kevin, b, () => guardian.cancel(kevin));
await tryIt("cancel all, while the thief gets in first", a, c, () => guardian.cancelAll());
// The hold ends while "cancel all" is on its way.
const late = Keypair.random().publicKey();
await guardian.setHold(4); await thief.propose(late);
while ((await guardian.status(late)).state !== "Active") await new Promise((r) => setTimeout(r, 1000));
await guardian.cancelAll([late]); const last = (await guardian.status(late)).state; if (last !== "Cancelled") bad++;
console.log(`${last === "Cancelled" ? "PASS" : "FAIL"}  cancel all, just after the hold ended: ${last}`);
console.log(bad ? "BLOCKED" : "OK");
process.exitCode = bad ? 1 : 0;
