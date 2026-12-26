/**
 * Puts the payee registry and the cooling-off policy on testnet and records
 * them in deployments/testnet.json. Neither has an admin or an upgrade path,
 * so the deployer key has no power over them afterwards.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import {
  Chain,
  deployContract,
  explorer,
  OPENZEPPELIN,
  saltForRunningFirst,
  uploadWasm,
  XLM_TOKEN,
} from "@dialtone/core/chain";

const chain = await Chain.open();
const contracts: Record<string, object> = {};

for (const [name, file, salt] of [
  ["payeeRegistry", "payee_registry.wasm", undefined],
  ["payeeCooloff", "payee_cooloff.wasm", saltForRunningFirst(chain.payer.publicKey())],
] as const) {
  const wasm = readFileSync(new URL(`../contracts/wasm/${file}`, import.meta.url));
  const wasmHash = createHash("sha256").update(wasm).digest("hex");
  const upload = await uploadWasm(chain, wasm);
  const deploy = await deployContract(chain, wasmHash, [], salt);
  contracts[name] = {
    id: deploy.contract,
    wasmHash,
    upload: { tx: upload.hash, ledger: upload.ledger },
    deploy: { tx: deploy.hash, ledger: deploy.ledger },
  };
  console.log(`${name}  ${explorer.contract(deploy.contract)}`);
}

const record = {
  network: "testnet",
  deployedAt: new Date().toISOString(),
  deployer: chain.payer.publicKey(),
  contracts,
  openzeppelin: OPENZEPPELIN,
  token: { name: "native XLM", id: XLM_TOKEN },
};
writeFileSync(
  new URL("../deployments/testnet.json", import.meta.url),
  `${JSON.stringify(record, null, 2)}\n`,
);
