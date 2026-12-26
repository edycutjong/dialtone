/**
 * Keeps the two deployed contracts and their code live on testnet.
 *
 * Testnet gives a new entry about seven days. Extending is open to anyone, so
 * this needs no key: a throwaway account from the faucet pays the rent.
 */
import { Address, xdr } from "@stellar/stellar-sdk";
import { Chain, contractDataKey, explorer } from "@dialtone/core/chain";
import { deployment } from "./deployment.ts";

/** About 170 days, just under testnet's limit of 180. */
const LEDGERS = 3_000_000;
const SECONDS_PER_LEDGER = 5;

const entries = Object.entries(deployment.contracts).flatMap(([name, { id, wasmHash }]) => [
  {
    name: `${name} instance`,
    key: contractDataKey(new Address(id).toString(), xdr.ScVal.scvLedgerKeyContractInstance()),
  },
  {
    name: `${name} code`,
    key: xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHash, "hex") })),
  },
]);
const keys = entries.map(({ key }) => key);

const chain = await Chain.open();
const before = await chain.liveUntil(keys);
const gone = entries.filter((_, i) => !before[i]);
if (gone.length) {
  throw new Error(`Not on testnet: ${gone.map(({ name }) => name).join(", ")}. Testnet may have been reset.`);
}
const { hash, ledger } = await chain.keepAlive(keys, LEDGERS);
const after = await chain.liveUntil(keys);
const now = await chain.ledger();

for (const [i, { name }] of entries.entries()) {
  const days = Math.floor(((after[i]! - now) * SECONDS_PER_LEDGER) / 86_400);
  console.log(`${name.padEnd(24)} live until ledger ${after[i]} (was ${before[i]}), about ${days} days`);
}
console.log(`\nledger ${ledger}  ${explorer.tx(hash)}`);
