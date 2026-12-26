/** What is on testnet, from deployments/testnet.json. */
import { readFileSync } from "node:fs";
import type { Contracts } from "@dialtone/core/chain";

interface Deployed {
  id: string;
  wasmHash: string;
  upload: { tx: string; ledger: number };
  deploy: { tx: string; ledger: number };
}
export interface Deployment {
  deployedAt: string;
  deployer: string;
  contracts: { payeeRegistry: Deployed; payeeCooloff: Deployed };
  openzeppelin: { accountWasmHash: string; ed25519Verifier: string; spendingLimit: string };
  token: { name: string; id: string };
}

export const deployment: Deployment = JSON.parse(
  readFileSync(new URL("../deployments/testnet.json", import.meta.url), "utf8"),
);

export const contracts: Contracts = {
  registry: deployment.contracts.payeeRegistry.id,
  cooloff: deployment.contracts.payeeCooloff.id,
  token: deployment.token.id,
};
