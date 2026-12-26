/**
 * How many ledgers pass between asking for a payee and being refused for
 * paying them? The demo's hold has to be comfortably longer than that.
 * Writes evidence/hold-timing.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { Chain, openLine, STROOPS_PER_XLM } from "@dialtone/core/chain";

const PAIRS = 10;
const HOLD_LEDGERS = 12;

const deployment = JSON.parse(
  readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"),
);
const chain = await Chain.open();
const mama = Keypair.random().publicKey();
await chain.createAccounts([mama]);
const contracts = {
  registry: deployment.contracts.payeeRegistry.id,
  cooloff: deployment.contracts.payeeCooloff.id,
  token: deployment.token.id,
};
const line = await openLine(chain, contracts, {
  owner: Keypair.random(),
  phone: Keypair.random(),
  holdLedgers: HOLD_LEDGERS,
  cooldownLedgers: 500,
  approvalMode: false,
  cap: 20n * STROOPS_PER_XLM,
  capWindowLedgers: 17_280,
  payees: [mama],
});
const like = await line.pay(mama, 0n);

const pairs = [];
const started = { at: Date.now(), ledger: await chain.ledger() };
for (let i = 0; i < PAIRS; i++) {
  const payee = Keypair.random().publicKey();
  const from = Date.now();
  const proposed = await line.propose(payee);
  const refusal = await chain.attempt(line.transfer(payee, 1n), line.asPhone("pay"), like, [
    line.payeeEntry(payee),
  ]);
  if (refusal.name !== "PayeeStillHolding") throw new Error(`Refused as ${refusal.name}`);
  const pair = {
    proposedAt: proposed.ledger,
    refusedAt: refusal.ledger,
    ledgers: refusal.ledger - proposed.ledger,
    seconds: (Date.now() - from) / 1_000,
    proposeTx: proposed.hash,
    refusedTx: refusal.hash,
  };
  pairs.push(pair);
  console.log(`${i + 1}: ${pair.ledgers} ledgers, ${pair.seconds.toFixed(1)} s for both`);
}
const ended = { at: Date.now(), ledger: await chain.ledger() };

const gaps = pairs.map((pair) => pair.ledgers).sort((a, b) => a - b);
const summary = {
  ranAt: new Date(started.at).toISOString(),
  holdLedgers: HOLD_LEDGERS,
  medianGapLedgers: gaps[Math.floor(PAIRS / 2)],
  maxGapLedgers: gaps.at(-1),
  secondsPerLedger: Number(
    ((ended.at - started.at) / 1_000 / (ended.ledger - started.ledger)).toFixed(2),
  ),
  pairs,
};
writeFileSync(
  new URL("../evidence/hold-timing.json", import.meta.url),
  `${JSON.stringify(summary, null, 2)}\n`,
);
console.log(`Longest gap: ${summary.maxGapLedgers} ledgers. ${summary.secondsPerLedger} s per ledger.`);
