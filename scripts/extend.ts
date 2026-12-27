/**
 * Keeps live on testnet everything a new account needs: our two contracts, and
 * the OpenZeppelin account code, verifiers and spending limit it is built from.
 *
 * Testnet gives a new entry about seven days. Extending is open to anyone, so
 * this needs no key: a throwaway account from the faucet pays the rent.
 */
import { Address, xdr } from "@stellar/stellar-sdk";
import { Chain, contractDataKey, explorer } from "@dialtone/core/chain";
import { deployment } from "./deployment.ts";

const SECONDS_PER_LEDGER = 5;

const instanceKey = (id: string) =>
  contractDataKey(new Address(id).toString(), xdr.ScVal.scvLedgerKeyContractInstance());
const codeKey = (hash: string) =>
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));

const chain = await Chain.open();

const entries = Object.entries(deployment.contracts).flatMap(([name, { id, wasmHash }]) => [
  { name: `${name} instance`, key: instanceKey(id) },
  { name: `${name} code`, key: codeKey(wasmHash) },
]);
const { accountWasmHash, ...shared } = deployment.openzeppelin;
entries.push({ name: "account code", key: codeKey(accountWasmHash) });
for (const [name, id] of Object.entries(shared)) {
  entries.push({ name: `${name} instance`, key: instanceKey(id) });
  entries.push({ name: `${name} code`, key: codeKey(await chain.wasmHashOf(id)) });
}
/** As far ahead as the network allows today (about 180 days on testnet). */
const LEDGERS = (await chain.maxEntryTtl()) - 1;
const keys = entries.map(({ key }) => key);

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
